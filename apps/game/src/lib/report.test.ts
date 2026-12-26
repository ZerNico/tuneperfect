import { ORPCError } from "@orpc/client";
import { afterEach, expect, it } from "vitest";

import type { CaughtError } from "./native/reports";
import { report, setReportSink } from "./report";

afterEach(() => setReportSink({}));

function reported(error: unknown) {
  const reports: CaughtError[] = [];
  setReportSink({ report: (entry) => reports.push(entry) });
  report("round.start", error);
  return reports;
}

it("passes errors on with their stack", () => {
  const error = new TypeError("x is not defined");
  expect(reported(error)).toEqual([
    { code: "round.start", name: "TypeError", message: "x is not defined", stack: error.stack },
  ]);
  expect(reported("text")).toEqual([{ code: "round.start", name: "Error", message: "text", stack: "" }]);
  expect(reported(undefined)).toHaveLength(1);
});

it("names what failed in the addon", () => {
  const error = new ORPCError("NATIVE_ERROR", {
    message: "No device",
    data: { type: "AudioError", data: "No device" },
  });
  expect(reported(error)[0]?.name).toBe("AudioError");
});

it("leaves out what isn't a mistake of the game", () => {
  for (const error of [
    new DOMException("", "AbortError"),
    new DOMException("", "TimeoutError"),
    new TypeError("Failed to fetch"),
    new TypeError("network error"),
    new ORPCError("INTERNAL_SERVER_ERROR"),
    new ORPCError("UNAUTHORIZED"),
  ]) {
    expect(reported(error)).toEqual([]);
  }
});
