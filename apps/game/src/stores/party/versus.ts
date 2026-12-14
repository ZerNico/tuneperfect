import { createSignal } from "solid-js";

import type { DuelResult } from "~/lib/party/common";
import { generateMatchups } from "~/lib/party/versus/matchup";
import * as rules from "~/lib/party/versus/rounds";
import type { User } from "~/lib/types";
import type { LocalSong } from "~/lib/ultrastar/song";
import { toShuffled } from "~/lib/utils/array";

export type { Round, Settings, State } from "~/lib/party/versus/rounds";

function createVersusStore() {
  const [settings, setSettings] = createSignal<rules.Settings>();
  const [state, setState] = createSignal<rules.State>(rules.emptyState());

  const startRound = (settings: rules.Settings, players: User[]) => {
    setSettings(settings);
    setState({
      ...rules.emptyState(),
      players,
      matchups: generateMatchups(toShuffled(players)),
      playing: true,
    });
  };

  const continueRound = () => {
    setState((state) => ({
      ...state,
      matchups: generateMatchups(toShuffled(state.players)),
    }));
  };

  const addPlayedSong = (song: LocalSong) => {
    setState((state) => ({ ...state, playedSongs: [...state.playedSongs, song] }));
  };

  const markSongFailed = (song: LocalSong) => {
    setState((state) => rules.markSongFailed(state, song));
  };

  /** Applies the result of the round the current matchup sang. */
  const resolveDuel = (result: DuelResult) => {
    setState((state) => rules.resolveDuel(state, result));
  };

  return {
    settings,
    state,
    setSettings,
    setState,
    startRound,
    continueRound,
    addPlayedSong,
    markSongFailed,
    resolveDuel,
  };
}

export const versusStore = createVersusStore();
