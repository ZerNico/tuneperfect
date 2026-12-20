/** Score each phrase in isolation, even when its last syllable has no beats. Only note combos
 * span phrases. The inputs distinguish singing from silence, not pitch tolerance or the joker. */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import * as fc from "fast-check";

import { ScoringSession } from "~/lib/game/scoring";
import type { NoteType } from "~/lib/native/types.gen";
import { note, voice } from "~/test/songs";

type Syllable = { type: NoteType; sung: boolean[] };
type Chart = Syllable[][];

// Zero length is representable in parsed charts. Twenty beats distinguish 16/20 from 17/20
// and 18/20 from 19/20. Empty phrases and overlapping notes aren't part of this grammar.
const syllable: fc.Arbitrary<Syllable> = fc.record({
  type: fc.constantFrom("Normal", "Golden", "Freestyle", "Rap", "RapGolden"),
  sung: fc.array(fc.boolean(), { maxLength: 20 }),
});
const charts = fc.array(fc.array(syllable, { minLength: 1, maxLength: 6 }), { minLength: 1, maxLength: 4 });
const line = (hits: number, length = 20): Syllable => ({
  type: "Normal",
  sung: Array.from({ length }, (_, i) => i < hits),
});
const emptyTail = [[line(1, 1), line(0, 0)], [line(0, 1)]];
const thresholds = [[line(17)], [line(18)], [line(19)]];

// Count the marked beats on paper, without looking up chart positions. Use integer cutoffs,
// not the production rating or score helpers. Golden beats weigh double only for base points.
function model(chart: Chart) {
  let combo = 0;
  const goldenHits: boolean[] = [];
  const phrases = chart.map((phrase) => {
    const notes = phrase.filter(({ type, sung }) => type !== "Freestyle" && sung.length > 0);
    const beats = notes.flatMap(({ sung }) => sung);
    const correct = beats.filter(Boolean).length;
    const total = beats.length;
    const bonus = 10 * correct > 9 * total;
    const rating = ["boo", "meh", "good", "great", "perfect"][
      [30, 60, 85, 100].filter((cutoff) => correct * 100 >= cutoff * total).length
    ];
    const score = { normal: 0, golden: 0, bonus: bonus ? correct : 0 };
    const combos = notes.map(({ type, sung }) => {
      const hits = sung.filter(Boolean).length;
      combo = hits * 2 > sung.length ? combo + 1 : 0;
      if (type === "Golden" || type === "RapGolden") {
        score.golden += hits * 20;
        goldenHits.push(combo > 0);
      } else score.normal += hits * 10;
      return combo;
    });
    return { score, combos, ratings: total ? [{ rating, bonus }] : [] };
  });
  const combos = phrases.flatMap((phrase) => phrase.combos);
  const ratings = phrases.flatMap((phrase) => phrase.ratings);
  const stats = {
    notesTotal: combos.length,
    notesHit: combos.filter(Boolean).length,
    goldenNotesTotal: goldenHits.length,
    goldenNotesHit: goldenHits.filter(Boolean).length,
    maxCombo: Math.max(0, ...combos),
    phrasesTotal: ratings.length,
    perfectPhrases: ratings.filter(({ rating }) => rating === "perfect").length,
  };
  return { phrases, stats };
}

// Convert marks to chart beats and Hz only in the driver. Observe all events per phrase,
// so a bonus shifted into the next phrase can't pass by preserving the final song total.
function run(chart: Chart) {
  let beat = 0;
  const phrases = chart.map((phrase) =>
    phrase.map(({ type, sung }) => {
      const entry = note(beat, sung.length, 69, type);
      beat += sung.length;
      return entry;
    }),
  );
  const results: ReturnType<typeof model>["phrases"] = [];
  const scoring = new ScoringSession(voice(...phrases), "hard", {
    score: (kind, points) => (results.at(-1)!.score[kind] += points),
    beat: () => {},
    note: ({ combo }) => results.at(-1)!.combos.push(combo),
    phrase: (rating, bonus) => results.at(-1)!.ratings.push({ rating, bonus }),
  });
  beat = 0;
  for (const phrase of chart) {
    results.push({ score: { normal: 0, golden: 0, bonus: 0 }, combos: [], ratings: [] });
    for (const { type, sung } of phrase) {
      const hz = type === "Rap" || type === "RapGolden" ? 330 : 440;
      for (const hit of sung) scoring.scoreBeat(beat++, hit ? hz : -1);
    }
  }
  return { phrases: results, stats: scoring.stats() };
}

oracleProperty<Chart, ReturnType<typeof model>>({
  id: "phrase-scoring",
  owns: ["apps/game/src/lib/game/scoring.ts"],
  law: {
    statement:
      "Score and rate each phrase's playable beats once. A strict majority hits a note, strictly above 90% earns the phrase bonus.",
    authority:
      "The note, combo and phrase rules in scoring.test.ts, combo.test.ts and score.test.ts. A zero-duration note contributes no beats.",
    limits:
      "One ordered voice, correct pitches or silence, off-target rap, no overlaps, seeks or negative lengths. Checks raw scores, combos and ratings, not microphone input.",
  },
  histories: {
    arbitrary: charts,
    runs: 100,
    fixedSeeds: [142],
    states: ["empty tail", "bonus boundary", "combo break"],
    constructed: [
      { name: "empty tail", enters: ["empty tail"], build: (base) => [...emptyTail, ...base.slice(0, 2)] },
      { name: "bonus boundary", enters: ["bonus boundary"], build: (base) => [...thresholds, base[0]!] },
      {
        name: "combo break",
        enters: ["combo break"],
        build: (base) => [[line(2, 3), line(1, 2)], ...base.slice(0, 3)],
      },
    ],
    fixed: [
      { name: "empty tail", history: emptyTail },
      { name: "thresholds", history: thresholds },
    ],
  },
  reached(chart, trace) {
    const states = new Set<string>();
    const results = trace[0]?.value as ReturnType<typeof model>;
    for (const [i, phrase] of chart.entries()) {
      const beats = phrase.filter(({ type }) => type !== "Freestyle").flatMap(({ sung }) => sung);
      if (beats.length && !phrase.at(-1)!.sung.length) states.add("empty tail");
      if (beats.length && beats.filter(Boolean).length * 10 === beats.length * 9) states.add("bonus boundary");
      if (results.phrases[i]?.combos.some((combo, j, all) => combo === 0 && (all[j - 1] ?? 0) > 0))
        states.add("combo break");
    }
    return states;
  },
  model,
  driver(chart, observe) {
    observe("phrases", run(chart));
  },
  check: (_, trace, expected) => differs("phrases", "scoring", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "bonus at exactly 90%",
      history: { fixed: "thresholds" },
      law: "scoring",
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => {
          const rows = structuredClone(value as ReturnType<typeof model>);
          rows.phrases[1]!.score.bonus = 18;
          return { checkpoint, value: rows };
        }),
    },
  ],
});
