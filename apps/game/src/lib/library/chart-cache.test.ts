import { describe, expect, it, vi } from "vitest";

import type { UsdbSong } from "~/lib/ultrastar/song";

import { createChartCache } from "./chart-cache";

const chart = (songId: number) => ({ songId, voices: [{}], audioYoutubeId: "sample" }) as UsdbSong;

describe("on-demand USDB charts", () => {
  it("shares loads across screens, refreshes edited charts and evicts old ones", async () => {
    const fetch = vi.fn(async (id: number) => chart(id));
    const cache = createChartCache(fetch, 2);
    const pending = cache.load(1, 1);
    expect(cache.load(1, 1)).toBe(pending);
    await pending;
    await cache.load(2, 1);
    expect(cache.load(1, 1)).toBe(pending);
    await cache.load(3, 1);
    await cache.load(2, 1);
    await cache.load(2, 2);
    expect(fetch.mock.calls.map(([id]) => id)).toEqual([1, 2, 3, 2, 2]);
  });

  it("bounds concurrent requests even when more songs are pending than fit in the cache", async () => {
    let busy = 0,
      peak = 0;
    const cache = createChartCache(
      async (id) => {
        busy++;
        peak = Math.max(peak, busy);
        await Promise.resolve();
        busy--;
        return chart(id);
      },
      3,
      2,
    );
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => cache.load(i, 1)));
    expect(results).toHaveLength(20);
    expect(peak).toBe(2);
  });

  it("discards responses and queued work after a logout", async () => {
    const fetch = vi.fn(async (id: number) => chart(id));
    const cache = createChartCache(fetch, 5, 1);
    const old = Promise.allSettled([cache.load(1, 0), cache.load(2, 0)]);
    await Promise.resolve();
    cache.clear();
    expect((await old).every((result) => result.status === "rejected")).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await cache.load(2, 0)).songId).toBe(2);
  });

  it("never caches a failed download or a song without playable media", async () => {
    const fetch = vi
      .fn(async (id: number) => chart(id))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ ...chart(1), audioYoutubeId: null });
    const cache = createChartCache(fetch);
    await expect(cache.load(1, 5)).rejects.toThrow("offline");
    await expect(cache.load(1, 5)).rejects.toThrow("Unplayable");
    expect((await cache.load(1, 5)).songId).toBe(1);
  });
});
