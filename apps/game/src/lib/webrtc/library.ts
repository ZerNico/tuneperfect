import {
  LIBRARY_FILTER_IDS,
  LIBRARY_FILTER_MAX_LENGTH,
  type LibraryAction,
  type LibraryPage,
  type LibraryPageFilters,
  type LibraryPageResult,
  type LibraryResult,
  type LibrarySong,
  type LibraryState,
  playlistIdOf,
  playlistSource,
} from "@tuneperfect/webrtc/contracts/game";

import { DEFAULT_FILTERS, type SongFilters } from "~/hooks/use-song-filter";
import { t } from "~/lib/i18n";
import { groupVersions } from "~/lib/library/catalog";
import {
  filterFields,
  filterPredicates,
  filterValue,
  matchAll,
  poolSorts,
  sortSongs,
  withFilterValue,
} from "~/lib/library/song-filter";
import { currentSongId, matchesSongId, resolveSongId } from "~/lib/library/song-id";
import { BUILT_IN_POOLS, type LibraryEntry, songIdOf, songKey, type SongPool, type SongRef } from "~/lib/library/types";
import { singerSpots } from "~/lib/phone-mic/spots";
import { queuePlaylist } from "~/lib/queue/playlist";
import { queueStarter } from "~/lib/queue/remote-start";
import { NOT_ALLOWED, OK, STALE, UNAVAILABLE } from "~/lib/remote";
import { canControl, isMember } from "~/lib/remote/access";
import { watchState } from "~/lib/utils/watch-state";
import { phoneCover } from "~/lib/webrtc/cover";
import { collectionsStore } from "~/stores/collections";
import { libraryStore } from "~/stores/library";
import { lobbyStore } from "~/stores/lobby";
import { queueStore } from "~/stores/queue-state";

/** Favorites sent for the hearts. More than anyone keeps, but never an unbounded list. */
const FAVORITES_LIMIT = 1000;

const row = (ref: SongRef, entry = libraryStore.resolve(ref)): LibrarySong => ({
  songId: songIdOf(entry?.ref ?? ref),
  title: entry?.title ?? ref.title,
  artist: entry?.artist ?? ref.artist,
  available: !!entry && libraryStore.playable(entry),
  ...(entry?.year ? { year: entry.year } : {}),
  ...phoneCover(entry),
});
/**
 * Why a full-control phone can't start the queue (or a medley of it) on the TV right now, nothing when it can. Same
 * checks as the TV's own buttons, so a phone only offers what starting would do.
 */
function startProblem(medley: boolean) {
  if (!queueStarter()) return NOT_ALLOWED;
  // Without a mic or phone spot the TV would refuse to start (and say why on screen).
  if (!singerSpots().length) return UNAVAILABLE;
  if (medley ? queueStore.state().current || queueStore.medleySongs().length < 2 : !queueStore.next())
    return UNAVAILABLE;
}

function stateFor(userId: string): LibraryState {
  if (!isMember(userId)) return { full: false, sources: [], favorites: [], canStart: false, canMedley: false };
  const full = canControl(userId);
  return {
    full,
    sources: [
      {
        id: "favorites",
        kind: "favorites",
        name: "",
        count: collectionsStore.favorites().length,
        revision: collectionsStore.revision("favorites"),
      },
      {
        id: "recent",
        kind: "recent",
        name: "",
        count: libraryStore.entries("recent").length,
        revision: collectionsStore.revision("recent"),
      },
      ...collectionsStore.playlists().map((list) => ({
        id: playlistSource(list.id),
        kind: "playlist" as const,
        name: list.name,
        count: list.songs.length,
        revision: collectionsStore.revision(playlistSource(list.id)),
      })),
    ],
    favorites: full ? collectionsStore.favorites().slice(0, FAVORITES_LIMIT).map(currentSongId) : [],
    requestMode: full ? lobbyStore.requestMode() : undefined,
    canStart: full && !startProblem(false),
    canMedley: full && !startProblem(true),
  };
}

export function watchLibrary(userId: string, signal?: AbortSignal) {
  // oxlint-disable-next-line solid/reactivity -- watchState tracks it in its own root
  return watchState(() => stateFor(userId), { signal });
}

