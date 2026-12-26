import type MiniSearch from "minisearch";
import { createRoot, createSignal } from "solid-js";
import * as v from "valibot";

import { createSongSearchIndex } from "~/hooks/use-song-filter";
import { native, safe } from "~/lib/native/client";
import type { UsdbSearchEntry } from "~/lib/native/types.gen";
import { report } from "~/lib/report";
import { createPersistentStore } from "~/lib/utils/store";

import {
  type CatalogData,
  catalogWatermark,
  collectCatalog,
  EMPTY_CATALOG,
  mergeCatalog,
  parseCatalogData,
} from "./usdb-catalog";

export type { UsdbSearchEntry } from "~/lib/native/types.gen";

const buildSearchIndex = (items: UsdbSearchEntry[]) => createSongSearchIndex(items, "songId");

// Build off to the side in short batches. Readers keep using the old index until the
// new catalog and its corresponding index can be published together.
async function indexCatalog(items: UsdbSearchEntry[]) {
  const index = buildSearchIndex([]);
  // MiniSearch's addAllAsync chains zero-delay timers. Chromium clamps those to
  // 4 ms after a few batches. Yield to input and painting without the timer floor.
  const chunkSize = 400;
  for (let start = 0; start < items.length; start += chunkSize) {
    if (start) await globalThis.scheduler?.yield();
    index.addAll(items.slice(start, start + chunkSize));
  }
  return index;
}

const usdbSettingsSchema = v.object({
  version: v.literal("1.0.0"),
  credentials: v.object({
    username: v.string(),
    password: v.string(),
  }),
  loggedIn: v.optional(v.boolean(), false),
  catalogCount: v.optional(v.number(), 0),
});

type UsdbSettings = v.InferOutput<typeof usdbSettingsSchema>;

const defaultUsdbSettings: UsdbSettings = {
  version: "1.0.0",
  credentials: {
    username: "",
    password: "",
  },
  loggedIn: false,
  catalogCount: 0,
};

const usdbSettingsStore = createPersistentStore({
  filename: "usdb-settings.json",
  schema: usdbSettingsSchema,
  defaults: defaultUsdbSettings,
});

// Catalog stored in a separate file (~15MB) to avoid slowing down the settings store
const CATALOG_FILENAME = "usdb-catalog.json";

async function loadCatalog(): Promise<CatalogData> {
  try {
    const data = await native.store.read({ file: CATALOG_FILENAME });
    if (!data) return EMPTY_CATALOG;
    const catalog = parseCatalogData(data);
    if (!catalog) console.warn("The saved USDB catalog is invalid, it will be synced again");
    return catalog ?? EMPTY_CATALOG;
  } catch (error) {
    // Only a cache of USDB: the next sync fetches it again.
    console.error("Failed to load USDB catalog:", error);
    return EMPTY_CATALOG;
  }
}

async function saveCatalog(data: CatalogData): Promise<void> {
  try {
    await native.store.write({ file: CATALOG_FILENAME, data: { ...data } });
  } catch (error) {
    console.error("Failed to save USDB catalog:", error);
  }
}

