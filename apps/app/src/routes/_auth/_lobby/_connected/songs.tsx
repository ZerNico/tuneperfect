import { Dynamic } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { createFileRoute } from "@tanstack/solid-router";
import {
  type GameClient,
  LIBRARY_FILTER_IDS,
  type LibraryFilterId,
  type LibraryPageFilters,
  type SongSummary,
} from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createMemo, createSignal, For, Loading, onSettled, Show, snapshot } from "solid-js";
import IconArrowClockwise from "~icons/ph/arrow-clockwise-bold";
import IconCaretDown from "~icons/ph/caret-down-bold";
import IconCaretRight from "~icons/ph/caret-right-bold";
import IconCheck from "~icons/ph/check-bold";
import IconClock from "~icons/ph/clock-counter-clockwise-bold";
import IconGlobe from "~icons/ph/globe-bold";
import IconHeart from "~icons/ph/heart-bold";
import IconInfo from "~icons/ph/info-bold";
import IconMagnifyingGlass from "~icons/ph/magnifying-glass-bold";
import IconMusicNotes from "~icons/ph/music-notes-fill";
import IconPlaylist from "~icons/ph/playlist-bold";
import IconPlus from "~icons/ph/plus-bold";
import IconQueue from "~icons/ph/queue-bold";
import IconSliders from "~icons/ph/sliders-horizontal-bold";
import IconSort from "~icons/ph/sort-ascending-bold";
import IconVinyl from "~icons/ph/vinyl-record-bold";
import IconX from "~icons/ph/x-bold";

import PageHeader from "~/components/page-header";
import { LoadError } from "~/components/query-boundary";
import { Chip, FilterSheet, OptionSheet } from "~/components/remote/extras";
import SongCover from "~/components/song-cover";
import { PagedSongs, type PageInfo, PlaylistSheet, QueueControls, SongActions } from "~/components/song-library";
import { byline, OnlineRequests, RequestButton, SongQueue } from "~/components/song-queue";
import Button from "~/components/ui/button";
import Dialog from "~/components/ui/dialog";
import EmptyState from "~/components/ui/empty-state";
import IconButton from "~/components/ui/icon-button";
import SectionHeading from "~/components/ui/section-heading";
import { useGameClient, useGameFeatures } from "~/contexts/game-client";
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
/** A filter-free source, the same object every time, so the list doesn't load again for a new empty one. */
const NO_FILTERS: LibraryPageFilters = {};

const storedSortOf = <T extends string>(key: string, options: readonly T[], fallback: T): T => {
  try {
    const stored = localStorage.getItem(key) as T | null;
    return stored && options.includes(stored) ? stored : fallback;
  } catch {
    return fallback;
  }
};
const storeSort = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not remembered, still applied.
  }
};

