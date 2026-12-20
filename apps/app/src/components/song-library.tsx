import {
  type GameClient,
  LIBRARY_PAGE_LIMIT,
  LIBRARY_QUERY_MAX_LENGTH,
  type LibraryFilterField,
  type LibraryOption,
  type LibraryPageFilters,
  type LibraryPageResult,
  PLAYLIST_NAME_MAX_LENGTH,
  playlistIdOf,
  requestModeSchema,
} from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createMemo, createSignal, For, Show, useContext } from "solid-js";
import IconCaret from "~icons/ph/caret-down-bold";
import IconOptions from "~icons/ph/dots-three-bold";
import IconHeart from "~icons/ph/heart-bold";
import IconHeartFill from "~icons/ph/heart-fill";
import IconListPlus from "~icons/ph/list-plus-bold";
import IconMusicNotes from "~icons/ph/music-notes-fill";
import IconPlay from "~icons/ph/play-fill";
import IconPlaylist from "~icons/ph/playlist-bold";
import IconPlus from "~icons/ph/plus-bold";
import IconRemove from "~icons/ph/x-bold";

import { LoadError } from "~/components/query-boundary";
import { OptionSheet } from "~/components/remote/extras";
import { Label, RequestButton } from "~/components/song-queue";
import Button from "~/components/ui/button";
import Dialog from "~/components/ui/dialog";
import DropdownMenu from "~/components/ui/dropdown-menu";
import EmptyState from "~/components/ui/empty-state";
import { iconButtonVariants } from "~/components/ui/icon-button";
import Input from "~/components/ui/input";
import RowPlaceholders from "~/components/ui/row-placeholders";
import SectionHeading from "~/components/ui/section-heading";
import { useGameClient } from "~/contexts/game-client";
import { t } from "~/lib/i18n";
import { LibraryContext } from "~/lib/library";
import { QueueContext } from "~/lib/queue";
import { notify } from "~/lib/toast";

/** A song's favorite and playlist options, for phones with full control. */
export function SongActions(props: { songId: string; title: string; artist: string; playlist?: string }) {
  const library = useContext(LibraryContext);
  const favorite = () => library.favorites().has(props.songId);
  return (
    <Show when={library.full()}>
      <DropdownMenu
        trigger={
          <DropdownMenu.Trigger
            aria-label={t("library.songOptions", { title: props.title })}
            class={iconButtonVariants({ intent: "ghost" })}
          >
            <IconOptions />
          </DropdownMenu.Trigger>
        }
      >
        <div class="px-3 pt-1 pb-2 in-data-[presentation=popover]:hidden">
          <p class="truncate font-bold">{props.title}</p>
          <p class="truncate text-sm text-white/60">{props.artist}</p>
        </div>
        <DropdownMenu.Item
          onSelect={() => library.act({ type: "favorite", songId: props.songId, favorite: !favorite() })}
        >
          <Show when={favorite()} fallback={<IconHeart class="shrink-0" />}>
            <IconHeartFill class="shrink-0 text-red-400" />
          </Show>
          {t(favorite() ? "library.unfavorite" : "library.favorite")}
        </DropdownMenu.Item>
        <DropdownMenu.Item onSelect={() => library.pick({ songId: props.songId, title: props.title })}>
          <IconPlaylist class="shrink-0" />
          {t("library.addToPlaylist")}
        </DropdownMenu.Item>
        <Show when={props.playlist}>
          {(playlist) => (
            <DropdownMenu.Item
              onSelect={() => library.act({ type: "playlist.remove", playlist: playlist(), songId: props.songId })}
            >
              <IconRemove class="shrink-0" />
              {t("library.removeFromPlaylist")}
            </DropdownMenu.Item>
          )}
        </Show>
      </DropdownMenu>
    </Show>
  );
}

/** What a source says when it has no songs at all. */
const emptyKey = (source: string) =>
  source === "usdb"
    ? "songs.usdbEmpty"
    : source === "favorites"
      ? "library.emptyFavorites"
      : source === "recent"
        ? "library.emptyRecent"
        : playlistIdOf(source) !== undefined
          ? "library.emptyPlaylist"
          : "songs.noSongs";

