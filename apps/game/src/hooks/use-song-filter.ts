import { debounce } from "@solid-primitives/scheduled";
import MiniSearch from "minisearch";
import { type Accessor, createEffect, createMemo, createSignal, untrack } from "solid-js";

import { filterPredicates, matchAll, sortSongs } from "~/lib/library/song-filter";
import { normalizeText } from "~/lib/utils/song-facets";

export type SortOption = "artist" | "title" | "year" | "date" | "views" | "order";
export type SearchFieldScope = "all" | "artist" | "title" | "year" | "genre" | "language" | "edition" | "creator";

export type SongTypeFilter = "all" | "solo" | "duet";

export interface SongFilters {
  type: SongTypeFilter;
  decade: number | null;
  genre: string | null;
  language: string | null;
  edition: string | null;
}

export const DEFAULT_FILTERS: SongFilters = {
  type: "all",
  decade: null,
  genre: null,
  language: null,
  edition: null,
};

export const countActiveFilters = (filters: SongFilters): number => {
  let count = 0;
  if (filters.type !== "all") count++;
  if (filters.decade !== null) count++;
  if (filters.genre !== null) count++;
  if (filters.language !== null) count++;
  if (filters.edition !== null) count++;
  return count;
};

/** Common shape for any song-like object that can be filtered/sorted. */
export interface SongLike {
  artist: string;
  title: string;
  year?: number | null;
  views?: number | null;
  /** File creation date in ms since epoch. Present on LocalSong; absent on online entries. */
  createdAt?: number | null;
  genre?: string | string[] | null;
  language?: string | string[] | null;
  edition?: string | string[] | null;
  creator?: string | string[] | null;
  /** Number of sung parts; more than one is a duet. Online rows have no count until their chart loads. */
  voiceCount?: number | null;
}

const SEARCH_FIELDS = ["title", "artist", "genre", "language", "edition", "creator"] as const;

const defaultTokenize = MiniSearch.getDefault("tokenize") as (text: string, fieldName?: string) => string[];
const APOSTROPHES = /['’`ʼ]/g;

/** Accent-insensitive full-text index over the searchable song fields. Build it once per library. */
export function createSongSearchIndex<T extends SongLike>(items: T[], idField: keyof T & string): MiniSearch<T> {
  const index = new MiniSearch<T>({
    fields: [...SEARCH_FIELDS],
    idField,
    storeFields: [],
    extractField: (document, fieldName) => {
      const value = document[fieldName as keyof T];
      return Array.isArray(value) ? value.join(" ") : (value as string | undefined);
    },
    // "Don't" is one word ("dont"), not "don" and "t": every word of a query has to match, so a
    // split word would make "dont stop" find nothing. Queries go through the same tokenizer.
    tokenize: (text) => defaultTokenize(text.replace(APOSTROPHES, ""), undefined),
    processTerm: normalizeText,
  });
  index.addAll(items);
  return index;
}

/**
 * Brings an index built over `previous` up to date with `current`:
 * removes the items that left and adds the new ones (items are compared by identity, so an edited
 * item is a new object). Costs about as much as the items that changed.
 */
export function updateSongSearchIndex<T>(index: MiniSearch<T>, previous: readonly T[], current: readonly T[]) {
  const before = new Set(previous);
  const after = new Set(current);
  // Removals first: an edited item comes back under the same id.
  for (const item of previous) {
    if (!after.has(item)) index.remove(item);
  }
  for (const item of current) {
    if (!before.has(item)) index.add(item);
  }
}

/** Ids of the songs matching `query`, in `scope` (any search field but the year). */
export function searchSongIds<T>(index: MiniSearch<T>, query: string, scope: Exclude<SearchFieldScope, "year">) {
  const results = index.search(query, {
    fields: scope === "all" ? undefined : [scope],
    // Every word has to match (in any field), so "queen bohemian" narrows down instead of listing
    // every Queen song and everything "bohemian".
    combineWith: "AND",
    fuzzy: 0.1,
    prefix: true,
  });
  return new Set(results.map((result) => String(result.id)));
}

/** Search queries are only debounced for libraries this large. */
const DEBOUNCE_THRESHOLD = 1000;

interface UseSongFilterOptions<T extends SongLike> {
  items: Accessor<T[]>;
  getId: (item: T) => string;
  voiceCount?: (item: T) => number | undefined;
  searchKeys: (query: string, scope: Exclude<SearchFieldScope, "year">) => Set<string>;
  sortOption: Accessor<SortOption>;
  searchQuery: Accessor<string>;
  searchFieldScope: Accessor<SearchFieldScope>;
  filters: Accessor<SongFilters>;
}

/**
 * Sorts the library once per sort option, then filters the sorted list, so
 * typing and changing filters never re-sort. Results keep the sort order.
 * `flush` applies a query still waiting for the debounce, e.g. when the search closes.
 */
export function useSongFilter<T extends SongLike>(
  options: UseSongFilterOptions<T>,
): Accessor<T[]> & { flush: () => void } {
  // The query typing into a large library settled on. Starts from the current query: a browser that keeps its search
  // must not flash unfiltered.
  const [settledQuery, setSettledQuery] = createSignal(untrack(options.searchQuery));

  // oxlint-disable-next-line solid/reactivity
  const debouncedSetQuery = debounce(setSettledQuery, 500);

  // Only a change across the threshold re-runs the effect below (re-applying the same query), not every rescan.
  const large = createMemo(() => options.items().length > DEBOUNCE_THRESHOLD);

  createEffect(
    () => ({ query: options.searchQuery(), large: large() }),
    ({ query, large }) => {
      if (query.trim() && large) {
        debouncedSetQuery(query);
      } else {
        debouncedSetQuery.clear();
        setSettledQuery(query);
      }
    },
    { defer: true },
  );
  // Clearing applies at once, and so does everything in a small library (in the same update as the query, not a
  // copy one flush behind). Only typing into a large library waits.
  const searchQuery = createMemo(() => {
    const query = options.searchQuery();
    return query.trim() && large() ? settledQuery() : query;
  });

  const sortedItems = createMemo(() => sortSongs(options.items(), options.sortOption()));

  const results = createMemo(() => {
    const songs = sortedItems();
    const filters = options.filters();
    const query = searchQuery().trim();
    const scope = options.searchFieldScope();

    // Library filters apply independently of the text search.
    const predicates = filterPredicates<T>(filters, options.voiceCount);

    if (query) {
      if (scope === "year") {
        const year = Number.parseInt(query, 10);
        if (Number.isNaN(year)) return [];
        predicates.push((song) => song.year === year);
      } else {
        const ids = options.searchKeys(query, scope);
        predicates.push((song) => ids.has(options.getId(song)));
      }
    }

    return matchAll(songs, predicates);
  });
  const flush = () => {
    debouncedSetQuery.clear();
    setSettledQuery(untrack(options.searchQuery));
  };
  return Object.assign(results, { flush });
}
