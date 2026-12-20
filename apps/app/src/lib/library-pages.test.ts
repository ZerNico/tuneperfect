import { QueryClient } from "@tanstack/solid-query";
import type { GameClient, LibraryPage, LibraryPageResult } from "@tuneperfect/webrtc/contracts/game";
import { createRoot, createSignal, flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";

import { createLibraryPages } from "./library-pages";

const page = (total: number, ...ids: string[]): LibraryPageResult => ({
  total,
  songs: ids.map((songId) => ({ songId, title: songId, artist: "Artist", available: true })),
});

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  vi.useRealTimers();
});

async function settle(ms = 0) {
  flush();
  await vi.advanceTimersByTimeAsync(ms);
  flush();
}

function setup() {
  vi.useFakeTimers();
  const cache = new QueryClient();
  const fetch = vi.fn<(input: LibraryPage, options: { signal: AbortSignal }) => Promise<LibraryPageResult>>();
  const game = () => ({ library: { page: fetch } }) as unknown as GameClient;
  const [client, setClient] = createSignal(game());
  const [query, setQuery] = createSignal("");
  const [changes, setChanges] = createSignal("0");
  const [revision, setRevision] = createSignal("0");
  const onInfo = vi.fn();
  const pages = createRoot((cleanup) => {
    dispose = () => {
      cleanup();
      cache.clear();
    };
    return createLibraryPages(cache, client, {
      source: "favorites",
      filters: {},
      get query() {
        return query();
      },
      get changes() {
        return changes();
      },
      get revision() {
        return revision();
      },
      onInfo,
    });
  });
  const ids = () => pages.list()?.songs.map((song) => song.songId);
  return { pages, ids, fetch, setQuery, setChanges, setRevision, reconnect: () => setClient(game()), onInfo };
}

it("uses raw offsets while deduplicating songs, then quietly refreshes all visible pages", async () => {
  const { pages, ids, fetch, setChanges, setRevision, onInfo } = setup();
  fetch
    .mockResolvedValueOnce(page(5, "a", "b"))
    .mockResolvedValueOnce(page(5, "b", "c"))
    .mockResolvedValueOnce(page(5, "d"));
  await settle();
  await pages.next();
  await settle();
  await pages.next();
  await settle();
  expect(ids()).toEqual(["a", "b", "c", "d"]);
  expect(fetch.mock.calls.map(([input]) => input.offset)).toEqual([0, 2, 4]);
  expect(pages.more()).toBe(false);
  expect(onInfo).toHaveBeenCalledTimes(1);

  fetch.mockResolvedValueOnce(page(3, "c", "b")).mockResolvedValueOnce(page(3, "a"));
  setChanges("1");
  await settle();
  expect(ids()).toEqual(["c", "b", "a"]);
  expect(fetch.mock.calls.slice(3).map(([input]) => input.offset)).toEqual([0, 2]);

  fetch.mockResolvedValueOnce(page(3, "z"));
  setRevision("1");
  await settle();
  expect(ids()).toEqual(["z"]);
  expect(pages.more()).toBe(true);
});

it("keeps rows while typing, aborts stale work and never carries rows to another game", async () => {
  const { pages, fetch, ids, setQuery, reconnect } = setup();
  const late = Promise.withResolvers<LibraryPageResult>();
  fetch.mockResolvedValueOnce(page(1, "old")).mockReturnValueOnce(late.promise).mockResolvedValueOnce(page(1, "new"));
  await settle();
  setQuery("a");
  await settle(249);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(pages.stale()).toBe(true);
  expect(ids()).toEqual(["old"]);
  await settle(1);
  const signal = fetch.mock.calls[1]![1].signal;
  setQuery("ab");
  await settle(250);
  expect(signal.aborted).toBe(true);
  late.resolve(page(1, "stale"));
  await settle();
  expect(ids()).toEqual(["new"]);
  fetch.mockResolvedValueOnce(page(1, "other game"));
  reconnect();
  flush();
  expect(ids()).toBeUndefined();
  await settle();
  expect(ids()).toEqual(["other game"]);
});

it("refreshes the first page even during an initial request or after an empty result", async () => {
  const { ids, fetch, setChanges } = setup();
  const late = Promise.withResolvers<LibraryPageResult>();
  fetch.mockReturnValueOnce(late.promise).mockResolvedValueOnce(page(0)).mockResolvedValueOnce(page(1, "added"));
  await settle();
  setChanges("1");
  await settle();
  expect(ids()).toEqual([]);
  setChanges("2");
  await settle();
  late.resolve(page(1, "stale"));
  await settle();
  expect(ids()).toEqual(["added"]);
});

it("coalesces repeated next-page requests and keeps existing rows after a quiet refresh fails", async () => {
  const { pages, ids, fetch, setChanges } = setup();
  const pending = Promise.withResolvers<LibraryPageResult>();
  fetch
    .mockResolvedValueOnce(page(2, "a"))
    .mockReturnValueOnce(pending.promise)
    .mockRejectedValueOnce(new Error("offline"));
  await settle();
  const requests = [pages.next(), pages.next()];
  expect(fetch).toHaveBeenCalledTimes(2);
  pending.resolve(page(2, "b"));
  await Promise.all(requests);
  setChanges("1");
  await settle();
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(ids()).toEqual(["a", "b"]);
  expect(pages.failed()).toBe(false);
});

it("retries first and later page failures separately, retaining the already loaded rows", async () => {
  const { pages, ids, fetch } = setup();
  fetch
    .mockRejectedValueOnce(new Error("first"))
    .mockResolvedValueOnce(page(2, "a"))
    .mockRejectedValueOnce(new Error("next"))
    .mockResolvedValueOnce(page(2, "b"));
  await settle();
  expect(pages.failed()).toBe(true);
  expect(ids()).toBeUndefined();
  await pages.retry();
  await settle();
  await pages.next();
  await settle();
  expect(pages.failed()).toBe(true);
  expect(ids()).toEqual(["a"]);
  await pages.next();
  await settle();
  expect(ids()).toEqual(["a", "b"]);
});
