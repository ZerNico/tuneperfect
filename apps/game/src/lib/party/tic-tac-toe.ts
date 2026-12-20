import type { User } from "~/lib/types";
import type { Song } from "~/lib/ultrastar/song";
import { toShuffled } from "~/lib/utils/array";

import type { DuelResult } from "./common";
import type { PartyPool } from "./song-pool";

// Tic Tac Toe rules as pure functions on an immutable state; the store only holds the current state.

export type Mark = "x" | "o";

export type SingerMode = "random" | "manual";

export interface Team {
  mark: Mark;
  players: User[];
  /** Shuffled player indices defining the singing order for the current cycle. */
  order: number[];
  /** Position within `order` of the player who sings next. */
  rotationIndex: number;
}

export interface Cell {
  song: Song | null;
  owner: Mark | null;
}

export interface State {
  pool: PartyPool;
  failedSongs: string[];
  replacedUnavailable: boolean;
  teams: [Team, Team];
  board: Cell[];
  gridSize: number;
  winLength: number;
  singerMode: SingerMode;
  currentTurn: Mark;
  contestedCell: number | null;
  winner: Mark | "draw" | null;
  winningCells: number[];
  playing: boolean;
  /** The cell claimed by the last round, so the screen can stamp its mark in. */
  lastClaimed: number | null;
  /** The cell whose song was replaced after a tie or a failed round. */
  lastRerolled: number | null;
}

export const GRID_SIZES = [3, 4, 5] as const;
export const DEFAULT_GRID_SIZE = 3;

/** Default number of cells in a row needed to win: full grid size, but at least 3. */
export function defaultWinLength(gridSize: number): number {
  return Math.max(3, gridSize);
}

/** Valid win-length options for a grid size (3 up to the grid size). */
export function winLengthOptions(gridSize: number): number[] {
  const options: number[] = [];
  for (let length = 3; length <= gridSize; length++) {
    options.push(length);
  }
  return options;
}

/**
 * Generates all winning lines (as arrays of cell indices) for a grid of `gridSize`
 * where `winLength` marks in a row (horizontal, vertical, or diagonal) wins.
 */
export function generateWinningLines(gridSize: number, winLength: number): number[][] {
  const lines: number[][] = [];
  const index = (row: number, col: number) => row * gridSize + col;

  for (let row = 0; row < gridSize; row++) {
    for (let col = 0; col < gridSize; col++) {
      // Horizontal
      if (col + winLength <= gridSize) {
        lines.push(Array.from({ length: winLength }, (_, i) => index(row, col + i)));
      }
      // Vertical
      if (row + winLength <= gridSize) {
        lines.push(Array.from({ length: winLength }, (_, i) => index(row + i, col)));
      }
      // Diagonal down-right
      if (row + winLength <= gridSize && col + winLength <= gridSize) {
        lines.push(Array.from({ length: winLength }, (_, i) => index(row + i, col + i)));
      }
      // Diagonal down-left
      if (row + winLength <= gridSize && col - winLength + 1 >= 0) {
        lines.push(Array.from({ length: winLength }, (_, i) => index(row + i, col - i)));
      }
    }
  }

  return lines;
}

/** Returns the winning mark and cells if a team has `winLength` in a row, otherwise null. */
export function checkWinner(
  board: Cell[],
  gridSize: number,
  winLength: number,
): { mark: Mark; cells: number[] } | null {
  for (const line of generateWinningLines(gridSize, winLength)) {
    const first = line[0];
    if (first === undefined) continue;
    const owner = board[first]?.owner;
    if (owner && line.every((cellIndex) => board[cellIndex]?.owner === owner)) {
      return { mark: owner, cells: line };
    }
  }
  return null;
}

function isBoardFull(board: Cell[]): boolean {
  return board.every((cell) => cell.owner !== null);
}

export function emptyState(): State {
  return {
    pool: { source: "local", songs: [] },
    failedSongs: [],
    replacedUnavailable: false,
    teams: [
      { mark: "x", players: [], order: [], rotationIndex: 0 },
      { mark: "o", players: [], order: [], rotationIndex: 0 },
    ],
    board: Array.from({ length: DEFAULT_GRID_SIZE * DEFAULT_GRID_SIZE }, (): Cell => ({ song: null, owner: null })),
    gridSize: DEFAULT_GRID_SIZE,
    winLength: defaultWinLength(DEFAULT_GRID_SIZE),
    singerMode: "random",
    currentTurn: "x",
    contestedCell: null,
    winner: null,
    winningCells: [],
    playing: false,
    lastClaimed: null,
    lastRerolled: null,
  };
}

/** A random singing order: the player indices [0, count) shuffled. */
const shuffledOrder = (count: number): number[] => toShuffled([...Array(count).keys()]);

/** Picks a random song for a cell, avoiding ones already on the board when possible. */
function pickSong(songs: Song[], used: Song[]): Song | null {
  if (songs.length === 0) return null;
  const usedHashes = new Set(used.map((song) => song.hash));
  const available = songs.filter((song) => !usedHashes.has(song.hash));
  const pool = available.length > 0 ? available : songs;
  return pool[Math.floor(Math.random() * pool.length)] ?? null;
}

export interface GameOptions {
  gridSize: number;
  winLength: number;
  singerMode: SingerMode;
}

