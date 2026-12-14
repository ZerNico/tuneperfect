import type { SongSummary } from "@tuneperfect/webrtc/contracts/game";
import MiniSearch from "minisearch";
import { type Accessor, createEffect, createMemo, createSignal } from "solid-js";

const SEARCH_FIELDS = ["title", "artist"] as const;

/** Big libraries search after a short pause in typing, small ones on every key. */
const DEBOUNCE_FROM = 500;
const DEBOUNCE_MS = 300;

// Remove diacritics for accent-insensitive search (é -> e, ö -> o)
const normalizeText = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

interface UseSongSearchOptions {
  /** The library in any order: the index only depends on what's in it, so sorting doesn't rebuild it. */
  songs: Accessor<SongSummary[]>;
  searchQuery: Accessor<string>;
}

/** The songs matching the search, best match first; `null` while there's nothing to search for. */
export function useSongSearch(options: UseSongSearchOptions): Accessor<SongSummary[] | null> {
  const [query, setQuery] = createSignal("");

  // A newer query (or a library small enough not to wait) cancels the pending one.
  createEffect(
    () => ({ query: options.searchQuery().trim(), debounce: options.songs().length > DEBOUNCE_FROM }),
    (next) => {
      if (!next.debounce || !next.query) {
        setQuery(next.query);
        return;
      }
      const timer = setTimeout(() => setQuery(next.query), DEBOUNCE_MS);
      return () => clearTimeout(timer);
    },
  );

  const index = createMemo(() => {
    const search = new MiniSearch<SongSummary>({
      fields: [...SEARCH_FIELDS],
      idField: "hash",
      storeFields: [],
      processTerm: (term) => normalizeText(term),
    });
    search.addAll(options.songs());
    return search;
  });
  const byHash = createMemo(() => new Map(options.songs().map((song) => [song.hash, song])));

  return createMemo(() => {
    const current = query();
    if (!current) return null;
    const ranked = index().search(current, { fuzzy: 0.2, prefix: true, combineWith: "AND" });
    return ranked.flatMap((result) => byHash().get(result.id) ?? []);
  });
}
