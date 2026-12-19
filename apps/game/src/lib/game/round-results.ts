import { useQuery, useQueryClient } from "@tanstack/solid-query";
import { createMemo, createSignal } from "solid-js";

import type { Highscore } from "~/components/highscore-list";
import { reference } from "~/lib/library/catalog";
import { orpcAs } from "~/lib/orpc-as";
import { highscoreQueryKeyRoot, highscoreQueryOptions } from "~/lib/queries";
import { isGuestUser } from "~/lib/utils/user";
import { collectionsStore } from "~/stores/collections";
import { lobbyStore } from "~/stores/lobby";
import { localStore } from "~/stores/local";
import { roundStore } from "~/stores/round";
import { settingsStore } from "~/stores/settings";

import {
  calculatePlayerResults,
  maxScoreOf,
  type PlayerResult,
  tracksHighscore as countsForHighscores,
} from "./round-totals";
import { createResultSaver } from "./save-results";
import { scoreRace } from "./score-race";

export type { PlayerResult } from "./round-totals";

/**
 * Everything the results screen needs about the finished round: each player's total (summed over a medley), tier
 * and stats (`round-totals`), plus highscores. `commit` saves the round (`save-results`): locally right away, online
 * on the side, remembering each player's previous best to detect new records.
 */
export function useRoundResults() {
  const results = () => roundStore.results();
  const difficulty = () => settingsStore.general().difficulty;
  const songHash = () => results()[0]?.song.song.hash;

  const tracksHighscore = () => countsForHighscores(results());
  const maxScore = () => maxScoreOf(results());
  const players = createMemo(() => calculatePlayerResults(results()));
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
  const rememberBest = (scores: readonly Highscore[]) => {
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

  const save = createResultSaver({
    markSongPlayed: (hash) => localStore.markSongPlayed(hash),
    localScores: (hash, level) => localStore.getScoresForSong(hash, level),
    addLocalScore: (playerId, hash, level, score) => localStore.addScore(playerId, hash, level, score),
    previousOnlineScores: (hash, level) =>
      queryClient.fetchQuery({ ...highscoreQueryOptions(hash, level), retry: false }),
    upload: (token, score, signal) => orpcAs(token).highscore.setHighscore(score, { signal }),
    // Song select and the next score screen show the new scores.
    uploaded: () => void queryClient.invalidateQueries({ queryKey: highscoreQueryKeyRoot }),
    rememberBest,
  });

  /** Call once when the screen opens: the screen never waits for the network. */
  const commit = () => {
    if (!roundStore.claimResults()) return;
    const hash = songHash();
    collectionsStore.record(
      results()
        .filter((result) => result.scores.length)
        .map((result) => reference(result.song.song)),
    );
    void save({
      songHashes: results().map((result) => result.song.song.hash),
      highscore: tracksHighscore() && hash ? { hash, difficulty: difficulty() } : null,
      players: players(),
      // The lobby the round was sung in, even if it's replaced meanwhile.
      lobbyToken: lobbyStore.lobbyNow()?.token,
    });
  };

  return {
    players,
    singleSong: () =>
      results().length === 1 && results()[0]?.song.mode === "single" ? results()[0]!.song.song : undefined,
    race: createMemo(() =>
      scoreRace(
        results(),
        players().map((player) => player.total),
      ),
    ),
    maxScore,
    topScore,
    tracksHighscore,
    highscores,
    isNewRecord,
    commit,
  };
}
