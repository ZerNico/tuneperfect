import type { User } from "~/lib/types";
import type { Song } from "~/lib/ultrastar/song";

import type { DuelResult } from "../common";
import type { PartyPool } from "../song-pool";
import type { Matchup } from "./matchup";

export interface Settings {
  jokers: number;
}

export interface Round {
  result: "win" | "lose" | "draw";
  score: number;
}

export interface State {
  players: User[];
  rounds: Record<User["id"], Round[]>;
  matchups: Matchup[];
  playedSongs: Song[];
  pool: PartyPool;
  /** Survives returning from a failed round, resets only when this matchup is over. */
  spentJokers: [number, number];
  /** Hashes of songs that failed to play (in a round or as the preview); they're never picked again. */
  failedSongs: string[];
  playing: boolean;
}

export function emptyState(): State {
  return {
    players: [],
    rounds: {},
    matchups: [],
    playedSongs: [],
    failedSongs: [],
    playing: false,
    pool: { source: "local", songs: [] },
    spentJokers: [0, 0],
  };
}

export function spendJoker(state: State, player: 0 | 1): State {
  const spentJokers: [number, number] = [...state.spentJokers];
  spentJokers[player]++;
  return { ...state, spentJokers };
}

/** Remembers a song that couldn't be played, so it is never picked again. */
export function markSongFailed(state: State, song: Song): State {
  return state.failedSongs.includes(song.hash) ? state : { ...state, failedSongs: [...state.failedSongs, song.hash] };
}

/**
 * Applies a duel's result: both players get their round and the matchup is done. A song that couldn't be played
 * is marked failed and a round nobody sang leaves the matchup in place, both get another song (no joker spent).
 */
export function resolveDuel(state: State, result: DuelResult): State {
  if (result.kind === "failed") return result.song ? markSongFailed(state, result.song) : state;

  const { song, players, scores } = result;
  const played = { ...state, playedSongs: [...state.playedSongs, song] };

  if (scores.every((score) => score === 0)) {
    console.warn("All scores are zero, skipping round result processing.");
    return played;
  }

  const rounds = { ...state.rounds };
  for (const [index, player] of players.entries()) {
    const score = scores[index] ?? 0;
    const other = scores[1 - index] ?? 0;
    const outcome: Round["result"] = score > other ? "win" : score < other ? "lose" : "draw";
    rounds[player.id] = [...(rounds[player.id] ?? []), { result: outcome, score }];
  }

  return { ...played, rounds, spentJokers: [0, 0], matchups: state.matchups.slice(1) };
}