/** `filters` with filter `id` set to `value`, or without it for null. */
const withFilter = (filters: LibraryPageFilters, id: string, value: string | null): LibraryPageFilters => {
  if (!LIBRARY_FILTER_IDS.includes(id as LibraryFilterId)) return filters;
  const next: Record<string, string> = { ...filters };
  if (value === null) delete next[id];
  else next[id] = value;
  return next as LibraryPageFilters;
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

interface Source {
  value: string;
  label: string;
  icon: typeof IconVinyl;
  /** How many songs it has, once known. */
  count?: number;
  playlist?: boolean;
}

/** The game's song library; the game client comes from the connected layout. */
function SongsComponent() {
  const gameClient = useGameClient();
  const queue = createQueue();
  const library = createLibrary();
  const [view, setView] = createSignal<"songs" | "queue">("songs");
  const [source, setSource] = createSignal("local");
  const [picker, setPicker] = createSignal(false);
  const [sorter, setSorter] = createSignal(false);
  const features = useGameFeatures();
  /** Games with the library page through the local songs too (sorted and filtered there); older ones send them all. */
  const featuresKnown = () => features() !== undefined;
  const songsQuery = useQuery(() => ({
    ...songsQueryOptions(gameClient()),
    enabled: featuresKnown() && !library.supported(),
  }));
  /**
   * Games with the library page through every source on the game, which searches, filters and sorts it like the TV.
   * Per source: what its first page said (sorts, filters), its size, and the sort picked here.
   */
  const [pageInfo, setPageInfo] = createSignal<Record<string, PageInfo>>({});
  const [pagedCounts, setPagedCounts] = createSignal<Record<string, number>>({});
  const [pickedSorts, setPickedSorts] = createSignal<Record<string, string>>({});
  const onPageInfo = (id: string) => (info: PageInfo, search: { query: string; filtered: boolean }) => {
    setPageInfo((all) => ({ ...all, [id]: info }));
    // Only a page of the whole source tells its size.
    if (!search.query && !search.filtered) setPagedCounts((counts) => ({ ...counts, [id]: info.total }));
  };
  const usdbCount = () => pagedCounts().usdb;
  // Only once loaded: reading the list before would hold the whole page back.
  const localCount = () =>
    library.supported()
      ? pagedCounts().local
      : !songsQuery.isPending && !songsQuery.isLoadingError
        ? songsQuery.data.length
        : undefined;
  const usdbAvailable = () => !!queue.state()?.online;

  // Local and USDB, then the TV's favorites, recently played and playlists (only games with the library send those).
  const sources = createMemo((): Source[] => [
    { value: "local", label: t("queue.local"), icon: IconVinyl, count: localCount() },
    ...(usdbAvailable() ? [{ value: "usdb", label: "USDB", icon: IconGlobe, count: usdbCount() }] : []),
    ...(library.state()?.sources ?? []).map((item) => ({
      value: item.id,
      label: item.kind === "playlist" ? item.name : t(`library.${item.kind}`),
      icon: item.kind === "favorites" ? IconHeart : item.kind === "recent" ? IconClock : IconPlaylist,
      count: item.count,
      playlist: item.kind === "playlist",
    })),
  ]);
  // A source that's gone (USDB went offline, a deleted playlist) falls back to the local songs.
  const activeSource = () =>
    queue.supported() && sources().some((item) => item.value === source()) ? source() : "local";
  const current = () => sources().find((item) => item.value === activeSource()) ?? sources()[0]!;
  const showingQueue = () => queue.supported() && view() === "queue";
  const online = () => activeSource() === "usdb";
  const local = () => activeSource() === "local";

  const [searchQuery, setSearchQuery] = createSignal("");
  // Remembered on this phone across visits.
  const [sort, setSortSignal] = createSignal<SortOption>(storedSortOf(SORT_STORAGE_KEY, SORT_OPTIONS, "artist"));
  const setSort = (option: SortOption) => {
    setSortSignal(option);
    storeSort(SORT_STORAGE_KEY, option);
  };
  /** The source the game pages, or null for older games (their local list and USDB search). */
  const pagedSource = () => (library.supported() ? activeSource() : null);
  // Each source keeps its own filters: their values differ.
  const [pageFilters, setPageFilters] = createSignal<Record<string, LibraryPageFilters>>({});
  const currentFilters = () => {
    const id = pagedSource();
    return (id && pageFilters()[id]) || NO_FILTERS;
  };
  const setPageFilter = (id: string, value: string | null) => {
    const sourceId = pagedSource();
    if (!sourceId) return;
    setPageFilters((all) => ({ ...all, [sourceId]: withFilter(all[sourceId] ?? NO_FILTERS, id, value) }));
    window.scrollTo(0, 0);
  };
  const currentInfo = () => {
    const id = pagedSource();
    return id ? pageInfo()[id] : undefined;
  };
  /** The filters the game offers for the source, from its first page, with the values picked here. */
  const filterFields = createMemo(() => {
    const filters = currentFilters();
    return (currentInfo()?.fields ?? []).map((field) => ({ ...field, value: filters[field.id] ?? null }));
  });
  const activeFilters = () => filterFields().filter((field) => field.value !== null);
  const [filterSheet, setFilterSheet] = createSignal(false);
  /** Bumped by the refresh button for a paged list. */
  const [revision, setRevision] = createSignal(0);
  /** A saved list's size from the TV, so the loaded rows reload in place when a song is added or removed elsewhere. */
  const savedCount = (id: string) => library.state()?.sources.find((item) => item.id === id)?.count;

  // The sorts are the game's for paged sources. Older games' local list sorts here (searching ranks by relevance).
  const sortable = () => (pagedSource() ? (currentInfo()?.sorts.length ?? 0) > 1 : local() && !searchQuery().trim());
  const sortOptions = () =>
    pagedSource()
      ? (currentInfo()?.sorts ?? [])
      : SORT_OPTIONS.map((option) => ({ value: option, label: t(`songs.sort.${option}`) }));
  const currentSort = () => {
    const id = pagedSource();
    return id ? (pickedSorts()[id] ?? currentInfo()?.sort) : sort();
  };
  const sortLabel = () => sortOptions().find((option) => option.value === currentSort())?.label ?? "";
  const pickSort = (value: string) => {
    const id = pagedSource();
    if (!id) return setSort(value as SortOption);
    setPickedSorts((all) => ({ ...all, [id]: value }));
    window.scrollTo(0, 0);
  };

  // Up next is a view of its own; the song list stays as it was (source, search, scroll) to come back to.
  let songsScroll = 0;
  const openQueue = () => {
    songsScroll = window.scrollY;
    setView("queue");
    window.scrollTo(0, 0);
  };
  const closeQueue = () => {
    setView("songs");
    requestAnimationFrame(() => window.scrollTo(0, songsScroll));
  };
  const pickSource = (value: string) => {
    setSource(value);
    window.scrollTo(0, 0);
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
    // The bar hides with the song list while Up next shows.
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
    () => (stuck() && !showingQueue() ? barHeight() : 0),
    (height) => {
      setStuckBarHeight(height);
    },
  );

  return (
    <QueueContext value={queue}>
      <LibraryContext value={library}>
        <main class="mx-auto flex w-full max-w-md grow flex-col px-6 pt-4">
          {/*
            The game's live queue and library are briefly pending while they (re)connect, and the header reads them.
            Without a boundary of its own the whole page would wait blank; this shows the header with placeholders.
          */}
          <Loading
            fallback={
              <>
                <PageHeader back={{ to: "/", label: t("lobby.title") }} title={t("songs.title")} />
                <SongListPlaceholder />
              </>
            }
          >
            <Show when={showingQueue()}>
              <PageHeader back={{ onClick: closeQueue, label: t("songs.backToSongs") }} title={t("queue.upNext")} />
              <Show when={queue.state()} fallback={<SongListPlaceholder />}>
                {(state) => (
                  <div class="flex flex-col gap-6">
                    <QueueControls />
                    <Show
                      when={state().count || state().current || state().requests.length}
                      fallback={
                        <EmptyState
                          accent
                          icon={<IconQueue />}
                          title={t("queue.emptyTitle")}
                          description={t("queue.emptyHint")}
                          action={
                            <Button intent="gradient" class="px-6" onClick={closeQueue}>
                              {t("queue.browse")}
                            </Button>
                          }
                        />
                      }
                    >
                      <SongQueue state={state()} />
                    </Show>
                  </div>
                )}
              </Show>
            </Show>

            {/* Hidden, not unmounted, while Up next shows: loaded USDB pages and the scroll position stay. */}
            <div class={cn("flex grow flex-col", showingQueue() && "hidden")}>
              <PageHeader
                back={{ to: "/", label: t("lobby.title") }}
                title={t("songs.title")}
                action={
                  <div class="flex min-w-0 items-center gap-2">
                    <Show when={queue.supported()}>
                      <button
                        type="button"
                        class="flex h-11 min-w-0 cursor-pointer items-center gap-1.5 rounded-[12px] bg-white/10 px-3 text-[15px] font-bold transition-colors hover:bg-white/15"
                        onClick={openQueue}
                      >
                        <IconQueue class="shrink-0 text-lg text-green-300" />
                        <span class="truncate">{t("songs.upNext")}</span>
                        <span class="shrink-0 text-green-300 tabular-nums">{queue.state()?.count ?? 0}</span>
                      </button>
                    </Show>
                    <IconButton
                      label={t("songs.refresh")}
                      disabled={!pagedSource() && songsQuery.isFetching}
                      onClick={() => (pagedSource() ? setRevision((n) => n + 1) : void songsQuery.refetch())}
                    >
                      <IconArrowClockwise class={{ "animate-spin": !pagedSource() && songsQuery.isFetching }} />
                    </IconButton>
                  </div>
                }
              />

              {/* The songs' source: a tap picks another one. */}
              <Show when={queue.supported()}>
                <button
                  type="button"
                  class="mb-3 flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-[12px] bg-white/8 px-3 text-start transition-colors hover:bg-white/12"
                  aria-haspopup="dialog"
                  aria-label={`${t("library.source")}: ${current().label}`}
                  onClick={() => setPicker(true)}
                >
                  <Dynamic component={current().icon} class="shrink-0 text-xl text-green-300" />
                  <span class="min-w-0 grow truncate">
                    <span class="text-[17px] font-bold">{current().label}</span>
                    <Show when={current().count !== undefined}>
                      <span class="text-sm text-white/60 tabular-nums"> · {current().count}</span>
                    </Show>
                  </span>
                  <IconCaretDown class="shrink-0 text-white/70" />
                </button>
              </Show>

              <div ref={setMarker} aria-hidden="true" />
              <div ref={setBar} class="sticky top-16 z-6 flex gap-2 pt-1 pb-3">
                <label class="flex h-11 min-w-0 grow items-center gap-2 rounded-[12px] bg-white/8 px-3 focus-within:ring-2 focus-within:ring-white/40">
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
                <Show when={sortable()}>
                  <button
                    type="button"
                    class="flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-[12px] bg-white/8 px-3 text-sm font-bold transition-colors hover:bg-white/12"
                    aria-haspopup="dialog"
                    aria-label={`${t("songs.sortBy")}: ${sortLabel()}`}
                    onClick={() => setSorter(true)}
                  >
                    <IconSort class="text-lg" />
                    {sortLabel()}
                  </button>
                </Show>
                <Show when={filterFields().length > 0}>
                  <button
                    type="button"
                    class="flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-[12px] bg-white/8 px-3 text-sm font-bold transition-colors hover:bg-white/12"
                    aria-haspopup="dialog"
                    aria-label={
                      activeFilters().length ? `${t("songs.filters")}: ${activeFilters().length}` : t("songs.filters")
                    }
                    onClick={() => setFilterSheet(true)}
                  >
                    <IconSliders class="text-lg" />
                    <Show when={activeFilters().length > 0}>
                      <span class="flex h-5 min-w-5 items-center justify-center rounded-[6px] bg-white px-1 text-xs font-black text-slate-900 tabular-nums">
                        {activeFilters().length}
                      </span>
                    </Show>
                  </button>
                </Show>
              </div>
              {/* Active filters, each removed with a tap. */}
              <Show when={activeFilters().length > 0}>
                <div class="mb-3 flex flex-wrap gap-2">
                  <For each={activeFilters()} keyed={(field) => field.id}>
                    {(field) => {
                      const label = () =>
                        field().options.find((option) => option.value === field().value)?.label ?? field().value ?? "";
                      return (
                        <Chip
                          active
                          label={label()}
                          action={t("songs.removeFilter", { label: label() })}
                          trailing={<IconX class="shrink-0 text-sm opacity-70" />}
                          onClick={() => setPageFilter(field().id, null)}
                        />
                      );
                    }}
                  </For>
                </div>
              </Show>

              {/* Only what the queue button can't say itself: requests need approval, or are off. */}
              <Show
                when={
                  queue.state()?.requestMode === "approval"
                    ? t("queue.approval")
                    : queue.state()?.requestMode === "disabled"
                      ? t("queue.disabled")
                      : undefined
                }
              >
                {(notice) => (
                  <p class="mb-3 flex items-center gap-2 text-sm text-white/60">
                    <IconInfo class="shrink-0" />
                    {notice()}
                  </p>
                )}
              </Show>
              {/* Games with the library: every source through one paged list. Older games: their local list, and a
                USDB search. A new source starts its own list (keyed), with its own sort and filters. */}
              <Show
                when={pagedSource()}
                keyed
                fallback={
                  <>
                    <Show when={online()}>
                      <OnlineRequests
                        query={searchQuery()}
                        actions={(song) => <SongActions songId={song.songId} title={song.title} artist={song.artist} />}
                      />
                    </Show>
                    <Show when={local()}>
                      {/* Until the game said what it can (its first ping), neither list: one would replace the other. */}
                      <Show when={featuresKnown()} fallback={<SongListPlaceholder />}>
                        {/* A failed refresh keeps the list it has; only a first load that failed replaces it. */}
                        <Show when={songsQuery.isRefetchError}>
                          <div class="mb-3 flex items-center justify-between gap-3 rounded-[12px] bg-white/7 py-2 pr-2 pl-4 text-sm">
                            <p class="text-white/70">{t("songs.loadFailed")}</p>
                            <Button size="compact" onClick={() => songsQuery.refetch()}>
                              {t("error.retry")}
                            </Button>
                          </div>
                        </Show>
                        <Show
                          when={!songsQuery.isLoadingError}
                          fallback={<LoadError message={t("songs.loadFailed")} onRetry={() => songsQuery.refetch()} />}
                        >
                          {/* Its own boundary: the list suspends until the game sent it, the search bar stays usable. */}
                          <Loading fallback={<SongListPlaceholder />}>
                            <SongResults
                              songs={songs()}
                              sort={sort()}
                              searchQuery={searchQuery()}
                              client={gameClient()}
                            />
                          </Loading>
                        </Show>
                      </Show>
                    </Show>
                  </>
                }
              >
                {(id) => (
                  <PagedSongs
                    source={id}
                    query={searchQuery()}
                    sort={pickedSorts()[id]}
                    filters={currentFilters()}
                    revision={String(revision())}
                    changes={String(savedCount(id) ?? "")}
                    onInfo={onPageInfo(id)}
                  />
                )}
              </Show>
              <Show when={local()}>
                {/* Not here? The same search on USDB, one tap away. */}
                <Show when={usdbAvailable() && searchQuery().trim()}>
                  {(query) => (
                    <button
                      type="button"
                      class="mb-5 flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-[12px] bg-white/8 px-3 text-start font-bold transition-colors hover:bg-white/12"
                      onClick={() => pickSource("usdb")}
                    >
                      <IconGlobe class="shrink-0 text-xl text-green-300" />
                      <span class="min-w-0 grow truncate">{t("songs.searchUsdb", { query: query() })}</span>
                      <IconCaretRight class="shrink-0 text-white/60" />
                    </button>
                  )}
                </Show>
              </Show>
            </div>

            <PlaylistSheet />
            <Show when={picker()}>
              <SourceSheet
                sources={sources()}
                value={activeSource()}
                canCreate={library.full()}
                onPick={pickSource}
                onCreate={() => library.pick(null)}
                onClose={() => setPicker(false)}
              />
            </Show>
            <Show when={sorter()}>
              <OptionSheet
                title={t("songs.sortBy")}
                options={sortOptions()}
                value={currentSort()}
                onPick={pickSort}
                onClose={() => setSorter(false)}
              />
            </Show>
            <Show when={filterSheet()}>
              <FilterSheet filters={filterFields()} onFilter={setPageFilter} onClose={() => setFilterSheet(false)} />
            </Show>
          </Loading>
        </main>
      </LibraryContext>
    </QueueContext>
  );
}

/** Where the songs come from: the game's own, USDB, then the TV's saved lists, with a playlist to start. */
function SourceSheet(props: {
  sources: Source[];
  value: string;
  canCreate: boolean;
  onPick: (value: string) => void;
  onCreate: () => void;
  onClose: () => void;
}) {
  const pick = (value: string) => {
    props.onPick(value);
    props.onClose();
  };
  const row = (source: Source) => (
    <button
      type="button"
      class={cn(
        "flex min-h-13 shrink-0 cursor-pointer items-center gap-3 rounded-[12px] px-3 text-start font-bold transition-colors hover:bg-white/8",
        { "bg-white/10": source.value === props.value },
      )}
      aria-pressed={source.value === props.value ? "true" : "false"}
      onClick={() => pick(source.value)}
    >
      <Dynamic
        component={source.icon}
        class={cn("shrink-0 text-xl", source.value === props.value ? "text-green-300" : "text-white/60")}
      />
      <span class="min-w-0 grow truncate">{source.label}</span>
      <Show when={source.count !== undefined}>
        <span class="shrink-0 text-sm font-normal text-white/60 tabular-nums">{source.count}</span>
      </Show>
      <Show when={source.value === props.value}>
        <IconCheck class="shrink-0 text-green-300" />
      </Show>
    </button>
  );
  const playlists = () => props.sources.filter((source) => source.playlist);
  return (
    <Dialog open onOpenChange={(open) => !open && props.onClose()} title={t("library.source")}>
      <div class="-mx-2 flex flex-col gap-1">
        <For each={props.sources.filter((source) => !source.playlist)} keyed={(source) => source.value}>
          {(source) => row(source())}
        </For>
        <Show when={playlists().length || props.canCreate}>
          <SectionHeading level={3} class="mt-2 border-t border-white/10 px-3 pt-4 pb-1">
            {t("library.playlists")}
          </SectionHeading>
        </Show>
        <For each={playlists()} keyed={(source) => source.value}>
          {(source) => row(source())}
        </For>
        <Show when={props.canCreate}>
          <button
            type="button"
            class="flex min-h-13 shrink-0 cursor-pointer items-center gap-3 rounded-[12px] px-3 text-start font-bold text-green-300 transition-colors hover:bg-white/8"
            onClick={() => {
              props.onCreate();
              props.onClose();
            }}
          >
            <IconPlus class="shrink-0 text-xl" />
            <span class="min-w-0 grow truncate">{t("library.newPlaylist")}</span>
          </button>
        </Show>
      </div>
    </Dialog>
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
