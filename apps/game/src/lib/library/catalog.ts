import type { UsdbSearchEntry } from "~/lib/native/types.gen";
import type { LocalSong, Song } from "~/lib/ultrastar/song";

import { type LibraryEntry, songKey, type SongRef } from "./types";

export function reference(song: Song | UsdbSearchEntry): SongRef {
  const { title, artist } = song;
  if ("songId" in song) return { source: "usdb", songId: song.songId, title, artist };
  return { source: "local", txtPath: song.txtPath, hash: song.hash, title, artist };
}

// Keep the same entry object through rescans for an unchanged song. In particular, don't
// clone packed notes into the browser or turn a whole catalog into a deep reactive store.
const entries = new WeakMap<LocalSong | UsdbSearchEntry, LibraryEntry>();
export function libraryEntry(song: LocalSong | UsdbSearchEntry): LibraryEntry {
  const previous = entries.get(song);
  if (previous) return previous;
  const ref = reference(song);
  const { title, artist, year, genre, language, edition, creator, coverUrl } = song;
  const entry: LibraryEntry = {
    key: songKey(ref),
    ref,
    title,
    artist,
    year,
    genre,
    language,
    edition,
    creator,
    coverUrl,
    ...("songId" in song
      ? { online: song, views: song.views }
      : { local: song, voiceCount: song.voiceCount, createdAt: song.createdAt }),
  };
  entries.set(song, entry);
  return entry;
}

export function localCatalog(songs: LocalSong[]) {
  const items = songs.map(libraryEntry);
  const byPath = new Map(items.map((item) => [item.local!.txtPath, item]));
  const byHash = new Map(items.map((item) => [item.local!.hash, item]));
  // An edit changes the hash but keeps the path. A move changes the path but keeps the hash.
  const resolve = (ref: Extract<SongRef, { source: "local" }>) => byPath.get(ref.txtPath) ?? byHash.get(ref.hash);
  return { items, resolve, byHash };
}

export function resolveCollection(refs: readonly SongRef[], resolve: (ref: SongRef) => LibraryEntry | undefined) {
  const result = new Map<string, LibraryEntry>();
  for (const ref of refs) {
    const item = resolve(ref);
    if (item) result.set(item.key, item);
  }
  return [...result.values()];
}

// A matching title alone doesn't make two charts interchangeable. Group exact artist/title
// pairs in the mixed browser only, and always keep each selectable version's own reference.
export function groupVersions(items: readonly LibraryEntry[]) {
  const groups = new Map<string, LibraryEntry[]>();
  for (const item of items) {
    const id = `${item.artist.trim()}\0${item.title.trim()}`.normalize("NFC").toLowerCase();
    const group = groups.get(id);
    if (group) group.push(item);
    else groups.set(id, [item]);
  }
  const versions = new Map<string, LibraryEntry[]>();
  const visible: LibraryEntry[] = [];
  for (const group of groups.values()) {
    const primary = group.find((item) => item.local) ?? group[0]!;
    visible.push(primary);
    if (group.length > 1) versions.set(primary.key, group);
  }
  return { visible, versions };
}
