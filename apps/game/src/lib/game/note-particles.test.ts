import { describe, expect, it } from "vitest";

import { golden, note } from "~/test/songs";

import { createNoteEmitter, type Fleck } from "./note-particles";
import type { ProcessedNoteGroup } from "./processed-notes";

const box = { x: 100, y: 50, width: 600, height: 24 };
const run = (target = golden(12, 24)): ProcessedNoteGroup => ({
  note: target,
  midiNote: target.midiNote,
  rawMidiNote: target.midiNote,
  isFirstInNote: true,
  beat: target.startBeat,
  length: target.length,
  column: 1,
  row: 1,
  rawMidiNotes: [],
});
function setup() {
  const flecks: Fleck[] = [];
  return { flecks, ...createNoteEmitter((fleck) => flecks.push(fleck)) };
}

describe("note particles", () => {
  it("leaves embers where they were sung, without a burst on contact or a backlog after silence", () => {
    const { trail, flecks } = setup();
    const target = golden(0, 40);
    trail(0, target, 0, 50, 24);
    expect(flecks).toHaveLength(0);
    trail(90, target, 12, 50, 24);
    expect(flecks).toHaveLength(1);
    trail(2000, target, 250, 50, 24);
    expect(flecks[0]).toMatchObject({ x: 12, gold: true, ember: true, star: false });
    expect(flecks.length).toBeLessThanOrEqual(3);
  });

  it("only adds friction to normal notes after a hold", () => {
    const { trail, flecks } = setup();
    const target = note(0, 16);
    trail(0, target, 0, 50, 24);
    trail(400, target, 30, 50, 24);
    expect(flecks).toHaveLength(0);
    trail(470, target, 35, 50, 24);
    expect(flecks[0]).toMatchObject({ gold: false, star: false, ember: false });
  });

  it("releases once, with the same particle count and a few stars replacing flecks only on gold", () => {
    const normal = setup();
    const gold = setup();
    normal.finish(3000, box, run(note(12, 24)), 3000);
    gold.finish(3000, box, run(), 3000);
    gold.finish(3016, box, run(), 3000);
    expect(normal.flecks.some((p) => p.star)).toBe(false);
    expect(gold.flecks).toHaveLength(normal.flecks.length);
    expect(gold.flecks.filter((p) => p.star)).toHaveLength(5);
    expect(gold.flecks.every((p) => p.born >= 3000 && p.x >= box.x && p.x <= box.x + box.width)).toBe(true);
    const short = setup();
    short.finish(300, box, run(golden(0, 2)), 300);
    expect(short.flecks.filter((p) => p.star)).toHaveLength(1);
  });

  it("doesn't reward a partial, recovered or off-pitch run", () => {
    const { finish, flecks } = setup();
    finish(1000, box, { ...run(), length: 10 }, 3000);
    finish(3000, box, { ...run(), beat: 23, length: 13 }, 3000);
    finish(3000, box, { ...run(), midiNote: 65 }, 3000);
    expect(flecks).toHaveLength(0);
  });
});