/** A page's filters in the song select's form. */
const songFilters = (filters: LibraryPageFilters = {}): SongFilters =>
  LIBRARY_FILTER_IDS.reduce((all, id) => withFilterValue(all, id, filters[id] ?? null), { ...DEFAULT_FILTERS });

const POOLS = new Set<string>(BUILT_IN_POOLS);
const poolOf = (source: string): SongPool | undefined =>
  POOLS.has(source) || playlistIdOf(source) ? (source as SongPool) : undefined;

/**
 * A source's songs as the TV's song select lists them. Saved lists (favorites, playlists) also keep songs the library
 * can't find right now (an unplugged drive), with what the list saved about them, so phones can still remove them.
 */
function sourceEntries(pool: SongPool): LibraryEntry[] {
  const id = playlistIdOf(pool);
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

// Scrolling without a search or filter pages through the same sorted list: group it once, not for every page.
const grouped = new WeakMap<readonly LibraryEntry[], LibraryEntry[]>();
function mixedVersions(matches: readonly LibraryEntry[]) {
  let visible = grouped.get(matches);
  if (!visible) {
    visible = groupVersions(matches).visible;
    grouped.set(matches, visible);
  }
  return visible;
}

/**
 * One page of any source the TV's song select has (local, USDB, mixed, favorites, recently played, a playlist): all
 * of it without a query, else the songs matching it, filtered and sorted like the song select does it. Without a sort
 * the source has, its default one (a saved list's own order). Searched again for each page, so a phone never needs
 * more than the page it shows. The first page also lists the source's sorts and filters, so a phone can offer them.
 */
export function pageLibrary(userId: string, input: LibraryPage): LibraryPageResult {
  const pool = poolOf(input.source);
  const list = pool && playlistIdOf(pool);
  // Not in the lobby, or a source that isn't there (a deleted playlist): nothing, not even its filters.
  if (!isMember(userId) || !pool || (list !== undefined && !collectionsStore.playlist(list)))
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
  const entries = pool === "mixed" ? mixedVersions(matches) : matches;
  return {
    total: entries.length,
    songs: entries.slice(input.offset, input.offset + input.limit).map((entry) => row(entry.ref, entry)),
    ...(input.offset === 0
      ? {
          sort,
          sorts: sorts.map((value) => ({ value, label: t(`sing.sort.${value}`) })),
          fields: filterFields(all).map((field) => ({
            ...field,
            // A phone couldn't send a longer value back.
            options: field.options.filter((option) => option.value.length <= LIBRARY_FILTER_MAX_LENGTH),
            value: filterValue(filters, field.id),
          })),
        }
      : {}),
  };
}

/**
 * The saved reference for a public song id: from the library, or from a saved list for a song the library
 * doesn't have right now (so it can still be unfavorited or moved between lists).
 */
function refFor(songId: string): SongRef | undefined {
  const entry = resolveSongId(songId);
  if (entry && songIdOf(entry.ref) === songId) return entry.ref;
  const saved = [...collectionsStore.favorites(), ...collectionsStore.playlists().flatMap((list) => list.songs)];
  return saved.find((ref) => matchesSongId(ref, songId));
}

const ok = (extra: Omit<Extract<LibraryResult, { ok: true }>, "ok"> = {}): LibraryResult => ({ ok: true, ...extra });

/** Everything here changes the TV's library or queue: full control only, checked on every action. */
export function dispatchLibrary(userId: string, action: LibraryAction): LibraryResult {
  if (!canControl(userId)) return NOT_ALLOWED;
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
        ?.songs.findIndex((ref) => matchesSongId(ref, action.songId));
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
      const queued = queuePlaylist(action.playlist);
      if (!queued) return STALE;
      if (!queued.playable) return UNAVAILABLE;
      return ok({ added: queued.added });
    }
    case "queue.start": {
      const problem = startProblem(action.medley);
      if (problem) return problem;
      const starter = queueStarter()!;
      void (action.medley ? starter.medley() : starter.next());
      return OK;
    }
    case "requests":
      lobbyStore.setRequestMode(action.mode);
      return OK;
  }
}
