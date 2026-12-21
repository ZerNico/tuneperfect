/** A team claims a cell by outscoring its opponent, not by choosing it. Only a non-final claim
 * passes the turn and rotates singers. Test random-mode duels, not the picker or media player. */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import * as fc from "fast-check";

import type { DuelResult } from "~/lib/party/common";
import {
  contestCell,
  getCurrentSinger,
  newGame,
  resolveDuel,
  type Mark,
  type State,
  type Team,
} from "~/lib/party/tic-tac-toe";
import { localUser } from "~/test/players";
import { practiceSong } from "~/test/songs";

type Move = [number, Mark | "tie" | "failed" | "aborted"];
interface History {
  size: number;
  length: number;
  first: Mark;
  moves: Move[];
}
// A pick is an ordinal among the remaining free cells, so shrinking never picks a claimed cell.
const move: fc.Arbitrary<Move> = fc.tuple(
  fc.integer({ min: 0, max: 24 }),
  fc.oneof(
    { weight: 4, arbitrary: fc.constantFrom("x", "o") },
    { weight: 1, arbitrary: fc.constantFrom("tie", "failed", "aborted") },
  ),
);
const histories: fc.Arbitrary<History> = fc
  .record({
    size: fc.constantFrom(3, 4, 5),
    length: fc.constantFrom(3, 4, 5),
    first: fc.constantFrom("x", "o"),
    moves: fc.array(move, { minLength: 1, maxLength: 30, size: "max" }),
  })
  .filter(({ size, length }) => length <= size);

// Read the board as strings grouped by row, column and the two diagonal invariants.
// This doesn't enumerate start cells or slide a window like the production rules.
function winner(board: string[], size: number, length: number) {
  const lines = new Map<string, string>();
  for (const [i, mark] of board.entries()) {
    const r = Math.floor(i / size),
      c = i % size;
    for (const key of [`r${r}`, `c${c}`, `d${r - c}`, `s${r + c}`]) lines.set(key, (lines.get(key) ?? "") + mark);
  }
  for (const mark of ["x", "o"] as const) {
    if ([...lines.values()].some((line) => line.includes(mark.repeat(length)))) return mark;
  }
  return board.includes(".") ? null : "draw";
}

function model({ size, length, first, moves }: History) {
  const board = Array<string>(size * size).fill(".");
  const free = Array.from(board.keys());
  let turns = 0,
    failures = 0;
  const rows = [];
  for (const [pick, outcome] of moves) {
    const index = pick % free.length;
    const cell = free[index]!;
    const claimed = outcome === "x" || outcome === "o";
    if (claimed) board[free.splice(index, 1)[0]!] = outcome;
    if (outcome === "failed") failures++;
    const result = winner(board, size, length);
    if (claimed && !result) turns++;
    rows.push({
      board: board.join(""),
      winner: result,
      highlight: true,
      contested: null,
      turn: turns % 2 === 0 ? first : first === "x" ? "o" : "x",
      rotation: [turns % 2, turns % 3],
      validOrder: true,
      claimed: claimed ? cell : null,
      rerolled: outcome === "tie" || outcome === "failed" ? cell : null,
      changed: outcome === "tie" || outcome === "failed" ? [cell] : [],
      failures,
      validSongs: true,
    });
    if (result) break;
  }
  return rows;
}

// Multiple lines may win at once. Accept any straight, contiguous line of the right mark.
function validHighlight({ winner, winningCells: cells, board, gridSize, winLength }: State) {
  if (!winner || winner === "draw") return !cells.length;
  if (cells.length !== winLength || cells.some((i) => board[i]?.owner !== winner)) return false;
  const row = (i: number) => Math.floor(i / gridSize),
    col = (i: number) => i % gridSize;
  const dr = row(cells[1]!) - row(cells[0]!),
    dc = col(cells[1]!) - col(cells[0]!);
  return (
    Math.max(Math.abs(dr), Math.abs(dc)) === 1 &&
    cells.every((cell, i) => row(cell) === row(cells[0]!) + i * dr && col(cell) === col(cells[0]!) + i * dc)
  );
}

