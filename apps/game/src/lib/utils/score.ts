import type { Score } from "~/stores/round";

import { isGolden, type Note } from "../ultrastar/note";
import type { Voice } from "../ultrastar/voice";

export const MAX_POSSIBLE_SCORE = 100000;

export type PhraseRating = "perfect" | "great" | "good" | "meh" | "boo";

export function getPhraseRating(correct: number, total: number): PhraseRating | null {
  if (total <= 0) {
    return null;
  }

  const ratio = correct / total;

  if (ratio >= 1) {
    return "perfect";
  }
  if (ratio >= 0.85) {
    return "great";
  }
  if (ratio >= 0.6) {
    return "good";
  }
  if (ratio >= 0.3) {
    return "meh";
  }
  return "boo";
}

export function getRelativeScore(score: Score, maxScore: Score) {
  const maxScoreTotal = maxScore.normal + maxScore.golden + maxScore.bonus;
  const absoluteScore = score ?? { normal: 0, golden: 0, bonus: 0 };

  const calculate = (s: number) => (maxScoreTotal > 0 ? (s / maxScoreTotal) * MAX_POSSIBLE_SCORE : 0);

  const relativeScore = {
    normal: calculate(absoluteScore.normal),
    golden: calculate(absoluteScore.golden),
    bonus: calculate(absoluteScore.bonus),
  };

  return relativeScore;
}

/**
 * A song's score out of `MAX_POSSIBLE_SCORE`, unrounded. Computed from the raw total in one division: normalizing
 * normal, golden and bonus points separately and adding them up gives float errors that depend on how the points
 * were earned (30 normal points and 10 normal + 20 golden could floor to 25,000 and 24,999).
 */
export function getSongScore(score: Score, maxScore: Score): number {
  const max = maxScore.normal + maxScore.golden + maxScore.bonus;
  const raw = score.normal + score.golden + score.bonus;
  return max > 0 ? (raw * MAX_POSSIBLE_SCORE) / max : 0;
}

/** Floored, comparable total for one player's raw score against a voice. */
export function getRoundTotalScore(score: Score, voice: Voice): number {
  return Math.floor(getSongScore(score, getMaxScore(voice)));
}

/** Floored totals for every player's score in a single-voice round. */
export function getRoundTotalScores(scores: Score[], voice: Voice): number[] {
  const maxScore = getMaxScore(voice);
  return scores.map((score) => Math.floor(getSongScore(score, maxScore)));
}

export function getNoteScore(note: Note) {
  switch (note.type) {
    case "Normal":
    case "Rap":
      return 10;
    case "Golden":
    case "RapGolden":
      return 20;
    default:
      return 0;
  }
}

export function getMaxScore(voice: Voice) {
  const score = {
    normal: 0,
    golden: 0,
    bonus: 0,
  };

  for (const phrase of voice.phrases) {
    for (const note of phrase.notes) {
      if (note.type === "Freestyle") continue;

      const noteScore = getNoteScore(note) * note.length;
      score[isGolden(note) ? "golden" : "normal"] += noteScore;
      score.bonus += note.length;
    }
  }

  return score;
}

export type TierId = "e" | "d" | "c" | "b" | "a" | "aplus" | "s" | "splus";

/**
 * Result tiers from best to worst, with the minimum score out of MAX_POSSIBLE_SCORE. The steps get smaller towards the
 * top, where every point is harder to get.
 */
export const TIERS: readonly { id: TierId; min: number }[] = [
  { id: "splus", min: 95_000 },
  { id: "s", min: 87_000 },
  { id: "aplus", min: 77_000 },
  { id: "a", min: 65_000 },
  { id: "b", min: 50_000 },
  { id: "c", min: 35_000 },
  { id: "d", min: 20_000 },
  { id: "e", min: 0 },
];

/**
 * Tier for a total score. `maxScore` is the best possible total, e.g.
 * `MAX_POSSIBLE_SCORE * songCount` for a medley.
 */
export function getTier(total: number, maxScore: number = MAX_POSSIBLE_SCORE) {
  const normalized = maxScore > 0 ? (total / maxScore) * MAX_POSSIBLE_SCORE : 0;
  return TIERS.find((tier) => normalized >= tier.min) ?? TIERS[TIERS.length - 1]!;
}
