import { type Client, createORPCClient, ORPCError } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { makePersisted } from "@solid-primitives/storage";
import { type AppErrorCode, type AppErrorReport, createReportQueue, describeBundled } from "@tuneperfect/telemetry";
import { createSignal } from "solid-js";
import { joinURL } from "ufo";

import { config } from "./config";
import { describeUserAgent } from "./user-agent";

/** Whether this phone sends error reports. Null until its player was asked. */
const [sharing, setSharingSignal] = makePersisted(createSignal<boolean | null>(null), { name: "share-reports" });
export { sharing };

/** Its own client: without the session cookie, a report doesn't say who sent it. */
const api: { telemetry: { reportAppError: Client<object, AppErrorReport, void, Error> } } = createORPCClient(
  new RPCLink({
    url: joinURL(config.API_URL, "/rpc"),
    fetch: (request, init) => fetch(request, { ...init, credentials: "omit" }),
  }),
);

/** An answer given just now: the signal only shows it after the update. */
let answer: boolean | undefined;
const queue = createReportQueue<AppErrorReport>({
  // Asked each time: the stored answer isn't there yet when this module loads.
  sharing: () => answer ?? sharing() ?? undefined,
  send: (report) => api.telemetry.reportAppError(report),
});

export function setSharing(next: boolean) {
  answer = next;
  setSharingSignal(next);
  void queue.flush();
}

const seen = new Set<string>();

/** Tells us about an error, if the player shares them. The same one only once until the page is loaded again. */
export function report(code: AppErrorCode, error: unknown) {
  if (isExpected(error)) return;
  const description = describeBundled(error);
  const key = JSON.stringify([code, description.name, description.message, description.frames[0]]);
  if (seen.has(key)) return;
  seen.add(key);
  const os = describeUserAgent(navigator.userAgent).os;
  const system = os === "Android" ? "android" : os === "iOS" || os === "iPadOS" ? "ios" : "other";
  void queue.add({ ...description, code, system });
}

/** Cancelled, offline, or an answer of the API or the game, which count their own errors. */
function isExpected(error: unknown) {
  if (error instanceof ORPCError) return true;
  if (error instanceof DOMException) return ["AbortError", "TimeoutError", "NetworkError"].includes(error.name);
  // Chrome, Safari and Firefox.
  return (
    error instanceof TypeError &&
    ["Failed to fetch", "network error", "Load failed", "NetworkError when attempting to fetch resource."].includes(
      error.message,
    )
  );
}
