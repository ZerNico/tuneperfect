import {
  LIBRARY_FEATURE,
  type LibraryAction,
  type LibraryResult,
  type LibraryState,
  PLAYLIST_NAME_MAX_LENGTH,
} from "@tuneperfect/webrtc/contracts/game";
import { createContext, createMemo, createSignal } from "solid-js";

import { useGameClient, useGameFeatures } from "~/contexts/game-client";
import { t } from "~/lib/i18n";
import { notify } from "~/lib/toast";
import { follow } from "~/lib/webrtc/follow";
import { connectionStore } from "~/stores/connection";

export interface PickedSong {
  songId: string;
  title: string;
}

/**
 * The TV's favorites, recently played and playlists, and what full-control phones may change about them. Only games
 * listing `LIBRARY_FEATURE` answer: older ones keep the Local and USDB lists.
 */
export function createLibrary() {
  const client = useGameClient();
  const features = useGameFeatures();
  const supported = () => !!features()?.includes(LIBRARY_FEATURE);
  const state = createMemo<LibraryState | null>((previous) => {
    if (!supported() || connectionStore.status() !== "connected") return null;
    if (!connectionStore.visible()) return previous ?? null;
    const game = client();
    return follow((signal) => game.library.watch(undefined, { signal }), {
      initial: previous ?? null,
      onDrop: null,
      retryMs: 3000,
      label: "Library",
    });
  });
  const full = () => !!state()?.full;
  const favorites = createMemo(() => new Set(state()?.favorites));
  const playlists = () => state()?.sources.filter((source) => source.kind === "playlist") ?? [];

  /** The song the playlist sheet is open for; `null` without a song (just a new playlist). */
  const [picking, setPicking] = createSignal<PickedSong | null>();

  async function act(action: LibraryAction): Promise<LibraryResult | undefined> {
    if (!supported() || !state()) return;
    try {
      const result = await client().library.act(action);
      if (result.ok) {
        navigator.vibrate?.(10);
        return result;
      }
    } catch (error) {
      console.warn("[Library] Action failed:", error);
    }
    notify({ message: t("library.failed"), intent: "error" });
  }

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
    client,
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
