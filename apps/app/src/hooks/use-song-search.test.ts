import type { GameClient, QueueSong } from "@tuneperfect/webrtc/contracts/game";
import { createRoot, createSignal, flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";

import { useOnlineSearch, useSongSearch } from "./use-song-search";

afterEach(() => vi.useRealTimers());
const advance = async (ms: number) => {
  flush();
  await vi.advanceTimersByTimeAsync(ms);
  flush();
};

it("debounces only large catalogs and immediately clears or switches to small ones", async () => {
  vi.useFakeTimers();
  const catalog = Array.from({ length: 501 }, (_, i) => ({
    hash: String(i),
    title: i === 0 ? "Café" : "Song",
    artist: "Test",
  }));
  const [songs, setSongs] = createSignal(catalog);
  const [searchQuery, setQuery] = createSignal("cafe");
  const { results, dispose } = createRoot((dispose) => ({ results: useSongSearch({ songs, searchQuery }), dispose }));
  try {
    await advance(299);
    expect(results()).toBeNull();
    await advance(1);
    expect(results()).toEqual([catalog[0]]);
    setQuery("song");
    await advance(100);
    expect(results()).toEqual([catalog[0]]);
    setQuery(" ");
    await advance(300);
    expect(results()).toBeNull();
    setQuery("cafe");
    await advance(10);
    setSongs(catalog.slice(0, 500));
    flush();
    expect(results()).toEqual([catalog[0]]);
    setQuery("");
    flush();
    expect(results()).toBeNull();
  } finally {
    dispose();
  }
});

it("cancels superseded timers, in-flight searches and old connections without publishing late results", async () => {
  vi.useFakeTimers();
  const calls: { query: string; signal: AbortSignal; result: ReturnType<typeof Promise.withResolvers<QueueSong[]>> }[] =
    [];
  const client = () =>
    ({
      queue: {
        search: ({ query }: { query: string }, { signal }: { signal: AbortSignal }) => {
          const result = Promise.withResolvers<QueueSong[]>();
          calls.push({ query, signal, result });
          return result.promise;
        },
      },
    }) as unknown as GameClient;
  const [game, reconnect] = createSignal(client());
  const [query, type] = createSignal("a");
  const { results, dispose } = createRoot((dispose) => ({ results: useOnlineSearch(game, query), dispose }));
  try {
    await advance(249);
    type("abc");
    await advance(250);
    expect(calls.map((call) => call.query)).toEqual(["abc"]);
    reconnect(client());
    await advance(250);
    expect(calls[0]!.signal.aborted).toBe(true);
    const current = [{ songId: "1", title: "New", artist: "Artist" }];
    calls[1]!.result.resolve(current);
    await advance(0);
    calls[0]!.result.resolve([]);
    await advance(0);
    expect(results()).toEqual(current);
    type("x".repeat(130));
    await advance(250);
    expect(results()).toBeUndefined();
    expect(calls[2]!.query).toHaveLength(120);
    calls[2]!.result.reject(new Error("offline"));
    await advance(0);
    expect(results()).toEqual([]);
    type("last");
    await advance(250);
  } finally {
    dispose();
  }
  expect(calls.at(-1)?.signal.aborted).toBe(true);
});
