import { describe, expect, it } from "vitest";

import { PHONE_MAX_LEVEL, PHONE_MIN_LEVEL, quietSpans, RoomGate } from "./room-gate";

/** `count` frames 10 ms apart from `startMs`, all at `level`; returns the last frame's result. */
const feed = (gate: RoomGate, startMs: number, count: number, level: number) => {
  let hz = -1;
  for (let i = 0; i < count; i++) hz = gate.filter(startMs + i * 10, 220, level);
  return hz;
};

describe("quietSpans", () => {
  it("is quiet outside the lines, with a margin and the singer's delay", () => {
    expect(
      quietSpans(
        [
          [5000, 8000],
          [12000, 15000],
        ],
        200,
      ),
    ).toEqual([
      [-Infinity, 4700],
      [8700, 11700],
      [15700, Infinity],
    ]);
  });

  it("skips gaps too short to measure", () => {
    expect(
      quietSpans(
        [
          [5000, 8000],
          [8800, 10000],
        ],
        0,
      ),
    ).toEqual([
      [-Infinity, 4500],
      [10500, Infinity],
    ]);
  });
});

describe("RoomGate", () => {
  const lines = quietSpans(
    [
      [5000, 8000],
      [12000, 15000],
    ],
    0,
  );

  it("starts at the lowest level that counts", () => {
    const gate = new RoomGate(lines);
    expect(gate.filter(0, 220, PHONE_MIN_LEVEL / 2)).toBe(-1);
    expect(gate.filter(10, 220, PHONE_MIN_LEVEL)).toBe(220);
  });

  it("rises above a loud room measured before the first line", () => {
    const gate = new RoomGate(lines);
    feed(gate, 0, 100, 0.05);
    expect(gate.threshold).toBeCloseTo(0.1);
    // The TV alone during a line: silence.
    expect(gate.filter(6000, 220, 0.06)).toBe(-1);
    expect(gate.filter(6010, 220, 0.4)).toBe(220);
  });

  it("keeps measuring between lines, so a louder room raises it", () => {
    const gate = new RoomGate(lines);
    feed(gate, 0, 100, 0.02);
    expect(gate.threshold).toBeCloseTo(0.04);
    feed(gate, 9000, 250, 0.05);
    expect(gate.threshold).toBeCloseTo(0.1);
  });

  it("goes by the room's louder moments", () => {
    const gate = new RoomGate(lines);
    for (let i = 0; i < 100; i++) gate.filter(i * 10, 220, i % 5 === 0 ? 0.04 : 0.01);
    expect(gate.threshold).toBeCloseTo(0.08);
  });

  it("doesn't measure the singer during their lines", () => {
    const gate = new RoomGate(lines);
    feed(gate, 5000, 200, 0.5);
    expect(gate.threshold).toBe(PHONE_MIN_LEVEL);
  });

  it("stays at the lowest level in a quiet room", () => {
    const gate = new RoomGate(lines);
    feed(gate, 0, 100, 0.005);
    expect(gate.threshold).toBe(PHONE_MIN_LEVEL);
  });

  it("never goes above the highest level, however loud the room", () => {
    const gate = new RoomGate(lines);
    feed(gate, 0, 100, 0.5);
    expect(gate.threshold).toBe(PHONE_MAX_LEVEL);
  });
});
