import { playlistIdOf } from "@tuneperfect/webrtc/contracts/game";

import type { SongFilters, SongLike, SongTypeFilter, SortOption } from "~/hooks/use-song-filter";
import { t } from "~/lib/i18n";
import type { SongPool } from "~/lib/library/types";
import { facetKeys, formatDecade, getFacets, normalizeText, typeLabel } from "~/lib/utils/song-facets";

/**
 * The song select's sorting and filtering as plain functions, shared by the TV's browser (`useSongFilter`) and the
 * phones' USDB pages, so both list the same songs in the same order.
 */

/** The orders a pool can be sorted in, its default first. */
export const poolSorts = (pool: SongPool): SortOption[] =>
  pool === "usdb"
    ? ["views", "artist", "title", "year"]
    : pool === "recent" || playlistIdOf(pool) !== undefined
      ? ["order", "artist", "title", "year"]
      : ["artist", "title", "year", "date"];

const collator = new Intl.Collator(undefined, { sensitivity: "base" });

/** Collation rank of each item's key (equal keys share a rank), so sorting compares integers. */
function collationRanks<T>(items: T[], key: (item: T) => string): Int32Array {
  const keys = items.map(key);
  const order = keys.map((_, index) => index).toSorted((a, b) => collator.compare(keys[a]!, keys[b]!));
  const ranks = new Int32Array(items.length);
  let rank = 0;
  for (let i = 0; i < order.length; i++) {
    if (i > 0 && collator.compare(keys[order[i - 1]!]!, keys[order[i]!]!) !== 0) rank++;
    ranks[order[i]!] = rank;
  }
  return ranks;
}

/** Everything the sort options compare, computed once per library. */
interface SortKeys {
  artist: Int32Array;
  title: Int32Array;
  year: Float64Array;
  createdAt: Float64Array;
  views: Float64Array;
}

function computeSortKeys(items: SongLike[]): SortKeys {
  return {
    artist: collationRanks(items, (item) => item.artist),
    title: collationRanks(items, (item) => item.title),
    year: Float64Array.from(items, (item) => item.year ?? 0),
    createdAt: Float64Array.from(items, (item) => item.createdAt ?? 0),
    views: Float64Array.from(items, (item) => item.views ?? 0),
  };
}

// The library array only changes when songs are (re)loaded, but the browser is rebuilt on every
// visit: keep its sort keys and sorted orders per array, so entering the song select doesn't
// re-collate tens of thousands of titles each time.
const sortCache = new WeakMap<readonly SongLike[], { keys: SortKeys; sorted: Map<SortOption, readonly SongLike[]> }>();

/**
 * `items` in the order of `sortOption`; name ties fall back to artist, then title. Cached per array, so sort the
 * whole library and filter the result rather than sorting each filtered list.
 */
export function sortSongs<T extends SongLike>(items: T[], sortOption: SortOption): T[] {
  if (sortOption === "order") return items;
  let entry = sortCache.get(items);
  if (!entry) {
    entry = { keys: computeSortKeys(items), sorted: new Map() };
    sortCache.set(items, entry);
  }
  let sorted = entry.sorted.get(sortOption);
  if (!sorted) {
    sorted = sortedIndices(entry.keys, sortOption).map((index) => items[index]!);
    entry.sorted.set(sortOption, sorted);
  }
  return sorted as T[];
}

function sortedIndices(keys: SortKeys, sortOption: SortOption): number[] {
  const { artist, title, year, createdAt, views } = keys;
  const byName = (a: number, b: number) => artist[a]! - artist[b]! || title[a]! - title[b]!;
  const compare: (a: number, b: number) => number =
    sortOption === "title"
      ? (a, b) => title[a]! - title[b]! || artist[a]! - artist[b]!
      : sortOption === "year"
        ? (a, b) => year[a]! - year[b]! || byName(a, b)
        : sortOption === "date"
          ? (a, b) => createdAt[b]! - createdAt[a]! || byName(a, b)
          : sortOption === "views"
            ? (a, b) => views[b]! - views[a]! || byName(a, b)
            : byName;
  return Array.from(artist, (_, index) => index).toSorted(compare);
}

/**
 * A test per active library filter (none while all are off). `voiceCount` overrides the song's own, for online songs
 * whose parts are only known once their chart loaded.
 */
export function filterPredicates<T extends SongLike>(
  filters: SongFilters,
  voiceCount?: (song: T) => number | null | undefined,
): ((song: T) => boolean)[] {
  const predicates: ((song: T) => boolean)[] = [];

  if (filters.type !== "all") {
    const duet = filters.type === "duet";
    predicates.push((song) => {
      const count = voiceCount ? voiceCount(song) : song.voiceCount;
      return count != null && (duet ? count > 1 : count === 1);
    });
  }

  if (filters.decade !== null) {
    const decade = filters.decade;
    predicates.push((song) => song.year != null && Math.floor(song.year / 10) * 10 === decade);
  }

  for (const facet of ["genre", "language", "edition"] as const) {
    const value = filters[facet];
    if (value === null) continue;
    const needle = normalizeText(value);
    predicates.push((song) => facetKeys(song)[facet].includes(needle));
  }

  return predicates;
}

/** The songs every predicate accepts, in their order (the list itself when there are none). */
export function matchAll<T>(songs: T[], predicates: ((song: T) => boolean)[]): T[] {
  if (predicates.length === 0) return songs;
  return songs.filter((song) => predicates.every((predicate) => predicate(song)));
}

type FilterId = keyof SongFilters;

/** A filter's value as a string (what phones get too): null while it's off. */
export const filterValue = (filters: SongFilters, id: FilterId): string | null => {
  const value = filters[id];
  if (id === "type") return value === "all" ? null : String(value);
  return value === null ? null : String(value);
};

/** `filters` with filter `id` set to `value`, from `filterValue`'s form. */
export const withFilterValue = (filters: SongFilters, id: FilterId, value: string | null): SongFilters => {
  if (id === "type") return { ...filters, type: (value ?? "all") as SongTypeFilter };
  if (id === "decade") return { ...filters, decade: value === null ? null : Number(value) };
  return { ...filters, [id]: value };
};

export const filterValueLabel = (id: FilterId, value: string) =>
  id === "type" ? typeLabel(value as SongTypeFilter) : id === "decade" ? formatDecade(Number(value)) : value;

/**
 * The filters `songs` offer, with their values (not "off"). Type always; the others only when some
 * song has a value for them.
 */
export const filterFields = (songs: SongLike[]) => {
  const facets = getFacets(songs);
  const fields: { id: FilterId; label: string; values: string[] }[] = [
    { id: "type", label: t("sing.filter.type"), values: ["solo", "duet"] },
    { id: "decade", label: t("sing.filter.decade"), values: facets.decades.map(String) },
    { id: "genre", label: t("sing.filter.genre"), values: facets.genres },
    { id: "language", label: t("sing.filter.language"), values: facets.languages },
    { id: "edition", label: t("sing.filter.edition"), values: facets.editions },
  ];
  return fields
    .filter((field) => field.values.length > 0)
    .map(({ id, label, values }) => ({
      id,
      label,
      options: values.map((value) => ({ value, label: filterValueLabel(id, value) })),
    }));
};
