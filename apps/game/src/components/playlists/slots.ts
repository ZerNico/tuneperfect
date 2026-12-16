import { type LibraryEntry, type Playlist, songKey, type SongRef } from "~/lib/library/types";

interface Catalog {
  resolve: (ref: SongRef) => LibraryEntry | undefined;
  playable: (entry: LibraryEntry) => boolean;
}

/** Unlike the Songs browser, the editor needs the original slot even for unplugged drives. */
export function playlistSlots(playlist: Playlist, catalog: Catalog) {
  return playlist.songs.map((ref, index) => {
    const entry = catalog.resolve(ref);
    return { index, ref, entry, available: !!entry && catalog.playable(entry) };
  });
}

export type Slot = ReturnType<typeof playlistSlots>[number];

export function playableRefs(slots: Slot[]) {
  return slots.flatMap((slot) => (slot.available && slot.entry ? [slot.entry.ref] : []));
}

/** Loading a chart and confirming it takes time. Never redirect an edit to a different song. */
export function sameSlot(playlist: Playlist | undefined, target: Slot) {
  const current = playlist?.songs[target.index];
  return !!current && songKey(current) === songKey(target.ref);
}
