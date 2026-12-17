import {
  LIBRARY_SONG_LIMIT,
  type LibraryAction,
  type LibraryPage,
  type LibraryPageResult,
  type LibraryResult,
  type LibrarySong,
  type LibrarySongs,
  type LibraryState,
} from "@tuneperfect/webrtc/contracts/game";

import { playableRefs, playlistSlots } from "~/components/playlists/slots";
import { reference } from "~/lib/library/catalog";
import type { LibraryEntry, SongRef } from "~/lib/library/types";
import { singerSpots } from "~/lib/phone-mic/spots";
import { queueStarter } from "~/lib/queue/remote-start";
import { queueSongId } from "~/lib/queue/session";
import { NOT_ALLOWED, OK, STALE, UNAVAILABLE } from "~/lib/remote";
import { watchState } from "~/lib/utils/watch-state";
import { phoneCover } from "~/lib/webrtc/cover";
import { collectionsStore } from "~/stores/collections";
import { libraryStore } from "~/stores/library";
import { lobbyStore } from "~/stores/lobby";
import { queueStore } from "~/stores/queue-state";
import { songsStore } from "~/stores/songs";

/** Favorites sent for the hearts. More than anyone keeps, but never an unbounded list. */
const FAVORITES_LIMIT = 1000;

const member = (userId: string) => queueStore.online().some((user) => user.id === userId);
const fullControl = (userId: string) => lobbyStore.remoteControlIds().includes(userId);
const playable = (entry: LibraryEntry | undefined) => !!entry && libraryStore.playable(entry);
/** A saved song's id as phones know it: the library's current one, so an edited local song keeps working. */
const publicId = (ref: SongRef, entry = libraryStore.resolve(ref)) => queueSongId(entry?.ref ?? ref);
const row = (ref: SongRef, entry = libraryStore.resolve(ref)): LibrarySong => ({
  songId: publicId(ref, entry),
  title: entry?.title ?? ref.title,
  artist: entry?.artist ?? ref.artist,
  available: playable(entry),
  ...(entry?.year ? { year: entry.year } : {}),
  ...phoneCover(entry),
});
const playlistId = (source: string) => (source.startsWith("playlist:") ? source.slice(9) : undefined);

function stateFor(userId: string): LibraryState {
  if (!member(userId)) return { full: false, sources: [], favorites: [], canStart: false, canMedley: false };
  const full = fullControl(userId);
  const starter = full ? queueStarter() : undefined;
  // Without a mic or phone spot the TV would refuse to start (and say why on screen).
  const singers = singerSpots().length > 0;
  return {
    full,
    sources: [
      { id: "favorites", kind: "favorites", name: "", count: collectionsStore.favorites().length },
      { id: "recent", kind: "recent", name: "", count: libraryStore.entries("recent").length },
      ...collectionsStore.playlists().map((list) => ({
        id: `playlist:${list.id}`,
        kind: "playlist" as const,
        name: list.name,
        count: list.songs.length,
      })),
    ],
    favorites: full
      ? collectionsStore
          .favorites()
          .slice(0, FAVORITES_LIMIT)
          .map((ref) => publicId(ref))
      : [],
    requestMode: full ? lobbyStore.requestMode() : undefined,
    canStart: !!starter && singers && !!queueStore.next(),
    canMedley: !!starter && singers && !queueStore.state().current && queueStore.medleySongs().length >= 2,
  };
}

/**
 * Saved lists keep songs that can't play right now (an unplugged drive, USDB offline) so they can still be
 * removed. Recently played only lists songs the library still has, like on the TV.
 */
function songsFor(source: string): LibrarySongs | null {
  const id = playlistId(source);
  if (id !== undefined) {
    const refs = collectionsStore.playlist(id)?.songs;
    return refs ? { count: refs.length, songs: refs.slice(0, LIBRARY_SONG_LIMIT).map((ref) => row(ref)) } : null;
  }
  if (source === "favorites") {
    const refs = collectionsStore.favorites();
    return { count: refs.length, songs: refs.slice(0, LIBRARY_SONG_LIMIT).map((ref) => row(ref)) };
  }
  if (source === "recent") {
    const entries = libraryStore.entries("recent");
    return {
      count: entries.length,
      songs: entries.slice(0, LIBRARY_SONG_LIMIT).map((entry) => row(entry.ref, entry)),
    };
  }
  return null;
}

