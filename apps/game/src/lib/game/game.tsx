import type { JSX } from "@solidjs/web";
import {
  type Accessor,
  createMemo,
  createSignal,
  createStore,
  onCleanup,
  onSettled,
  snapshot,
  untrack,
} from "solid-js";

import type { SongPlayerRef } from "~/components/song-player";
import { watchMissingMics } from "~/lib/audio/missing-mics";
import { recorder } from "~/lib/audio/recorder";
import { createFrameLoop } from "~/lib/frame-loop";
import { native } from "~/lib/native/client";
import { logPerfReport, pauseFrames, recordClock, recordFrame, timeCall } from "~/lib/perf";
import { phoneMics } from "~/lib/phone-mic";
import { count } from "~/lib/report";
import type { Song } from "~/lib/ultrastar/song";
import { roundStore, type Score } from "~/stores/round";
import { settingsStore } from "~/stores/settings";

import { GameContext, type GameContextValue, type PlayerPresentation } from "./game-context";
import { createLivePitch, createSimulatedLivePitch } from "./live-pitch";
import type { NoteEvent } from "./player-context";
import type { PhraseRatingEvent } from "./player-session";
import { type RoundResult, RoundSession } from "./round-session";
import { compareScoringEnabled } from "./scoring-comparison";
import { createSimulatedSinger, simulatedSingerAccuracy } from "./simulated-singer";

export interface CreateGameOptions {
  songPlayerRef?: SongPlayerRef;
  song?: Song;
}

export type { RoundResult } from "./round-session";
export { useGame } from "./game-context";

const ZERO_SCORE: Score = { normal: 0, golden: 0, bonus: 0 };

/** One player slot's drawn state, written from what the round session publishes. */
function createPlayerState(delay: number) {
  const [scoredBeat, setScoredBeat] = createSignal<number | null>(null);
  const [combo, setCombo] = createSignal(0);
  const [noteEvent, setNoteEvent] = createSignal<NoteEvent | null>(null);
  const [phraseRating, setPhraseRating] = createSignal<PhraseRatingEvent | null>(null);
  const [micDelay, setMicDelay] = createSignal(delay);
  return {
    scoredBeat,
    combo,
    noteEvent,
    phraseRating,
    micDelay,
    setScoredBeat,
    setCombo,
    setNoteEvent,
    setPhraseRating,
    setMicDelay,
  };
}

/**
 * The singing round for Solid: creates the `RoundSession` (which owns the clock, the voices and
 * the scoring, see `round-session.ts`), drives it from the frame loop while the song plays, and
 * publishes what it reports as signals and a per-player score store. The session goes with the
 * owner.
 */
