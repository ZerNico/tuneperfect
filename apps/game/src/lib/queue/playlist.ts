import { playableRefs, playlistSlots } from "~/components/playlists/slots";
import type { Playlist } from "~/lib/library/types";
import { collectionsStore } from "~/stores/collections";
import { libraryStore } from "~/stores/library";
import { queueStore } from "~/stores/queue-state";

/** What queuing a playlist adds: the songs that can play now, as the library has them (an edited local song's new hash). */
export const playlistQueueRefs = (playlist: Playlist) => playableRefs(playlistSlots(playlist, libraryStore));

/**
 * "Add all to queue", for the TV and phones alike. Reads the playlist as it is now (a phone may have changed it while a
 * dialog was open). Undefined when it's gone; `playable` 0 when nothing in it can play right now.
 */
export function queuePlaylist(id: string) {
  const playlist = collectionsStore.playlist(id);
  if (!playlist) return undefined;
  const refs = playlistQueueRefs(playlist);
  return { playable: refs.length, added: refs.length ? queueStore.addMany(refs) : 0 };
}
