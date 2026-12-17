import type { RequestMode } from "@tuneperfect/webrtc/contracts/game";
import { createRoot, createSignal, flush } from "solid-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useQueueActions } from "~/hooks/queue-actions";
import { calculatePlayerResults, tracksHighscore } from "~/lib/game/round-totals";
import type { SongRef } from "~/lib/library/types";
import { queueStore, useQueueHost } from "~/stores/queue-state";
import { roundStore, useRoundActions } from "~/stores/round";
import { selectionStore } from "~/stores/selection";
import { apiUser, localUser, selection } from "~/test/players";
import { duetSong } from "~/test/songs";

import { dispatchQueue, watchQueue } from "./queue";

const local = localUser("room");
const song = {
  ...duetSong,
  hash: "1234",
  txtPath: "/secret/chart.txt",
  title: "Title",
  artist: "Artist",
  audioUrl: "/secret/audio",
  voiceCount: 2,
};
const navigate = vi.fn();
vi.mock("@tanstack/solid-router", () => ({ useNavigate: () => navigate }));
vi.mock("~/components/queue/manager", () => ({ confirmNewSession: async () => true, showQueue: async () => "medley" }));
vi.mock("~/lib/toast", () => ({ notify: vi.fn() }));
const ref: SongRef = { source: "local", ...song };
/** Another chart of the fixture song: a song waits in the queue only once. */
const copy = (n: number): SongRef => ({ ...ref, txtPath: `/secret/chart-${n}.txt`, hash: `${song.hash}-${n}` });
const [requestMode, setRequestMode] = createSignal<RequestMode>("open");
let controllers: string[];
let connected: boolean;
vi.mock("~/lib/i18n", () => ({ t: (key: string) => key }));
vi.mock("~/lib/remote", () => ({
  OK: { ok: true },
  NOT_ALLOWED: { ok: false },
  STALE: { ok: false },
  UNAVAILABLE: { ok: false },
}));
vi.mock("~/lib/phone-mic", () => ({ phoneMics: { isConnected: () => connected } }));
vi.mock("~/stores/library", () => ({
  libraryStore: {
    resolve: (value: SongRef) =>
      value.source === "local" && value.hash.startsWith(song.hash)
        ? { ref: value.hash === song.hash ? ref : value, local: song }
        : undefined,
    playable: () => true,
    load: async () => song,
    status: () => "disabled",
  },
}));
vi.mock("~/stores/songs", () => ({ songsStore: { songsByHash: () => new Map([[song.hash, song]]) } }));
vi.mock("~/stores/lobby", () => ({
  lobbyStore: {
    lobby: () => ({ lobby: { id: "lobby" } }),
    localPlayersInLobby: () => [local],
    remoteControlIds: () => controllers,
    requestMode: () => requestMode(),
  },
}));
vi.mock("~/stores/settings", () => ({
  settingsStore: { microphones: () => [selection(local).microphone, { kind: "phone", color: "red" }] },
}));
vi.mock("~/lib/queries", () => ({
  lobbyQueryOptions: () => ({}),
  queryDataOr: () => ({ users: [apiUser("host"), apiUser("guest"), apiUser("other")] }),
}));
vi.mock("@tanstack/solid-query", () => ({ useQuery: () => ({}) }));

beforeEach(() => {
  connected = true;
  setRequestMode("open");
  controllers = ["host"];
  queueStore.clearRequests();
  // Remembered singers last the whole evening: start each test without the previous one's.
  queueStore.remember([]);
  queueStore.begin("Test", [ref], "/sing");
  const dispose = createRoot((dispose) => {
    useQueueHost(() => true);
    return dispose;
  });
  flush();
  return dispose;
});

