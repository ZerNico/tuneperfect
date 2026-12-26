import { ORPCError } from "@orpc/client";
import type { GameErrorCode } from "@tuneperfect/error-report";

import { type CaughtError, caught } from "./native/reports";

type Sink = (error: CaughtError) => unknown;
let sink: Sink = () => {};

/** Where reports go: the main process, set in `main.tsx`. Until then, and in tests, nowhere. */
export function setReportSink(next: Sink) {
  sink = next;
}

/**
 * Tells us about an error the game caught, if the player shares errors. Log it as well: the report only holds what
 * can't be personal, so never put details in `code` or a made-up `name`.
 */
export function report(code: GameErrorCode, error: unknown) {
  if (!isExpected(error)) sink(toCaught(code, error));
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
  return error instanceof TypeError && error.message === "Failed to fetch";
}