/** A fresh board of random songs; a random team starts. */
export function newGame(teams: [Team, Team], pool: PartyPool, options: GameOptions): State {
  const used: Song[] = [];
  const board = Array.from({ length: options.gridSize * options.gridSize }, (): Cell => {
    const song = pickSong(pool.songs, used);
    if (song) used.push(song);
    return { song, owner: null };
  });

  return {
    ...emptyState(),
    pool,
    gridSize: options.gridSize,
    winLength: options.winLength,
    singerMode: options.singerMode,
    teams: [
      { ...teams[0], order: shuffledOrder(teams[0].players.length), rotationIndex: 0 },
      { ...teams[1], order: shuffledOrder(teams[1].players.length), rotationIndex: 0 },
    ],
    board,
    currentTurn: Math.random() < 0.5 ? "x" : "o",
    playing: true,
  };
}

/** The cell the next round is sung for. */
export function contestCell(state: State, index: number): State {
  return { ...state, contestedCell: index, lastClaimed: null, lastRerolled: null };
}

/** Assigns the cell to a team and sets the winner if a line is completed (or a draw if the board is full). */
export function claimCell(state: State, index: number, mark: Mark): State {
  const board = state.board.map((cell, i) => (i === index ? { ...cell, owner: mark } : cell));
  const lineWinner = checkWinner(board, state.gridSize, state.winLength);
  const winner: State["winner"] = lineWinner?.mark ?? (isBoardFull(board) ? "draw" : null);
  return {
    ...state,
    board,
    contestedCell: null,
    winner,
    winningCells: lineWinner?.cells ?? [],
    lastClaimed: index,
    lastRerolled: null,
  };
}

/** Replaces the song on a cell with a new random one (after a tie or a failed round). */
function rerollCell(state: State, index: number, songs: Song[]): State {
  const current = state.board[index]?.song ?? null;
  const used = state.board.map((cell) => cell.song).filter((song): song is Song => song !== null);
  // Never re-pick the exact song we're replacing when any alternative exists, otherwise a
  // broken/unplayable song could be rolled onto the same cell again and again.
  const candidates = current ? songs.filter((song) => song.hash !== current.hash) : songs;
  const pool = candidates.length > 0 ? candidates : songs;
  const song = pickSong(pool, used);
  const board = state.board.map((cell, i) => (i === index ? { ...cell, song } : cell));
  return { ...state, board, contestedCell: null, lastClaimed: null, lastRerolled: index, replacedUnavailable: false };
}

/** Replace every unclaimed copy of a broken chart on small boards, never a mark or a singer's turn. */
export function replaceUnavailable(state: State, index: number): State {
  const hash = state.board[index]?.song?.hash;
  if (!hash || state.board[index]?.owner !== null || state.winner) return state;
  const songs = state.pool.songs.filter((song) => song.hash !== hash);
  let next = state;
  for (const [i, cell] of state.board.entries()) {
    if (!cell.owner && cell.song?.hash === hash) next = rerollCell(next, i, songs);
  }
  return {
    ...next,
    pool: { ...state.pool, songs },
    failedSongs: [...state.failedSongs, hash],
    lastRerolled: index,
    replacedUnavailable: true,
  };
}

/** An exhausted draw leaves the free cells empty until the players request another batch. */
export function refillBoard(state: State, pool: PartyPool): State {
  let next = { ...state, pool };
  for (const [i, cell] of state.board.entries()) {
    if (!cell.owner && !cell.song) next = rerollCell(next, i, pool.songs);
  }
  // The last reroll's chip keeps its reason: a tie stays a tie.
  return { ...next, lastRerolled: state.lastRerolled, replacedUnavailable: state.replacedUnavailable };
}

/**
 * Advances the rotation singer of each team and hands the turn to the other team.
 * When a team finishes a full cycle through its players, its order is reshuffled
 * so the next round produces fresh, random matchups.
 */
export function nextTurn(state: State): State {
  const teams = state.teams.map((team) => {
    if (team.players.length === 0) return team;
    const nextIndex = team.rotationIndex + 1;
    if (nextIndex >= team.players.length) {
      return { ...team, order: shuffledOrder(team.players.length), rotationIndex: 0 };
    }
    return { ...team, rotationIndex: nextIndex };
  }) as [Team, Team];
  return { ...state, teams, currentTurn: state.currentTurn === "x" ? "o" : "x" };
}

/**
 * Applies a duel's result to the contested cell: the higher score claims it (and the turn passes unless that
 * ended the game). A tie or a failed round puts a new song on the cell to be sung again.
 */
export function resolveDuel(state: State, result: DuelResult): State {
  const cell = state.contestedCell;
  if (cell === null) return state;
  if (result.kind === "aborted") return { ...state, contestedCell: null };

  if (result.kind === "failed") {
    return replaceUnavailable(state, cell);
  }

  // Team x always sings on the first side.
  const [xScore, oScore] = result.scores;
  if (xScore === oScore) return rerollCell(state, cell, state.pool.songs);

  const claimed = claimCell(state, cell, xScore > oScore ? "x" : "o");
  return claimed.winner ? claimed : nextTurn(claimed);
}

/** Returns the team for a given mark. */
export function getTeam(state: State, mark: Mark): Team {
  return state.teams[0].mark === mark ? state.teams[0] : state.teams[1];
}

/** Returns the index (into `players`) of the player whose turn it is to sing. */
export function getCurrentSingerIndex(team: Team): number | null {
  if (team.players.length === 0) return null;
  return team.order[team.rotationIndex % team.order.length] ?? null;
}

/** Returns the player whose turn it is to sing for the given team. */
export function getCurrentSinger(team: Team): User | null {
  const index = getCurrentSingerIndex(team);
  return index === null ? null : (team.players[index] ?? null);
}
