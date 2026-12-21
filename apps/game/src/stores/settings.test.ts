import { flush } from "solid-js";
import { expect, it, vi } from "vitest";

const write = vi.fn(async () => {});
vi.mock("~/lib/native/client", () => ({
  native: { store: { read: async () => ({ songs: { paths: ["/old", "/keep", "/old"] } }), write } },
}));
const { initializeSettings, settingsStore } = await import("./settings");

it("saves song folder and playground edits together without duplicate paths", async () => {
  await initializeSettings();
  flush();
  write.mockClear();
  settingsStore.removeSongPath("/old");
  settingsStore.addSongPath("/new");
  settingsStore.addSongPath("/new");
  settingsStore.setGeneral("singingView", "scrolling");
  flush();

  expect(settingsStore.songPaths()).toEqual(["/keep", "/new"]);
  expect(write).toHaveBeenCalledExactlyOnceWith({
    file: "settings.json",
    data: expect.objectContaining({
      songs: { paths: ["/keep", "/new"] },
      general: expect.objectContaining({ singingView: "scrolling" }),
    }),
  });
});
