import { describe, expect, it } from "vitest";

import { outcome, type Reply, sessionApi, turn } from "../test/session-api";

const me = "user/getMe";
const refresh = "auth/refreshToken";
const signOut = "auth/signOut";

describe("session recovery", () => {
  it("does not refresh or replay a rejected sign-in", async () => {
    const api = sessionApi((path) => (path === "auth/signIn" ? "invalid" : "ok"));
    const result = await outcome(api.client.auth.signIn({ email: "test@example.invalid", password: "unused" }));
    expect(result).toBe("INVALID_CREDENTIALS");
    expect(api.calls).toEqual(["auth/signIn"]);
    expect(api.expirations()).toBe(0);
  });

  it.each([
    ["offline", "offline"],
    ["unavailable", "SERVICE_UNAVAILABLE"],
  ] as const)("propagates %s rather than the original 401", async (failure, expected) => {
    const api = sessionApi((path) => (path === refresh ? failure : "unauthorized"));
    expect(await outcome(api.client.user.getMe())).toBe(expected);
    expect(api.calls).toEqual([me, refresh]);
    expect(api.expirations()).toBe(0);
  });

  it("never turns a permission refusal into a refresh", async () => {
    const api = sessionApi(() => "forbidden");
    expect(await outcome(api.client.user.getMe())).toBe("FORBIDDEN");
    expect(api.calls).toEqual([me]);
    expect(api.expirations()).toBe(0);
  });

  it("allows fresh requests after a failed sign-out", async () => {
    const api = sessionApi((path, n) =>
      path === signOut ? "offline" : path === me && n === 1 ? "unauthorized" : "ok",
    );
    expect(await outcome(api.client.auth.signOut())).toBe("offline");
    expect(await outcome(api.client.user.getMe())).toBe("ok");
    expect(api.calls).toEqual([signOut, me, refresh, me]);
  });

  it("shares a refresh but lets each request retry at most once", async () => {
    const gate = Promise.withResolvers<Reply>();
    const api = sessionApi((path) => (path === refresh ? gate.promise : "unauthorized"));
    const results = [outcome(api.client.user.getMe()), outcome(api.client.user.getMe())];
    await turn();
    gate.resolve("ok");
    expect(await Promise.all(results)).toEqual(["UNAUTHORIZED", "UNAUTHORIZED"]);
    expect(api.calls).toEqual([me, me, refresh, me, me]);
  });

  it("retries a late 401 with the access cookie already refreshed by a sibling request", async () => {
    const late = Promise.withResolvers<Reply>();
    const api = sessionApi((path, n) => (path !== me || n > 2 ? "ok" : n === 1 ? late.promise : "unauthorized"));
    const first = outcome(api.client.user.getMe());
    await turn();
    expect(await outcome(api.client.user.getMe())).toBe("ok");
    late.resolve("unauthorized");
    expect(await first).toBe("ok");
    expect(api.calls).toEqual([me, me, refresh, me, me]);
  });

  it("orders cookie writes and drops old retries when sign-out overlaps a refresh", async () => {
    const gate = Promise.withResolvers<Reply>();
    const api = sessionApi((path, n) =>
      path === refresh ? gate.promise : path === me && n === 1 ? "unauthorized" : "ok",
    );
    const previous = outcome(api.client.user.getMe());
    await turn();
    const leaving = outcome(api.client.auth.signOut());
    await turn();
    const before = [...api.calls];
    gate.resolve("ok");
    expect(await leaving).toBe("ok");
    expect(await previous).toBe("cancelled");
    expect(before).toEqual([me, refresh]);
    expect(api.calls).toEqual([me, refresh, signOut]);
    expect(api.expirations()).toBe(0);
  });

  it("does not let a previous session's late 401 trigger refresh after sign-out", async () => {
    const late = Promise.withResolvers<Reply>();
    const api = sessionApi((path) => (path === me ? late.promise : "ok"));
    const previous = outcome(api.client.user.getMe());
    await turn();
    await api.client.auth.signOut();
    late.resolve("unauthorized");
    expect(await previous).toBe("cancelled");
    expect(api.calls).toEqual([me, signOut]);
  });
});
