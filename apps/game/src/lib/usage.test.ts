import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setReportSink } from "./report";
import type * as Usage from "./usage";

let counted: string[];
let usage: typeof Usage;
beforeEach(async () => {
  counted = [];
  vi.resetModules();
  const report = await import("./report");
  report.setReportSink({ count: (key) => counted.push(key.join(" ")) });
  usage = await import("./usage");
});
afterEach(() => setReportSink({}));

const general = {
  singingView: "classic",
  difficulty: "hard",
  language: "fr",
  visualEffects: "full",
  songSelectStyle: "grid",
} as never;
const song = { song: { voices: [[], []] }, mode: "single", length: "full" };
const singer = (phone: boolean) => (phone ? { phone: { userId: "a" } } : {});

it("counts what a song is sung with", () => {
  usage.countSong(
    { songs: [], returnTo: "/sing", queueItemId: "1" },
    { ...song, players: [singer(true), singer(false)] } as never,
    general,
  );
  expect(counted).toEqual(
    expect.arrayContaining([
      "round.singers 2",
      "round.microphones both",
      "round.type full",
      "round.parts duet",
      "round.view classic",
      "round.difficulty hard",
      "round.from queue",
      "game.songs 1",
    ]),
  );
});

it("knows where a round came from", () => {
  const from = (round: object) => {
    counted.length = 0;
    usage.countSong({ songs: [], ...round }, { ...song, players: [singer(false)] } as never, general);
    return counted.find((entry) => entry.startsWith("round.from"));
  };
  expect(from({ returnTo: "/sing" })).toBe("round.from songs");
  expect(from({ returnTo: "/party/versus" })).toBe("round.from versus");
  expect(from({ returnTo: "/party/tic-tac-toe" })).toBe("round.from tic-tac-toe");
  expect(from({ returnTo: { to: "/sing/playlists", search: {} }, queueItemId: "1" })).toBe("round.from queue");
});

it("counts how many songs a start gets to", () => {
  for (let index = 0; index < 6; index++) {
    usage.countSong({ songs: [] }, { ...song, players: [singer(false)] } as never, general);
  }
  expect(counted.filter((entry) => entry.startsWith("game.songs"))).toEqual([
    "game.songs 1",
    "game.songs 3",
    "game.songs 5",
  ]);
});

it("counts features and the setup once per start", () => {
  usage.countFeature("favorites");
  usage.countFeature("favorites");
  usage.countSetup({ general, microphones: 7, songs: 4999 });
  usage.countSetup({ general, microphones: 1, songs: 0 });
  expect(counted).toEqual([
    "game.feature favorites",
    "game.language en",
    "game.effects full",
    "game.song-list grid",
    "game.microphones 4",
    "game.library 1000-4999",
  ]);
});

it("counts a restarted song once", () => {
  const queued = { ...song, players: [singer(false)] } as never;
  usage.countSong({ songs: [] }, queued, general);
  const once = counted.length;
  usage.countSong({ songs: [] }, queued, general);
  expect(counted).toHaveLength(once);
});
