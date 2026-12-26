import type { GameCounts } from "@tuneperfect/telemetry";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createCounts } from "./counts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup(share: boolean | undefined) {
  const state = { share };
  const send = vi.fn<(counts: GameCounts) => Promise<void>>(async () => {});
  return { state, send, counts: createCounts({ version: "0.8.0", sharing: async () => state.share, send }) };
}

it("sends what a song counted in one request", async () => {
  const { send, counts } = setup(true);
  counts.count("songs.local", "worked");
  counts.count("phones.stay", "worked");
  counts.count("phones.stay", "worked");
  expect(send).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(send.mock.calls).toEqual([
    [
      {
        version: "0.8.0",
        counts: [
          { event: "songs.local", value: "worked", count: 1 },
          { event: "phones.stay", value: "worked", count: 2 },
        ],
      },
    ],
  ]);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(send).toHaveBeenCalledTimes(1);
});

it("waits for the player's answer and forgets everything after a no", async () => {
  const { state, send, counts } = setup(undefined);
  counts.count("game.start", "all");
  await vi.advanceTimersByTimeAsync(10_000);
  expect(send).not.toHaveBeenCalled();

  state.share = false;
  await counts.flush();
  state.share = true;
  await counts.flush();
  expect(send).not.toHaveBeenCalled();
});

it("keeps counting while offline, up to what the API takes", async () => {
  const { send, counts } = setup(true);
  send.mockRejectedValueOnce(new TypeError("fetch failed"));
  counts.count("songs.local", "worked");
  await vi.advanceTimersByTimeAsync(10_000);
  for (let song = 0; song < 80; song++) counts.count("songs.local", "worked");
  await vi.advanceTimersByTimeAsync(10_000);
  expect(send.mock.lastCall![0].counts).toEqual([{ event: "songs.local", value: "worked", count: 50 }]);
});

it("doesn't repeat what the API refused", async () => {
  const { send, counts } = setup(true);
  send.mockRejectedValueOnce(Object.assign(new Error("Too many"), { status: 429 }));
  counts.count("songs.local", "worked");
  await vi.advanceTimersByTimeAsync(10_000);
  await counts.flush();
  expect(send).toHaveBeenCalledTimes(1);
});
