import {
  LIBRARY_FILTER_IDS,
  type LibraryAction,
  type LibraryPage,
  type LibraryPageFilters,
  type LibraryPageResult,
  type LibraryResult,
  type LibrarySong,
  type LibraryState,
} from "@tuneperfect/webrtc/contracts/game";

import { playableRefs, playlistSlots } from "~/components/playlists/slots";
import { DEFAULT_FILTERS, type SongFilters } from "~/hooks/use-song-filter";
import { t } from "~/lib/i18n";
import { groupVersions, reference } from "~/lib/library/catalog";
import {
  filterFields,
  filterPredicates,
  filterValue,
  matchAll,
  poolSorts,
  sortSongs,
  withFilterValue,
} from "~/lib/library/song-filter";
import { type LibraryEntry, songKey, type SongPool, type SongRef } from "~/lib/library/types";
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

export function watchLibrary(userId: string, signal?: AbortSignal) {
  // oxlint-disable-next-line solid/reactivity -- watchState tracks it in its own root
  return watchState(() => stateFor(userId), { signal });
}

/** A page's filters in the song select's form. */
const songFilters = (filters: LibraryPageFilters = {}): SongFilters =>
  LIBRARY_FILTER_IDS.reduce((all, id) => withFilterValue(all, id, filters[id] ?? null), { ...DEFAULT_FILTERS });

const POOLS = new Set<string>(["local", "mixed", "usdb", "favorites", "recent"]);
const poolOf = (source: string): SongPool | undefined =>
  POOLS.has(source) || playlistId(source) ? (source as SongPool) : undefined;

/**
 * A source's songs as the TV's song select lists them. Saved lists (favorites, playlists) also keep songs the library
 * can't find right now (an unplugged drive), with what the list saved about them, so phones can still remove them.
 */
function sourceEntries(pool: SongPool): LibraryEntry[] {
  const id = playlistId(pool);
  const refs =
    id !== undefined
      ? collectionsStore.playlist(id)?.songs
      : pool === "favorites"
        ? collectionsStore.favorites()
        : undefined;
  if (!refs) return libraryStore.entries(pool);
  const entries = new Map<string, LibraryEntry>();
  for (const ref of refs) {
    const entry = libraryStore.resolve(ref) ?? {
      key: songKey(ref),
      ref,
      title: ref.title,
      artist: ref.artist,
      coverUrl: null,
    };
    if (!entries.has(entry.key)) entries.set(entry.key, entry);
  }
  return [...entries.values()];
}

/**
 * One page of any source the TV's song select has (local, USDB, mixed, favorites, recently played, a playlist): all
 * of it without a query, else the songs matching it, filtered and sorted like the song select does it. Without a sort
 * the source has, its default one (a saved list's own order). Searched again for each page, so a phone never needs
 * more than the page it shows. The first page also lists the source's sorts and filters, so a phone can offer them.
 */
export function pageLibrary(userId: string, input: LibraryPage): LibraryPageResult {
  const pool = poolOf(input.source);
  const list = pool && playlistId(pool);
  // Not in the lobby, or a source that isn't there (a deleted playlist): nothing, not even its filters.
  if (!member(userId) || !pool || (list !== undefined && !collectionsStore.playlist(list)))
    return { total: 0, songs: [] };
  const all = sourceEntries(pool);
  const filters = songFilters(input.filters);
  const sorts = poolSorts(pool);
  const sort = sorts.find((option) => option === input.sort) ?? sorts[0]!;
  // Sort the whole source (cached per list), then filter: the order stays the same while typing.
  const predicates = filterPredicates<LibraryEntry>(filters, libraryStore.voiceCount);
  const query = input.query.trim();
  if (query) {
    const keys = libraryStore.searchKeys(pool, query, "all");
    predicates.push((entry) => keys.has(entry.key));
  }
  const matches = matchAll(sortSongs(all, sort), predicates);
  // Like the song select: a song both on this computer and on USDB shows once.
  const entries = pool === "mixed" ? groupVersions(matches).visible : matches;
  return {
    total: entries.length,
    songs: entries.slice(input.offset, input.offset + input.limit).map((entry) => row(entry.ref, entry)),
    ...(input.offset === 0
      ? {
          sort,
          sorts: sorts.map((value) => ({ value, label: t(`sing.sort.${value}`) })),
          fields: filterFields(all).map((field) => ({ ...field, value: filterValue(filters, field.id) })),
        }
      : {}),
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
