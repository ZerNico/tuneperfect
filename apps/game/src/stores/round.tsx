import { type LinkProps, useNavigate } from "@tanstack/solid-router";
import { createSignal } from "solid-js";

import { defaultVoice } from "~/lib/game/duet";
import type { PlaylistOrigin } from "~/lib/queue/session";
import type { User } from "~/lib/types";
import { getMedleySong } from "~/lib/ultrastar/medley";
import { type Song, isLocalSong, voiceCount } from "~/lib/ultrastar/song";
import { withVoices } from "~/lib/ultrastar/song-voices";

import type { Microphone } from "./settings";

export interface PlayerSelection {
  player: User;
  voice: number;
  /** A wired microphone from the settings, or a stand-in for a phone (its colour, no delay). */
  microphone: Microphone;
  /** Sings with their phone (see `~/lib/phone-mic`), not the wired `microphone`. */
  phone?: { userId: string };
}

export type RoundMode = "single" | "medley";
export type RoundLength = "full" | "medium" | "short";

const TARGET_DURATION_MS: Record<RoundLength, number | null> = {
  full: null,
  medium: 60_000,
  short: 30_000,
};

export interface QueuedSong {
  song: Song;
  players: PlayerSelection[];
  mode: RoundMode;
  length: RoundLength;
}

export function medleyRound(songs: Song[], players: PlayerSelection[], length: RoundLength): QueuedSong[] {
  return songs.map((song) => ({
    song,
    players: players.map((player, index) => ({
      ...player,
      voice: defaultVoice(index, players.length, voiceCount(song)),
    })),
    mode: "medley",
    length,
  }));
}

export interface Score {
  normal: number;
  golden: number;
  bonus: number;
}

export interface PlayerStats {
  maxCombo: number;
  notesHit: number;
  notesTotal: number;
  goldenNotesHit: number;
  goldenNotesTotal: number;
  perfectPhrases: number;
  phrasesTotal: number;
}

export function createEmptyStats(): PlayerStats {
  return {
    maxCombo: 0,
    notesHit: 0,
    notesTotal: 0,
    goldenNotesHit: 0,
    goldenNotesTotal: 0,
    perfectPhrases: 0,
    phrasesTotal: 0,
  };
}

/** One song of a finished round: its scores and stats per player slot. */
export interface RoundSongResult {
  scores: Score[];
  stats: PlayerStats[];
  song: QueuedSong;
}

export interface RoundSettings {
  songs: QueuedSong[];
  /** Only a single full round explicitly started from the session may advance it. */
  queueItemId?: string;
  /** The screen the round goes back to when it ends: the one that started it. */
  returnTo?: LinkProps["to"] | PlaylistOrigin;
}

function createRoundStore() {
  const [settings, setSettings] = createSignal<RoundSettings>();
  const [results, setResults] = createSignal<RoundSongResult[]>([]);
  // The result screen may remount. A given round still gets saved only once.
  const saved = new WeakSet<RoundSongResult[]>();
  function claimResults() {
    const current = results();
    if (!current.length || saved.has(current)) return false;
    saved.add(current);
    return true;
  }

  const reset = () => {
    setSettings(undefined);
    setResults([]);
  };

  return {
    settings,
    results,
    setSettings,
    setResults,
    claimResults,
    reset,
  };
}

// In development the lazy score route can import a newer Vite revision than the
// game that just finished. Keep the same in-memory signals across those revisions.
export const roundStore: ReturnType<typeof createRoundStore> = import.meta.hot
  ? (import.meta.hot.data.roundStore ??= createRoundStore())
  : createRoundStore();

/** Where the current round goes back to when it ends. */
function roundOrigin() {
  const origin = roundStore.settings()?.returnTo;
  return typeof origin === "object" ? origin : { to: origin ?? "/sing" };
}

/** A party mode's round (versus, tic-tac-toe): styled like the party screens. */
export function isPartyRound(): boolean {
  return roundOrigin().to?.startsWith("/party") ?? false;
}

export function useRoundActions() {
  const navigate = useNavigate();

  const returnRound = () => {
    void navigate(roundOrigin());
  };

  const startRound = (settings: RoundSettings) => {
    const songs = settings.songs.map((queued) => {
      // Library songs carry their notes packed until they're played.
      const song = isLocalSong(queued.song) ? withVoices(queued.song) : queued.song;
      const targetDurationMs = TARGET_DURATION_MS[queued.length];
      // Only local songs can be trimmed to a medley; online songs play full.
      if (targetDurationMs === null || !isLocalSong(song)) {
        return { ...queued, song };
      }
      return {
        ...queued,
        song: getMedleySong(song, targetDurationMs),
      };
    });
    roundStore.setSettings({ ...settings, songs });
    roundStore.setResults([]);
    navigate({ to: "/game" });
  };

  /** Leaves a round that never got going (e.g. the microphones didn't start) without a result, so
   * party modes don't count it as an unplayable song. */
  const abortRound = returnRound;

  const endRound = (scores: Score[], stats: PlayerStats[]) => {
    const song = roundStore.settings()?.songs[0];
    if (!song) return;

    roundStore.setResults((prev) => [...prev, { scores, stats, song }]);

    const nextSong = roundStore.settings()?.songs[1];

    if (nextSong) {
      navigate({ to: "/game/next" });

      return;
    }

    navigate({ to: "/game/score" });
  };

  const endMedley = (scores: Score[], stats: PlayerStats[]) => {
    const song = roundStore.settings()?.songs[0];
    if (!song) return;

    roundStore.setResults((prev) => [...prev, { scores, stats, song }]);
    roundStore.setSettings((prev) => (prev ? { ...prev, songs: prev.songs.slice(0, 1) } : prev));

    navigate({ to: "/game/score" });
  };

  // The current song could not be played (e.g. unsupported media). Record an empty-score
  // result so party modes can detect the failure (and e.g. swap the song) instead of
  // navigating back with a stale or missing result, then return to the party screen.
  const failRound = () => {
    const song = roundStore.settings()?.songs[0];
    if (song) {
      roundStore.setResults((prev) => [...prev, { scores: [], stats: [], song }]);
    }
    returnRound();
  };

  return {
    startRound,
    endRound,
    endMedley,
    returnRound,
    failRound,
    abortRound,
  };
}
