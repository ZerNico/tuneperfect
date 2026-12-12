import { createSignal } from "solid-js";

import type { DuelResult } from "~/lib/party/common";
import * as rules from "~/lib/party/tic-tac-toe";
import type { LocalSong } from "~/lib/ultrastar/song";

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

  const startGame = (
    teams: [rules.Team, rules.Team],
    songs: LocalSong[],
    gridSize: number,
    winLength: number,
    singerMode: rules.SingerMode,
  ) => {
    setState(rules.newGame(teams, songs, { gridSize, winLength, singerMode }));
  };

  const setContestedCell = (index: number) => {
    setState((prev) => rules.contestCell(prev, index));
  };

  /** Applies the result of the round sung for the contested cell. */
  const resolveDuel = (result: DuelResult, songs: LocalSong[]) => {
    setState((prev) => rules.resolveDuel(prev, result, songs));
  };

  /** A new game with the same teams and rules on a fresh board. */
  const playAgain = (songs: LocalSong[]) => {
    setState(({ teams, gridSize, winLength, singerMode }) =>
      rules.newGame(teams, songs, { gridSize, winLength, singerMode }),
    );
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
    playAgain,
    reset,
  };
}

export const ticTacToeStore = createTicTacToeStore();
