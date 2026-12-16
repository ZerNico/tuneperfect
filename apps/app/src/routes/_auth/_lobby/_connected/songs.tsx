import { useQuery } from "@tanstack/solid-query";
import { createFileRoute } from "@tanstack/solid-router";
import type { GameClient, SongSummary } from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createMemo, createSignal, For, Loading, onSettled, Show, snapshot } from "solid-js";
import IconArrowClockwise from "~icons/ph/arrow-clockwise-bold";
import IconCaret from "~icons/ph/caret-down-bold";
import IconMagnifyingGlass from "~icons/ph/magnifying-glass-bold";
import IconMusicNotes from "~icons/ph/music-notes-fill";
import IconX from "~icons/ph/x-bold";

import PageHeader from "~/components/page-header";
import { OptionSheet } from "~/components/remote/extras";
import SongCover from "~/components/song-cover";
import { LibrarySongs, PlaylistSheet, QueueControls, SongActions } from "~/components/song-library";
import { OnlineRequests, RequestButton, SongQueue } from "~/components/song-queue";
import Button from "~/components/ui/button";
import { useGameClient } from "~/contexts/game-client";
import { useSongSearch } from "~/hooks/use-song-search";
import { cn } from "~/lib/cn";
import { songsQueryOptions } from "~/lib/game-query";
import { t } from "~/lib/i18n";
import { createLibrary, LibraryContext } from "~/lib/library";
import { createQueue, QueueContext } from "~/lib/queue";
import { HEADER_HEIGHT, setStuckBarHeight } from "~/lib/top-bar";
import { createWindowVirtualizer } from "~/lib/virtual";

export const Route = createFileRoute("/_auth/_lobby/_connected/songs")({
  component: SongsComponent,
});

type SortOption = "artist" | "title" | "year" | "newest";
const SORT_OPTIONS: SortOption[] = ["artist", "title", "year", "newest"];
const SORT_STORAGE_KEY = "songs-sort";
/** The source picker's "New playlist" entry; never a source id. */
const NEW_PLAYLIST = "new";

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

