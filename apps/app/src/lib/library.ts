import { LIBRARY_FEATURE, type LibraryAction, PLAYLIST_NAME_MAX_LENGTH } from "@tuneperfect/webrtc/contracts/game";
import { createContext, createMemo, createSignal } from "solid-js";

import { t } from "~/lib/i18n";
import type { GameConnection } from "~/lib/webrtc/game-connection";
import { createGameSurface } from "~/lib/webrtc/surface";

export interface PickedSong {
  songId: string;
  title: string;
}

/**
 * The TV's favorites, recently played and playlists, and what full-control phones may change about them. Only games
 * listing `LIBRARY_FEATURE` answer: older ones keep the Local and USDB lists. Create it once per lobby (the lobby layout
 * does), so the Songs page and the controller share one.
 */
export function createLibrary(connection: GameConnection) {
  const { supported, state, act } = createGameSurface(connection, {
    feature: LIBRARY_FEATURE,
    watch: (game, signal) => game.library.watch(undefined, { signal }),
    act: (game, action: LibraryAction) => game.library.act(action),
    label: "Library",
    failedMessage: () => t("library.failed"),
  });
  const full = () => !!state()?.full;
  const favorites = createMemo(() => new Set(state()?.favorites));
  const playlists = () => state()?.sources.filter((source) => source.kind === "playlist") ?? [];

  /** The song the playlist sheet is open for; `null` without a song (just a new playlist). */
  const [picking, setPicking] = createSignal<PickedSong | null>();

  /** The TV's rules: not empty, not too long, and no other playlist already has it (in any case). */
  function validName(value: string) {
    const name = value.trim().toLowerCase();
    return (
      name.length > 0 &&
      name.length <= PLAYLIST_NAME_MAX_LENGTH &&
      !playlists().some((source) => source.name.toLowerCase() === name)
    );
  }

  return {
    supported,
    state,
    full,
    favorites,
    playlists,
    picking,
    /** Opens the playlist sheet for `song`, or for a new empty playlist with `null`. */
    pick: (song: PickedSong | null) => setPicking(song),
    closePicker: () => setPicking(undefined),
    validName,
    act,
  };
}

export type Library = ReturnType<typeof createLibrary>;
export const LibraryContext = createContext<Library>();
