import { flush } from "solid-js";
import { expect, it, vi } from "vitest";

import { libraryEntry } from "~/lib/library/catalog";
import type { UsdbCatalogEvent } from "~/lib/native/contract";
import type { UsdbSearchEntry, UsdbSong } from "~/lib/native/types.gen";
import type { LocalSong } from "~/lib/ultrastar/song";

const cached = { songId: 1, title: "Old name", artist: "Élodie", usdbMtime: 1 } as UsdbSearchEntry;
const local = { txtPath: "1", hash: "local-hash", title: "Local song", artist: "Élodie", voiceCount: 1 } as LocalSong;
let publish!: () => void;
const sync = new Promise<void>((resolve) => {
  publish = resolve;
});
const login = vi.fn(async () => true);
const getSong = vi.fn(async ({ songId }: { songId: number }) => ({
  songId,
  voices: [{}, {}],
  audioYoutubeId: "audio",
}));
const fetchCatalog = vi.fn(async function* (): AsyncGenerator<UsdbCatalogEvent> {
  await sync;
  yield { type: "done", catalog: [{ ...cached, title: "New name", usdbMtime: 2 }] };
});
vi.mock("~/lib/native/client", () => ({
  native: {
    store: {
      read: async ({ file }: { file: string }) => {
        if (file === "usdb-settings.json")
          return { version: "1.0.0", credentials: { username: "fixture", password: "fixture" }, loggedIn: true };
        if (file === "usdb-catalog.json") return { catalog: [cached], lastMtime: 1, lastSongIds: [1] };
        return null;
      },
      write: async () => {},
    },
    usdb: { login, getSong, fetchCatalog },
  },
  safe: async (p: Promise<unknown>) => [null, await p],
}));
vi.mock("./songs", () => ({
  songsStore: { songs: () => [local], searchIndex: () => createSongSearchIndex([local], "txtPath") },
}));
const { createSongSearchIndex } = await import("~/hooks/use-song-filter");
const { usdbStore } = await import("./usdb");
const { libraryStore: library } = await import("./library");
const { settingsStore } = await import("./settings");

it("withdraws cover and sample URLs offline without losing local artwork or cached metadata", () => {
  const entry = libraryEntry({
    ...cached,
    coverUrl: "https://example.org/cover",
    sampleUrl: "https://example.org/preview",
  });
  const chart = { songId: 1, coverUrl: entry.coverUrl } as UsdbSong;
  const installed = libraryEntry({ ...local, coverUrl: "media://local/cover" });
  library.setNetworkDown(false);
  flush();
  expect(library.coverUrl(entry)).toBe(entry.coverUrl);
  expect(library.sampleUrl(entry)).toMatch(/^media:\/\/usdb-sample\//);
  for (const forced of [true, false]) {
    settingsStore.saveGeneral({ ...settingsStore.general(), forceOfflineMode: forced });
    library.setNetworkDown(!forced);
    flush();
    expect(library.coverUrl(entry)).toBeNull();
    expect(library.coverUrl(chart)).toBeNull();
    expect(library.sampleUrl(entry)).toBeNull();
    expect(library.coverUrl(installed)).toBe(installed.coverUrl);
    expect(library.coverUrl(installed.local)).toBe(installed.coverUrl);
  }
  library.setNetworkDown(false);
  flush();
  expect(library.coverUrl(chart)).toBe("https://example.org/cover");
  expect(library.sampleUrl(entry)).not.toBeNull();
});

it("keeps local and cached results usable throughout a shared background refresh without loading charts", async () => {
  await usdbStore.initializeSettings();
  flush();
  const warming = library.warm();
  expect(library.warm()).toBe(warming);
  expect(library.entries("local")[0]?.title).toBe("Local song");
  await vi.waitFor(() => expect(fetchCatalog).toHaveBeenCalledOnce());
  flush();
  expect(library.search("mixed", "elodie").map((item) => item.key)).toEqual(["local:1", "usdb:1"]);
  expect(library.search("usdb", "old")).toHaveLength(1);
  expect(library.status()).toBe("syncing");
  expect(getSong).not.toHaveBeenCalled();
  publish();
  await warming;
  flush();
  expect(library.status()).toBe("ready");
  expect(library.search("usdb", "old")).toHaveLength(0);
  const item = library.search("usdb", "new")[0]!;
  expect(library.voiceCount(item)).toBeUndefined();
  await Promise.all([library.load(item), library.load(item)]);
  flush();
  expect(login).toHaveBeenCalledOnce();
  expect(getSong).toHaveBeenCalledOnce();
  expect(library.voiceCount(item)).toBe(2);
  library.setNetworkDown(true);
  flush();
  expect(library.playable(item)).toBe(false);
  expect(library.playable(library.entries("local")[0]!)).toBe(true);
  expect(library.resolve(item.ref)?.title).toBe("New name");
  await expect(library.load(item)).rejects.toThrow("unavailable");
});

it("exposes full sync progress but no partial results, and keeps a local skip stable when indexing finishes", async () => {
  const { collectionsStore } = await import("./collections");
  await usdbStore.initialize();
  await usdbStore.clearCatalog();
  library.setNetworkDown(false);
  library.invalidate();
  flush();
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  fetchCatalog.mockImplementationOnce(async function* () {
    yield { type: "progress", fetched: 500, total: 27000 } as const;
    await pending;
    yield { type: "done", catalog: Array.from({ length: 501 }, (_, songId) => ({ ...cached, songId })) } as const;
  });
  const warming = library.warm();
  await vi.waitFor(() => expect(usdbStore.syncProgress()?.fetched).toBe(500));
  expect(library.status()).toBe("loading");
  expect(library.entries("usdb")).toHaveLength(0);
  collectionsStore.browseLocal();
  flush();
  const visible = library.entries(library.pool());
  finish();
  await warming;
  flush();
  expect(library.status()).toBe("ready");
  expect(library.pool()).toBe("local");
  expect(library.entries(library.pool())).toEqual(visible);
  collectionsStore.setPool("mixed");
  flush();
  expect(library.search(library.pool(), "elodie")).toHaveLength(502);
});
