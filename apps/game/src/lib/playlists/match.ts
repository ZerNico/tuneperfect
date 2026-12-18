import type { SongRef } from "~/lib/library/types";

import { normalizePath, type PlaylistSong } from "./formats";

/** A song a playlist file names: by artist and title, a path, or both. */
export interface ImportEntry {
  song?: PlaylistSong;
  /** Absolute, as `resolveEntryPath` returns it. */
  path?: string;
}

/** What matching needs from a library entry. */
export interface MatchCandidate {
  ref: SongRef;
  artist: string;
  title: string;
  local?: { txtPath: string; songDir: string };
}

export interface MatchResult {
  found: SongRef[];
  /** The entries without a song, in file order, as artist and title (or the path's file name). */
  missing: PlaylistSong[];
}

/** The same key the mixed library groups versions by (`groupVersions`). */
export const songMatchKey = (song: PlaylistSong) =>
  `${song.artist.trim()}\0${song.title.trim()}`.normalize("NFC").toLowerCase();

const pathKey = (path: string) => normalizePath(path).normalize("NFC");

function onlyBy<T>(items: readonly T[], key: (item: T) => string | undefined) {
  const map = new Map<string, T | null>();
  for (const item of items) {
    const k = key(item);
    if (k !== undefined) map.set(k, map.has(k) ? null : item);
  }
  return new Map([...map].filter((entry): entry is [string, T] => entry[1] !== null));
}

function firstBy<T>(items: readonly T[], key: (item: T) => string | undefined) {
  const map = new Map<string, T>();
  for (const item of items) {
    const k = key(item);
    if (k !== undefined && !map.has(k)) map.set(k, item);
  }
  return map;
}

function describe(entry: ImportEntry): PlaylistSong {
  if (entry.song) return entry.song;
  const parts = normalizePath(entry.path ?? "").split("/");
  const file = parts.at(-1) ?? "";
  // A song's files are usually named after it inside a folder that is too: show "Artist - Title.txt"'s folder.
  const name = /\.[a-z0-9]{1,5}$/i.test(file) && parts.length > 1 ? (parts.at(-2) ?? file) : file;
  return { artist: "", title: name };
}

/**
 * Finds each entry's song. A path matches a local song's `.txt` exactly, then its song folder (a folder
 * path, or any file in it), each first as written and then ignoring case. Artist and title match local
 * songs first, then the USDB catalog that's already loaded (never a request per song).
 */
export function matchEntries(
  entries: readonly ImportEntry[],
  library: { local: readonly MatchCandidate[]; usdb: readonly MatchCandidate[] },
): MatchResult {
  const local = library.local.filter((item) => item.local);
  const byTxt = firstBy(local, (item) => pathKey(item.local!.txtPath));
  const byTxtLower = firstBy(local, (item) => pathKey(item.local!.txtPath).toLowerCase());
  // A folder only names a song when it holds just one (not a flat folder, or a song and its duet version).
  const byDir = onlyBy(local, (item) => pathKey(item.local!.songDir));
  const byDirLower = onlyBy(local, (item) => pathKey(item.local!.songDir).toLowerCase());
  const byLocalName = firstBy(library.local, songMatchKey);
  const byUsdbName = firstBy(library.usdb, songMatchKey);

  const byPath = (path: string) => {
    const key = pathKey(path);
    const folder = key.slice(0, Math.max(key.lastIndexOf("/"), 1));
    const lower = key.toLowerCase();
    const lowerFolder = folder.toLowerCase();
    return (
      byTxt.get(key) ??
      byTxtLower.get(lower) ??
      byDir.get(key) ??
      byDirLower.get(lower) ??
      byDir.get(folder) ??
      byDirLower.get(lowerFolder)
    );
  };
  const byName = (song: PlaylistSong) => {
    const key = songMatchKey(song);
    return byLocalName.get(key) ?? byUsdbName.get(key);
  };

  const result: MatchResult = { found: [], missing: [] };
  for (const entry of entries) {
    const match = (entry.path ? byPath(entry.path) : undefined) ?? (entry.song ? byName(entry.song) : undefined);
    if (match) result.found.push(match.ref);
    else result.missing.push(describe(entry));
  }
  return result;
}

/** `base`, or `base (2)`, `base (3)`, … cut to fit `max`, that no playlist in `taken` has (ignoring case). */
export function uniquePlaylistName(base: string, taken: readonly string[], max: number) {
  const used = new Set(taken.map((name) => name.toLowerCase()));
  const name = base.replace(/\s+/g, " ").trim().slice(0, max).trim();
  if (!used.has(name.toLowerCase())) return name;
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`;
    const candidate = `${name.slice(0, max - suffix.length).trim()}${suffix}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}
