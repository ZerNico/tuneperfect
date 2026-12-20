/** One client, one shared refresh per batch of expired requests. A rejected refresh ends the
 * session, transport failures do not. Control only HTTP replies, not the oRPC retry machinery. */
import { differs, oracleProperty, pass } from "@tanstack/oracles";

import { outcome, type Reply, sessionApi, turn } from "../../apps/app/src/test/session-api";

const refresh = "auth/refreshToken";
const me = "user/getMe";
const responses = ["ok", "unauthorized", "offline", "unavailable"] as const;
const batches = [1, 2, 4].flatMap((count) =>
  responses.flatMap((response) => [false, true].map((cancel) => ({ count, response, cancel }))),
);
const errors = { ok: "ok", unauthorized: "UNAUTHORIZED", offline: "offline", unavailable: "SERVICE_UNAVAILABLE" };

oracleProperty({
  id: "session-refresh",
  owns: ["apps/app/src/lib/session-client.ts#createSessionClient"],
  law: {
    statement:
      "Share one refresh. Only a successful refresh replays active requests. Propagate outages and expire once on refresh denial.",
    authority:
      "The companion's session query retains known data on transport errors. The API refresh endpoint returns 401 when the login is gone.",
    limits:
      "One in-memory client with 1, 2 or 4 simultaneous reads. The first caller can cancel after refresh begins. No browser cookie jar or cross-tab synchronization.",
  },
  histories: batches,
  label: ({ count, response, cancel }) => `${count} callers, ${response}, cancel first: ${cancel}`,
  model: ({ count, response, cancel }) => ({
    refreshes: 1,
    reads: count + (response === "ok" ? count - Number(cancel) : 0),
    expired: Number(response === "unauthorized"),
    results: Array.from({ length: count }, (_, i) => (i === 0 && cancel ? "cancelled" : errors[response])),
  }),
  async driver({ count, response, cancel }, observe) {
    const gate = Promise.withResolvers<Reply>();
    const api = sessionApi((path, n) => (path === refresh ? gate.promise : n <= count ? "unauthorized" : "ok"));
    const first = new AbortController();
    const reads = Array.from({ length: count }, (_, i) =>
      outcome(api.client.user.getMe(undefined, { signal: i === 0 ? first.signal : undefined })),
    );
    await turn();
    if (cancel) first.abort();
    gate.resolve(response);
    const results = await Promise.all(reads);
    observe("settled", {
      refreshes: api.calls.filter((path) => path === refresh).length,
      reads: api.calls.filter((path) => path === me).length,
      expired: api.expirations(),
      results,
    });
  },
  check: (_, trace, expected) => differs("settled", "recovery", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "logs out on an outage",
      history: { enumerated: 4 },
      law: "recovery",
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => ({ checkpoint, value: { ...(value as object), expired: 1 } })),
    },
  ],
});

// The slow request was sent using the same cookie as the fast one, but only returns
// once the fast request has already recovered or the session has expired.
const lateReplies = ["ok", "unauthorized", "forbidden"] as const;
oracleProperty({
  id: "session-staggered",
  owns: ["apps/app/src/lib/session-client.ts#createSessionClient"],
  law: {
    statement:
      "A delayed 401 reuses an existing renewal, a 403 is not retried, and a delayed profile cannot undo expiration.",
    authority: "The companion requires an active login for getMe, and refresh denial terminates that login.",
    limits: "Two reads from one client, the second completes recovery first. No cross-tab behavior.",
  },
  histories: [true, false].flatMap((renewed) => lateReplies.map((late) => ({ renewed, late }))),
  label: ({ renewed, late }) => `${late} after ${renewed ? "renewal" : "expiry"}`,
  model: ({ renewed, late }) => ({
    fast: renewed ? "ok" : "UNAUTHORIZED",
    slow: !renewed ? "UNAUTHORIZED" : late === "forbidden" ? "FORBIDDEN" : "ok",
    reads: !renewed ? 2 : late === "unauthorized" ? 4 : 3,
    refreshes: 1,
    expired: Number(!renewed),
  }),
  async driver({ renewed, late }, observe) {
    const gate = Promise.withResolvers<Reply>();
    const api = sessionApi((path, n) => {
      if (path === refresh) return renewed ? "ok" : "unauthorized";
      return n === 1 ? gate.promise : n === 2 ? "unauthorized" : "ok";
    });
    const slow = outcome(api.client.user.getMe());
    await turn();
    const fast = await outcome(api.client.user.getMe());
    gate.resolve(late);
    observe("both returned", {
      fast,
      slow: await slow,
      reads: api.calls.filter((path) => path === me).length,
      refreshes: api.calls.filter((path) => path === refresh).length,
      expired: api.expirations(),
    });
  },
  check: (_, trace, expected) => differs("both returned", "staggered", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "rotates twice",
      history: { enumerated: 1 },
      law: "staggered",
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => ({ checkpoint, value: { ...(value as object), refreshes: 2 } })),
    },
  ],
});

// A boundary can arrive while a read is outstanding or while its refresh is writing cookies.
// A late success is as important as a late 401: neither may affect the next account.
const changes = ["signOut", "signIn"].flatMap((action) =>
  ["read", "refresh"].flatMap((pending) => responses.map((response) => ({ action, pending, response }))),
);
oracleProperty({
  id: "session-change",
  owns: ["apps/app/src/lib/session-client.ts#createSessionClient"],
  law: {
    statement:
      "Do not deliver or retry old work across a sign-in or sign-out. Serialize cookie writes, not unrelated reads.",
    authority:
      "The companion sign-out and sign-in flows clear the previous session. Both endpoints and refresh set HttpOnly cookies in the API auth router.",
    limits:
      "One successful account change in the same client. The transport intentionally returns old results even after cancellation. No OAuth redirects, other tabs or browser cookie application.",
  },
  histories: changes,
  label: ({ action, pending, response }) => `${action} during ${pending}: ${response}`,
  model: ({ action, pending }) => ({
    before: pending === "read" ? [me, `auth/${action}`] : [me, refresh],
    calls: pending === "read" ? [me, `auth/${action}`] : [me, refresh, `auth/${action}`],
    old: "cancelled",
    change: "ok",
    signedInRead: action === "signIn" ? "ok" : null,
    expired: 0,
  }),
  async driver({ action, pending, response }, observe) {
    const gate = Promise.withResolvers<Reply>();
    const api = sessionApi((path, n) => {
      if (path === me && n === 1) return pending === "read" ? gate.promise : "unauthorized";
      if (path === refresh) return gate.promise;
      return "ok";
    });
    const old = outcome(api.client.user.getMe());
    await turn();
    const change = outcome(
      action === "signOut"
        ? api.client.auth.signOut()
        : api.client.auth.signIn({ email: "test@example.invalid", password: "unused" }),
    );
    await turn();
    const before = [...api.calls];
    gate.resolve(response);
    const settled = { before, old: await old, change: await change, calls: [...api.calls], expired: api.expirations() };
    const signedInRead = action === "signIn" ? await outcome(api.client.user.getMe()) : null;
    observe("boundary", { ...settled, signedInRead });
  },
  check: (_, trace, expected) => differs("boundary", "identity", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "delivers an obsolete profile",
      history: { enumerated: 0 },
      law: "identity",
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => ({ checkpoint, value: { ...(value as object), old: "ok" } })),
    },
  ],
});
