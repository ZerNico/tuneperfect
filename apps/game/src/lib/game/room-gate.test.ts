import { describe, expect, it } from "vitest";

import { PHONE_MAX_LEVEL, PHONE_MIN_LEVEL, RoomGate } from "./room-gate";

/** `count` frames 10 ms apart from `startMs`, all at `level`; returns the last frame's result. */
const feed = (gate: RoomGate, startMs: number, count: number, level: number) => {
  let hz = -1;
  for (let i = 0; i < count; i++) hz = gate.filter(startMs + i * 10, 220, level);
  return hz;
};

describe("RoomGate", () => {
  it("starts at the lowest level that counts", () => {
    const gate = new RoomGate(-Infinity);
    expect(gate.filter(0, 220, PHONE_MIN_LEVEL / 2)).toBe(-1);
    expect(gate.filter(10, 220, PHONE_MIN_LEVEL)).toBe(220);
  });

  it("rises above a loud room measured before the first note", () => {
    const gate = new RoomGate(5000);
    feed(gate, 0, 100, 0.05);
    expect(gate.threshold).toBeCloseTo(0.1);
    // The TV alone after the first note: silence.
    expect(gate.filter(6000, 220, 0.06)).toBe(-1);
    expect(gate.filter(6010, 220, 0.4)).toBe(220);
  });

  it("stays at the lowest level in a quiet room", () => {
    const gate = new RoomGate(5000);
    feed(gate, 0, 100, 0.005);
    expect(gate.threshold).toBe(PHONE_MIN_LEVEL);
  });

  it("never goes above the highest level, however loud the room", () => {
    const gate = new RoomGate(5000);
    feed(gate, 0, 100, 0.5);
    expect(gate.threshold).toBe(PHONE_MAX_LEVEL);
  });

  it("measures nothing after the first note", () => {
    const gate = new RoomGate(1000);
    feed(gate, 2000, 200, 0.5);
    expect(gate.threshold).toBe(PHONE_MIN_LEVEL);
  });
});
