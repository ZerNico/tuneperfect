import { createSignal } from "solid-js";

import type { QueueOrigin } from "~/lib/queue/session";
import type { Song } from "~/lib/ultrastar/song";

export type SelectionMode = "single" | "medley";

/**
 * Stages songs for the `/sing/select` screen instead of passing them as URL
 * params, so local and online (non-hashable) songs are handled uniformly.
 */
function createSelectionStore() {
  const [songs, setSongs] = createSignal<Song[]>([]);
  const [mode, setMode] = createSignal<SelectionMode>("single");

  const [queueItemId, setQueueItemId] = createSignal<string>();

  const [returnTo, setReturnTo] = createSignal<QueueOrigin>("/sing");
  const set = (
    nextSongs: Song[],
    nextMode: SelectionMode = "single",
    itemId?: string,
    origin: QueueOrigin = "/sing",
  ) => {
    setReturnTo(origin);
    setSongs(nextSongs);
    setMode(nextMode);
    setQueueItemId(itemId);
  };

  return {
    songs,
    returnTo,
    queueItemId,
    mode,
    set,
  };
}

export const selectionStore = createSelectionStore();
