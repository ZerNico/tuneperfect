import type { CountKey } from "@tuneperfect/telemetry";

import type { QueuedSong, RoundSettings } from "~/stores/round";
import type { GeneralSettings } from "~/stores/settings";

import { count } from "./report";
import { isUsdbSong, voiceCount } from "./ultrastar/song";

type Value<Event extends CountKey[0]> = Extract<CountKey, [Event, unknown]>[1];
type Feature = Value<"game.feature">;

const MILESTONES = ["1", "3", "5", "10", "20"] as const satisfies Value<"game.songs">[];

const used = new Set<Feature>();
let songs = 0;
/** Restarting plays the same entry again. */
const started = new WeakSet<QueuedSong>();

/** Counts a feature the first time it's used since the game was opened. */
export function countFeature(feature: Feature) {
  if (used.has(feature)) return;
  used.add(feature);
  count("game.feature", feature);
}

function origin({ returnTo, queueItemId }: RoundSettings): Value<"round.from"> {
  const to = typeof returnTo === "object" ? returnTo.to : returnTo;
  if (to?.startsWith("/party/versus")) return "versus";
  if (to?.startsWith("/party/tic-tac-toe")) return "tic-tac-toe";
  return queueItemId ? "queue" : "songs";
}

/** What a song is sung with, once it starts. Each number on its own, never which ones came together. */
export function countSong(round: RoundSettings, queued: QueuedSong, general: GeneralSettings) {
  if (started.has(queued)) return;
  started.add(queued);
  const { players, mode, length, song } = queued;
  const phones = players.filter((player) => player.phone).length;
  count("round.singers", String(Math.min(4, Math.max(1, players.length))) as Value<"round.singers">);
  count("round.microphones", phones === 0 ? "wired" : phones === players.length ? "phones" : "both");
  count("round.type", mode === "medley" ? "medley" : length);
  count("round.parts", voiceCount(song) > 1 ? "duet" : "solo");
  count("round.view", general.singingView);
  count("round.difficulty", general.difficulty);
  count("round.from", origin(round));
  if (isUsdbSong(song)) countFeature("usdb");

  songs++;
  const milestone = MILESTONES.find((value) => Number(value) === songs);
  if (milestone) count("game.songs", milestone);
}

function librarySize(size: number): Value<"game.library"> {
  if (size === 0) return "0";
  if (size < 100) return "1-99";
  if (size < 1000) return "100-999";
  return size < 5000 ? "1000-4999" : "5000+";
}

let setupCounted = false;

/** How the game is set up, once per start, when the library is loaded. */
export function countSetup(setup: { general: GeneralSettings; microphones: number; songs: number }) {
  if (setupCounted) return;
  setupCounted = true;
  count("game.language", setup.general.language === "de" ? "de" : "en");
  count("game.effects", setup.general.visualEffects);
  count("game.song-list", setup.general.songSelectStyle);
  count("game.microphones", String(Math.min(4, setup.microphones)) as Value<"game.microphones">);
  count("game.library", librarySize(setup.songs));
}
