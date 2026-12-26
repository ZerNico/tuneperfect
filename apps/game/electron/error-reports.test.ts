import type { GameErrorReport } from "@tuneperfect/telemetry";
import { expect, it, vi } from "vitest";

import { caught } from "../src/lib/native/reports";
import { createErrorReports } from "./error-reports";

function setup(share: boolean | undefined) {
  const state = { share };
  const send = vi.fn<(report: GameErrorReport) => Promise<void>>(async () => {});
  const reports = createErrorReports({
    version: "0.8.0",
    system: "linux-x64",
    sharing: async () => state.share,
    send,
    sources: async () => (frame) => frame,
  });
  return { state, send, reports };
}

const failure = (message = "round is not defined") => caught("round.start", new ReferenceError(message));

it("sends an error once per start", async () => {
  const { send, reports } = setup(true);
  const error = failure();
  await reports.report(error);
  await reports.report(error);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]![0]).toMatchObject({
    code: "round.start",
    name: "ReferenceError",
    message: "round is not defined",
    version: "0.8.0",
    system: "linux-x64",
  });
});

it("keeps errors to itself until the player agrees", async () => {
  const { state, send, reports } = setup(undefined);
  await reports.report(failure());
  await reports.flush();
  expect(send).not.toHaveBeenCalled();

  state.share = true;
  await reports.flush();
  expect(send).toHaveBeenCalledTimes(1);
});

it("forgets everything after a no", async () => {
  const { state, send, reports } = setup(undefined);
  await reports.report(failure());
  state.share = false;
  await reports.flush();
  state.share = true;
  await reports.flush();
  expect(send).not.toHaveBeenCalled();
});

it("tries again later when offline, but not when the API refused", async () => {
  const { send, reports } = setup(true);
  send.mockRejectedValueOnce(new TypeError("fetch failed"));
  await reports.report(failure("a is not defined"));
  await reports.report(failure("b is not defined"));
  expect(send.mock.calls.map(([report]) => report.message)).toEqual([
    "a is not defined",
    "a is not defined",
    "b is not defined",
  ]);

  send.mockRejectedValueOnce(Object.assign(new Error("Too many"), { status: 429 }));
  await reports.report(failure("c is not defined"));
  await reports.flush();
  expect(send).toHaveBeenCalledTimes(4);
});

it("never sends what only the player may send", async () => {
  const { send, reports } = setup(true);
  await reports.report(failure("Can't open '/Users/anna/Songs/Waterloo/song.txt'"));
  expect(JSON.stringify(send.mock.calls)).not.toMatch(/anna|Waterloo|song\.txt/);
});

it("sends by hand without the setting, exactly what was shown", async () => {
  const { send, reports } = setup(false);
  const error = { ...failure("Can't open '/Users/anna/song.txt'"), stack: "" };
  expect(await reports.preview(error)).toBe("ReferenceError: Can't open '…/song.txt'\n\nround.start, 0.8.0, linux-x64");
  await reports.sendByHand(error);
  expect(send.mock.calls[0]![0].message).toBe("Can't open '…/song.txt'");

  expect(send.mock.calls[0]![0].again).toBeUndefined();

  send.mockRejectedValueOnce(new Error("offline"));
  await expect(reports.sendByHand(error)).rejects.toThrow("offline");
});

it("says when an error sent by hand already went out by itself", async () => {
  const { send, reports } = setup(true);
  const error = failure("Something broke");
  await reports.report(error);
  await reports.sendByHand(error);
  expect(send.mock.calls.map(([report]) => [report.message, report.again])).toEqual([
    ["", undefined],
    ["Something broke", true],
  ]);
});
