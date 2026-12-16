import { createSignal } from "solid-js";

import type { DuelResult } from "~/lib/party/common";
import type { PartyPool } from "~/lib/party/song-pool";
import * as rules from "~/lib/party/tic-tac-toe";

export {
  type Cell,
  checkWinner,
  DEFAULT_GRID_SIZE,
  defaultWinLength,
  generateWinningLines,
  getCurrentSinger,
  getCurrentSingerIndex,
  getTeam,
  GRID_SIZES,
  type Mark,
  type SingerMode,
  type State,
  type Team,
  winLengthOptions,
} from "~/lib/party/tic-tac-toe";

type State = rules.State;

function createTicTacToeStore() {
  // One immutable state: every change is a single write of the next state, computed by the rules.
  const [state, setState] = createSignal<State>(rules.emptyState());

  const startGame = (teams: [rules.Team, rules.Team], pool: PartyPool, options: rules.GameOptions) => {
    setState(rules.newGame(teams, pool, options));
  };

  const setContestedCell = (index: number) => {
    setState((prev) => rules.contestCell(prev, index));
  };

  /** Applies the result of the round sung for the contested cell. */
  const resolveDuel = (result: DuelResult) => {
    setState((prev) => rules.resolveDuel(prev, result));
  };

  const replaceUnavailable = (index: number) => {
    setState((prev) => rules.replaceUnavailable(prev, index));
  };

  const refill = (pool: PartyPool) => {
    setState((prev) => rules.refillBoard(prev, pool));
  };

  /** A new game with the same teams and rules on a fresh board. */
  const playAgain = (pool: PartyPool) => {
    setState(({ teams, gridSize, winLength, singerMode, failedSongs }) => ({
      ...rules.newGame(teams, pool, { gridSize, winLength, singerMode }),
      failedSongs,
    }));
  };

  const reset = () => {
    setState(rules.emptyState());
  };

  return {
    state,
    setState,
    startGame,
    setContestedCell,
    resolveDuel,
    replaceUnavailable,
    refill,
    playAgain,
    reset,
  };
}

export const ticTacToeStore = createTicTacToeStore();
