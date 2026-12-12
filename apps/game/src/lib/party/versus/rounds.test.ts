import { describe, expect, it } from "vitest";

import type { User } from "~/lib/types";
import type { LocalSong } from "~/lib/ultrastar/song";

import { emptyState, resolveDuel, type State } from "./rounds";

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

  it("marks a failed song once and keeps the matchup", () => {
    const once = resolveDuel(state(), { kind: "failed", song });
    const twice = resolveDuel(once, { kind: "failed", song });
    expect(twice.failedSongs).toEqual(["s"]);
    expect(twice.matchups).toHaveLength(2);
  });
});