it("a phone-picked queue plays one full song per results screen and rechecks offline phones before advancing", async () => {
  const { queue, round, dispose } = createRoot((dispose) => ({
    queue: useQueueActions(),
    round: useRoundActions(),
    dispose,
  }));
  try {
    const origin = { to: "/sing/playlists", search: { id: "test", from: "settings" } } as const;
    await queue.start("Test", [ref, copy(2), copy(3)], origin);
    flush();
    const first = queueStore.next()!;
    expect(selectionStore.queueItemId()).toBe(first.id);
    expect(navigate).toHaveBeenLastCalledWith({ to: "/sing/select" });
    dispatchQueue("host", { type: "assign", id: first.id, spot: 1, player: "user:guest", voice: 1 });
    flush();
    expect(queue.play(queueStore.next()!, selectionStore.songs())).toBe(true);
    flush();
    expect(roundStore.settings()?.queueItemId === queueStore.state().current?.id).toBe(true);
    expect(roundStore.settings()?.songs).toMatchObject([{ mode: "single", length: "full", players: [{ voice: 1 }] }]);
    expect(roundStore.settings()?.returnTo).toEqual(origin);
    round.endRound([], []);
    flush();
    expect(navigate).toHaveBeenLastCalledWith({ to: "/game/score" });
    expect(roundStore.results()).toHaveLength(1);
    // Next always goes through singer selection. The phone-picked singers played only that song,
    // so nothing is prefilled and the TV picks them for this one.
    await queue.next();
    flush();
    expect(navigate).toHaveBeenLastCalledWith({ to: "/sing/select" });
    expect(queueStore.lineupFor(queueStore.next()!).players).toHaveLength(0);
    expect(queueStore.assign(queueStore.next()!, 1, { player: apiUser("guest"), voice: 0 })).toBe(true);
    flush();
    expect(queue.play(queueStore.next()!, selectionStore.songs())).toBe(true);
    flush();
    expect(navigate).toHaveBeenLastCalledWith({ to: "/game" });
    expect(roundStore.results()).toHaveLength(0);
    expect(queueStore.count()).toBe(1);
    // The TV's own pick is remembered and prefills the next song's selection.
    expect(queueStore.lineupFor(queueStore.next()!).players.map(({ player }) => player.id)).toEqual(["guest"]);
    round.endRound([], []);
    flush();
    connected = false;
    await queue.next();
    flush();
    expect(navigate).toHaveBeenLastCalledWith({ to: "/sing/select" });
    expect(queueStore.count()).toBe(1);
    expect(roundStore.settings()?.queueItemId === queueStore.state().current?.id).toBe(false);
    round.returnRound();
    expect(navigate).toHaveBeenLastCalledWith(origin);
  } finally {
    dispose();
    roundStore.reset();
  }
});

it("shares a queued medley as one round, with one lineup and no paths or individual high scores", async () => {
  const { queue, round, dispose } = createRoot((dispose) => ({
    queue: useQueueActions(),
    round: useRoundActions(),
    dispose,
  }));
  queueStore.begin("Test", [ref, copy(2)], "/sing");
  flush();
  queue.open();
  await vi.waitFor(() => expect(selectionStore.mode()).toBe("medley"));
  flush();
  const id = selectionStore.queueItemId()!;
  queueStore.add(ref);
  flush();
  const watch = watchQueue("guest");
  try {
    const state = (await watch.next()).value!;
    expect(state.nextId).toBe(id);
    expect(state.upcoming[0]).toMatchObject({ id, songId: `medley:${id}`, available: true });
    expect(JSON.stringify(state)).not.toContain("/secret/");
    expect(state.voices).toEqual([]);
    expect(dispatchQueue("guest", { type: "volunteer", id, sing: true, voice: 1 }).ok).toBe(false);
    expect(dispatchQueue("guest", { type: "volunteer", id, sing: true, voice: 0 }).ok).toBe(true);
    flush();
    expect(selectionStore.mode()).toBe("medley");
    expect(selectionStore.songs()).toHaveLength(2);
    expect(queue.play(queueStore.next()!, selectionStore.songs())).toBe(true);
    flush();
    expect(roundStore.settings()?.songs.map((s) => [s.mode, s.length, s.players.length])).toEqual([
      ["medley", "short", 1],
      ["medley", "short", 1],
    ]);
    expect(queueStore.count()).toBe(1);
    round.endRound([], []);
    flush();
    expect(navigate).toHaveBeenLastCalledWith({ to: "/game/next" });
    roundStore.setSettings((prev) => prev && { ...prev, songs: prev.songs.slice(1) });
    flush();
    round.endRound([], []);
    flush();
    expect(navigate).toHaveBeenLastCalledWith({ to: "/game/score" });
    expect(roundStore.settings()?.queueItemId === queueStore.state().current?.id).toBe(true);
    expect(roundStore.results()).toHaveLength(2);
    expect(tracksHighscore(roundStore.results())).toBe(false);
    expect(calculatePlayerResults(roundStore.results())).toHaveLength(1);
    expect(roundStore.claimResults()).toBe(true);
    expect(roundStore.claimResults()).toBe(false);
    await queue.next();
    flush();
    expect(navigate).toHaveBeenLastCalledWith({ to: "/sing/select" });
    expect(selectionStore.mode()).toBe("single");
  } finally {
    await watch.return(undefined);
    dispose();
    roundStore.reset();
  }
});