function run({ size, length, first, moves }: History) {
  const team = (mark: Mark, count: number): Team => ({
    mark,
    players: Array.from({ length: count }, (_, i) => localUser(`${mark}${i}`)),
    order: [],
    rotationIndex: 0,
  });
  // Keep a spare for every possible reroll. Compare changed positions, not random song IDs.
  const songs = Array.from({ length: size * size + moves.length + 1 }, (_, i) => ({
    ...practiceSong,
    hash: String(i),
  }));
  let state = newGame(
    [team("x", 2), team("o", 3)],
    { source: "local", songs },
    { gridSize: size, winLength: length, singerMode: "random" },
  );
  state = { ...state, currentTurn: first };
  const rows = [];
  for (const [pick, outcome] of moves) {
    const free = state.board.flatMap((cell, i) => (cell.owner ? [] : [i]));
    const cell = free[pick % free.length]!;
    const before = state.board.map((item) => item.song?.hash);
    const song = state.board[cell]!.song!;
    const result: DuelResult =
      outcome === "failed"
        ? { kind: "failed", song }
        : outcome === "aborted"
          ? { kind: "aborted" }
          : {
              kind: "scored",
              song,
              players: [getCurrentSinger(state.teams[0])!, getCurrentSinger(state.teams[1])!],
              scores: outcome === "x" ? [2, 1] : outcome === "o" ? [1, 2] : [1, 1],
            };
    const previous = state.teams;
    state = resolveDuel(contestCell(state, cell), result);
    const hashes = state.board.map((item) => item.song?.hash);
    rows.push({
      board: state.board.map((c) => c.owner ?? ".").join(""),
      winner: state.winner,
      highlight: validHighlight(state),
      contested: state.contestedCell,
      turn: state.currentTurn,
      rotation: state.teams.map((t) => t.rotationIndex),
      validOrder: state.teams.every((t, i) => {
        const prior = previous[i]!;
        const wrapped = prior.rotationIndex > 0 && t.rotationIndex === 0;
        return (
          t.order.toSorted((a, b) => a - b).join() === [...t.players.keys()].join() &&
          (wrapped || t.order.join() === prior.order.join()) &&
          getCurrentSinger(t) === t.players[t.order[t.rotationIndex]!]
        );
      }),
      claimed: state.lastClaimed,
      rerolled: state.lastRerolled,
      changed: hashes.flatMap((hash, i) => (hash !== before[i] ? [i] : [])),
      failures: state.failedSongs.length,
      validSongs:
        new Set(hashes).size === hashes.length && hashes.every((hash) => hash && !state.failedSongs.includes(hash)),
    });
    if (state.winner) break;
  }
  return rows;
}

const draw: Move[] = Array.from("xoxxoooxx", (mark) => [0, mark as Mark]);
const retries: Move[] = [
  [1, "aborted"],
  [1, "tie"],
  [1, "failed"],
  [1, "o"],
];
const diagonal: Move[] = [
  [4, "o"],
  [7, "o"],
  [10, "o"],
];
oracleProperty<History, ReturnType<typeof model>>({
  id: "party-board",
  owns: ["apps/game/src/lib/party/tic-tac-toe.ts"],
  law: {
    statement:
      "Claim only on a decisive duel, rotate both teams and alternate turns until a line or draw. Abort keeps the song, ties reroll and failures retire it.",
    authority: "Tic Tac Toe rules in tic-tac-toe.test.ts and the microphone cancellation contract in common.test.ts.",
    limits:
      "Valid 3–5 grids, winning lengths 3 to grid size, enough distinct songs, teams of two and three. No distribution or manual picker claims.",
  },
  histories: {
    arbitrary: histories,
    runs: 80,
    fixedSeeds: [142],
    states: ["draw", "short diagonal", "retry chain"],
    constructed: [
      { name: "draw", enters: ["draw"], build: (base) => ({ ...base, size: 3, length: 3, moves: draw }) },
      {
        name: "short diagonal",
        enters: ["short diagonal"],
        build: (base) => ({ ...base, size: 5, length: 3, moves: diagonal }),
      },
      {
        name: "retry",
        enters: ["retry chain"],
        build: (base) => ({ ...base, moves: [...retries, ...base.moves].slice(0, 30) }),
      },
    ],
    fixed: [{ name: "aborted start", history: { size: 3, length: 3, first: "x", moves: retries } }],
  },
  model,
  reached({ size, length, moves }, trace) {
    const rows = trace[0]!.value as ReturnType<typeof model>;
    const states = [];
    if (rows.at(-1)?.winner === "draw") states.push("draw");
    if (
      size === 5 &&
      length === 3 &&
      rows.at(-1)?.winner === "o" &&
      rows.at(-1)?.board[4] === "o" &&
      rows.at(-1)?.board[8] === "o" &&
      rows.at(-1)?.board[12] === "o"
    )
      states.push("short diagonal");
    if (retries.every(([, action], i) => moves[i]?.[1] === action) && rows[3]?.claimed === 1)
      states.push("retry chain");
    return states;
  },
  driver(history, observe) {
    observe("board history", run(history));
  },
  check: (_, trace, expected) => differs("board history", "board", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "leaves a cancelled cell contested",
      history: { fixed: "aborted start" },
      law: "board",
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => {
          const rows = structuredClone(value as { contested: number | null }[]);
          rows[0]!.contested = 1;
          return { checkpoint, value: rows };
        }),
    },
  ],
});
