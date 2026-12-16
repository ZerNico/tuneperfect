import { createRoot, createSignal, flush } from "solid-js";
import { expect, it, vi } from "vitest";

import { dispatchRemote, NOT_ALLOWED, OK, STALE, useRemoteExtras, watchRemote } from "./index";

const [layer, setLayer] = createSignal(0);
vi.mock("~/hooks/navigation", () => ({
  topLayer: () => layer(),
  activeActions: () => new Map(),
  cancelRemote: vi.fn(),
}));
vi.mock("~/stores/lobby", () => ({ lobbyStore: { remoteControlIds: () => ["host"] } }));

it("only acts on the current host selection, not behind a dialog or on an old screen", async () => {
  const [favorite, setFavorite] = createSignal(false);
  const [queued, setQueued] = createSignal(false);
  const options = vi.fn();
  const toggleFavorite = vi.fn(() => setFavorite((value) => !value));
  const addToQueue = vi.fn(() => setQueued(true));
  const dispose = createRoot((dispose) => {
    useRemoteExtras({
      layer: false,
      songs: () => ({
        song: { hash: "usdb:42", artist: "Artist", title: "Title" },
        songActions: { options, favorite: favorite(), toggleFavorite, queued: queued(), addToQueue },
        sort: "title",
        sorts: [],
        filters: [],
        setSort: () => OK,
        setFilter: () => OK,
      }),
    });
    return dispose;
  });
  flush();
  const watch = watchRemote("host");
  const nextSongs = async () => (await watch.next()).value!.extras!.songs!;
  try {
    const songs = await nextSongs();
    expect(songs).toMatchObject({ options: true, favorite: false, queued: false });
    const target = { surface: songs.surface, hash: "usdb:42" };
    const actions = [
      { type: "songs.options", ...target },
      { type: "songs.favorite", ...target, favorite: true },
      { type: "songs.queue", ...target },
    ] as const;
    for (const action of actions) {
      expect(dispatchRemote("guest", action)).toEqual(NOT_ALLOWED);
      expect(dispatchRemote("host", { ...action, surface: "old" })).toEqual(STALE);
      expect(dispatchRemote("host", { ...action, hash: "other" })).toEqual(STALE);
    }
    setLayer(1);
    flush();
    const hidden = await nextSongs();
    expect(hidden.options).toBe(false);
    expect(hidden.favorite).toBeUndefined();
    expect(hidden.queued).toBeUndefined();
    for (const action of actions) expect(dispatchRemote("host", action)).toEqual(STALE);

    setLayer(0);
    flush();
    for (const action of actions) expect(dispatchRemote("host", action)).toEqual(OK);
    flush();
    expect(await nextSongs()).toMatchObject({ favorite: true, queued: true });
    expect(options).toHaveBeenCalledTimes(1);
    expect(addToQueue).toHaveBeenCalledTimes(1);
    // Another phone still showing an empty heart must not remove the favorite.
    expect(dispatchRemote("host", actions[1])).toEqual(STALE);
    expect(toggleFavorite).toHaveBeenCalledTimes(1);
    expect(dispatchRemote("host", { ...actions[1], favorite: false })).toEqual(OK);
    flush();
    expect(await nextSongs()).toMatchObject({ favorite: false, queued: true });
  } finally {
    setLayer(0);
    await watch.return(undefined);
    dispose();
  }
});
