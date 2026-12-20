import { flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";

import type { User } from "~/lib/types";
import type { UsdbSong } from "~/lib/ultrastar/song";
import { type QueuedSong, roundStore } from "~/stores/round";
import type { Microphone } from "~/stores/settings";
import { practiceSong } from "~/test/songs";

const microphones: Microphone[] = [];
vi.mock("~/stores/settings", () => ({ settingsStore: { microphones: () => microphones } }));
vi.mock("~/stores/lobby", () => ({ lobbyStore: { lobby: () => ({}) } }));
vi.mock("~/stores/songs", () => ({ songsStore: { songs: () => [] } }));
vi.mock("~/lib/i18n", () => ({ t: (key: string) => key }));
vi.mock("~/lib/toast", () => ({ notify: vi.fn() }));

const { buildDuelPlayers, readDuelResult, takeDuelResult, validatePartyStart } = await import("./common");
const local: User = { type: "local", id: "a", username: "A" };
const other: User = { type: "local", id: "b", username: "B" };
const online: User = { id: "c", image: null, username: "C" };
const wired: Microphone = { kind: "wired", name: "USB", color: "red", channel: 0, gain: 1, delay: 100, threshold: 1 };
const phone: Microphone = { kind: "phone", color: "blue" };

describe("duel microphones", () => {
  it("rejects a tournament if any pair cannot sing", () => {
    microphones.splice(0, microphones.length, wired, phone);
    expect(validatePartyStart([online, local], "versus")).toBe(true);
    expect(validatePartyStart([online, local, other], "versus")).toBe(false);
  });

  it("finds a later wired microphone without changing team colours", () => {
    microphones.splice(0, microphones.length, wired, phone, { ...wired, channel: 1, color: "green" });
    expect(validatePartyStart([online, local, other], "versus")).toBe(true);
    const players = buildDuelPlayers(local, other, "ticTacToe");
    expect(players?.map((p) => p.microphone)).toMatchObject([{ channel: 0 }, { channel: 1 }]);
    expect(players?.map((p) => p.microphone.color)).toEqual(["red", "blue"]);
  });

  it("moves a local singer to the wired spot and keeps each device's delay", () => {
    microphones.splice(0, microphones.length, phone, wired);
    const players = buildDuelPlayers(local, online, "versus");
    expect(players?.map((p) => p.phone?.userId)).toEqual([undefined, "c"]);
    expect(players?.[0]?.microphone).toMatchObject({ kind: "wired", delay: 100 });
    expect(players?.[1]?.microphone).toEqual({ kind: "phone", color: "red" });
  });
});

describe("returning to a party game", () => {
  it("delivers an aborted start once without treating it as a broken song", () => {
    roundStore.setSettings({
      songs: [{ song: practiceSong, players: [], mode: "single", length: "full" }],
      returnTo: "/party/tic-tac-toe",
    });
    roundStore.setResults([]);
    flush();
    expect(takeDuelResult("/party/versus")).toBeNull();
    expect(takeDuelResult("/party/tic-tac-toe")).toEqual({ kind: "aborted" });
    expect(takeDuelResult("/party/tic-tac-toe")).toBeNull();
    flush();
    expect(roundStore.settings()).toBeUndefined();
  });

  it("still delivers a playback failure when a round recorded empty scores", () => {
    const song: QueuedSong = { song: practiceSong, players: [], mode: "single", length: "full" };
    roundStore.setSettings({ songs: [song], returnTo: "/party/versus" });
    roundStore.setResults([{ song, scores: [], stats: [] }]);
    flush();
    expect(takeDuelResult("/party/versus")).toEqual({ kind: "failed", song: practiceSong });
    flush();
  });
});

describe("USDB duels", () => {
  it("can start with no local songs and records online scores like local scores", () => {
    microphones.splice(0, microphones.length, wired, phone);
    expect(validatePartyStart([local, online], "versus")).toBe(true);
    const players = buildDuelPlayers(local, online, "versus")!;
    const song = { ...practiceSong, songId: 12, audioYoutubeId: "audio" } as UsdbSong;
    const scores = [1, 0].map((normal) => ({ normal, golden: 0, bonus: 0 }));
    const result = readDuelResult({ song: { song, players, mode: "single", length: "full" }, scores, stats: [] });
    expect(result).toMatchObject({ kind: "scored", song, players: [local, online] });
    if (result.kind !== "scored") throw new Error("Expected a scored duel");
    expect(result.scores[0]).toBeGreaterThan(result.scores[1]);
  });
});
