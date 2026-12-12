import { describe, expect, it, vi } from "vitest";

import type { User } from "~/lib/types";
import type { Microphone } from "~/stores/settings";

const microphones: Microphone[] = [];
vi.mock("~/stores/settings", () => ({ settingsStore: { microphones: () => microphones } }));
vi.mock("~/stores/lobby", () => ({ lobbyStore: { lobby: () => ({}) } }));
vi.mock("~/stores/songs", () => ({ songsStore: { songs: () => [{ voiceCount: 1 }] } }));
vi.mock("~/stores/round", () => ({ roundStore: {} }));
vi.mock("~/lib/i18n", () => ({ t: (key: string) => key }));
vi.mock("~/lib/toast", () => ({ notify: vi.fn() }));

const { buildDuelPlayers, validatePartyStart } = await import("./common");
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