/** What a source's first page says besides its songs: how it's sorted, the sorts and filters it offers. */
export interface PageInfo {
  total: number;
  sort?: string;
  sorts: LibraryOption[];
  fields: LibraryFilterField[];
}

/** What a paged list shows: a new one starts it again from the first page. */
interface Search {
  source: string;
  query: string;
  sort?: string;
  filters: LibraryPageFilters;
  revision?: string;
}

const sameFilters = (a: LibraryPageFilters, b: LibraryPageFilters) => {
  const keys = Object.keys(a) as (keyof LibraryPageFilters)[];
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
};
const sameSearch = (a: Search, b: Search) =>
  a.source === b.source &&
  a.query === b.query &&
  a.sort === b.sort &&
  a.revision === b.revision &&
  sameFilters(a.filters, b.filters);

/**
 * Any source page by page, searched, filtered and sorted by the game like the TV's song select does it. The next page
 * loads when the end of the list comes near. A new query, sort or filter (or `revision`, a reload) starts again from
 * the first page, keeping the rows on screen (dimmed) until it arrives. `changes` reloads the rows already shown
 * quietly in the background and swaps them in place, so the scroll stays.
 */
export function PagedSongs(props: {
  source: string;
  query: string;
  /** One of the source's sorts, or none for its default (a saved list's own order). */
  sort?: string;
  filters: LibraryPageFilters;
  /** Loads the list again from the start whenever it changes (a refresh). */
  revision?: string;
  /** Reloads the rows already loaded in place whenever it changes (a saved list that changed elsewhere). */
  changes?: string;
  /** What the first page says about the source, each time it loads. */
  onInfo?: (info: PageInfo, search: { query: string; filtered: boolean }) => void;
}) {
  const library = useContext(LibraryContext);
  const client = useGameClient();
  const query = createMemo(() => props.query.trim().slice(0, LIBRARY_QUERY_MAX_LENGTH));
  const filtered = () => Object.keys(props.filters).length > 0;
  const playlist = () => playlistIdOf(props.source);
  /** The songs so far; `loaded` counts the rows asked for (a song in two pages shows once). */
  const [list, setList] = createSignal<LibraryPageResult & { loaded: number }>();
  /** The rows on screen belong to the previous search while the new one's first page loads. */
  const [stale, setStale] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const [near, setNear] = createSignal(false);
  const [sentinel, setSentinel] = createSignal<HTMLDivElement>();
  const more = () => {
    const page = list();
    return !stale() && !!page && page.loaded < page.total;
  };

  // Plain mirrors of the signals: a setter's value only reads back after the flush.
  let current: (Search & { game: GameClient; controller: AbortController }) | undefined;
  let loaded = 0;
  let inFlight = false;
  /** The quiet reload running now, and whether another one has to follow a page that was loading meanwhile. */
  let refreshing: AbortController | undefined;
  let refreshAfterLoad = false;
  const fetchPage = (searched: NonNullable<typeof current>, offset: number, signal: AbortSignal) =>
    searched.game.library.page(
      {
        source: searched.source,
        query: searched.query,
        offset,
        limit: LIBRARY_PAGE_LIMIT,
        ...(searched.sort ? { sort: searched.sort } : {}),
        ...(Object.keys(searched.filters).length ? { filters: searched.filters } : {}),
      },
      { signal },
    );
  const reportInfo = (searched: NonNullable<typeof current>, page: LibraryPageResult) =>
    props.onInfo?.(
      { total: page.total, sort: page.sort, sorts: page.sorts ?? [], fields: page.fields ?? [] },
      { query: searched.query, filtered: Object.keys(searched.filters).length > 0 },
    );
  function load(offset: number) {
    const searched = current;
    if (!searched || inFlight) return;
    inFlight = true;
    setFailed(false);
    const { signal } = searched.controller;
    fetchPage(searched, offset, signal).then(
      (page) => {
        if (signal.aborted) return;
        inFlight = false;
        const rows = offset + page.songs.length;
        loaded = rows;
        setList((previous) => {
          if (!offset || !previous) return { ...page, loaded: rows };
          // The catalog may have changed between two pages: a song never shows twice.
          const shown = new Set(previous.songs.map((song) => song.songId));
          const songs = [...previous.songs, ...page.songs.filter((song) => !shown.has(song.songId))];
          return { total: page.total, songs, loaded: rows };
        });
        setStale(false);
        if (!offset) reportInfo(searched, page);
        if (refreshAfterLoad) {
          refreshAfterLoad = false;
          void refresh();
        }
      },
      () => {
        if (signal.aborted) return;
        inFlight = false;
        // The first page of a new search failed: the old rows don't answer it, the error does.
        if (!offset) setList(undefined);
        setStale(false);
        setFailed(true);
      },
    );
  }
  /** Loads the rows already shown again and swaps them in at once. A failure keeps what is there. */
  async function refresh() {
    const searched = current;
    refreshing?.abort();
    refreshing = undefined;
    if (!searched) return;
    // An edit can race the first page, or add the first song to a previously empty list.
    if (inFlight) {
      refreshAfterLoad = true;
      return;
    }
    if (!loaded) {
      load(0);
      return;
    }
    const controller = new AbortController();
    refreshing = controller;
    const { signal } = controller;
    const target = loaded;
    const pages: LibraryPageResult[] = [];
    for (let offset = 0; offset < target; offset += LIBRARY_PAGE_LIMIT) {
      const page = await fetchPage(searched, offset, signal).catch(() => undefined);
      if (signal.aborted || !page) return;
      pages.push(page);
      if (page.songs.length < LIBRARY_PAGE_LIMIT) break;
    }
    refreshing = undefined;
    // A page loaded (or is loading) meanwhile: the rows went past what this asked for, so ask again after it.
    if (inFlight || loaded !== target) {
      if (inFlight) refreshAfterLoad = true;
      else void refresh();
      return;
    }
    const first = pages[0];
    if (!first) return;
    const seen = new Set<string>();
    const songs = pages
      .flatMap((page) => page.songs)
      .filter((song) => !seen.has(song.songId) && !!seen.add(song.songId));
    const rows = pages.reduce((sum, page) => sum + page.songs.length, 0);
    loaded = rows;
    setList({ total: pages.at(-1)!.total, songs, loaded: rows });
    reportInfo(searched, first);
  }

  const queueAll = async (id: string) => {
    const result = await library.act({ type: "playlist.queue", playlist: id });
    if (result?.ok) notify({ intent: "success", message: t("library.queuedAll", { count: result.added ?? 0 }) });
  };

  // One value that only changes with the search: effects don't compare, and the page around this list re-renders (a new
  // but equal filters object) without the search changing.
  const search = createMemo<Search>(
    () => ({
      source: props.source,
      query: query(),
      sort: props.sort,
      filters: props.filters,
      revision: props.revision,
    }),
    { equals: sameSearch },
  );
  createEffect(
    () => ({ game: client(), next: search() }),
    ({ game, next }, previous) => {
      const before = previous?.next;
      // Another source's rows mean nothing here. A new search keeps its rows until its own first page replaces them.
      const sameSource = !!before && before.source === next.source;
      if (!sameSource) setList(undefined);
      setStale(sameSource);
      setFailed(false);
      refreshAfterLoad = false;
      const controller = new AbortController();
      current = { game, ...next, controller };
      loaded = 0;
      inFlight = false;
      // Typing waits a moment; the first page, a cleared search, a sort or a filter load at once.
      const typing = before !== undefined && !!next.query && next.query !== before.query;
      const timer = setTimeout(() => load(0), typing ? 250 : 0);
      return () => {
        clearTimeout(timer);
        controller.abort();
        // A quiet reload of the old search's rows has nothing to swap in anymore.
        refreshing?.abort();
        refreshing = undefined;
      };
    },
  );
  // A change elsewhere (a song added to this list on the TV): the same search, reloaded in place.
  const changes = createMemo(() => props.changes ?? "");
  createEffect(
    () => ({ changes: changes(), search: search() }),
    (now, previous) => {
      if (previous && sameSearch(previous.search, now.search) && previous.changes !== now.changes) void refresh();
    },
  );
  // Close to the end of the list (or the whole list fits on screen): the next page.
  createEffect(
    () => sentinel(),
    (element) => {
      if (!element) return;
      const observer = new IntersectionObserver(([entry]) => setNear(!!entry?.isIntersecting), {
        rootMargin: "0px 0px 800px 0px",
      });
      observer.observe(element);
      return () => {
        observer.disconnect();
        setNear(false);
      };
    },
  );
  // Reruns as pages arrive (`more` reads the list). `load` itself skips while a page is in flight.
  createEffect(
    () => near() && more() && !failed(),
    (next) => {
      if (next) load(loaded);
    },
  );

  return (
    <div
      class={["flex flex-col gap-1 pb-5 transition-opacity", { "opacity-60": stale() }]}
      aria-busy={stale() ? "true" : undefined}
    >
      <Show
        when={list()}
        fallback={
          <Show when={failed()} fallback={<RowPlaceholders count={4} />}>
            <LoadError
              message={t(props.source === "usdb" ? "songs.usdbFailed" : "songs.loadFailed")}
              onRetry={() => load(0)}
            />
          </Show>
        }
      >
        {(page) => (
          <>
            <Show when={library.full() && playlist() && page().songs.some((song) => song.available)}>
              <Button size="compact" class="mb-2" onClick={() => queueAll(playlist()!)}>
                <IconListPlus />
                {t("library.queueAll")}
              </Button>
            </Show>
            <For
              each={page().songs}
              keyed={(song) => song.songId}
              fallback={
                <EmptyState
                  icon={<IconMusicNotes />}
                  title={t(query() ? "songs.noResults" : filtered() ? "songs.noFilterResults" : emptyKey(props.source))}
                />
              }
            >
              {(song) => (
                <div class="flex min-h-16 items-center gap-3 rounded-[12px] bg-white/6 p-2">
                  <Label song={song()} detail={song().available ? undefined : t("queue.missing")} />
                  <Show when={song().available}>
                    <RequestButton songId={song().songId} title={song().title} />
                  </Show>
                  <SongActions
                    songId={song().songId}
                    title={song().title}
                    artist={song().artist}
                    playlist={playlist()}
                  />
                </div>
              )}
            </For>
            <Show when={more()}>
              <div ref={setSentinel} class="flex flex-col gap-1">
                <Show when={failed()} fallback={<RowPlaceholders count={2} />}>
                  <Button size="compact" class="mt-2" onClick={() => load(loaded)}>
                    {t("error.retry")}
                  </Button>
                </Show>
              </div>
            </Show>
          </>
        )}
      </Show>
    </div>
  );
}

