import { describe, expect, it } from "vitest";

import type { Song } from "~/lib/ultrastar/song";
import { getMaxScore, MAX_POSSIBLE_SCORE } from "~/lib/utils/score";
import {
  createEmptyStats,
  type PlayerSelection,
  type PlayerStats,
  type RoundSongResult,
  type Score,
} from "~/stores/round";
import { apiUser, guest, localUser, selection } from "~/test/players";
import { duetSong, practiceSong } from "~/test/songs";

import { calculatePlayerResults, maxScoreOf, tracksHighscore } from "./round-totals";

const NONE: Score = { normal: 0, golden: 0, bonus: 0 };
const perfectOn = (song: Song, voice = 0): Score => getMaxScore(song.voices[voice]!);
const half = (score: Score): Score => ({ normal: score.normal / 2, golden: score.golden / 2, bonus: score.bonus / 2 });
const stats = (overrides: Partial<PlayerStats>): PlayerStats => ({ ...createEmptyStats(), ...overrides });

function songResult(
  song: Song,
  players: (PlayerSelection | undefined)[],
  scores: Score[],
  options: { stats?: PlayerStats[]; mode?: "single" | "medley"; length?: "full" | "medium" | "short" } = {},
): RoundSongResult {
  return {
    song: {
      song,
      players: players as PlayerSelection[],
      mode: options.mode ?? "single",
      length: options.length ?? "full",
    },
    scores,
    stats: options.stats ?? players.map(() => createEmptyStats()),
  };
}

describe("calculatePlayerResults", () => {
  it("gives a perfect song 100k and the best tier", () => {
    const [result] = calculatePlayerResults([
      songResult(practiceSong, [selection(localUser("a"))], [perfectOn(practiceSong)]),
    ]);
    expect(result?.total).toBe(MAX_POSSIBLE_SCORE);
    expect(result?.tier).toBe("splus");
  });

  it("counts golden notes and the phrase bonus into the total", () => {
    const max = perfectOn(practiceSong);
    const without = (part: keyof Score) =>
      calculatePlayerResults([songResult(practiceSong, [selection(localUser("a"))], [{ ...max, [part]: 0 }])])[0]!
        .total;
    const all = max.normal + max.golden + max.bonus;
    expect(without("golden")).toBe(Math.floor(MAX_POSSIBLE_SCORE * (1 - max.golden / all)));
    expect(without("bonus")).toBe(Math.floor(MAX_POSSIBLE_SCORE * (1 - max.bonus / all)));
  });

  it("scores each player against their own voice of a duet", () => {
    const players = [selection(localUser("a"), 0), selection(localUser("b"), 1)];
    const results = calculatePlayerResults([
      songResult(duetSong, players, [perfectOn(duetSong, 0), perfectOn(duetSong, 1)]),
    ]);
    expect(results.map((r) => r.total)).toEqual([MAX_POSSIBLE_SCORE, MAX_POSSIBLE_SCORE]);
  });

  it("adds up a medley out of 100k per song, sums the stats and keeps the best combo", () => {
    const player = selection(localUser("a"), 0, "pink");
    const results = [
      songResult(practiceSong, [player], [perfectOn(practiceSong)], {
        mode: "medley",
        stats: [
          stats({
            maxCombo: 7,
            notesHit: 7,
            notesTotal: 7,
            perfectPhrases: 3,
            phrasesTotal: 3,
            goldenNotesHit: 1,
            goldenNotesTotal: 1,
          }),
        ],
      }),
      songResult(duetSong, [player], [half(perfectOn(duetSong))], {
        mode: "medley",
        stats: [stats({ maxCombo: 2, notesHit: 2, notesTotal: 3, phrasesTotal: 2, goldenNotesTotal: 1 })],
      }),
    ];

    expect(maxScoreOf(results)).toBe(2 * MAX_POSSIBLE_SCORE);
    const [result] = calculatePlayerResults(results);
    expect(result?.total).toBe(MAX_POSSIBLE_SCORE * 1.5);
    // 75 % of the medley's best.
    expect(result?.tier).toBe("a");
    expect(result?.micColor).toBe("pink");
    expect(result?.stats).toEqual({
      maxCombo: 7,
      notesHit: 9,
      notesTotal: 10,
      goldenNotesHit: 1,
      goldenNotesTotal: 2,
      perfectPhrases: 3,
      phrasesTotal: 5,
    });
  });

  it("leaves empty slots out and keeps each player's own scores", () => {
    const results = calculatePlayerResults([
      songResult(
        practiceSong,
        [undefined, selection(apiUser("x")), undefined, selection(guest)],
        [NONE, perfectOn(practiceSong), NONE, NONE],
      ),
    ]);
    expect(results.map((r) => [r.player.id, r.total])).toEqual([
      ["x", MAX_POSSIBLE_SCORE],
      ["guest", 0],
    ]);
  });

  it("is empty without a round", () => {
    expect(calculatePlayerResults([])).toEqual([]);
    expect(maxScoreOf([])).toBe(0);
  });
});

describe("tracksHighscore", () => {
  const player = [selection(localUser("a"))];
  it("counts only one full song sung on its own", () => {
    expect(tracksHighscore([songResult(practiceSong, player, [NONE])])).toBe(true);
    expect(tracksHighscore([songResult(practiceSong, player, [NONE], { length: "medium" })])).toBe(false);
    expect(tracksHighscore([songResult(practiceSong, player, [NONE], { mode: "medley" })])).toBe(false);
    expect(tracksHighscore([songResult(practiceSong, player, [NONE]), songResult(duetSong, player, [NONE])])).toBe(
      false,
    );
    expect(tracksHighscore([])).toBe(false);
  });
});
