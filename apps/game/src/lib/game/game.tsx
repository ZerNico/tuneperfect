import type { JSX } from "@solidjs/web";
import { DEFAULT_PHONE_DELAY_MS } from "@tuneperfect/webrtc/contracts/game";
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  createStore,
  onCleanup,
  onSettled,
  untrack,
  snapshot,
} from "solid-js";

import type { SongPlayerRef } from "~/components/song-player";
import { type RecordingLease, recorder } from "~/lib/audio/recorder";
import { createFrameLoop } from "~/lib/frame-loop";
import { native } from "~/lib/native/client";
import { logPerfReport, pauseFrames, recordClock, recordFrame, timeCall } from "~/lib/perf";
import { phoneMics } from "~/lib/phone-mic";
import { beatToMs, beatToMsWithoutGap, msToBeat, msToBeatWithoutGap } from "~/lib/ultrastar/bpm";
import type { Song } from "~/lib/ultrastar/song";
import { tryCatch } from "~/lib/utils/try-catch";
import { createEmptyStats, type PlayerStats, roundStore, type Score } from "~/stores/round";
import { settingsStore } from "~/stores/settings";

import { GameContext, type GameContextValue } from "./game-context";
import { createLivePitch, createSimulatedLivePitch } from "./live-pitch";
import { createPlayerSession, type PlayerSession } from "./player-session";
import { quietSpans, type SongSpan } from "./room-gate";
import { compareScoringEnabled } from "./scoring-comparison";
import { createSimulatedSinger, simulatedSingerAccuracy } from "./simulated-singer";

export interface CreateGameOptions {
  songPlayerRef?: SongPlayerRef;
  song?: Song;
}

/** A finished round's scores and stats per player slot, as plain data. */
export interface RoundResult {
  scores: Score[];
  stats: PlayerStats[];
}

