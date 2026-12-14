import { describe, expect, it } from "vitest";

import type { User } from "~/lib/types";
import type { LocalSong } from "~/lib/ultrastar/song";

import type { DuelResult } from "./common";
import { claimCell, contestCell, newGame, nextTurn, resolveDuel, type State, type Team } from "./tic-tac-toe";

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
  ...newGame([team("x", "a", "b"), team("o", "c", "d")], songs, { gridSize: 3, winLength: 3, singerMode: "random" }),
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
    const state = resolveDuel(contestCell(game(), 4), scored(500, 300), songs);
    expect(state.board[4]?.owner).toBe("x");
    expect(state.contestedCell).toBeNull();
    expect(state.lastClaimed).toBe(4);
    expect(state.currentTurn).toBe("o");
    expect(state.winner).toBeNull();
  });

  it("keeps the turn and the rotation when the claim wins the game", () => {
    const before = contestCell(withOwners(game(), [0, 1], "x"), 2);
    const state = resolveDuel(before, scored(500, 300), songs);
    expect(state.winner).toBe("x");
    expect(state.winningCells).toEqual([0, 1, 2]);
    expect(state.currentTurn).toBe(before.currentTurn);
    expect(state.teams).toBe(before.teams);
  });

  it("re-rolls the cell on a tie or a failed round", () => {
    const before = contestCell(game(), 4);
    for (const result of [scored(300, 300), { kind: "failed", song: null } as const]) {
      const state = resolveDuel(before, result, songs);
      expect(state.board[4]?.owner).toBeNull();
      expect(state.board[4]?.song?.hash).not.toBe(before.board[4]?.song?.hash);
      expect(state.lastRerolled).toBe(4);
      expect(state.currentTurn).toBe(before.currentTurn);
    }
  });

  it("ignores a result without a contested cell", () => {
    const state = game();
    expect(resolveDuel(state, scored(1, 0), songs)).toBe(state);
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
    expect(second.teams[0].order.toSorted()).toEqual([0, 1]);
    expect(second.currentTurn).toBe("x");
  });
});
