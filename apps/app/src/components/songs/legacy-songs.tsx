import { useQuery } from "@tanstack/solid-query";
import type { GameClient, SongSummary } from "@tuneperfect/webrtc/contracts/game";
import { createMemo, createSignal, For, Loading, onSettled, Show, snapshot, useContext } from "solid-js";
import IconMusicNotes from "~icons/ph/music-notes-fill";

import { LoadError } from "~/components/query-boundary";
import SongCover from "~/components/song-cover";
import { SongActions } from "~/components/song-library";
import { byline, OnlineRequests, RequestButton } from "~/components/song-queue";
import Button from "~/components/ui/button";
import EmptyState from "~/components/ui/empty-state";
import RowPlaceholders from "~/components/ui/row-placeholders";
import { useGameClient, useGameFeatures } from "~/contexts/game-client";
import { useSongSearch } from "~/hooks/use-song-search";
import { songsQueryOptions } from "~/lib/game-query";
import { t } from "~/lib/i18n";
import { LibraryContext } from "~/lib/library";
import { createWindowVirtualizer } from "~/lib/virtual";

type SortOption = "artist" | "title" | "year" | "newest";
const SORT_OPTIONS: SortOption[] = ["artist", "title", "year", "newest"];
const SORT_STORAGE_KEY = "songs-sort";

const storedSort = (): SortOption => {
  try {
    const stored = localStorage.getItem(SORT_STORAGE_KEY) as SortOption | null;
    return stored && SORT_OPTIONS.includes(stored) ? stored : "artist";
  } catch {
    return "artist";
  }
};
const storeSort = (value: string) => {
  try {
    localStorage.setItem(SORT_STORAGE_KEY, value);
  } catch {
    // Not remembered, still applied.
  }
};

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

const byArtist = (a: SongSummary, b: SongSummary) =>
  collator.compare(a.artist, b.artist) || collator.compare(a.title, b.title);

/** Same orders as the game's song select; songs without a year or date go last. */
const COMPARE: Record<SortOption, (a: SongSummary, b: SongSummary) => number> = {
  artist: byArtist,
  title: (a, b) => collator.compare(a.title, b.title) || collator.compare(a.artist, b.artist),
  year: (a, b) => (b.year ?? -Infinity) - (a.year ?? -Infinity) || byArtist(a, b),
  newest: (a, b) => (b.addedAt ?? -Infinity) - (a.addedAt ?? -Infinity) || byArtist(a, b),
};

/**
 * Older games (without the library): they send their whole local list, sorted and searched here, and search USDB for
 * the phone. Games with the library page through the local songs too, so the list is only fetched for older ones.
 */
export function createLegacySongs() {
  const gameClient = useGameClient();
  const library = useContext(LibraryContext);
  const features = useGameFeatures();
  /** Until the game said what it can (its first ping), neither list: one would replace the other. */
  const featuresKnown = () => features() !== undefined;
  const query = useQuery(() => ({
    ...songsQueryOptions(gameClient()),
    enabled: featuresKnown() && !library.supported(),
  }));
  // Remembered on this phone across visits.
  const [sort, setSortSignal] = createSignal<SortOption>(storedSort());

  // The whole list as one plain value. Sorting and searching go through every song anyway, so following each of
  // their fields (thousands, the query's data is fine-grained) would cost more than redoing them on a new list.
  const songs = createMemo(() => {
    void query.dataUpdatedAt;
    return snapshot(query.data);
  });

  return {
    query,
    featuresKnown,
    songs,
    /** Only once loaded: reading the list before would hold the whole page back. */
    count: () => (!query.isPending && !query.isLoadingError ? query.data.length : undefined),
    order: sort,
    orderOptions: () => SORT_OPTIONS.map((option) => ({ value: option, label: t(`songs.sort.${option}`) })),
    setOrder: (option: string) => {
      setSortSignal(option as SortOption);
      storeSort(option);
    },
  };
}

export type LegacySongsState = ReturnType<typeof createLegacySongs>;

