import { describe, expect, it } from "vitest";

import { note } from "~/test/songs";

import { noteRow, sungNoteRow } from "./note-rows";
import { type Difficulty, getGapTolerance, PitchProcessor } from "./pitch";

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
/** Semitones between two pitches, ignoring octaves (0 to 6). */
const octaveDistance = (a: number, b: number) => {
  const d = Math.abs(a - b) % 12;
  return Math.min(d, 12 - d);
};

/** Every pitch from almost an octave below to almost an octave above `target`, in 0.05 semitone steps. */
function* sweep(target: number) {
  for (let step = -239; step <= 239; step++) yield target + step * 0.05;
}

describe("PitchProcessor", () => {
  it.each<Difficulty>(["easy", "medium", "hard"])("judges %s by the tolerance, octaves aside", (difficulty) => {
    const tolerance = getGapTolerance(difficulty);
    const target = note(0, 4, 62);
    for (const sung of sweep(62)) {
      // A fresh processor each time: no joker from an earlier beat.
      const { midiNote } = new PitchProcessor(difficulty).process(hz(sung), target);
      expect(midiNote === 62, `${sung}`).toBe(octaveDistance(sung, 62) <= tolerance + 1e-9);
    }
  });

  it.each<Difficulty>(["easy", "medium", "hard"])(
    "never draws a wrong pitch on %s as close as a right one could be",
    (difficulty) => {
      const tolerance = getGapTolerance(difficulty);
      const target = note(0, 4, 62);
      for (const sung of sweep(62)) {
        const { midiNote } = new PitchProcessor(difficulty).process(hz(sung), target);
        if (midiNote === 62) continue;
        expect(octaveDistance(midiNote, 62), `${sung} drawn at ${midiNote}`).toBeGreaterThan(tolerance);
      }
    },
  );

  it("keeps wrong notes on easy clear of their note anywhere on the lane", () => {
    // Notes and sung bars are two rows tall: two rows apart they touch.
    for (const targetMidi of [55, 60, 62, 67, 71]) {
      const target = note(0, 4, targetMidi);
      for (const sung of sweep(targetMidi)) {
        const { midiNote } = new PitchProcessor("easy").process(hz(sung), target);
        if (midiNote === targetMidi) continue;
        for (const centre of [52, 58, 62, 66, 72]) {
          for (const rows of [12, 16]) {
            const gap = Math.abs(sungNoteRow(midiNote, targetMidi, centre, rows) - noteRow(targetMidi, centre, rows));
            expect(gap, `${sung} against ${targetMidi}, centre ${centre}, ${rows} rows`).toBeGreaterThan(2);
          }
        }
      }
    }
  });
});
