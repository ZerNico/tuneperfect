import type { LibraryFilterId, LibraryPageFilters } from "@tuneperfect/webrtc/contracts/game";
import { createMemo, createSignal, createStore, deep, markRaw, useContext } from "solid-js";

import type { SourceOption } from "~/components/source-sheet";
import { t } from "~/lib/i18n";
import { LibraryContext } from "~/lib/library";
import type { PageInfo } from "~/lib/library-pages";
import { QueueContext } from "~/lib/queue";

/** A filter-free source, the same object every time, so the list doesn't load again for a new empty one. */
const NO_FILTERS: LibraryPageFilters = {};

interface Source extends SourceOption {
  playlist?: boolean;
}

/** What a paged source keeps while the page is open: what its first page said, its size, the sort and filters picked. */
interface PagedState {
  info?: PageInfo;
  count?: number;
  sort?: string;
  filters?: LibraryPageFilters;
}

/**
 * Where the Songs page's songs come from: the game's own, USDB, then the TV's favorites, recently played and playlists
 * (only games with the library send those). Games with the library page through every source, which searches, filters
 * and sorts it like the TV; each source keeps its own sort and filters (their values differ).
 */
export function createSongSources(options: {
  /** How many songs the legacy local list has, once loaded. */
  legacyCount: () => number | undefined;
}) {
  const queue = useContext(QueueContext);
  const library = useContext(LibraryContext);
  const [source, setSource] = createSignal("local");
  const [paged, setPaged] = createStore<Record<string, PagedState>>({});
  const update = (id: string, change: (state: PagedState) => void) =>
    setPaged((draft) => {
      draft[id] ??= {};
      change(draft[id]);
    });

  const usdbAvailable = () => !!queue.state()?.online;
  const localCount = () => (library.supported() ? paged.local?.count : options.legacyCount());

  const sources = createMemo((): Source[] => [
    { value: "local", label: t("queue.local"), count: localCount() },
    ...(usdbAvailable() ? [{ value: "usdb", label: "USDB", count: paged.usdb?.count }] : []),
    ...(library.state()?.sources ?? []).map((item) => ({
      value: item.id,
      label: item.kind === "playlist" ? item.name : t(`library.${item.kind}`),
      count: item.count,
      playlist: item.kind === "playlist",
    })),
  ]);
  // A source that's gone (USDB went offline, a deleted playlist) falls back to the local songs. Not while the game's
  // state is briefly missing for a reconnect: the picked source stays.
  const reconnecting = () => !queue.state() || (library.supported() && !library.state());
  const active = () =>
    queue.supported() && (reconnecting() || sources().some((item) => item.value === source())) ? source() : "local";
  const current = createMemo(
    (previous?: Source) =>
      sources().find((item) => item.value === active()) ?? (previous?.value === active() ? previous : sources()[0]!),
  );
  // The game checks its lobby every few seconds. Until it noticed this phone it answers every page with no songs, and
  // it lists no sources (members have at least the favorites). Stays true: a reconnect must keep the list on screen.
  const known = createMemo((previous: boolean = false) => previous || !!library.state()?.sources.length);
  /** The source the game pages, or null for older games (their local list and USDB search). */
  const pagedSource = () => (library.supported() ? active() : null);
  const pagedState = () => {
    const id = pagedSource();
    return id ? paged[id] : undefined;
  };

  return {
    sources,
    active,
    current,
    pagedSource,
    usdbAvailable,
    joining: () => library.supported() && !known(),
    online: () => active() === "usdb",
    local: () => active() === "local",
    pick: (value: string) => {
      setSource(value);
      window.scrollTo(0, 0);
    },

    /** The paged source's first page: its sorts and filters. */
    info: () => pagedState()?.info,
    /** The sort picked here for a paged source, none for its default. */
    sortOf: (id: string) => paged[id]?.sort,
    // Query keys and RPC inputs must remain plain snapshots, not live store proxies.
    filters: () => deep(pagedState()?.filters ?? NO_FILTERS),
    /** What a paged source's first page said, each time it loads. Only a page of the whole source tells its size. */
    onInfo: (id: string) => (info: PageInfo, search: { query: string; filtered: boolean }) =>
      update(id, (state) => {
        // The game's page metadata is an immutable snapshot. Only the user's filter choices are editable.
        state.info = markRaw(info);
        if (!search.query && !search.filtered) state.count = info.total;
      }),
    pickSort: (value: string) => {
      const id = pagedSource();
      if (!id) return;
      update(id, (state) => {
        state.sort = value;
      });
      window.scrollTo(0, 0);
    },
    setFilter: (filter: LibraryFilterId, value: string | null) => {
      const id = pagedSource();
      if (!id) return;
      update(id, (state) => {
        state.filters ??= {};
        if (value === null) delete state.filters[filter];
        else if (filter !== "type") state.filters[filter] = value;
        else if (value === "solo" || value === "duet") state.filters.type = value;
      });
      window.scrollTo(0, 0);
    },
    /** Older games only send counts. Keep those too: recently played can shrink when a drive disappears. */
    savedRevision: (id: string) => {
      const list = library.state()?.sources.find((item) => item.id === id);
      return list && `${list.count}:${list.revision ?? 0}`;
    },
  };
}