export function watchLibrary(userId: string, signal?: AbortSignal) {
  // oxlint-disable-next-line solid/reactivity -- watchState tracks it in its own root
  return watchState(() => stateFor(userId), { signal });
}

export function watchLibrarySongs(userId: string, source: string, signal?: AbortSignal) {
  // oxlint-disable-next-line solid/reactivity -- watchState tracks it in its own root
  return watchState(() => (member(userId) ? songsFor(source) : null), { signal });
}

/**
 * One page of USDB, in the catalog's order: all of it without a query, else the songs matching it. Searched again
 * for each page, so a phone never needs more than the page it shows.
 */
export function pageLibrary(userId: string, input: LibraryPage): LibraryPageResult {
  if (!member(userId)) return { total: 0, songs: [] };
  const entries = libraryStore.search(input.source, input.query.trim());
  return {
    total: entries.length,
    songs: entries.slice(input.offset, input.offset + input.limit).map((entry) => row(entry.ref, entry)),
  };
}

/**
 * The saved reference for a public song id: from the library, or from a saved list for a song the library
 * doesn't have right now (so it can still be unfavorited or moved between lists).
 */
function refFor(songId: string): SongRef | undefined {
  const usdb = /^usdb:(\d{1,10})$/.exec(songId);
  const local = usdb ? undefined : songsStore.songsByHash().get(songId);
  const entry = usdb
    ? libraryStore.resolve({ source: "usdb", songId: Number(usdb[1]), artist: "", title: "" })
    : local && libraryStore.resolve(reference(local));
  if (entry && queueSongId(entry.ref) === songId) return entry.ref;
  const saved = [...collectionsStore.favorites(), ...collectionsStore.playlists().flatMap((list) => list.songs)];
  return saved.find((ref) => publicId(ref) === songId || queueSongId(ref) === songId);
}

const ok = (extra: Omit<Extract<LibraryResult, { ok: true }>, "ok"> = {}): LibraryResult => ({ ok: true, ...extra });

/** Everything here changes the TV's library or queue: full control only, checked on every action. */
export function dispatchLibrary(userId: string, action: LibraryAction): LibraryResult {
  if (!member(userId) || !fullControl(userId)) return NOT_ALLOWED;
  switch (action.type) {
    case "favorite": {
      const ref = refFor(action.songId);
      if (!ref) return STALE;
      // Already as asked: another phone or the TV got there first.
      if (collectionsStore.favorite(ref) !== action.favorite) collectionsStore.toggleFavorite(ref);
      return OK;
    }
    case "playlist.add": {
      const ref = refFor(action.songId);
      if (!ref || !collectionsStore.playlist(action.playlist)) return STALE;
      collectionsStore.add(action.playlist, [ref]);
      return OK;
    }
    case "playlist.remove": {
      // By song, not by row: the phone may still show an older order.
      const index = collectionsStore
        .playlist(action.playlist)
        ?.songs.findIndex((ref) => publicId(ref) === action.songId || queueSongId(ref) === action.songId);
      if (index === undefined || index < 0) return STALE;
      collectionsStore.removeAt(action.playlist, index);
      return OK;
    }
    case "playlist.create": {
      const ref = action.songId === undefined ? undefined : refFor(action.songId);
      if (action.songId !== undefined && !ref) return STALE;
      // Same rules as the TV: a unique name that isn't empty.
      const id = collectionsStore.create(action.name, ref ? [ref] : []);
      return id ? ok({ playlist: id }) : UNAVAILABLE;
    }
    case "playlist.queue": {
      const playlist = collectionsStore.playlist(action.playlist);
      if (!playlist) return STALE;
      const refs = playableRefs(playlistSlots(playlist, libraryStore));
      if (!refs.length) return UNAVAILABLE;
      return ok({ added: queueStore.addMany(refs) });
    }
    case "queue.start": {
      const starter = queueStarter();
      if (!starter) return NOT_ALLOWED;
      if (!singerSpots().length) return UNAVAILABLE;
      if (action.medley) {
        if (queueStore.state().current || queueStore.medleySongs().length < 2) return UNAVAILABLE;
        void starter.medley();
      } else {
        if (!queueStore.next()) return UNAVAILABLE;
        void starter.next();
      }
      return OK;
    }
    case "requests":
      lobbyStore.setRequestMode(action.mode);
      return OK;
  }
}
