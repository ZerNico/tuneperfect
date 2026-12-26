import { ORPCError } from "@orpc/client";
import type { CountKey, GameErrorCode } from "@tuneperfect/telemetry";

import { type CaughtError, caught } from "./native/reports";

interface Sink {
  report: (error: CaughtError) => unknown;
  count: (key: CountKey) => unknown;
}
const NOWHERE: Sink = { report: () => {}, count: () => {} };
let sink = NOWHERE;

/** Where reports and counts go: the main process, set in `main.tsx`. Until then, and in tests, nowhere. */
export function setReportSink(next: Partial<Sink>) {
  sink = { ...NOWHERE, ...next };
}

/** Counts that something happened, if the player shares usage. The list of what's counted is in `@tuneperfect/telemetry`. */
export function count(...key: CountKey) {
  sink.count(key);
}

/**
 * Tells us about an error the game caught, if the player shares errors. Log it as well: the report only holds what
 * can't be personal, so never put details in `code` or a made-up `name`.
 */
export function report(code: GameErrorCode, error: unknown) {
  if (!isExpected(error)) sink.report(toCaught(code, error));
}

/** Failures of the native addon all arrive as the same error, its type says what went wrong. */
export function toCaught(code: GameErrorCode, error: unknown): CaughtError {
  const native =
    error instanceof ORPCError && error.code === "NATIVE_ERROR" ? (error.data as { type?: unknown }) : null;
  return { ...caught(code, error), ...(typeof native?.type === "string" && { name: native.type }) };
}

/** Cancelled, offline, or an answer of the API, which counts its own errors. */
function isExpected(error: unknown) {
  if (error instanceof ORPCError) return error.code !== "NATIVE_ERROR";
  if (error instanceof DOMException) return ["AbortError", "TimeoutError", "NetworkError"].includes(error.name);
  // The second one is a stream that broke off.
  return error instanceof TypeError && ["Failed to fetch", "network error"].includes(error.message);
}
