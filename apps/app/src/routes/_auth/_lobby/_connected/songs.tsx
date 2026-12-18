import { Dynamic } from "@solidjs/web";
import { createFileRoute } from "@tanstack/solid-router";
import { createMemo, createSignal, Loading, Show, useContext } from "solid-js";
import IconArrowClockwise from "~icons/ph/arrow-clockwise-bold";
import IconCaretDown from "~icons/ph/caret-down-bold";
import IconCaretRight from "~icons/ph/caret-right-bold";
import IconGlobe from "~icons/ph/globe-bold";
import IconInfo from "~icons/ph/info-bold";
import IconQueue from "~icons/ph/queue-bold";

import PageHeader from "~/components/page-header";
import { PagedSongs, PlaylistSheet } from "~/components/song-library";
import { createLegacySongs, LegacySongs } from "~/components/songs/legacy-songs";
import QueueView from "~/components/songs/queue-view";
import SongsToolbar from "~/components/songs/songs-toolbar";
import { createSongSources } from "~/components/songs/sources";
import SourceSheet, { sourceIcon } from "~/components/source-sheet";
import IconButton from "~/components/ui/icon-button";
import RowButton from "~/components/ui/row-button";
import RowPlaceholders from "~/components/ui/row-placeholders";
import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";
import { LibraryContext } from "~/lib/library";
import { QueueContext } from "~/lib/queue";

export const Route = createFileRoute("/_auth/_lobby/_connected/songs")({
  component: SongsComponent,
});

/** The game's song library; the game client comes from the connected layout, the queue and library from the lobby's. */
function SongsComponent() {
  const queue = useContext(QueueContext);
  const library = useContext(LibraryContext);
  const legacy = createLegacySongs();
  const sources = createSongSources({ legacyCount: legacy.count });
  const [view, setView] = createSignal<"songs" | "queue">("songs");
  const [picker, setPicker] = createSignal(false);
  const [searchQuery, setSearchQuery] = createSignal("");
  /** Bumped by the refresh button for a paged list. */
  const [revision, setRevision] = createSignal(0);
  const showingQueue = () => queue.supported() && view() === "queue";

  /** The filters the game offers for the source, from its first page, with the values picked here. */
  const filterFields = createMemo(() => {
    const filters = sources.filters();
    return (sources.info()?.fields ?? []).map((field) => ({ ...field, value: filters[field.id] ?? null }));
  });
  // Paged sources sort on the game. The legacy local list sorts here, except while searching (that ranks by relevance).
  const sortable = () =>
    sources.pagedSource() ? (sources.info()?.sorts.length ?? 0) > 1 : sources.local() && !searchQuery().trim();
  const sortOptions = () => (sources.pagedSource() ? (sources.info()?.sorts ?? []) : legacy.orderOptions());
  const currentSort = () => {
    const id = sources.pagedSource();
    return id ? (sources.sortOf(id) ?? sources.info()?.sort) : legacy.order();
  };
  const pickSort = (value: string) => (sources.pagedSource() ? sources.pickSort(value) : legacy.setOrder(value));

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

  return (
    <main class="mx-auto flex w-full max-w-md grow flex-col px-6 pt-4">
      {/*
        The game's live queue and library are briefly pending while they (re)connect, and the header reads them.
        Without a boundary of its own the whole page would wait blank; this shows the header with placeholders.
      */}
      <Loading
        fallback={
          <>
            <PageHeader back={{ to: "/", label: t("lobby.title") }} title={t("songs.title")} />
            <RowPlaceholders list count={6} />
          </>
        }
      >
        <Show when={showingQueue()}>
          <QueueView onClose={closeQueue} />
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
                    {/* Small phones: the icon and count, so the title keeps its room. */}
                    <span class="truncate max-[380px]:sr-only">{t("queue.upNext")}</span>
                    <span class="shrink-0 text-green-300 tabular-nums">{queue.state()?.count ?? 0}</span>
                  </button>
                </Show>
                <IconButton
                  label={t("songs.refresh")}
                  disabled={!sources.pagedSource() && legacy.query.isFetching}
                  onClick={() => (sources.pagedSource() ? setRevision((n) => n + 1) : void legacy.query.refetch())}
                >
                  <IconArrowClockwise class={{ "animate-spin": !sources.pagedSource() && legacy.query.isFetching }} />
                </IconButton>
              </div>
            }
          />

          <Show when={queue.supported()}>
            <RowButton
              size="wide"
              sheet
              class="mb-3"
              label={`${t("library.source")}: ${sources.current().label}`}
              onClick={() => setPicker(true)}
            >
              <Dynamic component={sourceIcon(sources.current().value)} class="shrink-0 text-xl text-green-300" />
              <span class="min-w-0 grow truncate">
                <span class="text-[17px] font-bold">{sources.current().label}</span>
                <Show when={sources.current().count !== undefined}>
                  <span class="text-sm text-white/60 tabular-nums"> · {sources.current().count}</span>
                </Show>
              </span>
              <IconCaretDown class="shrink-0 text-white/70" />
            </RowButton>
          </Show>

          <SongsToolbar
            searchQuery={searchQuery()}
            onSearch={setSearchQuery}
            sortable={sortable()}
            sortOptions={sortOptions()}
            sort={currentSort()}
            onSort={pickSort}
            filters={filterFields()}
            onFilter={sources.setFilter}
            hidden={showingQueue()}
          />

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
            when={sources.pagedSource()}
            keyed
            fallback={
              <LegacySongs
                legacy={legacy}
                searchQuery={searchQuery()}
                online={sources.online()}
                local={sources.local()}
              />
            }
          >
            {(id) => (
              <PagedSongs
                source={id}
                query={searchQuery()}
                sort={sources.sortOf(id)}
                filters={sources.filters()}
                revision={String(revision())}
                changes={String(sources.savedCount(id) ?? "")}
                onInfo={sources.onInfo(id)}
              />
            )}
          </Show>
          <Show when={sources.local()}>
            {/* Not here? The same search on USDB, one tap away. */}
            <Show when={sources.usdbAvailable() && searchQuery().trim()}>
              {(query) => (
                <RowButton size="wide" class="mb-5 font-bold" onClick={() => sources.pick("usdb")}>
                  <IconGlobe class="shrink-0 text-xl text-green-300" />
                  <span class="min-w-0 grow truncate">{t("songs.searchUsdb", { query: query() })}</span>
                  <IconCaretRight class="shrink-0 text-white/60" />
                </RowButton>
              )}
            </Show>
          </Show>
        </div>

        <PlaylistSheet />
        <Show when={picker()}>
          <SourceSheet
            title={t("library.source")}
            accent="green"
            options={sources.sources()}
            value={sources.active()}
            onPick={sources.pick}
            onCreate={library.full() ? () => library.pick(null) : undefined}
            onClose={() => setPicker(false)}
          />
        </Show>
      </Loading>
    </main>
  );
}