/** Save a song to a playlist, or create one (with the song, if there is one). Opened through `library.pick`. */
export function PlaylistSheet() {
  const library = useContext(LibraryContext);
  const [name, setName] = createSignal("");
  const [error, setError] = createSignal(false);
  const song = () => library.picking();
  const close = () => {
    library.closePicker();
    setName("");
    setError(false);
  };
  const add = async (playlist: string, label: string) => {
    const picked = song();
    if (!picked) return;
    close();
    const result = await library.act({ type: "playlist.add", playlist, songId: picked.songId });
    if (result?.ok) notify({ intent: "success", message: t("library.added", { name: label }) });
  };
  const create = async () => {
    const value = name().trim();
    if (!library.validName(value)) {
      setError(true);
      return;
    }
    const picked = song();
    close();
    const result = await library.act({ type: "playlist.create", name: value, songId: picked?.songId });
    if (result?.ok) notify({ intent: "success", message: t("library.created", { name: value }) });
  };
  return (
    <Show when={song() !== undefined}>
      <Dialog
        open
        onOpenChange={(open) => !open && close()}
        title={t(song() ? "library.addToPlaylist" : "library.newPlaylist")}
      >
        <Show when={song()}>
          {(picked) => (
            <>
              <Dialog.Description>{picked().title}</Dialog.Description>
              <div class="-mx-2 flex flex-col gap-1">
                <For each={library.playlists()} keyed={(source) => source.id}>
                  {(source) => (
                    <button
                      type="button"
                      class="flex min-h-12 shrink-0 cursor-pointer items-center gap-3 rounded-[12px] px-3 text-start font-bold transition-colors hover:bg-white/8"
                      onClick={() => {
                        const playlist = playlistIdOf(source().id);
                        if (playlist) void add(playlist, source().name);
                      }}
                    >
                      <IconPlaylist class="shrink-0 text-white/60" />
                      <span class="min-w-0 grow truncate">{source().name}</span>
                      <span class="shrink-0 text-sm text-white/45 tabular-nums">{source().count}</span>
                    </button>
                  )}
                </For>
              </div>
              <SectionHeading level={3} class="pt-1">
                {t("library.newPlaylist")}
              </SectionHeading>
            </>
          )}
        </Show>
        <form
          class="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <Input
            name="playlist-name"
            label={t("library.playlistName")}
            value={name()}
            maxLength={PLAYLIST_NAME_MAX_LENGTH}
            autocomplete="off"
            errorMessage={error() ? t("library.invalidName") : undefined}
            onInput={(event) => {
              setName(event.currentTarget.value);
              setError(false);
            }}
          />
          <Button type="submit" intent="gradient">
            <IconPlus />
            {t(song() ? "library.createAndAdd" : "library.create")}
          </Button>
        </form>
      </Dialog>
    </Show>
  );
}