export { useGame } from "./game-context";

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
  }));
  const players = round.players;
  const difficulty = untrack(() => settingsStore.general().difficulty);

  // Development: a fake singer instead of the microphones (the dev playground turns it on).
  const simulatedSinger = (() => {
    const accuracy = untrack(simulatedSingerAccuracy);
    const current = round.song;
    if (accuracy === undefined || !current) return undefined;
    return createSimulatedSinger(
      current,
      players.map((p) => current.voices[p?.voice ?? 0]),
      accuracy,
    );
  })();
  // Captured once, like the round itself: the mics' settings can hold live store values.
  const defaultDelays = untrack(() =>
    players.map((player) => {
      const mic = player?.microphone;
      return mic?.kind === "phone" ? DEFAULT_PHONE_DELAY_MS : (mic?.delay ?? 0);
    }),
  );

  // Wired microphones record natively, in the order of their players; phones send their own frames.
  const sources = untrack(() => {
    const current = round.song;
    const native: number[] = [];
    const phones: { player: number; userId: string; color: string; quiet: SongSpan[]; notes: SongSpan[] }[] = [];
    // Rests inside a phrase count too. The TV plays both voices, but only the singer's own
    // pitched notes should prompt them to change their distance from the phone.
    const voices =
      current && players.some((p) => p.phone)
        ? current.voices.map((voice) =>
            voice.phrases.flatMap((phrase) =>
              phrase.notes.map((note) => ({
                start: beatToMs(current, note.startBeat),
                end: beatToMs(current, note.startBeat + note.length),
                pitched: note.type === "Normal" || note.type === "Golden",
              })),
            ),
          )
        : [];
    const allNotes = voices
      .flat()
      .map(({ start, end }): SongSpan => [start, end])
      .toSorted((a, b) => a[0] - b[0]);
    const quiet = quietSpans(allNotes);
    for (const [player, selection] of players.entries()) {
      if (!selection) continue;
      if (!selection.phone) {
        native.push(player);
        continue;
      }
      phones.push({
        player,
        userId: selection.phone.userId,
        color: selection.microphone.color,
        quiet,
        notes: (voices[selection.voice] ?? [])
          .filter((note) => note.pitched)
          .map(({ start, end }): SongSpan => [start, end]),
      });
    }
    return { native, phones };
  });
  /** Per-player values from per-native-microphone ones (phones have none: they get null). */
  const byPlayer = (byMic: readonly (number | null)[]) => {
    const out: (number | null)[] = [];
    for (const [mic, player] of sources.native.entries()) out[player] = byMic[mic] ?? null;
    return out;
  };

  // The voice, live from the pitch stream: scoring and the scrolling view read it.
  const livePitch = simulatedSinger
    ? createSimulatedLivePitch(simulatedSinger, defaultDelays)
    : createLivePitch(sources);
  const micDelay = (index: number) => livePitch.phoneDelay?.(index) ?? defaultDelays[index] ?? 0;
  onCleanup(() => livePitch.dispose());

  // Development: the per-beat pitch requests scoring used before, scored on the side to compare.
  const comparingScoring = compareScoringEnabled();

  // One scoring session per player, owned by the round rather than by the lanes drawing them.
  const sessions: (PlayerSession | undefined)[] = round.song
    ? players.map((selection, index) =>
        selection
          ? createPlayerSession({
              index,
              song: round.song!,
              voice: round.song!.voices[selection.voice],
              difficulty,
              timeline: () => livePitch.timeline(index),
              streamTimeout: () => livePitch.timeout(index),
              micDelay: () => micDelay(index),
              onScore: (type, value) =>
                setScores((draft) => {
                  const score = draft[index];
                  if (score) score[type] += value;
                }),
              compare: comparingScoring,
            })
          : undefined,
      )
    : [];
  onCleanup(() => {
    for (const session of sessions) session?.report();
  });

  // Phones show they're singing (and keep their screens on) for as long as the round runs.
  onSettled(() =>
    phoneMics.setSinging(sources.phones, round.song ? { title: round.song.title, artist: round.song.artist } : null),
  );

  // The latest frame's clock, for code outside the reactive graph (finishing, pausing, requests).
  let lastMs = 0;
  let lastBeat = 0;
  /** Whether `start` got the round going: only then are there scores. */
  let running = false;

  // Recording is started and stopped across the Electron boundary, so the screen can leave while
  // `start` is still in flight. The recorder serializes that, and a newer owner (the next round,
  // the settings' level meter) is never stopped by this round's late release.
  let lease: RecordingLease | undefined;
  let disposed = false;

  const start = async () => {
    if (!round.song) {
      throw new Error("No song provided");
    }
    if (disposed) return false;

    const microphones = sources.native.flatMap((player) => {
      const mic = players[player]?.microphone;
      return mic?.kind === "wired" ? [mic] : [];
    });
    // Only phones: nothing to record here.
    if (microphones.length > 0) {
      lease = recorder.acquire({
        microphones,
        playbackEnabled: settingsStore.general().micPlaybackEnabled,
        playbackVolume: settingsStore.volume().micPlayback,
      });
      await lease.ready;
    }
    if (disposed) return false;

    // A silent singer scores zero. Only a playback failure should leave the round without scores.
    setScores(() => players.map(() => ({ normal: 0, golden: 0, bonus: 0 })));
    running = true;
    setStarted(true);
    setPlaying(true);

    return true;
  };

  const stop = async () => {
    disposed = true;
    await lease?.release();
    logPerfReport();
  };

  /** This round's scores and stats so far, as plain copies (for the round history). */
  const result = (): RoundResult =>
    running
      ? {
          scores: players.map((_, index) => sessions[index]?.score() ?? { normal: 0, golden: 0, bonus: 0 }),
          stats: players.map((_, index) => sessions[index]?.stats() ?? createEmptyStats()),
        }
      : { scores: [], stats: [] };

  let finishing: Promise<RoundResult | undefined> | undefined;
  /**
   * Ends the round once the song is over. A beat is only scored once it has finished in each
   * mic's delayed time, so the last notes would be cut off: this waits out the longest delay plus
   * a beat, then scores what's left of every player. Resolves with the final result, so nothing
   * depends on when the UI catches up; `undefined` if the screen was left in the meantime.
   */
  const finish = () => {
    finishing ??= (async () => {
      const current = round.song;
      if (!current || !running) return result();

      // The stream's frames arrive a little after they were sung, so that's waited for too.
      const timeout = Math.max(0, ...players.map((_, index) => livePitch.timeout(index)));
      const delay = Math.max(0, ...players.map((_, index) => micDelay(index)));
      const tailMs = delay + beatToMsWithoutGap(current, 1) + timeout;
      await new Promise((resolve) => setTimeout(resolve, tailMs));
      const last = comparingScoring
        ? await tryCatch(native.pitch.get({ windowMs: beatToMsWithoutGap(current, 1) }))
        : undefined;
      if (disposed) return undefined;

      const pitches = last && !last[0] ? byPlayer(last[1]) : undefined;
      for (const session of sessions) {
        if (!session) continue;
        session.advance(lastMs, lastBeat, true);
        if (pitches) session.sampleLegacy(pitches[session.index] ?? null, lastBeat, true);
      }
      return result();
    })();
    return finishing;
  };

  const pause = () => {
    setPlaying(false);
  };

  const resume = () => {
    setPlaying(true);
  };

  const skip = () => {
    const currentSong = round.song;
    const playerRef = options().songPlayerRef;

    if (!currentSong || !playerRef) {
      return;
    }

    const currentTimeMs = playerRef.getCurrentTime() * 1000;
    const usedVoices = players.filter(Boolean).map((p) => p?.voice);

    for (const voiceIndex of usedVoices) {
      if (voiceIndex === undefined) continue;

      const voice = currentSong.voices[voiceIndex];
      if (!voice) continue;

      for (const phrase of voice.phrases) {
        for (const note of phrase.notes) {
          if (note.type === "Freestyle") continue;

          const noteStartMs = beatToMs(currentSong, note.startBeat);
          const noteEndMs = beatToMs(currentSong, note.startBeat + note.length);

          if (currentTimeMs >= noteStartMs && currentTimeMs < noteEndMs) {
            // is currently singing
            return;
          }
        }
      }
    }

    let nextNoteTime: number | null = null;

    for (const voiceIndex of usedVoices) {
      if (voiceIndex === undefined) continue;
      const voice = currentSong.voices[voiceIndex];
      if (!voice) continue;

      for (const phrase of voice.phrases) {
        for (const note of phrase.notes) {
          if (note.type === "Freestyle") continue;

          const noteStartMs = beatToMs(currentSong, note.startBeat);

          if (noteStartMs > currentTimeMs) {
            if (nextNoteTime === null || noteStartMs < nextNoteTime) {
              nextNoteTime = noteStartMs;
            }
          }
        }
      }
    }

    if (nextNoteTime !== null && nextNoteTime - currentTimeMs > 5000) {
      const targetTime = Math.max(0, (nextNoteTime - 5000) / 1000);
      playerRef.setCurrentTime(targetTime);
    }
  };

  // The game loop: reads the song's clock, feeds the live pitch and scores, then publishes the clock.
  createFrameLoop(
    () => {
      recordFrame();
      const opts = options();
      if (!opts.songPlayerRef || !round.song) {
        return;
      }

      const time = opts.songPlayerRef.getCurrentTime();
      // What's playing reaches the ears `outputLatency` ms late (e.g. Bluetooth or a TV's audio), so
      // notes, lyrics and scoring follow the moment that's heard, like the calibration preview does.
      const outputLatency = settingsStore.general().outputLatency;
      const nowMs = time * 1000 - outputLatency;
      const nowBeat = msToBeat(round.song, nowMs);
      recordClock(nowMs);
      lastMs = nowMs;
      lastBeat = nowBeat;
      livePitch.frame(performance.now(), nowMs, true);
      for (const session of sessions) session?.advance(nowMs, nowBeat);
      setMs(nowMs);
      setBeat(nowBeat);
      setCurrentTime(time);
      setDuration(opts.songPlayerRef.getDuration());
    },
    () => started() && playing(),
  );

  // Paused: the live pitch stops placing frames until the song moves again.
  const paused = createMemo(() => started() && !playing());
  createEffect(paused, (isPaused) => {
    if (!isPaused) return;
    pauseFrames();
    livePitch.frame(performance.now(), lastMs, false);
  });

  const song = createMemo(() => options().song);

  if (comparingScoring && round.song) {
    const current = round.song;
    // The per-beat path, for comparison: each player scores a beat once it has finished in their
    // mic's delayed time, so a pitch is requested whenever one of those delayed beats ticks over.
    // Summing the floored beats changes whenever any of them does.
    const pitchTick = createMemo(() => {
      const b = beat();
      let tick = 0;
      for (const index of players.keys()) tick += Math.floor(b - msToBeatWithoutGap(current, micDelay(index)));
      return tick;
    });
    const requesting = createMemo(() => started() && playing() && pitchTick());

    // A slow response must not overwrite a newer one.
    let latestPitchRequest = 0;
    let appliedPitchRequest = 0;

    createEffect(requesting, (tick) => {
      if (tick === false) return;

      // One beat as the analysis window; Rust converts to samples and clamps it.
      const windowMs = beatToMsWithoutGap(current, 1);
      const request = ++latestPitchRequest;
      const askedMs = lastMs;
      void (async () => {
        try {
          const pitches = simulatedSinger
            ? // The analysis covers the beat that just ended, so the singer is asked about its middle.
              defaultDelays.map((delay, mic) => simulatedSinger.hzAt(mic, askedMs - delay - windowMs / 2))
            : byPlayer(await timeCall("getPitches", () => native.pitch.get({ windowMs })));
          if (request < appliedPitchRequest || disposed) return;
          appliedPitchRequest = request;
          for (const session of sessions) session?.sampleLegacy(pitches[session.index] ?? null, lastBeat);
        } catch (error) {
          console.error("Failed to get pitches:", error);
        }
      })();
    });
  }

  const playerCount = () => players.filter(Boolean).length;

  const values: GameContextValue = {
    start,
    stop,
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
    session: (index) => sessions[index],
    preferInstrumental,
    setPreferInstrumental,
    playerCount,
    micDelay,
    pitchTimeline: livePitch.timeline,
    streamTimeout: livePitch.timeout,
  };

  const Provider = (props: { children: JSX.Element }) => <GameContext value={values}>{props.children}</GameContext>;

  return {
    GameProvider: Provider,
    finish,
    result,
    ...values,
  };
}