export function createGame(options: Accessor<CreateGameOptions>) {
  const [ms, setMs] = createSignal(0);
  const [beat, setBeat] = createSignal(0);
  const [started, setStarted] = createSignal(false);
  const [playing, setPlaying] = createSignal(false);
  const [currentTime, setCurrentTime] = createSignal(0);
  const [duration, setDuration] = createSignal(0);
  const [preferInstrumental, setPreferInstrumental] = createSignal(
    untrack(() => settingsStore.general().audioMode === "preferInstrumental"),
  );
  /** Per player slot, so one singer's points don't update everyone's score. */
  const [scores, setScores] = createStore<Score[]>([]);

  // The round is fixed for as long as this screen shows it: the song, its players and their mics.
  // Scoring keeps to it even if the round store is reset while the lanes are still mounted.
  const round = untrack(() => ({
    song: options().song,
    // Plain data: the round reads these for its whole length, never as reactive state.
    players: snapshot(roundStore.settings()?.songs[0]?.players ?? []),
    difficulty: settingsStore.general().difficulty,
    // Development: a fake singer instead of the microphones (the dev playground turns it on).
    simulatedAccuracy: simulatedSingerAccuracy(),
  }));
  const players = round.players;

  // Filled right after the session exists (their mic delays start from it); its presenter only
  // writes them once the round runs.
  const playerStates: ReturnType<typeof createPlayerState>[] = [];
  // Created untracked: the session captures the players' mics and settings once, as plain values.
  const roundSong = round.song;
  const session = roundSong ? untrack(() => createSession(roundSong)) : undefined;
  for (const index of players.keys()) playerStates.push(createPlayerState(session?.micDelay(index) ?? 0));

  function createSession(song: Song) {
    const singer =
      round.simulatedAccuracy === undefined
        ? undefined
        : createSimulatedSinger(
            song,
            players.map((p) => song.voices[p?.voice ?? 0]),
            round.simulatedAccuracy,
          );

    return new RoundSession({
      song,
      players,
      difficulty: round.difficulty,
      livePitch: ({ sources, delays, onPhoneDelay }) =>
        singer ? createSimulatedLivePitch(singer, [...delays]) : createLivePitch(sources, { delay: onPhoneDelay }),
      // The settings are read when the round starts. A simulated singer needs no microphone.
      record: singer
        ? undefined
        : (microphones) =>
            recorder.acquire({
              microphones,
              playbackEnabled: settingsStore.general().micPlaybackEnabled,
              playbackVolume: settingsStore.volume().micPlayback,
            }),
      singOnPhones: (phones) => phoneMics.setSinging(phones, { title: song.title, artist: song.artist }),
      presenter: {
        score: (player, score) =>
          setScores((draft) => {
            const current = draft[player];
            if (!current) return;
            current.normal = score.normal;
            current.golden = score.golden;
            current.bonus = score.bonus;
          }),
        scoredBeat: (player, value) => playerStates[player]?.setScoredBeat(value),
        note: (player, event) => {
          const state = playerStates[player];
          state?.setCombo(event.combo);
          state?.setNoteEvent(event);
        },
        phrase: (player, event) => playerStates[player]?.setPhraseRating(event),
        delay: (player, value) => playerStates[player]?.setMicDelay(value),
      },
      legacyPitches: compareScoringEnabled()
        ? async ({ windowMs, askedMs, sources, delays }) => {
            // The analysis covers the beat that just ended, so the singer is asked about its middle.
            if (singer) return delays.map((delay, mic) => singer.hzAt(mic, askedMs - delay - windowMs / 2));
            const byMic = await timeCall("getPitches", () => native.pitch.get({ windowMs }));
            const byPlayer: (number | null)[] = [];
            for (const [mic, player] of sources.native.entries()) byPlayer[player] = byMic[mic] ?? null;
            return byPlayer;
          }
        : undefined,
    });
  }

  // Phones show they're singing (and keep their screens on) for as long as the round runs.
  onSettled(() => session?.prepare());
  // Solid doesn't wait for cleanups; the session handles an in-flight start itself.
  onCleanup(() => {
    void session?.dispose().then(logPerfReport);
  });

  // A microphone that drops out doesn't stop the song: it's said on screen, and its player sings on once it's back.
  const [missingMics, setMissingMics] = createSignal<ReadonlySet<number>>(new Set());
  let stopWatchingMics: (() => void) | undefined;
  onCleanup(() => stopWatchingMics?.());
  const watchMics = (sources: RoundSession["sources"]) => {
    const names = sources.native.map((player) => {
      const microphone = players[player]?.microphone;
      return microphone?.kind === "wired" ? microphone.name : "";
    });
    let stayed = true;
    const stopWatching = watchMissingMics(names, (missing) => {
      if (missing.length > 0) stayed = false;
      setMissingMics(new Set(missing.flatMap((position) => sources.native[position] ?? [])));
    });
    stopWatchingMics = () => {
      stopWatching();
      count("microphones.stay", stayed ? "worked" : "failed");
    };
  };

  const start = async () => {
    if (!session) throw new Error("No song provided");
    const wired = round.simulatedAccuracy === undefined && session.sources.native.length > 0;
    try {
      if (!(await session.start())) return false;
    } catch (error) {
      if (wired) count("microphones.open", "failed");
      throw error;
    }
    if (wired) {
      count("microphones.open", "worked");
      watchMics(session.sources);
    }

    // A silent singer scores zero. Only a playback failure should leave the round without scores.
    setScores(() => players.map(() => ({ ...ZERO_SCORE })));
    setStarted(true);
    setPlaying(true);
    return true;
  };

  /** This round's scores and stats so far, as plain copies (for the round history). */
  const withHistory = (value: RoundResult) => ({
    ...value,
    history: players.map((_, index) => session?.player(index)?.scoreHistory() ?? []),
  });
  const result = () => withHistory(session?.result() ?? { scores: [], stats: [] });

  /**
   * Ends the round once the song is over: resolves with the final result once the mics' delay
   * tail is scored, or `undefined` if the screen was left in the meantime.
   */
  const finish = async () => {
    if (!session) return result();
    // Where the media ended: the heard clock (behind it by the output latency) still has to get there.
    const endTime = options().songPlayerRef?.getCurrentTime();
    const final = await session.finish({ endMs: endTime === undefined ? undefined : endTime * 1000 });
    return final && withHistory(final);
  };

  const pause = () => {
    skipWanted = false;
    if (session?.pause()) pauseFrames();
    setPlaying(false);
  };

  const resume = () => {
    session?.resume();
    setPlaying(true);
  };

  // A skip asked for while the last note before the gap is still being scored (its frames arrive a mic's delay
  // late, and the seek would drop them) happens once it's scored, from the game loop.
  let skipWanted = false;
  const trySkip = () => {
    const playerRef = options().songPlayerRef;
    if (!session || !playerRef) {
      skipWanted = false;
      return;
    }
    const nowMs = playerRef.getCurrentTime() * 1000;
    const target = session.skipTarget(nowMs);
    if (target === undefined) {
      skipWanted = false;
      return;
    }
    if (!session.scoredUpTo(session.ms)) return;
    skipWanted = false;
    playerRef.setCurrentTime(target);
  };
  const skip = () => {
    skipWanted = true;
    trySkip();
  };

  // The game loop: reads the song's clock, advances the round, then publishes the clock.
  createFrameLoop(
    () => {
      recordFrame();
      const playerRef = options().songPlayerRef;
      if (!playerRef || !session) return;

      const time = playerRef.getCurrentTime();
      // What's playing reaches the ears `outputLatency` ms late (e.g. Bluetooth or a TV's audio), so
      // notes, lyrics and scoring follow the moment that's heard, like the calibration preview does.
      const songMs = time * 1000 - settingsStore.general().outputLatency;
      recordClock(songMs);
      session.tick({ perfMs: performance.now(), songMs });
      if (skipWanted) trySkip();
      setMs(session.ms);
      setBeat(session.beat);
      setCurrentTime(time);
      setDuration(playerRef.getDuration());
    },
    () => started() && playing(),
  );

  const song = createMemo(() => options().song);
  const playerCount = () => players.filter(Boolean).length;

  const presentations: (PlayerPresentation | undefined)[] = playerStates.map((state, index) => {
    const scoring = session?.player(index);
    if (!scoring) return undefined;
    return {
      processedBeat: (value) => scoring.processedBeat(value),
      scoredBeat: state.scoredBeat,
      combo: state.combo,
      noteEvent: state.noteEvent,
      phraseRating: state.phraseRating,
    };
  });

  const values: GameContextValue = {
    start,
    pause,
    resume,
    skip,
    started,
    playing,
    ms,
    beat,
    song,
    currentTime,
    duration,
    scores,
    player: (index) => presentations[index],
    preferInstrumental,
    setPreferInstrumental,
    playerCount,
    micMissing: (index) => missingMics().has(index),
    micDelay: (index) => playerStates[index]?.micDelay() ?? 0,
    pitchTimeline: (mic) => session?.timeline(mic),
    streamTimeout: (mic) => session?.streamTimeout(mic) ?? 0,
  };

  const Provider = (props: { children: JSX.Element }) => <GameContext value={values}>{props.children}</GameContext>;

  return {
    GameProvider: Provider,
    finish,
    result,
    ...values,
  };
}
