import type { User } from "~/lib/types";
import { getMaxScore, getSongScore, getTier, MAX_POSSIBLE_SCORE, type TierId } from "~/lib/utils/score";
import { createEmptyStats, type PlayerStats, type RoundSongResult } from "~/stores/round";

export interface PlayerResult {
  player: User;
  micColor: string;
  total: number;
  tier: TierId;
  stats: PlayerStats;
}

/** Each song is worth the same, even across different voices. Round only after summing the medley. */
export function songPoints(result: RoundSongResult, slot: number): number {
  const voiceIndex = result.song.players[slot]?.voice;
  const voice = voiceIndex === undefined ? undefined : result.song.song.voices[voiceIndex];
  const score = result.scores[slot];
  return voice && score ? getSongScore(score, getMaxScore(voice)) : 0;
}

/** Only single, full-length songs count for highscores. */
export function tracksHighscore(results: readonly RoundSongResult[]): boolean {
  const first = results[0];
  return results.length === 1 && first?.song.mode === "single" && first.song.length === "full";
}

/** Best possible total: 100k per song in the round. */
export function maxScoreOf(results: readonly RoundSongResult[]): number {
  return results.length * MAX_POSSIBLE_SCORE;
}

/**
 * Each player's result over the whole round (every song of a medley): the total out of 100k per song, its tier and
 * the stats summed up (the best combo of any song). The players of the first song are the round's players; empty
 * slots are left out.
 */
export function calculatePlayerResults(results: readonly RoundSongResult[]): PlayerResult[] {
  const first = results[0];
  if (!first) return [];
  const maxScore = maxScoreOf(results);

  // Slots can be empty at runtime, whatever the type says.
  return (first.song.players as readonly (RoundSongResult["song"]["players"][number] | undefined)[]).flatMap(
    (selection, index) => {
      if (!selection) return [];

      // Each song's share is exact for an integer result, so equal raw totals always give equal totals.
      let score = 0;
      const stats = createEmptyStats();

      for (const result of results) {
        const songStats = result.stats[index];
        if (songStats) {
          stats.maxCombo = Math.max(stats.maxCombo, songStats.maxCombo);
          stats.notesHit += songStats.notesHit;
          stats.notesTotal += songStats.notesTotal;
          stats.goldenNotesHit += songStats.goldenNotesHit;
          stats.goldenNotesTotal += songStats.goldenNotesTotal;
          stats.perfectPhrases += songStats.perfectPhrases;
          stats.phrasesTotal += songStats.phrasesTotal;
        }

        score += songPoints(result, index);
      }

      const total = Math.floor(score);
      return [
        {
          player: selection.player,
          micColor: selection.microphone.color,
          total,
          tier: getTier(total, maxScore).id,
          stats,
        },
      ];
    },
  );
}
