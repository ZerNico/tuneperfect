import { describe, expect, it } from "vitest";

import { bottomLyricsPlayer, defaultVoice } from "./duet";

const parts = (players: number, voices: number) =>
  Array.from({ length: players }, (_, i) => defaultVoice(i, players, voices));

describe("defaultVoice", () => {
  it("groups a duet's parts by screen half", () => {
    expect(parts(1, 2)).toEqual([0]);
    expect(parts(2, 2)).toEqual([0, 1]);
    expect(parts(3, 2)).toEqual([0, 0, 1]);
    expect(parts(4, 2)).toEqual([0, 0, 1, 1]);
  });

  it("puts everyone on the only part of a solo song (or a song without parts)", () => {
    expect(parts(4, 1)).toEqual([0, 0, 0, 0]);
    expect(parts(2, 0)).toEqual([0, 0]);
  });
});

describe("bottomLyricsPlayer", () => {
  const p = (voice: number, name: string) => ({ voice, name });

  it("shows the other part when the bottom half sings it", () => {
    const players = [p(0, "a"), p(0, "b"), p(1, "c"), p(1, "d")];
    expect(bottomLyricsPlayer(players[0], players.slice(2), players)?.name).toBe("c");
  });

  it("shows the other part when only the top half sings it (voices alternating)", () => {
    const players = [p(0, "a"), p(1, "b"), p(0, "c"), p(1, "d")];
    expect(bottomLyricsPlayer(players[0], players.slice(2), players)?.name).toBe("d");
    const three = [p(0, "a"), p(1, "b"), p(0, "c")];
    expect(bottomLyricsPlayer(three[0], three.slice(2), three)?.name).toBe("b");
  });

  it("follows the bottom half when everyone sings the same part, and mirrors the top without one", () => {
    const players = [p(0, "a"), p(0, "b")];
    expect(bottomLyricsPlayer(players[0], players.slice(1), players)?.name).toBe("b");
    expect(bottomLyricsPlayer(players[0], [], [players[0]])?.name).toBe("a");
  });
});
