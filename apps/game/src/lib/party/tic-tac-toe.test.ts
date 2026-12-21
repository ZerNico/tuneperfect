import { describe, expect, it } from "vitest";

import type { User } from "~/lib/types";
import type { LocalSong } from "~/lib/ultrastar/song";

import type { DuelResult } from "./common";
import {
  claimCell,
  contestCell,
  newGame,
  nextTurn,
  refillBoard,
  resolveDuel,
  type State,
  type Team,
} from "./tic-tac-toe";

const song = (hash: string) => ({ hash }) as LocalSong;
const songs = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"].map(song);
const user = (id: string): User => ({ type: "local", id, username: id });
const team = (mark: "x" | "o", ...ids: string[]): Team => ({
  mark,
  players: ids.map(user),
  order: [],
  rotationIndex: 0,
});

const game = (): State => ({
  ...newGame(
    [team("x", "a", "b"), team("o", "c", "d")],
    { source: "local", songs },
    { gridSize: 3, winLength: 3, singerMode: "random" },
  ),
  currentTurn: "x",
});

const scored = (x: number, o: number): DuelResult => ({
  kind: "scored",
  song: song("a"),
  players: [user("a"), user("c")],
  scores: [x, o],
});

/** A board where x owns `cells`. */
const withOwners = (state: State, cells: number[], mark: "x" | "o") =>
  cells.reduce((next, cell) => claimCell(next, cell, mark), state);

describe("tic tac toe rules", () => {
  it("fills the board with distinct songs", () => {
    const state = game();
    expect(state.board).toHaveLength(9);
    expect(new Set(state.board.map((cell) => cell.song?.hash)).size).toBe(9);
    expect(state.playing).toBe(true);
  });

  it("claims the contested cell for the higher score and passes the turn", () => {
    const state = resolveDuel(contestCell(game(), 4), scored(500, 300));
    expect(state.board[4]?.owner).toBe("x");
    expect(state.contestedCell).toBeNull();
    expect(state.lastClaimed).toBe(4);
    expect(state.currentTurn).toBe("o");
    expect(state.winner).toBeNull();
  });

  it("keeps the turn and the rotation when the claim wins the game", () => {
    const before = contestCell(withOwners(game(), [0, 1], "x"), 2);
    const state = resolveDuel(before, scored(500, 300));
    expect(state.winner).toBe("x");
    expect(state.winningCells).toEqual([0, 1, 2]);
    expect(state.currentTurn).toBe(before.currentTurn);
    expect(state.teams).toBe(before.teams);
  });

  it("re-rolls the cell on a tie or a failed round", () => {
    const before = contestCell(game(), 4);
    for (const result of [scored(300, 300), { kind: "failed", song: null } as const]) {
      const state = resolveDuel(before, result);
      expect(state.board[4]?.owner).toBeNull();
      expect(state.board[4]?.song?.hash).not.toBe(before.board[4]?.song?.hash);
      expect(state.lastRerolled).toBe(4);
      expect(state.currentTurn).toBe(before.currentTurn);
    }
  });

  it("removes every failed repeat, preserving the source, marks and turn through exhaustion and a refill", () => {
    const only = song("broken");
    const options = { gridSize: 3, winLength: 3, singerMode: "random", source: "playlist:test" } as const;
    const before = contestCell(
      claimCell(newGame(game().teams, { source: options.source, songs: [only] }, options), 0, "x"),
      2,
    );
    const after = resolveDuel(before, { kind: "failed", song: only });
    expect(after.board[0]).toBe(before.board[0]);
    expect(after.board.slice(1).every((cell) => cell.song === null)).toBe(true);
    expect(after.pool).toEqual({ source: options.source, songs: [] });
    expect(after.failedSongs).toEqual(["broken"]);
    const refilled = refillBoard(after, { source: after.pool.source, songs: [song("new")] });
    expect(refilled.board.slice(1).every((cell) => cell.song?.hash === "new")).toBe(true);
    expect(refilled.teams).toBe(before.teams);
    expect(refilled.currentTurn).toBe(before.currentTurn);
    expect(refilled.contestedCell).toBeNull();
  });

  it("keeps a tie reroll's reason through a refill", () => {
    const exhausted = game();
    exhausted.board = exhausted.board.map((cell, i) => (i === 8 ? { ...cell, song: null } : cell));
    const tied = resolveDuel(contestCell(exhausted, 4), scored(300, 300));
    expect(tied.replacedUnavailable).toBe(false);
    const refilled = refillBoard(tied, { source: "local", songs: [song("new")] });
    expect(refilled.board[8]?.song?.hash).toBe("new");
    expect(refilled.lastRerolled).toBe(4);
    expect(refilled.replacedUnavailable).toBe(false);

    const failed = resolveDuel(contestCell(exhausted, 4), { kind: "failed", song: null });
    expect(refillBoard(failed, { source: "local", songs: [song("new")] }).replacedUnavailable).toBe(true);
  });

  it("releases a contested cell on microphone failure without rerolling or changing the turn", () => {
    const before = game();
    const after = resolveDuel(contestCell(before, 4), { kind: "aborted" });
    expect(after).toEqual(before);
    expect(resolveDuel(after, scored(100, 0))).toBe(after);
  });

  it("ignores a result without a contested cell", () => {
    const state = game();
    expect(resolveDuel(state, scored(1, 0))).toBe(state);
  });

  it("declares a draw on a full board without a line", () => {
    const pattern = ["x", "o", "x", "x", "o", "o", "o", "x", "x"] as const;
    const state = pattern.reduce((next, mark, cell) => claimCell(next, cell, mark), game());
    expect(state.winner).toBe("draw");
  });

  it("rotates singers and reshuffles after a full cycle", () => {
    const first = nextTurn(game());
    expect(first.teams[0].rotationIndex).toBe(1);
    const second = nextTurn(first);
    expect(second.teams[0].rotationIndex).toBe(0);
    expect(second.teams[0].order.toSorted((a, b) => a - b)).toEqual([0, 1]);
    expect(second.currentTurn).toBe("x");
  });
});
