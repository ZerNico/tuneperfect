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
    resolve: (value: SongRef) => {
      if (value.source === "usdb") return { ref: value };
      if (value.hash.startsWith(song.hash)) return { ref: value.hash === song.hash ? ref : value, local: song };
    },
    playable: () => true,
    coverUrl: () => null,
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
    round.endRound({ scores: [], stats: [] });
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
    round.endRound({ scores: [], stats: [] });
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
    round.endRound({ scores: [], stats: [] });
    flush();
    expect(navigate).toHaveBeenLastCalledWith({ to: "/game/next" });
    roundStore.setSettings((prev) => prev && { ...prev, songs: prev.songs.slice(1) });
    flush();
    round.endRound({ scores: [], stats: [] });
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

  it("accepts two controller picks on the same staged medley before a refresh", () => {
    queueStore.begin("Test", [ref, copy(2)], "/sing");
    flush();
    const { id } = queueStore.stageMedley(queueStore.medleySongs())!;
    flush();
    const assign = { type: "assign", id, voice: 0 } as const;
    expect(dispatchQueue("host", { ...assign, spot: 0, player: "local:room" }).ok).toBe(true);
    expect(dispatchQueue("host", { ...assign, spot: 1, player: "user:guest" }).ok).toBe(true);
    flush();
    expect(queueStore.next()?.lineup?.map((slot) => slot?.id)).toEqual(["local:room", "user:guest"]);
  });

  it("checks volunteers against a simultaneous reorder before the TV refreshes", () => {
    queueStore.begin("Test", [ref, copy(2)], "/sing");
    flush();
    const [first, second] = queueStore.state().upcoming;
    const volunteer = { type: "volunteer", sing: true, voice: 0 } as const;
    expect(dispatchQueue("host", { type: "move", id: second!.id, by: -1 }).ok).toBe(true);
    expect(dispatchQueue("guest", { ...volunteer, id: first!.id }).ok).toBe(false);
    expect(dispatchQueue("guest", { ...volunteer, id: second!.id }).ok).toBe(true);
    flush();
    expect(queueStore.next()?.lineup?.[1]?.id).toBe("user:guest");
    expect(queueStore.state().upcoming[1]?.lineup).toBeUndefined();
  });

  it("does not start an outdated lineup when a volunteer joins just before TV confirmation", () => {
    const { queue, dispose } = createRoot((dispose) => ({ queue: useQueueActions(), dispose }));
    try {
      queueStore.assign(queueStore.next()!, 0, { player: local, voice: 0 });
      flush();
      const shown = queueStore.next()!;
      expect(dispatchQueue("guest", { type: "volunteer", id: shown.id, sing: true, voice: 1 }).ok).toBe(true);
      expect(queue.play(shown, [duetSong])).toBe(false);
      flush();
      expect(queueStore.lineupFor(queueStore.next()!).players.map(({ player }) => player.id)).toEqual([
        "room",
        "guest",
      ]);
    } finally {
      dispose();
    }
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

describe("singers picked from phones", () => {
  const rowOf = (index: number) => queueStore.state().upcoming[index]!;
  const stateOf = async (userId: string) => {
    const watch = watchQueue(userId);
    try {
      return (await watch.next()).value!;
    } finally {
      await watch.return(undefined);
    }
  };

  it("stores the singers a phone with full control queues a song with on its row, for this song only", async () => {
    queueStore.begin("Test", [], "/sing");
    flush();
    const request = { type: "request", songId: song.hash } as const;
    expect(dispatchQueue("host", { ...request, singers: [null, { player: "local:room" }] }).ok).toBe(false);
    expect(dispatchQueue("host", { ...request, singers: [{ player: "user:fake" }] }).ok).toBe(false);
    expect(dispatchQueue("host", { ...request, singers: [null, { player: "user:guest", voice: 2 }] }).ok).toBe(false);
    expect(
      dispatchQueue("host", { ...request, singers: [{ player: "local:room" }, { player: "user:guest", voice: 1 }] }).ok,
    ).toBe(true);
    flush();
    expect(rowOf(0)).toMatchObject({
      lineup: [
        { id: "local:room", kind: "wired" },
        { id: "user:guest", kind: "phone", voice: 1 },
      ],
      phoneLineup: true,
    });
    const host = await stateOf("host");
    expect(host.upcoming[0]).toMatchObject({
      custom: true,
      voices: [expect.any(String), expect.any(String)],
      singers: [
        { id: "local:room", voice: 0 },
        { id: "user:guest", voice: 1 },
      ],
    });
  });

  it("ignores other singers from phones without full control but seats the requester who wants to sing", async () => {
    queueStore.begin("Test", [copy(2)], "/sing");
    flush();
    const songId = song.hash;
    const request = { type: "request", songId, sing: true } as const;
    expect(dispatchQueue("guest", { ...request, singers: [{ player: "local:room" }] }).ok).toBe(true);
    flush();
    expect(rowOf(1).lineup).toEqual([undefined, { id: "user:guest", kind: "phone" }]);
    const other = await stateOf("other");
    // Rows with the usual singers say nothing, the others only names.
    expect(other.upcoming[0]).not.toHaveProperty("singers");
    expect(other.upcoming[1]).toMatchObject({ custom: true, singers: [null, { name: apiUser("guest").username }] });
    expect(other.upcoming[1]!.singers![1]).not.toHaveProperty("id");
    // Without a connected phone mic, a wired spot.
    queueStore.remove(rowOf(1).id);
    connected = false;
    expect(dispatchQueue("other", request).ok).toBe(true);
    flush();
    expect(rowOf(1).lineup).toEqual([{ id: "user:other", kind: "wired" }]);
  });

  it("changes and resets the singers of any upcoming row, with full control only", () => {
    queueStore.begin("Test", [ref, copy(2)], "/sing");
    flush();
    const id = rowOf(1).id;
    const action = { type: "assign", id, spot: 1, player: "user:guest", voice: 1 } as const;
    expect(dispatchQueue("guest", action).ok).toBe(false);
    expect(dispatchQueue("host", action).ok).toBe(true);
    flush();
    expect(rowOf(1)).toMatchObject({ lineup: [undefined, { id: "user:guest", kind: "phone", voice: 1 }] });
    expect(rowOf(0).lineup).toBeUndefined();
    expect(dispatchQueue("guest", { type: "reset", id }).ok).toBe(false);
    expect(dispatchQueue("host", { type: "reset", id }).ok).toBe(true);
    flush();
    expect(rowOf(1).lineup).toBeUndefined();
    expect(rowOf(1).phoneLineup).toBeUndefined();
    expect(dispatchQueue("host", { type: "reset", id }).ok).toBe(false);
  });

  it("keeps no part for a row whose chart isn't known yet, so a duet's default parts apply later", async () => {
    const online: SongRef = { source: "usdb", songId: 7, title: "Online", artist: "Artist" };
    queueStore.begin("Test", [ref, online], "/sing");
    flush();
    const id = rowOf(1).id;
    expect(dispatchQueue("host", { type: "assign", id, spot: 1, player: "user:guest", voice: 1 }).ok).toBe(true);
    flush();
    expect(rowOf(1).lineup).toEqual([undefined, { id: "user:guest", kind: "phone" }]);
    const row = (await stateOf("host")).upcoming[1]!;
    expect(row).not.toHaveProperty("voices");
    expect(row.singers?.[1]).toEqual({ id: "user:guest", name: apiUser("guest").username });

    // The first spot is empty. While the chart loads the live slot still needs a valid part.
    queueStore.remove(rowOf(0).id);
    flush();
    const next = await stateOf("host");
    expect(next.nextId).toBe(id);
    expect(next.spots[1]?.singer?.voice).toBe(0);
  });

  it("carries the singers of an approved request onto its row", () => {
    setRequestMode("approval");
    queueStore.begin("Test", [], "/sing");
    flush();
    expect(dispatchQueue("guest", { type: "request", songId: song.hash, sing: true }).ok).toBe(true);
    flush();
    const request = queueStore.state().requests[0]!;
    expect(request.lineup).toEqual([undefined, { id: "user:guest", kind: "phone" }]);
    expect(queueStore.count()).toBe(0);
    expect(dispatchQueue("host", { type: "review", id: request.id, accept: true }).ok).toBe(true);
    flush();
    expect(rowOf(0)).toMatchObject({ lineup: request.lineup, phoneLineup: true });
  });

  it("leaves the spots nobody picked to whoever is remembered when the song comes up", () => {
    queueStore.begin("Test", [], "/sing");
    queueStore.remember([{ id: "local:room", kind: "wired" }]);
    flush();
    expect(dispatchQueue("guest", { type: "request", songId: song.hash, sing: true }).ok).toBe(true);
    flush();
    const ids = () => queueStore.lineupFor(rowOf(0)).singers.map((singer) => singer && singer.player.id);
    expect(ids()).toEqual(["room", "guest"]);
    queueStore.remember([]);
    flush();
    expect(ids()).toEqual([undefined, "guest"]);
  });

  it("unseats a requester who withdraws while someone else still wants the song", () => {
    queueStore.begin("Test", [], "/sing");
    setRequestMode("approval");
    flush();
    expect(dispatchQueue("guest", { type: "request", songId: song.hash, sing: true }).ok).toBe(true);
    expect(dispatchQueue("other", { type: "request", songId: song.hash }).ok).toBe(true);
    flush();
    const request = queueStore.state().requests[0]!;
    expect(request.lineup).toEqual([undefined, { id: "user:guest", kind: "phone" }]);
    expect(dispatchQueue("guest", { type: "withdraw", id: request.id }).ok).toBe(true);
    flush();
    expect(queueStore.state().requests[0]!.lineup).toBeUndefined();
  });

  it("seats a later requester who wants to sing an already requested song too", () => {
    queueStore.begin("Test", [], "/sing");
    setRequestMode("approval");
    flush();
    expect(dispatchQueue("guest", { type: "request", songId: song.hash, sing: true }).ok).toBe(true);
    connected = false;
    expect(dispatchQueue("other", { type: "request", songId: song.hash, sing: true }).ok).toBe(true);
    flush();
    expect(queueStore.state().requests[0]!.lineup).toEqual([
      { id: "user:other", kind: "wired" },
      { id: "user:guest", kind: "phone" },
    ]);
  });

  it("keeps a row's picked singers when the TV swaps in another version of the song", () => {
    queueStore.begin("Test", [], "/sing");
    flush();
    expect(
      dispatchQueue("host", { type: "request", songId: song.hash, singers: [null, { player: "user:guest", voice: 1 }] })
        .ok,
    ).toBe(true);
    flush();
    expect(queueStore.replace(rowOf(0).id, copy(3))).toBe(true);
    flush();
    expect(rowOf(0)).toMatchObject({ lineup: [undefined, { id: "user:guest", kind: "phone" }], picked: true });
    expect(rowOf(0).lineup![1]).not.toHaveProperty("voice");
  });
});
