import type { Highscore } from "~/components/highscore-list";
import type { Difficulty } from "~/lib/game/pitch";
import { count, report } from "~/lib/report";
import { isGuestUser, isLocalUser } from "~/lib/utils/user";

import type { PlayerResult } from "./round-totals";

/** How long the upload waits for the online scores from before the round (for the record badges). */
export const PREVIOUS_SCORES_TIMEOUT_MS = 5000;
/** An upload that takes longer than this is given up. */
export const UPLOAD_TIMEOUT_MS = 10_000;

export interface OnlineScore {
  hash: string;
  userId: string;
  score: number;
  difficulty: Difficulty;
}

/** Where results are saved and read from. The real ones are the local store, Query and the API. */
export interface ResultStorage {
  markSongPlayed: (hash: string) => void;
  localScores: (hash: string, difficulty: Difficulty) => readonly Highscore[];
  addLocalScore: (playerId: string, hash: string, difficulty: Difficulty, score: number) => void;
  /** The song's online scores before this round; may never answer. */
  previousOnlineScores: (hash: string, difficulty: Difficulty) => Promise<readonly Highscore[] | null>;
  /** Uploads one score with the lobby's own token (not whatever lobby is current by then). */
  upload: (token: string, score: OnlineScore, signal: AbortSignal) => Promise<unknown>;
  /** Uploads are done: cached online scores are stale now. */
  uploaded: () => void;
  /** Each player's best from before this round, for the new-record badges (called again as more arrive). */
  rememberBest: (scores: readonly Highscore[]) => void;
}

export interface FinishedRound {
  /** Every song of the round, to mark as played. */
  songHashes: readonly string[];
  /** The song and level the scores count for, or `null` when they don't (medleys, shortened songs). */
  highscore: { hash: string; difficulty: Difficulty } | null;
  players: readonly PlayerResult[];
  /** The token of the lobby the round was sung in, if there was one. */
  lobbyToken: string | undefined;
}

/**
 * Saves a finished round once, whatever the network does: songs are marked as played and local scores saved right
 * away. Online scores go up on the side and are never waited for by the caller; the returned promise (only for
 * tests and logging) settles when that's over, and never rejects. Committing again does nothing.
 */
export function createResultSaver(storage: ResultStorage) {
  let committed = false;

  return (round: FinishedRound): Promise<void> => {
    if (committed) return Promise.resolve();
    committed = true;

    for (const hash of round.songHashes) storage.markSongPlayed(hash);
    if (!round.highscore) return Promise.resolve();

    const { hash, difficulty } = round.highscore;
    const scored = round.players.filter((result) => !isGuestUser(result.player) && result.total > 0);
    // Captured before this round's scores are saved.
    storage.rememberBest(storage.localScores(hash, difficulty));
    for (const result of scored) {
      if (isLocalUser(result.player)) storage.addLocalScore(result.player.id, hash, difficulty, result.total);
    }

    // API users can only be saved with a lobby connection.
    const online = round.lobbyToken ? scored.filter((result) => !isLocalUser(result.player)) : [];
    if (!round.lobbyToken || online.length === 0) return Promise.resolve();

    return uploadOnline(
      storage,
      round.lobbyToken,
      online.map((result) => ({ hash, difficulty, userId: String(result.player.id), score: result.total })),
    );
  };
}

async function uploadOnline(storage: ResultStorage, token: string, scores: readonly OnlineScore[]) {
  const { hash, difficulty } = scores[0]!;
  // The online scores from before this round decide the new-record badges, so they're read before uploading. A
  // slow or missing connection only costs the badge, never the upload.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const previous = await Promise.race([
    storage.previousOnlineScores(hash, difficulty).catch(() => null),
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), PREVIOUS_SCORES_TIMEOUT_MS);
    }),
  ]);
  clearTimeout(timer);
  if (previous) storage.rememberBest(previous);

  // One failed upload (someone left the lobby, the API is down) mustn't skip the others. A plain timer, not
  // `AbortSignal.timeout`, so it's one clock with everything else.
  const timeout = new AbortController();
  const timeoutTimer = setTimeout(
    () => timeout.abort(new DOMException("The upload took too long", "TimeoutError")),
    UPLOAD_TIMEOUT_MS,
  );
  const outcomes = await Promise.allSettled(scores.map((score) => storage.upload(token, score, timeout.signal)));
  clearTimeout(timeoutTimer);
  count("scores.upload", outcomes.some((outcome) => outcome.status === "rejected") ? "failed" : "worked");
  for (const outcome of outcomes) {
    if (outcome.status !== "rejected") continue;
    console.error("Failed to save an online highscore:", outcome.reason);
    report("scores.upload", outcome.reason);
  }
  storage.uploaded();
}
