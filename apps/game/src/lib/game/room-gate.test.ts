import { describe, expect, it } from "vitest";

import { PHONE_MAX_LEVEL, PHONE_MIN_LEVEL, quietSpans, RoomGate } from "./room-gate";

/** `count` frames 10 ms apart from `startMs`, all at `level`; returns the last frame's result. */
const feed = (gate: RoomGate, startMs: number, count: number, level: number) => {
  let hz = -1;
  for (let i = 0; i < count; i++) hz = gate.filter(startMs + i * 10, 220, level);
  return hz;
};

describe("quietSpans", () => {
  it("keeps quiet windows in chart time with a margin on both sides", () => {
    expect(
      quietSpans([
        [5000, 8000],
        [12000, 15000],
      ]),
    ).toEqual([
      [-Infinity, 4700],
      [8300, 11700],
      [15300, Infinity],
    ]);
  });

  it("skips gaps too short to measure", () => {
    expect(
      quietSpans([
        [5000, 8000],
        [8800, 10000],
      ]),
    ).toEqual([
      [-Infinity, 4700],
      [10300, Infinity],
    ]);
  });
});

describe("RoomGate", () => {
  const lines = quietSpans([
    [5000, 8000],
    [12000, 15000],
  ]);

  it("uses the current delay for note and room windows without dropping frames when the offset changes", () => {
    const gate = new RoomGate(lines, [[5000, 8000]]);
    gate.filter(8010, 220, 0.04, 0);
    gate.filter(8020, 220, 0.04, 200);
    expect(gate.filter(8030, 220, 0.02, 200)).toBe(220);
    for (let t = 8300; t < 8800; t += 10) gate.filter(t, 220, 0.1, 500);
    expect(gate.threshold).toBe(PHONE_MIN_LEVEL);
    for (let t = 8800; t < 9300; t += 10) gate.filter(t, 220, 0.05, 500);
    expect(gate.threshold).toBeCloseTo(0.1);
  });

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

  it("ignores short handling spikes and a brief interruption during calibration", () => {
    const gate = new RoomGate(lines);
    for (let i = 0; i < 100; i++) gate.filter(i * 10, 220, i % 5 === 0 ? 0.04 : 0.01);
    feed(gate, 1000, 20, 0.8);
    expect(gate.threshold).toBe(PHONE_MIN_LEVEL);
  });

  it("forgets a loud intro in real song time, not after collecting another intro's worth of gaps", () => {
    const gate = new RoomGate(
      quietSpans([
        [4500, 30000],
        [31000, 45000],
        [46000, 49000],
      ]),
    );
    feed(gate, 0, 400, 0.08);
    expect(gate.threshold).toBeCloseTo(0.15);
    feed(gate, 4500, 2500, 0.3);
    expect(gate.threshold).toBeCloseTo(0.15);
    feed(gate, 30300, 40, 0.02);
    feed(gate, 45300, 40, 0.02);
    expect(gate.threshold).toBeCloseTo(0.04);
  });

  it("uses sustained unpitched ambience in dense verses, but not dropped audio or the singer", () => {
    const gate = new RoomGate([[-Infinity, 1000]]);
    feed(gate, 0, 100, 0.05);
    feed(gate, 1000, 1000, 0.4);
    for (let i = 0; i < 200; i++) gate.filter(11000 + i * 10, -1, 0);
    expect(gate.threshold).toBeCloseTo(0.1);
    for (let i = 0; i < 300; i++) gate.filter(13000 + i * 10, -1, 0.02);
    expect(gate.threshold).toBeCloseTo(0.04);
  });

  it("lets a note taper briefly without admitting unrelated pitches or making up missing ones", () => {
    const gate = new RoomGate([]);
    expect(gate.filter(0, 220, 0.02)).toBe(-1);
    expect(gate.filter(10, 220, 0.03)).toBe(220);
    expect(gate.filter(20, 226, 0.02)).toBe(226);
    expect(gate.filter(30, 330, 0.02)).toBe(-1);
    expect(gate.filter(40, -1, 0.05)).toBe(-1);
    expect(gate.filter(50, 220, 0.008)).toBe(-1);
    expect(gate.filter(90, 220, 0.02)).toBe(220);
    expect(gate.filter(100, 220, 0.02)).toBe(-1);
  });

  it("learns how much a soft singer can taper without lowering the threshold for new notes", () => {
    const soft = new RoomGate([]);
    const loud = new RoomGate([]);
    feed(soft, 0, 100, 0.03);
    feed(loud, 0, 100, 0.3);
    expect(soft.filter(1000, 220, 0.017)).toBe(220);
    expect(loud.filter(1000, 220, 0.017)).toBe(-1);
    expect(soft.filter(1100, 220, 0.017)).toBe(-1);
    expect(soft.threshold).toBe(loud.threshold);
  });

  it("only offers help for persistent weak singing during this player's own notes", () => {
    const gate = new RoomGate([], [[4000, 15000]]);
    feed(gate, 0, 400, 0.02);
    expect(gate.hint).toBeUndefined();
    for (let i = 0; i < 200; i++) gate.filter(4000 + i * 10, -1, 0.02);
    expect(gate.hint).toBeUndefined();
    feed(gate, 6000, 100, 0.02);
    expect(gate.hint).toBeUndefined();
    feed(gate, 7000, 100, 0.02);
    expect(gate.hint).toBe("closer");
    feed(gate, 8000, 50, 0.08);
    expect(gate.hint).toBeUndefined();
    feed(gate, 8500, 300, 0.02);
    expect(gate.hint).toBeUndefined();
  });

  it("suggests less music in a loud room and clears the hint automatically", () => {
    const gate = new RoomGate([[-Infinity, 1000]]);
    feed(gate, 0, 100, 0.06);
    feed(gate, 1000, 200, 0.09);
    expect(gate.hint).toBe("room");
    feed(gate, 3000, 600, 0.09);
    expect(gate.hint).toBeUndefined();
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
