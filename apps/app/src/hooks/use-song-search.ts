import {
  type GameClient,
  type QueueSong,
  SEARCH_MAX_LENGTH,
  type SongSummary,
} from "@tuneperfect/webrtc/contracts/game";
import MiniSearch from "minisearch";
import { type Accessor, createMemo, from } from "solid-js";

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
  const text = createMemo(() => options.searchQuery().trim());
  const large = createMemo(() => options.songs().length > DEBOUNCE_FROM);
  const query = createMemo<string>((previous) => {
    const term = text();
    if (!term || !large()) return term;
    // Keep the last matches while typing. A newer term or smaller library closes this timer.
    return from<string>((next) => {
      next(previous ?? "");
      const timer = setTimeout(() => next(term), DEBOUNCE_MS);
      return () => clearTimeout(timer);
    });
  });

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

/** Legacy online search. Never display results from an old query or connection. */
export function useOnlineSearch(client: Accessor<GameClient>, search: Accessor<string>) {
  const text = createMemo(() => search().slice(0, SEARCH_MAX_LENGTH));
  return createMemo<QueueSong[] | undefined>(() => {
    const game = client();
    const query = text();
    return from<QueueSong[] | undefined>((next) => {
      next(undefined);
      const controller = new AbortController();
      const timer = setTimeout(() => {
        void game.queue.search({ query }, { signal: controller.signal }).then(next, () => next([]));
      }, 250);
      return () => {
        clearTimeout(timer);
        controller.abort();
      };
    });
  });
}