function createUsdbStore() {
  const settings = usdbSettingsStore.state;
  const setSettings = usdbSettingsStore.setState;

  // The catalog as of the last publish, plus its sync watermark. Plain (not signals), so a sync reads what it
  // wrote before the signals flush.
  let current: CatalogData = EMPTY_CATALOG;
  let index = buildSearchIndex([]);

  const [catalog, setCatalog] = createSignal<UsdbSearchEntry[]>([]);
  const [searchIndex, setSearchIndex] = createSignal<MiniSearch<UsdbSearchEntry>>(index);

  const loggedIn = () => settings.loggedIn;
  const setLoggedIn = (value: boolean) =>
    setSettings((draft) => {
      draft.loggedIn = value;
    });
  const [sessionActive, setSessionActive] = createSignal(false);
  const [syncing, setSyncing] = createSignal(false);
  const [syncProgress, setSyncProgress] = createSignal<{ fetched: number; total: number; indexing?: boolean } | null>(
    null,
  );
  const [initialized, setInitialized] = createSignal(false);

  /** Shows a catalog; `nextIndex` when its search index was rebuilt (an incremental sync updates it in place). */
  const publish = (next: CatalogData, nextIndex = index) => {
    current = next;
    index = nextIndex;
    setCatalog(next.catalog);
    setSearchIndex(nextIndex);
    setSettings((draft) => {
      draft.catalogCount = next.catalog.length;
    });
  };

  const catalogCount = () => settings.catalogCount;

  const credentials = () => settings.credentials;

  let generation = 0;
  let signingIn: Promise<boolean> | undefined;
  let syncInFlight: Promise<boolean> | undefined;
  /** Outdates running work: its results are dropped and the next sync starts fresh. */
  const cancelSync = () => {
    generation++;
    syncInFlight = undefined;
    setSyncing(false);
    setSyncProgress(null);
  };
  const setCredentials = (username: string, password: string) => {
    cancelSync();
    signingIn = undefined;
    setSettings((draft) => {
      draft.credentials = { username, password };
      draft.loggedIn = false;
    });
    setSessionActive(false);
  };

  const initializeSettings = () => usdbSettingsStore.initialize();

  let cleared = false;
  let initializing: Promise<void> | undefined;
  const initialize = () =>
    (initializing ??= (async () => {
      await usdbSettingsStore.initialize();
      const data = await loadCatalog();
      let cachedIndex;
      try {
        cachedIndex = await indexCatalog(data.catalog);
      } catch (error) {
        // A corrupt cache (e.g. duplicate document ids) mustn't prevent a fresh sync.
        console.warn("Could not index cached USDB songs", error);
        setInitialized(true);
        return;
      }
      // A sync or an explicit clear that finished meanwhile takes precedence.
      if (current === EMPTY_CATALOG && !cleared) publish(data, cachedIndex);
      setInitialized(true);
    })());

  const startLogin = async (): Promise<boolean> => {
    const started = generation;
    const { username, password } = credentials();
    if (!username || !password) return false;

    const [error, success, isDefined] = await safe(native.usdb.login({ username, password }));
    if (generation !== started) return false;
    if (!error && success) {
      setLoggedIn(true);
      setSessionActive(true);
      return true;
    }
    if (!error || isDefined) {
      // Rejected by USDB (or its response couldn't be understood): the creds are bad.
      setLoggedIn(false);
    } else {
      // Transport error — keep the persisted flag, creds may still be valid.
      console.error("USDB login failed:", error);
      report("usdb.login", error);
    }

    setSessionActive(false);
    return false;
  };

  function login() {
    if (signingIn) return signingIn;
    const flight = startLogin().finally(() => {
      if (signingIn === flight) signingIn = undefined;
    });
    signingIn = flight;
    return flight;
  }

  const logout = async () => {
    try {
      await native.usdb.logout();
    } catch {
      // Ignore
    }
    setCredentials("", "");
  };

  const runSync = async (force: boolean): Promise<boolean> => {
    const started = generation;
    setSyncing(true);
    setSyncProgress(null);

    try {
      const isFullSync = force || current.lastMtime === 0;
      if (isFullSync) {
        setSyncProgress({ fetched: 0, total: 27000 });
      }

      // Progress arrives per fetched page, then the entries.
      const entries = await collectCatalog(
        await native.usdb.fetchCatalog({
          lastMtime: isFullSync ? 0 : current.lastMtime,
          lastSongIds: isFullSync ? [] : current.lastSongIds,
        }),
        (progress) => {
          if (started === generation) setSyncProgress(progress);
        },
      );

      if (generation !== started) return false;
      if (!isFullSync && entries.length === 0) return true;

      let nextCatalog: UsdbSearchEntry[];
      let nextIndex = index;
      if (isFullSync) {
        if (!entries.length) return false;
        setSyncProgress({ fetched: entries.length, total: entries.length, indexing: true });
        nextCatalog = entries;
        nextIndex = await indexCatalog(entries);
        if (generation !== started) return false;
      } else {
        const merged = mergeCatalog(current.catalog, entries);
        // The index is updated in place; the new catalog array tells readers to search again.
        for (const entry of merged.changed) nextIndex.replace(entry);
        nextIndex.addAll(merged.added);
        nextCatalog = merged.catalog;
      }

      const next: CatalogData = { catalog: nextCatalog, ...catalogWatermark(nextCatalog) };
      publish(next, nextIndex);
      await saveCatalog(next);
      return true;
    } catch (error) {
      console.error("Catalog sync error:", error);
      if (navigator.onLine) report("usdb.sync", error);
      return false;
    } finally {
      if (started === generation) {
        setSyncing(false);
        setSyncProgress(null);
      }
    }
  };

  /**
   * Fetches new and changed songs (everything on the first or a forced sync). Resolves whether it succeeded.
   * A sync that is already running is shared, not started twice.
   */
  const syncCatalog = (force = false): Promise<boolean> => {
    if (syncInFlight) return syncInFlight;
    if (!sessionActive()) return Promise.resolve(false);

    const flight = runSync(force).finally(() => {
      if (syncInFlight === flight) syncInFlight = undefined;
    });
    syncInFlight = flight;
    return flight;
  };

  const clearCatalog = async () => {
    cancelSync();
    cleared = true;
    publish(EMPTY_CATALOG, buildSearchIndex([]));
    await saveCatalog(EMPTY_CATALOG);
  };

  return {
    credentials,
    setCredentials,
    loggedIn,
    sessionActive,
    login,
    logout,
    catalog,
    catalogCount,
    searchIndex,
    initialized,
    initializeSettings,
    initialize,
    syncing,
    syncProgress,
    syncCatalog,
    clearCatalog,
  };
}

export const usdbStore = createRoot(() => createUsdbStore());
export const initializeUsdbStore = () => usdbStore.initializeSettings();
