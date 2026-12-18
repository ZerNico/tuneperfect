import { describe, expect, it } from "vitest";

import type { UsdbSearchEntry } from "~/lib/native/types.gen";

import { catalogWatermark, collectCatalog, mergeCatalog, parseCatalogData } from "./usdb-catalog";

const entry = (songId: number, usdbMtime: number, title = "") =>
  ({ songId, usdbMtime, title, artist: "Example" }) as UsdbSearchEntry;

async function* events<T>(...items: T[]) {
  for (const item of items) yield item;
}

describe("usdb catalog", () => {
  it("replaces changed songs in place and appends new ones", () => {
    const merged = mergeCatalog([entry(1, 10), entry(2, 20)], [entry(2, 30, "new"), entry(3, 30)]);
    expect(merged.catalog.map((song) => [song.songId, song.usdbMtime])).toEqual([
      [1, 10],
      [2, 30],
      [3, 30],
    ]);
    expect(merged.changed.map((song) => song.songId)).toEqual([2]);
    expect(merged.added.map((song) => song.songId)).toEqual([3]);
  });

  it("computes the watermark from the catalog it is given", () => {
    expect(catalogWatermark([entry(1, 10), entry(2, 30), entry(3, 30)])).toEqual({
      lastMtime: 30,
      lastSongIds: [2, 3],
    });
    expect(catalogWatermark([])).toEqual({ lastMtime: 0, lastSongIds: [] });
  });

  it("fails a stream that ends without the catalog", async () => {
    const progress: number[] = [];
    await expect(
      collectCatalog(events({ type: "progress", fetched: 1, total: 2 } as const), (p) => progress.push(p.fetched)),
    ).rejects.toThrow();
    expect(progress).toEqual([1]);
    await expect(
      collectCatalog(events({ type: "done", catalog: [entry(1, 1)] } as const), () => {}),
    ).resolves.toHaveLength(1);
  });

  it("rejects a persisted catalog with the wrong shape", () => {
    expect(parseCatalogData({ catalog: [entry(1, 1)], lastMtime: 1, lastSongIds: [1] })?.catalog).toHaveLength(1);
    expect(parseCatalogData({ catalog: [{ songId: "1" }], lastMtime: 1, lastSongIds: [] })).toBeNull();
    expect(parseCatalogData({ catalog: [] })).toBeNull();
  });
});