it("Play as medley from a playlist leaves the live order and pending requests untouched", async () => {
  const { queue, dispose } = createRoot((dispose) => ({ queue: useQueueActions(), dispose }));
  try {
    queueStore.request("guest", "Guest", { ...ref, hash: "request" }, "approval");
    flush();
    const before = queueStore.state();
    const origin = { to: "/sing/playlists", search: { id: "mix", from: "settings" } } as const;
    await queue.playlistMedley([ref, ref], origin);
    flush();
    expect(selectionStore.queueItemId()).toBeUndefined();
    expect(selectionStore.mode()).toBe("medley");
    expect(selectionStore.returnTo()).toEqual(origin);
    expect(queueStore.state()).toBe(before);
    expect(navigate).toHaveBeenLastCalledWith({ to: "/sing/select" });
  } finally {
    dispose();
  }
});

it("lists every waiting song id once the shared rows are cut, and leaves it out for short queues", async () => {
  const short = watchQueue("guest");
  try {
    expect((await short.next()).value).not.toHaveProperty("waiting");
  } finally {
    await short.return(undefined);
  }
  const refs = Array.from({ length: 120 }, (_, index): SongRef => ({ ...ref, hash: `song-${index}` }));
  queueStore.begin("Long", refs, "/sing");
  flush();
  const watch = watchQueue("guest");
  try {
    const state = (await watch.next()).value!;
    expect(state.upcoming).toHaveLength(100);
    expect(state.waiting).toHaveLength(120);
    expect(state.waiting).toContain("song-119");
  } finally {
    await watch.return(undefined);
  }
});