/** Up next for phones with full control: start the queue as the TV would, and who may add songs. */
export function QueueControls() {
  const library = useContext(LibraryContext);
  const queue = useContext(QueueContext);
  const [sheet, setSheet] = createSignal(false);
  const mode = () => library.state()?.requestMode;
  const start = (medley: boolean) => library.act({ type: "queue.start", medley });
  return (
    <Show when={library.full() && library.state()}>
      {(state) => (
        <section class="flex flex-col gap-3 rounded-[16px] bg-white/9 p-4">
          <div class="grid grid-cols-2 gap-2">
            <Button
              size="compact"
              class="px-3"
              intent="gradient"
              disabled={!state().canStart}
              onClick={() => start(false)}
            >
              <IconPlay />
              {t("library.startQueue")}
            </Button>
            <Button size="compact" class="px-3" disabled={!state().canMedley} onClick={() => start(true)}>
              {t("library.playMedley")}
            </Button>
          </div>
          <Show when={!state().canStart && !state().canMedley}>
            <p class="text-sm text-white/60">{t(queue.state()?.count ? "library.startHint" : "library.queueEmpty")}</p>
          </Show>
          <Show when={mode()}>
            {(current) => (
              <button
                type="button"
                class="flex h-14 min-w-0 cursor-pointer items-center gap-2.5 rounded-[12px] bg-white/8 px-3 text-start transition-colors hover:bg-white/12"
                onClick={() => setSheet(true)}
              >
                <span class="flex min-w-0 grow flex-col leading-tight">
                  <span class="text-[11px] font-bold tracking-[0.1em] text-white/45 uppercase">
                    {t("library.requests.title")}
                  </span>
                  <span class="truncate font-bold">{t(`library.requests.${current()}`)}</span>
                </span>
                <IconCaret class="shrink-0 text-white/60" />
              </button>
            )}
          </Show>
          <Show when={sheet()}>
            <OptionSheet
              title={t("library.requests.title")}
              options={requestModeSchema.options.map((value) => ({ value, label: t(`library.requests.${value}`) }))}
              value={mode()}
              onPick={(value) => void library.act({ type: "requests", mode: value })}
              onClose={() => setSheet(false)}
            />
          </Show>
        </section>
      )}
    </Show>
  );
}