/** The game's song library; the game client comes from the connected layout. */
function SongsComponent() {
  const gameClient = useGameClient();
  const queue = createQueue();
  const library = createLibrary();
  const [view, setView] = createSignal<"songs" | "queue">("songs");
  const [source, setSource] = createSignal("local");
  const [picker, setPicker] = createSignal(false);
  // Local and USDB, then the TV's favorites, recently played and playlists (only games with the library send those).
  const sources = createMemo(() => [
    { value: "local", label: t("queue.local") },
    ...(queue.state()?.online ? [{ value: "usdb", label: "USDB" }] : []),
    ...(library.state()?.sources ?? []).map((item) => ({
      value: item.id,
      label: item.kind === "playlist" ? item.name : t(`library.${item.kind}`),
    })),
  ]);
  // A source that's gone (USDB went offline, a deleted playlist) falls back to the local songs.
  const activeSource = () =>
    queue.supported() && sources().some((item) => item.value === source()) ? source() : "local";
  const showingQueue = () => queue.supported() && view() === "queue";
  const online = () => !showingQueue() && activeSource() === "usdb";
  const collection = () => (!showingQueue() && !["local", "usdb"].includes(activeSource()) ? activeSource() : null);
  const local = () => !showingQueue() && activeSource() === "local";
  const sourceLabel = () => sources().find((item) => item.value === activeSource())?.label ?? "";
  const songsQuery = useQuery(() => songsQueryOptions(gameClient()));

  const [searchQuery, setSearchQuery] = createSignal("");
  // Remembered on this phone across visits.
  const storedSort = localStorage.getItem(SORT_STORAGE_KEY) as SortOption | null;
  const [sort, setSortSignal] = createSignal<SortOption>(
    storedSort && SORT_OPTIONS.includes(storedSort) ? storedSort : "artist",
  );
  const setSort = (option: SortOption) => {
    setSortSignal(option);
    localStorage.setItem(SORT_STORAGE_KEY, option);
  };

  // The whole list as one plain value. Sorting and searching go through every song anyway, so following each of
  // their fields (thousands, the query's data is fine-grained) would cost more than redoing them on a new list.
  const songs = createMemo(() => {
    void songsQuery.dataUpdatedAt;
    return snapshot(songsQuery.data);
  });

  // While the search bar is stuck under the header, the header's backdrop grows to cover it (one layer,
  // no seam). A marker just above the bar leaves the area under the header exactly when the bar sticks.
  const [marker, setMarker] = createSignal<HTMLDivElement>();
  const [bar, setBar] = createSignal<HTMLDivElement>();
  const [stuck, setStuck] = createSignal(false);
  const [barHeight, setBarHeight] = createSignal(0);
  onSettled(() => {
    const markerElement = marker();
    const barElement = bar();
    if (!markerElement || !barElement) return;

    const intersection = new IntersectionObserver(([entry]) => setStuck(!!entry && !entry.isIntersecting), {
      rootMargin: `-${HEADER_HEIGHT}px 0px 0px 0px`,
    });
    intersection.observe(markerElement);
    // The sort chips hide while searching, so the bar's height changes.
    const resize = new ResizeObserver(() => setBarHeight(barElement.offsetHeight));
    resize.observe(barElement);

    return () => {
      intersection.disconnect();
      resize.disconnect();
      setStuckBarHeight(0);
    };
  });
  // A block, not the setter itself: an effect's second function may only return a cleanup.
  createEffect(
    () => (stuck() ? barHeight() : 0),
    (height) => {
      setStuckBarHeight(height);
    },
  );

  return (
    <QueueContext value={queue}>
      <LibraryContext value={library}>
        <main class="mx-auto flex w-full max-w-md grow flex-col px-6 pt-4">
          <PageHeader
            back={{ to: "/", label: t("lobby.title") }}
            title={t("songs.title")}
            // Only once loaded: reading the list before would hold the whole page back.
            tag={!songsQuery.isPending && !songsQuery.isLoadingError ? String(songsQuery.data.length) : undefined}
            action={
              <button
                type="button"
                aria-label={t("songs.refresh")}
                class="flex size-11 cursor-pointer items-center justify-center rounded-[12px] bg-white/8 text-xl transition-colors hover:bg-white/12 disabled:opacity-50"
                disabled={songsQuery.isFetching}
                onClick={() => void songsQuery.refetch()}
              >
                <IconArrowClockwise class={{ "animate-spin": songsQuery.isFetching }} />
              </button>
            }
          />

          <div ref={setMarker} aria-hidden="true" />
          <div ref={setBar} class="sticky top-16 z-6 flex flex-col gap-3 pt-1 pb-3">
            <Show when={queue.supported()}>
              <div class="grid grid-cols-2 gap-1.5">
                {/* The songs' source: a tap picks another one, or comes back to it from Up next. */}
                <button
                  type="button"
                  class={cn(
                    "flex h-11 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-bold",
                    showingQueue() ? "bg-white/8 text-white/65" : "gradient-accent text-white",
                  )}
                  aria-label={`${t("library.source")}: ${sourceLabel()}`}
                  aria-haspopup="dialog"
                  onClick={() => {
                    if (showingQueue()) {
                      setView("songs");
                      window.scrollTo(0, 0);
                    } else setPicker(true);
                  }}
                >
                  <span class="truncate">{sourceLabel()}</span>
                  <IconCaret class="shrink-0 opacity-70" />
                </button>
                <button
                  type="button"
                  class={cn(
                    "h-11 min-w-0 cursor-pointer truncate rounded-xl px-2 text-sm font-bold",
                    showingQueue() ? "gradient-accent text-white" : "bg-white/8 text-white/65",
                  )}
                  aria-pressed={showingQueue() ? "true" : "false"}
                  onClick={() => {
                    setView("queue");
                    window.scrollTo(0, 0);
                  }}
                >
                  {`${t("queue.upNext")} · ${queue.state()?.count ?? 0}`}
                </button>
              </div>
            </Show>
            <Show when={!showingQueue()}>
              <label class="flex h-11 items-center gap-2 rounded-[12px] bg-white/8 px-3 focus-within:ring-2 focus-within:ring-white/40">
                <IconMagnifyingGlass class="shrink-0 text-white/45" />
                <input
                  type="search"
                  value={searchQuery()}
                  onInput={(event) => setSearchQuery(event.currentTarget.value)}
                  placeholder={t("songs.searchPlaceholder")}
                  aria-label={t("songs.searchPlaceholder")}
                  enterkeyhint="search"
                  class="h-full min-w-0 grow bg-transparent text-white placeholder:text-white/45 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
                />
                <Show when={searchQuery()}>
                  <button
                    type="button"
                    aria-label={t("songs.clearSearch")}
                    class="-mr-1 flex size-8 cursor-pointer items-center justify-center rounded-[8px] text-white/60 hover:text-white"
                    onClick={() => setSearchQuery("")}
                  >
                    <IconX />
                  </button>
                </Show>
              </label>

              <Show when={!searchQuery() && local()}>
                <div class="flex gap-1.5">
                  <For each={SORT_OPTIONS}>
                    {(option) => (
                      <button
                        type="button"
                        aria-pressed={sort() === option ? "true" : "false"}
                        class={cn("cursor-pointer rounded-[8px] px-3 py-1.5 text-sm font-bold transition-colors", {
                          "gradient-accent text-white": sort() === option,
                          "bg-white/7 text-white/60 hover:text-white": sort() !== option,
                        })}
                        onClick={() => setSort(option)}
                      >
                        {t(`songs.sort.${option}`)}
                      </button>
                    )}
                  </For>
                </div>
              </Show>
            </Show>
          </div>

          <Show when={showingQueue()}>
            <Show when={queue.state()} fallback={<SongListPlaceholder />}>
              {(state) => (
                <div class="flex flex-col gap-3">
                  <QueueControls />
                  <SongQueue state={state()} />
                </div>
              )}
            </Show>
          </Show>
          <Show when={!showingQueue() && queue.state()}>
            <p class="mb-3 text-sm text-white/60">{t(`queue.${queue.state()?.requestMode ?? "approval"}`)}</p>
          </Show>
          <Show when={online()}>
            <OnlineRequests
              query={searchQuery()}
              actions={(song) => <SongActions songId={song.songId} title={song.title} artist={song.artist} />}
            />
          </Show>
          <Show when={collection()}>{(id) => <LibrarySongs source={id()} query={searchQuery()} />}</Show>
          <Show when={local()}>
            {/* A failed refresh keeps the list it has; only a first load that failed replaces it. */}
            <Show when={songsQuery.isRefetchError}>
              <div class="mb-3 flex items-center justify-between gap-3 rounded-[12px] bg-white/7 py-2 pr-2 pl-4 text-sm">
                <p class="text-white/70">{t("songs.loadFailed")}</p>
                <Button class="h-9 px-4" onClick={() => songsQuery.refetch()}>
                  {t("error.retry")}
                </Button>
              </div>
            </Show>
            <Show
              when={!songsQuery.isLoadingError}
              fallback={
                <div class="flex flex-col items-center gap-3 rounded-[12px] bg-white/7 px-4 py-6 text-center">
                  <p class="text-white/70">{t("songs.loadFailed")}</p>
                  <Button onClick={() => void songsQuery.refetch()}>{t("error.retry")}</Button>
                </div>
              }
            >
              {/* Its own boundary: the list suspends until the game sent it, the search bar stays usable. */}
              <Loading fallback={<SongListPlaceholder />}>
                <SongResults songs={songs()} sort={sort()} searchQuery={searchQuery()} client={gameClient()} />
              </Loading>
            </Show>
          </Show>
          <PlaylistSheet />
          <Show when={picker()}>
            <OptionSheet
              title={t("library.source")}
              options={[
                ...sources(),
                ...(library.full() ? [{ value: NEW_PLAYLIST, label: `+ ${t("library.newPlaylist")}` }] : []),
              ]}
              value={activeSource()}
              onPick={(value) => {
                if (value === NEW_PLAYLIST) return library.pick(null);
                setSource(value);
                setView("songs");
                window.scrollTo(0, 0);
              }}
              onClose={() => setPicker(false)}
            />
          </Show>
        </main>
      </LibraryContext>
    </QueueContext>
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
        <div class="flex flex-col items-center gap-2 py-12 text-center text-white/50">
          <IconMusicNotes class="text-4xl" />
          <Show when={props.songs.length} fallback={<p>{t("songs.noSongs")}</p>}>
            <p>{t("songs.noResults")}</p>
          </Show>
        </div>
      }
    >
      <SongList songs={filteredSongs()} client={props.client} />
    </Show>
  );
}

function SongListPlaceholder() {
  return (
    <div class="flex flex-col gap-1">
      <For each={[0, 1, 2, 3, 4, 5]}>{() => <div class="h-16 animate-pulse rounded-[12px] bg-white/6" />}</For>
    </div>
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
    // Content above the list changes height (the sort chips hide while searching).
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
              <span class="truncate text-sm text-white/55">{row().song.artist}</span>
            </div>
            <Show when={row().song.year}>
              <span class="shrink-0 pr-1 text-sm text-white/40 tabular-nums">{row().song.year}</span>
            </Show>
            <RequestButton songId={row().song.hash} title={row().song.title} />
            <SongActions songId={row().song.hash} title={row().song.title} artist={row().song.artist} />
          </li>
        )}
      </For>
    </ul>
  );
}
