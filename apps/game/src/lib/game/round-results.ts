import { useQuery, useQueryClient } from "@tanstack/solid-query";
import { createMemo, createSignal } from "solid-js";

import type { Difficulty } from "~/lib/game/pitch";
import { orpcAs } from "~/lib/orpc-as";
import { highscoreQueryKeyRoot, highscoreQueryOptions } from "~/lib/queries";
import type { User } from "~/lib/types";
import { getMaxScore, getRelativeScore, getTier, MAX_POSSIBLE_SCORE, type TierId } from "~/lib/utils/score";
import { isGuestUser, isLocalUser } from "~/lib/utils/user";
import { lobbyStore } from "~/stores/lobby";
import { localStore } from "~/stores/local";
import { createEmptyStats, type PlayerStats, roundStore, type Score } from "~/stores/round";
import { settingsStore } from "~/stores/settings";

/** How long the score screen waits for the online scores from before the round (for the record badges). */
const PREVIOUS_SCORES_TIMEOUT_MS = 5000;
/** An upload that takes longer than this is given up. */
const UPLOAD_TIMEOUT_MS = 10_000;

export interface PlayerResult {
  player: User;
  micColor: string;
  total: number;
  tier: TierId;
  stats: PlayerStats;
}

/**
 * Everything the results screen needs about the finished round: each player's
 * total (summed over a medley), tier and stats, plus highscores. Also saves the
 * new scores (locally right away, online on the side) and remembers each player's
 * previous best to detect new records.
 */
export function useRoundResults() {
  const results = () => roundStore.results();
  const difficulty = () => settingsStore.general().difficulty;
  const songHash = () => results()[0]?.song.song.hash;

  /** Only single, full-length songs count for highscores. */
  const tracksHighscore = () => {
    const res = results();
    return res.length === 1 && res[0]?.song.mode === "single" && res[0]?.song.length === "full";
  };

  /** Best possible total: 100k per song in the round. */
  const maxScore = () => results().length * MAX_POSSIBLE_SCORE;

  const players = createMemo<PlayerResult[]>(() => {
    const all = results();
    const first = all[0];
    if (!first) return [];

    // The players of the first song are the players of the whole round.
    return first.song.players.flatMap((selection, index) => {
      if (!selection) return [];

      const score: Score = { normal: 0, golden: 0, bonus: 0 };
      const stats = createEmptyStats();

      for (const result of all) {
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

        const voiceIndex = result.song.players[index]?.voice;
        const voice = voiceIndex === undefined ? undefined : result.song.song.voices[voiceIndex];
        if (!voice) continue;

        const relative = getRelativeScore(
          result.scores[index] ?? { normal: 0, golden: 0, bonus: 0 },
          getMaxScore(voice),
        );
        score.normal += relative.normal;
        score.golden += relative.golden;
        score.bonus += relative.bonus;
      }

      const total = Math.floor(score.normal + score.golden + score.bonus);
      return [
        {
          player: selection.player,
          micColor: selection.microphone.color,
          total,
          tier: getTier(total, maxScore()).id,
          stats,
        },
      ];
    });
  });

  const topScore = createMemo(() => Math.max(0, ...players().map((result) => result.total)));

  const onlineEnabled = () => tracksHighscore() && !!songHash();
  const queryClient = useQueryClient();
  const onlineHighscores = useQuery(() => {
    const options = highscoreQueryOptions(songHash() ?? "", difficulty());
    return { ...options, enabled: onlineEnabled() };
  });
  // Reading a disabled (medley) or loading query's data would wait for it; the list shows the
  // local scores until the online ones are in (and keeps the last ones when a refetch fails).
  const onlineScores = () =>
    onlineEnabled() && !onlineHighscores.isPending && !onlineHighscores.isLoadingError ? onlineHighscores.data : null;

  /** Online and local highscores plus this round's scores (the list de-duplicates per player). */
  const highscores = () => {
    const hash = songHash();
    if (!tracksHighscore() || !hash) return [];

    return [
      ...(onlineScores() ?? []),
      ...localStore.getScoresForSong(hash, difficulty()),
      ...players()
        .filter((result) => !isGuestUser(result.player) && result.total > 0)
        .map((result) => ({ user: result.player, score: result.total })),
    ];
  };

  // Each player's best before this round, captured before the new scores are saved.
  const [previousBest, setPreviousBest] = createSignal<ReadonlyMap<string, number>>(new Map());
  const rememberBest = (scores: readonly { user: User; score: number }[]) => {
    setPreviousBest((previous) => {
      const next = new Map(previous);
      for (const { user, score } of scores) {
        const id = String(user.id);
        next.set(id, Math.max(next.get(id) ?? 0, score));
      }
      return next;
    });
  };

  const isNewRecord = (result: PlayerResult) => {
    if (!tracksHighscore() || isGuestUser(result.player)) return false;
    const best = previousBest().get(String(result.player.id));
    return best !== undefined && result.total > best;
  };

  let committed = false;
  /**
   * Call once when the screen opens: marks the songs as played and saves the local scores right
   * away, whatever the network does. Online scores are uploaded on the side, best effort: the
   * screen never waits for them.
   */
  const commit = () => {
    if (committed) return;
    committed = true;

    for (const result of results()) {
      localStore.markSongPlayed(result.song.song.hash);
    }

    const hash = songHash();
    if (!tracksHighscore() || !hash) return;

    const level = difficulty();
    const scored = players().filter((result) => !isGuestUser(result.player) && result.total > 0);
    rememberBest(localStore.getScoresForSong(hash, level));
    for (const result of scored) {
      if (isLocalUser(result.player)) localStore.addScore(result.player.id, hash, level, result.total);
    }

    // API users can only be saved with a lobby connection: the one they sang in, even if it's replaced meanwhile.
    const token = lobbyStore.lobbyNow()?.token;
    const online = token ? scored.filter((result) => !isLocalUser(result.player)) : [];
    if (!token || online.length === 0) return;

    void uploadOnline(
      token,
      hash,
      level,
      online.map((result) => ({ userId: result.player.id.toString(), score: result.total })),
    );
  };

  const uploadOnline = async (
    token: string,
    hash: string,
    level: Difficulty,
    scores: readonly { userId: string; score: number }[],
  ) => {
    // The online scores from before this round decide the new-record badges, so they're read
    // before uploading. A slow or missing connection only costs the badge, never the upload.
    const options = highscoreQueryOptions(hash, level);
    const previous = await Promise.race([
      queryClient.fetchQuery({ ...options, retry: false }).catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), PREVIOUS_SCORES_TIMEOUT_MS)),
    ]);
    if (previous) rememberBest(previous);

    // One failed upload (someone left the lobby, the API is down) mustn't skip the others.
    const api = orpcAs(token);
    const outcomes = await Promise.allSettled(
      scores.map(({ userId, score }) =>
        api.highscore.setHighscore(
          { hash, userId, score, difficulty: level },
          { signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) },
        ),
      ),
    );
    for (const outcome of outcomes) {
      if (outcome.status === "rejected") console.error("Failed to save an online highscore:", outcome.reason);
    }
    // Song select and the next score screen show the new scores.
    void queryClient.invalidateQueries({ queryKey: highscoreQueryKeyRoot });
  };

  return {
    players,
    maxScore,
    topScore,
    tracksHighscore,
    highscores,
    isNewRecord,
    commit,
  };
}
