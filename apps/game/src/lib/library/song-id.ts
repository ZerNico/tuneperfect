import { libraryStore } from "~/stores/library";
import { songsStore } from "~/stores/songs";

import { reference } from "./catalog";
import { parseSongId, songIdOf, type SongRef } from "./types";

/** A saved song's public id as the library knows it now, so an edited local song (new hash) keeps working. */
export const currentSongId = (ref: SongRef) => songIdOf(libraryStore.resolve(ref)?.ref ?? ref);

/** Whether `ref` is the song a phone means by `id`: by its current id or the one it was saved with. */
export const matchesSongId = (ref: SongRef, id: string) => currentSongId(ref) === id || songIdOf(ref) === id;

/** The library's entry for a public song id, if the library has it right now. */
export function resolveSongId(id: string) {
  const parsed = parseSongId(id);
  if (parsed.source === "usdb") return libraryStore.resolve({ ...parsed, artist: "", title: "" });
  const song = songsStore.songsByHash().get(parsed.hash);
  return song && libraryStore.resolve(reference(song));
}
