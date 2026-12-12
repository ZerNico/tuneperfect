import { describe, expect, test } from "bun:test";

import { decodeMicFrames, encodeMicFrames, MIC_MAX_FRAMES, type MicFrame } from "./mic";

const decode = (data: ArrayBuffer) => {
  const frames: MicFrame[] = [];
  decodeMicFrames(data, (time, hz, level) => frames.push({ time, hz, level }));
  return frames;
};

describe("game-mic frames", () => {
  test("round-trip", () => {
    const frames = [
      { time: 1234.5, hz: 220, level: 0.4 },
      { time: 1244.5, hz: -1, level: 0.01 },
    ];
    expect(decode(encodeMicFrames(frames))).toEqual(frames);
  });

  test("a message holds at most MIC_MAX_FRAMES", () => {
    const frames = Array.from({ length: MIC_MAX_FRAMES + 5 }, (_, i) => ({ time: i * 10, hz: 220, level: 0.5 }));
    expect(decode(encodeMicFrames(frames))).toHaveLength(MIC_MAX_FRAMES);
  });

  test("malformed messages and values are ignored", () => {
    expect(decode(new ArrayBuffer(10))).toEqual([]);
    expect(decode(new Float64Array((MIC_MAX_FRAMES + 1) * 3).buffer)).toEqual([]);
    expect(decode(new Float64Array([Number.NaN, 220, 0.5, 10, 220, 0.5]).buffer)).toEqual([
      { time: 10, hz: 220, level: 0.5 },
    ]);
  });
});
