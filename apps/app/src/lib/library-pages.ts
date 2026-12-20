import {
  hashKey,
  type InfiniteData,
  InfiniteQueryObserver,
  type InfiniteQueryObserverResult,
  type QueryClient,
} from "@tanstack/solid-query";
import {
  type GameClient,
  LIBRARY_PAGE_LIMIT,
  LIBRARY_QUERY_MAX_LENGTH,
  type LibraryFilterField,
  type LibraryOption,
  type LibraryPageFilters,
  type LibraryPageResult,
} from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createMemo, createSignal } from "solid-js";

export interface PageInfo {
  total: number;
  sort?: string;
  sorts: LibraryOption[];
  fields: LibraryFilterField[];
}

export interface LibrarySearch {
  source: string;
  query: string;
  sort?: string;
  filters: LibraryPageFilters;
  /** Manual refresh starts over from the first page. */
  revision?: string;
  /** A TV edit refreshes the pages already displayed without resetting scroll. */
  changes?: string;
  onInfo?: (info: PageInfo, search: { query: string; filtered: boolean }) => void;
}

// A changing catalog can put a song on consecutive pages. Offsets still count every row received.
function combine({ pages }: InfiniteData<LibraryPageResult>) {
  const seen = new Set<string>();
  const songs = pages
    .flatMap((page) => page.songs)
    .filter((song) => {
      if (seen.has(song.songId)) return false;
      seen.add(song.songId);
      return true;
    });
  return { first: pages[0]!, songs };
}

/** Observe TanStack's infinite query directly: the list needs non-suspending reads and must retain
 * the last rows only for searches on the same connection and source. */
export function createLibraryPages(queryClient: QueryClient, client: () => GameClient, props: LibrarySearch) {
  const query = createMemo(() => props.query.trim().slice(0, LIBRARY_QUERY_MAX_LENGTH));
  const connection = createMemo(() => ({ game: client(), id: crypto.randomUUID() }));
  const search = createMemo(
    () => {
      const { game, id } = connection();
      const input = {
        source: props.source,
        query: query(),
        ...(props.sort ? { sort: props.sort } : {}),
        ...(Object.keys(props.filters).length ? { filters: props.filters } : {}),
      };
      const key = ["game", "library", id, input, props.revision] as const;
      return { game, input, key };
    },
    { equals: (a, b) => hashKey(a.key) === hashKey(b.key) },
  );
  const [result, setResult] = createSignal<InfiniteQueryObserverResult<ReturnType<typeof combine>>>();
  const [list, setList] = createSignal<ReturnType<typeof combine>>();

  createEffect(search, ({ game, input, key }, previous) => {
    if (previous?.game !== game || previous.input.source !== input.source) setList(undefined);
    setResult(undefined);
    let unsubscribe: (() => void) | undefined;
    let first: LibraryPageResult | undefined;
    const start = () => {
      const observer = new InfiniteQueryObserver(queryClient, {
        queryKey: key,
        initialPageParam: 0,
        queryFn: ({ pageParam, signal }) =>
          game.library.page({ ...input, offset: pageParam, limit: LIBRARY_PAGE_LIMIT }, { signal }),
        getNextPageParam: (last, _pages, offset) => {
          const next = offset + last.songs.length;
          return last.songs.length > 0 && next < last.total ? next : undefined;
        },
        select: combine,
        networkMode: "always",
        retry: false,
        gcTime: 0,
        staleTime: 0,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
      });
      unsubscribe = observer.subscribe((next) => {
        setResult(next);
        if (next.isLoadingError) setList(undefined);
        if (!next.data || next.isPlaceholderData) return;
        setList(next.data);
        if (next.data.first === first) return;
        first = next.data.first;
        props.onInfo?.(
          { total: first.total, sort: first.sort, sorts: first.sorts ?? [], fields: first.fields ?? [] },
          { query: input.query, filtered: !!input.filters },
        );
      });
    };
    const typing = previous && input.query && input.query !== previous.input.query;
    const timer = setTimeout(start, typing ? 250 : 0);
    return () => {
      clearTimeout(timer);
      unsubscribe?.();
    };
  });

  createEffect(
    () => ({ request: search(), changes: props.changes }),
    ({ request, changes }, previous) => {
      if (previous?.request !== request || previous.changes === changes) return;
      // Invalidation alone reuses an in-flight first page, which may predate this edit.
      const filter = { queryKey: request.key, exact: true };
      void queryClient.cancelQueries(filter).then(() => queryClient.invalidateQueries(filter));
    },
  );

  return {
    query,
    list,
    stale: () => !!list() && !result()?.data,
    failed: () => result()?.isLoadingError || result()?.isFetchNextPageError,
    more: () => result()?.hasNextPage,
    fetching: () => result()?.isFetching,
    next: () => result()?.fetchNextPage({ cancelRefetch: false }),
    retry: () => result()?.refetch(),
  };
}