/** An older game's local list (sorted or searched here) or its USDB search. */
export function LegacySongs(props: { legacy: LegacySongsState; searchQuery: string; online: boolean; local: boolean }) {
  const gameClient = useGameClient();
  return (
    <>
      <Show when={props.online}>
        <OnlineRequests
          query={props.searchQuery}
          actions={(song) => <SongActions songId={song.songId} title={song.title} artist={song.artist} />}
        />
      </Show>
      <Show when={props.local}>
        <Show when={props.legacy.featuresKnown()} fallback={<RowPlaceholders list count={6} />}>
          {/* A failed refresh keeps the list it has; only a first load that failed replaces it. */}
          <Show when={props.legacy.query.isRefetchError}>
            <div class="mb-3 flex items-center justify-between gap-3 rounded-[12px] bg-white/7 py-2 pr-2 pl-4 text-sm">
              <p class="text-white/70">{t("songs.loadFailed")}</p>
              <Button size="compact" onClick={() => props.legacy.query.refetch()}>
                {t("error.retry")}
              </Button>
            </div>
          </Show>
          <Show
            when={!props.legacy.query.isLoadingError}
            fallback={<LoadError message={t("songs.loadFailed")} onRetry={() => props.legacy.query.refetch()} />}
          >
            {/* Its own boundary: the list suspends until the game sent it, the search bar stays usable. */}
            <Loading fallback={<RowPlaceholders list count={6} />}>
              <SongResults
                songs={props.legacy.songs()}
                sort={props.legacy.order()}
                searchQuery={props.searchQuery}
                client={gameClient()}
              />
            </Loading>
          </Show>
        </Show>
      </Show>
    </>
  );
}

/** The sorted or searched songs. Under the page's loading boundary, so it only sets up once the list is there. */
function SongResults(props: { songs: SongSummary[]; sort: SortOption; searchQuery: string; client: GameClient }) {
  const sortedSongs = createMemo(() => props.songs.toSorted(COMPARE[props.sort]));
  // Searching ranks by relevance; browsing uses the chosen order.
  const searchResults = useSongSearch({ songs: () => props.songs, searchQuery: () => props.searchQuery });
  const filteredSongs = () => searchResults() ?? sortedSongs();

  return (
    <Show
      when={filteredSongs().length > 0}
      fallback={
        <EmptyState icon={<IconMusicNotes />} title={t(props.songs.length ? "songs.noResults" : "songs.noSongs")} />
      }
    >
      <SongList songs={filteredSongs()} client={props.client} />
    </Show>
  );
}

/** Row height incl. the gap; fixed, so the list never needs measuring. */
const ROW_HEIGHT = 68;

/**
 * Only the rows near the screen exist (libraries can have tens of thousands of songs). Rows are keyed by
 * song, so a row never switches songs while scrolling and its cover loads for exactly that song.
 */
function SongList(props: { songs: SongSummary[]; client: GameClient }) {
  let list: HTMLUListElement | undefined;
  // Where the list starts in the page; the virtualizer works in page coordinates.
  const [offset, setOffset] = createSignal(0);

  const virtualizer = createWindowVirtualizer(() => ({
    count: props.songs.length,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
    scrollMargin: offset(),
  }));

  const measureOffset = () => {
    if (list) setOffset(list.getBoundingClientRect().top + window.scrollY);
  };
  onSettled(() => {
    measureOffset();
    // Content above the list changes height (the sort button hides while searching, the page hides behind Up next).
    const observer = new ResizeObserver(measureOffset);
    if (list?.parentElement) observer.observe(list.parentElement);
    return () => observer.disconnect();
  });

  // The rows near the screen, with their place in the list. Keyed by song: a row never switches songs while
  // scrolling, so its cover loads for exactly that song.
  const visible = createMemo(() =>
    virtualizer.items().flatMap(({ index }) => {
      const song = props.songs[index];
      return song ? [{ song, index }] : [];
    }),
  );

  return (
    <ul ref={list} class="relative mb-4" style={{ height: `${virtualizer.totalSize()}px` }}>
      <For each={visible()} keyed={(row) => row.song.hash}>
        {(row) => (
          <li
            class="absolute inset-x-0 flex h-16 items-center gap-3 rounded-[12px] bg-white/6 p-2"
            style={{ top: `${row().index * ROW_HEIGHT}px` }}
          >
            <SongCover hash={row().song.hash} client={props.client} class="size-12 rounded-[8px]" />
            <div class="flex min-w-0 grow flex-col">
              <span class="truncate text-[16px] font-bold">{row().song.title}</span>
              <span class="truncate text-sm text-white/55">{byline(row().song.artist, row().song.year)}</span>
            </div>
            <RequestButton songId={row().song.hash} title={row().song.title} />
            <SongActions songId={row().song.hash} title={row().song.title} artist={row().song.artist} />
          </li>
        )}
      </For>
    </ul>
  );
}
