import { createSignal } from "solid-js";

import type { DuelResult } from "~/lib/party/common";
import type { PartyPool } from "~/lib/party/song-pool";
import { generateMatchups } from "~/lib/party/versus/matchup";
import * as rules from "~/lib/party/versus/rounds";
import type { User } from "~/lib/types";
import type { Song } from "~/lib/ultrastar/song";
import { toShuffled } from "~/lib/utils/array";

export type { Round, Settings, State } from "~/lib/party/versus/rounds";

function createVersusStore() {
  const [settings, setSettings] = createSignal<rules.Settings>();
  const [state, setState] = createSignal<rules.State>(rules.emptyState());

  const startRound = (settings: rules.Settings, players: User[], pool: PartyPool) => {
    setSettings(settings);
    setState({
      ...rules.emptyState(),
      players,
      pool,
      matchups: generateMatchups(toShuffled(players)),
      playing: true,
    });
  };

  const continueRound = (pool: PartyPool) => {
    setState((state) => ({
      ...state,
      pool,
      matchups: generateMatchups(toShuffled(state.players)),
    }));
  };

  const refill = (pool: PartyPool) => {
    setState((state) => ({ ...state, pool }));
  };

  const spendJoker = (player: 0 | 1) => {
    setState((state) => rules.spendJoker(state, player));
  };

  const addPlayedSong = (song: Song) => {
    setState((state) => ({ ...state, playedSongs: [...state.playedSongs, song] }));
  };

  const markSongFailed = (song: Song) => {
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
    refill,
    spendJoker,
    addPlayedSong,
    markSongFailed,
    resolveDuel,
  };
}

export const versusStore = createVersusStore();