describe("phone queue authorization", () => {
  it("publishes the effective mode and enforces changes on requests from already connected phones", async () => {
    queueStore.begin("Test", [], "/sing");
    flush();
    const guest = watchQueue("guest");
    const action = { type: "request", songId: song.hash } as const;
    try {
      expect((await guest.next()).value?.requestMode).toBe("open");
      expect(dispatchQueue("guest", action).ok).toBe(true);
      expect(dispatchQueue("other", action).ok).toBe(false);
      flush();
      const state = (await guest.next()).value!;
      expect(state.upcoming).toHaveLength(1);
      expect(state.upcoming[0]?.requester).toBe(apiUser("guest").username);
      expect(state.upcoming[0]).not.toHaveProperty("requestedBy");
      expect(state.requests).toEqual([]);
      queueStore.remove(state.upcoming[0]!.id);
      setRequestMode("disabled");
      flush();
      expect((await guest.next()).value?.requestMode).toBe("disabled");
      expect(dispatchQueue("guest", action).ok).toBe(false);
      expect(dispatchQueue("host", action).ok).toBe(true);
      flush();
      expect(queueStore.count()).toBe(1);
      const host = watchQueue("host");
      expect((await host.next()).value?.requestMode).toBe("open");
      await host.return(undefined);
    } finally {
      await guest.return(undefined);
    }
  });

  it("derives identity from the peer, keeps requests pending and rechecks control on each action", async () => {
    setRequestMode("approval");
    queueStore.begin("Test", [{ ...ref, hash: "earlier" }], "/sing");
    flush();
    expect(dispatchQueue("not-in-lobby", { type: "request", songId: song.hash }).ok).toBe(false);
    expect(dispatchQueue("guest", { type: "request", songId: song.txtPath }).ok).toBe(false);
    expect(dispatchQueue("guest", { type: "request", songId: song.hash }).ok).toBe(true);
    flush();
    const request = queueStore.state().requests[0]!;
    expect(request.voters.map((voter) => voter.userId)).toEqual(["guest"]);
    expect(queueStore.count()).toBe(1);
    expect(dispatchQueue("other", { type: "withdraw", id: request.id }).ok).toBe(false);
    expect(dispatchQueue("guest", { type: "review", id: request.id, accept: true }).ok).toBe(false);
    const watch = watchQueue("other");
    const state = (await watch.next()).value!;
    await watch.return(undefined);
    expect(state.requests).toEqual([]);
    expect(state.players).toEqual([]);
    expect(JSON.stringify(state)).not.toContain("/secret/");
    expect(dispatchQueue("host", { type: "review", id: request.id, accept: true }).ok).toBe(true);
    flush();
    expect(queueStore.count()).toBe(2);
    controllers = [];
    expect(dispatchQueue("host", { type: "remove", id: queueStore.next()!.id }).ok).toBe(false);
  });

  it("rejects forged identities, bad voices, offline local users on phones and stale song ids", () => {
    const id = queueStore.next()!.id;
    const action = { type: "assign", id, spot: 1, player: "user:guest", voice: 1 } as const;
    expect(dispatchQueue("guest", action).ok).toBe(false);
    expect(dispatchQueue("host", { ...action, id: "old" }).ok).toBe(false);
    expect(dispatchQueue("host", { ...action, player: "local:room" }).ok).toBe(false);
    expect(dispatchQueue("host", { ...action, player: "user:fake" }).ok).toBe(false);
    expect(dispatchQueue("host", { ...action, voice: 2 }).ok).toBe(false);
    expect(dispatchQueue("host", action).ok).toBe(true);
    flush();
    expect(queueStore.lineupFor(queueStore.next()!).players[0]?.voice).toBe(1);
    connected = false;
    expect(queueStore.lineupFor(queueStore.next()!).players[0]?.phone?.userId).toBe("guest");
  });

  it.each(["phone", "wired"] as const)("lets a volunteer take an inherited %s spot after someone leaves", (kind) => {
    const first = queueStore.begin("Set", [ref, copy(2)], "/sing")!;
    connected = kind === "phone";
    const vacancy = kind === "phone" ? 1 : 0;
    queueStore.play(first.id, [
      { kind: "wired", id: vacancy === 0 ? "user:gone" : "local:room" },
      { kind: "phone", id: vacancy === 1 ? "user:gone" : "user:host" },
    ]);
    flush();
    const id = queueStore.next()!.id;
    expect(queueStore.lineupFor(queueStore.next()!).singers[vacancy]).toBeUndefined();
    const action = { type: "volunteer", id, sing: true, voice: 0 } as const;
    expect(dispatchQueue("guest", action).ok).toBe(true);
    expect(dispatchQueue("other", action).ok).toBe(false);
    flush();
    expect(queueStore.lineupFor(queueStore.next()!).singers[vacancy]?.player.id).toBe("guest");
  });

  it("two simultaneous volunteers cannot displace wired singers or withdraw one another", () => {
    const id = queueStore.next()!.id;
    dispatchQueue("host", { type: "assign", id, spot: 0, player: "local:room", voice: 0 });
    const action = { type: "volunteer", id, sing: true, voice: 1 } as const;
    expect(dispatchQueue("guest", action).ok).toBe(true);
    expect(dispatchQueue("other", action).ok).toBe(false);
    expect(dispatchQueue("other", { ...action, sing: false }).ok).toBe(false);
    flush();
    expect(queueStore.lineupFor(queueStore.next()!).players.map((player) => player.player.id)).toEqual([
      "room",
      "guest",
    ]);
    expect(dispatchQueue("guest", { ...action, sing: false }).ok).toBe(true);
    flush();
    expect(queueStore.lineupFor(queueStore.next()!).players.map((player) => player.player.id)).toEqual(["room"]);
  });
});
