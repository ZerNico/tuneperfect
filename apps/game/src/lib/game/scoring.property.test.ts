import * as fc from "fast-check";
import { expect, it } from "vitest";

import type { Voice } from "~/lib/ultrastar/voice";
import { getRoundTotalScore, MAX_POSSIBLE_SCORE } from "~/lib/utils/score";
import { note, voice } from "~/test/songs";

import type { Difficulty } from "./pitch";
import { ScoringSession } from "./scoring";

const syllable = fc.record({
  type: fc.constantFrom("Normal", "Golden", "Rap", "RapGolden", "Freestyle"),
  length: fc.integer({ min: 1, max: 12 }),
  rest: fc.nat(8),
  midi: fc.integer({ min: 48, max: 76 }),
});
const charts = fc
  .array(fc.array(syllable, { minLength: 1, maxLength: 8 }), { minLength: 1, maxLength: 6 })
  .map((lines) => {
    let beat = 0;
    return voice(
      ...lines.map((line) =>
        line.map(({ type, length, rest, midi }) => {
          const next = note(beat + rest, length, midi, type);
          beat += rest + length;
          return next;
        }),
      ),
    );
  });
const difficulties = fc.constantFrom("easy", "medium", "hard");

function sing(chart: Voice, difficulty: Difficulty, pitch: (target: number, beat: number) => number | null) {
  const score = { normal: 0, golden: 0, bonus: 0 };
  const session = new ScoringSession(chart, difficulty, {
    score: (kind, points) => {
      score[kind] += points;
    },
    beat: () => {},
    note: () => {},
    phrase: () => {},
  });
  for (const phrase of chart.phrases) {
    for (const n of phrase.notes) {
      for (let beat = n.startBeat; beat < n.startBeat + n.length; beat++) {
        const midi = pitch(n.midiNote, beat);
        session.scoreBeat(beat, midi === null ? -1 : 440 * 2 ** ((midi - 69) / 12));
      }
    }
  }
  return { score, total: getRoundTotalScore(score, chart), stats: session.stats() };
}

it("perfect singing earns all available points across note types and octaves, silence earns none", () => {
  return fc.assert(
    fc.property(charts, difficulties, fc.integer({ min: -2, max: 2 }), (chart, difficulty, octave) => {
      const perfect = sing(chart, difficulty, (target) => target + octave * 12);
      const notes = chart.phrases.flatMap((phrase) => phrase.notes).filter((n) => n.type !== "Freestyle");
      const golden = notes.filter((n) => n.type === "Golden" || n.type === "RapGolden");
      expect(perfect.total).toBe(notes.length ? MAX_POSSIBLE_SCORE : 0);
      expect(perfect.stats.notesHit).toBe(notes.length);
      expect(perfect.stats.goldenNotesHit).toBe(golden.length);
      expect(perfect.score.golden).toBe(golden.reduce((sum, n) => sum + 20 * n.length, 0));
      expect(sing(chart, difficulty, () => null).total).toBe(0);
    }),
  );
});

it("keeps scores and stats bounded for arbitrary mistakes and dropouts", () => {
  const errors = fc.array(fc.option(fc.integer({ min: -12, max: 12 })), { minLength: 1, maxLength: 50 });
  return fc.assert(
    fc.property(charts, difficulties, errors, (chart, difficulty, shifts) => {
      const { total, stats } = sing(chart, difficulty, (target, beat) => {
        const shift = shifts[beat % shifts.length];
        return shift == null ? null : target + shift;
      });
      expect(Number.isInteger(total)).toBe(true);
      expect(total).toBeGreaterThanOrEqual(0);
      expect(total).toBeLessThanOrEqual(MAX_POSSIBLE_SCORE);
      expect(stats.maxCombo).toBeLessThanOrEqual(stats.notesHit);
      expect(stats.notesHit).toBeLessThanOrEqual(stats.notesTotal);
      expect(stats.goldenNotesHit).toBeLessThanOrEqual(stats.goldenNotesTotal);
      expect(stats.perfectPhrases).toBeLessThanOrEqual(stats.phrasesTotal);
    }),
  );
});
