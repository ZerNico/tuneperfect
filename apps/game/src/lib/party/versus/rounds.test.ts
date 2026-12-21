import { describe, expect, it } from "vitest";

import type { User } from "~/lib/types";
import type { LocalSong } from "~/lib/ultrastar/song";

import { emptyState, resolveDuel, songChoices, spendJoker, type State } from "./rounds";

const user = (id: string): User => ({ type: "local", id, username: id });
const [a, b, c] = [user("a"), user("b"), user("c")];
const song = { hash: "s" } as LocalSong;
const state = (): State => ({
  ...emptyState(),
  players: [a, b, c],
  matchups: [
    [a, b],
    [b, c],
  ],
  playing: true,
});

describe("versus rounds", () => {
  it("records both players' rounds and finishes the matchup", () => {
    const next = resolveDuel(state(), { kind: "scored", song, players: [a, b], scores: [700, 300] });
    expect(next.rounds).toEqual({ a: [{ result: "win", score: 700 }], b: [{ result: "lose", score: 300 }] });
    expect(next.matchups).toEqual([[b, c]]);
    expect(next.playedSongs).toEqual([song]);
  });

  it("keeps the matchup when nobody sang", () => {
    const next = resolveDuel(state(), { kind: "scored", song, players: [a, b], scores: [0, 0] });
    expect(next.rounds).toEqual({});
    expect(next.matchups).toHaveLength(2);
    expect(next.playedSongs).toEqual([song]);
  });

  it("keeps spent jokers and the selected pool through a failed round, resetting jokers only for the next pair", () => {
    const before = spendJoker({ ...state(), pool: { source: "favorites", songs: [song] } }, 1);
    const failed = resolveDuel(before, { kind: "failed", song });
    expect(failed.spentJokers).toEqual([0, 1]);
    expect(failed.pool).toBe(before.pool);
    const next = resolveDuel(failed, {
      kind: "scored",
      song: { ...song, hash: "ok" },
      players: [a, b],
      scores: [1, 2],
    });
    expect(next.spentJokers).toEqual([0, 0]);
  });

  it("offers another song after a silent round even if every song has been played", () => {
    const previous = { ...song, hash: "previous" };
    const next = resolveDuel(
      { ...state(), playedSongs: [previous] },
      {
        kind: "scored",
        song,
        players: [a, b],
        scores: [0, 0],
      },
    );
    expect(songChoices([previous, song], next.playedSongs)).toEqual([previous]);
    expect(songChoices([song], next.playedSongs)).toEqual([song]);
  });

  it("marks a failed song once and keeps the matchup", () => {
    const once = resolveDuel(state(), { kind: "failed", song });
    const twice = resolveDuel(once, { kind: "failed", song });
    expect(twice.failedSongs).toEqual(["s"]);
    expect(twice.matchups).toHaveLength(2);
  });
});
