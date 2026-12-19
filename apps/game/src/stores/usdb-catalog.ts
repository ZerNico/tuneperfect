import * as v from "valibot";

import type { UsdbCatalogEvent } from "~/lib/native/contract";
import type { UsdbSearchEntry } from "~/lib/native/types.gen";

export interface CatalogData {
  catalog: UsdbSearchEntry[];
  /** Newest `usdbMtime` in the catalog: an incremental sync asks for songs changed since. */
  lastMtime: number;
  /** The songs with exactly `lastMtime`, so the next sync doesn't count them as new again. */
  lastSongIds: number[];
}

export const EMPTY_CATALOG: CatalogData = { catalog: [], lastMtime: 0, lastSongIds: [] };

// Checking every field of ~27k entries would be slow; the ids and timestamps the sync relies on are enough.
const entrySchema = v.custom<UsdbSearchEntry>(
  (entry) =>
    typeof entry === "object" &&
    entry !== null &&
    typeof (entry as UsdbSearchEntry).title === "string" &&
    typeof (entry as UsdbSearchEntry).artist === "string" &&
    typeof (entry as UsdbSearchEntry).songId === "number" &&
    typeof (entry as UsdbSearchEntry).usdbMtime === "number",
);

const catalogDataSchema = v.object({
  catalog: v.array(entrySchema),
  lastMtime: v.number(),
  lastSongIds: v.array(v.number()),
});

/** The persisted catalog, or null when the file holds something else (it is then synced from scratch). */
export function parseCatalogData(data: unknown): CatalogData | null {
  const result = v.safeParse(catalogDataSchema, data);
  return result.success ? result.output : null;
}

/** Where the next incremental sync starts. */
export function catalogWatermark(catalog: readonly UsdbSearchEntry[]): Omit<CatalogData, "catalog"> {
  let lastMtime = 0;
  for (const song of catalog) {
    if (song.usdbMtime > lastMtime) lastMtime = song.usdbMtime;
  }
  const lastSongIds = catalog.filter((song) => song.usdbMtime === lastMtime).map((song) => song.songId);
  return { lastMtime, lastSongIds };
}

export interface CatalogMerge {
  catalog: UsdbSearchEntry[];
  /** Entries that replace songs already in the catalog. */
  changed: UsdbSearchEntry[];
  /** Entries for songs the catalog didn't have. */
  added: UsdbSearchEntry[];
}

/** Applies an incremental sync: changed songs are replaced in place, new ones appended. */
export function mergeCatalog(previous: readonly UsdbSearchEntry[], entries: readonly UsdbSearchEntry[]): CatalogMerge {
  const existingIds = new Set(previous.map((song) => song.songId));
  const changed = new Map<number, UsdbSearchEntry>();
  const added = new Map<number, UsdbSearchEntry>();
  for (const entry of entries) {
    (existingIds.has(entry.songId) ? changed : added).set(entry.songId, entry);
  }
  return {
    catalog: [...previous.map((song) => changed.get(song.songId) ?? song), ...added.values()],
    changed: [...changed.values()],
    added: [...added.values()],
  };
}

/** The entries a catalog stream delivered. A stream that ends without them failed, it is not an empty catalog. */
export async function collectCatalog(
  events: AsyncIterable<UsdbCatalogEvent>,
  onProgress: (progress: { fetched: number; total: number }) => void,
): Promise<UsdbSearchEntry[]> {
  let entries: UsdbSearchEntry[] | undefined;
  for await (const event of events) {
    if (event.type === "progress") {
      onProgress({ fetched: event.fetched, total: event.total });
    } else {
      entries = event.catalog;
    }
  }
  if (!entries) throw new Error("The catalog sync ended without a result");
  return entries;
}
