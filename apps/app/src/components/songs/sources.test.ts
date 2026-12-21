import { createMemo, createRoot, flush } from "solid-js";
import { expect, it, vi } from "vitest";

import { createSongSources } from "./sources";

vi.mock("~/lib/i18n", () => ({ t: (key: string) => key }));
vi.mock("~/lib/library", async () => ({
  LibraryContext: (await import("solid-js")).createContext({ supported: () => true, state: () => ({ sources: [] }) }),
}));
vi.mock("~/lib/queue", async () => ({
  QueueContext: (await import("solid-js")).createContext({ supported: () => true, state: () => ({ online: true }) }),
}));

it("keeps each source's filters independent and hands requests stable, cloneable snapshots", () => {
  vi.stubGlobal("window", { scrollTo: vi.fn() });
  const { sources, filters, dispose } = createRoot((dispose) => {
    const sources = createSongSources({ legacyCount: () => 0 });
    return { sources, filters: createMemo(sources.filters), dispose };
  });
  try {
    flush();
    const info = { total: 25, sorts: [{ value: "artist", label: "Artist" }], fields: [] };
    const publish = sources.onInfo("local");
    publish(info, { query: "", filtered: false });
    flush();
    expect(sources.info()).toBe(info);
    const filtered = { ...info, total: 2 };
    publish(filtered, { query: "test", filtered: true });
    flush();
    expect(sources.info()).toBe(filtered);
    expect(sources.current().count).toBe(25);
    expect(info.total).toBe(25);
    sources.pickSort("artist");
    sources.setFilter("type", "duet");
    sources.setFilter("language", "de");
    flush();
    const first = filters();
    expect(structuredClone(first)).toEqual({ type: "duet", language: "de" });
    sources.pick("usdb");
    flush();
    expect(filters()).toEqual({});
    sources.setFilter("genre", "Pop");
    sources.pickSort("title");
    flush();
    expect(filters()).toEqual({ genre: "Pop" });
    sources.pick("local");
    flush();
    expect(filters()).toEqual(first);
    expect(sources.sortOf("local")).toBe("artist");
    sources.setFilter("type", null);
    flush();
    expect(filters()).toEqual({ language: "de" });
    expect(first).toEqual({ type: "duet", language: "de" });
  } finally {
    dispose();
    vi.unstubAllGlobals();
  }
});
