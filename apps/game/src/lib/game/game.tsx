import createRAF from "@solid-primitives/raf";
import { DEFAULT_PHONE_DELAY_MS } from "@tuneperfect/webrtc/contracts/game";
import { type Accessor, batch, createEffect, createMemo, createSignal, type JSX, onCleanup, untrack } from "solid-js";

import type { SongPlayerRef } from "~/components/song-player";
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
import { quietSpans, type SongSpan } from "./room-gate";
import { compareScoringEnabled } from "./scoring-comparison";
import { createSimulatedSinger, simulatedSingerAccuracy } from "./simulated-singer";

export interface CreateGameOptions {
  songPlayerRef?: SongPlayerRef;
  song?: Song;
}

export { useGame } from "./game-context";

/** The previous game's recorder teardown; a new game's recording waits for it. */
let teardown: Promise<void> = Promise.resolve();

export function createGame(options: Accessor<CreateGameOptions>) {
  const [ms, setMs] = createSignal(0);
  const [beat, setBeat] = createSignal(0);
  const [started, setStarted] = createSignal(false);
  const [playing, setPlaying] = createSignal(false);
  const [currentTime, setCurrentTime] = createSignal(0);
  const [duration, setDuration] = createSignal(0);
  const [scores, setScores] = createSignal<Score[]>([]);
  const [stats, setStats] = createSignal<PlayerStats[]>([]);
  const [preferInstrumental, setPreferInstrumental] = createSignal(
    settingsStore.general().audioMode === "preferInstrumental",
  );
  const [pitches, setPitches] = createSignal<(number | null)[]>([]);

  const [finishing, setFinishing] = createSignal(false);

  const players = () => roundStore.settings()?.songs[0]?.players ?? [];

  // Development: a fake singer instead of the microphones (the dev playground turns it on).
  const simulatedSinger = untrack(() => {
    const accuracy = simulatedSingerAccuracy();
    const current = options().song;
    if (accuracy === undefined || !current) return undefined;
    return createSimulatedSinger(
      current,
      players().map((p) => current.voices[p?.voice ?? 0]),
      accuracy,
    );
  });
  const defaultDelays = untrack(players).map((player) => {
    const mic = player?.microphone;
    return mic?.kind === "phone" ? DEFAULT_PHONE_DELAY_MS : (mic?.delay ?? 0);
  });

  // Wired microphones record natively, in the order of their players; phones send their own frames.
  const sources = untrack(() => {
    const current = options().song;
    const native: number[] = [];
    const phones: { player: number; userId: string; color: string; quiet: SongSpan[]; notes: SongSpan[] }[] = [];
    // Rests inside a phrase count too. The TV plays both voices, but only the singer's own
    // pitched notes should prompt them to change their distance from the phone.
    const voices =
      current && players().some((p) => p.phone)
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
    for (const [player, selection] of players().entries()) {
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

  // Phones show they're singing (and keep their screens on) for as long as the round runs.
  untrack(() => {
    const current = options().song;
    const release = phoneMics.setSinging(
      sources.phones,
      current ? { title: current.title, artist: current.artist } : null,
    );
    onCleanup(release);
  });
  // Development: the per-beat pitch requests scoring used before, scored on the side to compare.
  const comparingScoring = compareScoringEnabled();

  // Recording is started and stopped across the Electron boundary, so the screen can leave while
  // `start` is still in flight. Only `stop` tears down: it waits for the start and stops the
  // recorder if that came up. The recorder is global, so a start first waits for the previous
  // screen's teardown, or that teardown could stop the new round's recorder.
  let recording: Promise<boolean> | undefined;
  let disposed = false;

  const start = async () => {
    const opts = options();

    if (!opts.song) {
      throw new Error("No song provided");
    }

    recording = (async () => {
      await teardown;
      if (disposed) return false;
      const all = players();
      const microphones = sources.native.flatMap((player) => {
        const mic = all[player]?.microphone;
        return mic?.kind === "wired" ? [mic] : [];
      });
      // Only phones: nothing to record here.
      if (microphones.length === 0) return false;
      await native.recording.start({
        microphones,
        playbackEnabled: settingsStore.general().micPlaybackEnabled,
        playbackVolume: settingsStore.volume().micPlayback,
      });
      return true;
    })();

    await recording;
    if (disposed) return false;

    // A silent singer scores zero. Only a playback failure should leave the round without scores.
    setScores(players().map(() => ({ normal: 0, golden: 0, bonus: 0 })));
    setStarted(true);
    setPlaying(true);

    return true;
  };

  const stop = async () => {
    disposed = true;
    const current = recording;
    teardown = (async () => {
      if (await current?.catch(() => false)) {
        await native.recording.stop().catch((error) => console.error("Failed to stop recording:", error));
      }
    })();
    await teardown;
    logPerfReport();
  };

  /**
   * After the song ends, a beat is only scored once it has finished in each mic's delayed time,
   * so the last notes would be cut off. Waits out the longest delay plus a beat, takes one last
   * sample and lets the players score the rest, before the results are taken.
   */
  const finish = async () => {
    const current = untrack(song);
    if (!current || !untrack(started) || untrack(finishing)) return;

    // The stream's frames arrive a little after they were sung, so that's waited for too.
    const timeout = Math.max(0, ...untrack(players).map((_, index) => livePitch.timeout(index)));
    const tailMs = Math.max(0, ...untrack(micDelays)) + beatToMsWithoutGap(current, 1) + timeout;
    await new Promise((resolve) => setTimeout(resolve, tailMs));
    const last = comparingScoring
      ? await tryCatch(native.pitch.get({ windowMs: beatToMsWithoutGap(current, 1) }))
      : undefined;
    batch(() => {
      setFinishing(true);
      if (last && !last[0]) setPitches(byPlayer(last[1]));
    });
  };

  const pause = () => {
    setPlaying(false);
  };

  const resume = () => {
    setPlaying(true);
  };

  const skip = () => {
    const opts = options();
    const currentSong = opts.song;
    const playerRef = opts.songPlayerRef;

    if (!currentSong || !playerRef) {
      return;
    }

    const currentTimeMs = playerRef.getCurrentTime() * 1000;

    const usedVoices =
      roundStore
        .settings()
        ?.songs[0]?.players.filter(Boolean)
        .map((p) => p?.voice) ?? [];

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

  const [_, startLoop, stopLoop] = createRAF(() => {
    recordFrame();
    const opts = options();
    if (!opts.songPlayerRef || !opts.song) {
      return;
    }

    const currentTime = opts.songPlayerRef.getCurrentTime();
    const duration = opts.songPlayerRef.getDuration();
    // What's playing reaches the ears `outputLatency` ms late (e.g. Bluetooth or a TV's audio), so
    // notes, lyrics and scoring follow the moment that's heard, like the calibration preview does.
    const outputLatency = settingsStore.general().outputLatency;
    const ms = currentTime * 1000 - outputLatency;
    const beat = msToBeat(opts.song, ms);
    recordClock(ms);
    batch(() => {
      livePitch.frame(performance.now(), ms, true);
      setMs(ms);
      setBeat(beat);
      setCurrentTime(currentTime);
      setDuration(duration);
    });
  });

  const song = createMemo(() => options().song);

  /** The players' distinct mic delays. */
  const micDelays = createMemo(() => [...new Set(defaultDelays.map((_, index) => micDelay(index)))], [], {
    equals: (a, b) => a.length === b.length && a.every((delay, i) => delay === b[i]),
  });
  if (comparingScoring) {
    // The per-beat path, for comparison: each player scores a beat once it has finished in their
    // mic's delayed time, so a pitch is requested whenever one of those delayed beats ticks over.
    // Summing the floored beats changes whenever any of them does.
    const pitchTick = createMemo(() => {
      const s = song();
      if (!s) return 0;
      const b = beat();
      let tick = 0;
      for (const delay of micDelays()) tick += Math.floor(b - msToBeatWithoutGap(s, delay));
      return tick;
    });

    // A slow response must not overwrite a newer one.
    let latestPitchRequest = 0;
    let appliedPitchRequest = 0;

    createEffect(() => {
      pitchTick();
      if (!started() || !playing()) return;

      const current = untrack(song);
      if (!current) return;

      // One beat as the analysis window; Rust converts to samples and clamps it.
      const windowMs = beatToMsWithoutGap(current, 1);

      const request = ++latestPitchRequest;
      void (async () => {
        try {
          const result = simulatedSinger
            ? // The analysis covers the beat that just ended, so the singer is asked about its middle.
              defaultDelays.map((delay, mic) => simulatedSinger.hzAt(mic, untrack(ms) - delay - windowMs / 2))
            : byPlayer(await timeCall("getPitches", () => native.pitch.get({ windowMs })));
          if (request < appliedPitchRequest) return;
          appliedPitchRequest = request;
          setPitches(result);
        } catch (error) {
          console.error("Failed to get pitches:", error);
        }
      })();
    });
  }

  createEffect(() => {
    if (!started()) {
      return;
    }

    if (playing()) {
      startLoop();
    } else {
      stopLoop();
      pauseFrames();
      livePitch.frame(performance.now(), untrack(ms), false);
    }
  });

  const playerCount = () => roundStore.settings()?.songs[0]?.players.filter(Boolean).length ?? 0;

  const addScore = (index: number, type: "normal" | "golden" | "bonus", value: number) => {
    setScores((prev) => {
      const newScores = [...prev];
      const current = newScores[index];
      if (current) {
        // A new object: the previous array must not change under anyone still holding it.
        newScores[index] = { ...current, [type]: current[type] + value };
      }
      return newScores;
    });
  };

  const setPlayerStats = (index: number, playerStats: PlayerStats) => {
    setStats((prev) => {
      const newStats = [...prev];
      for (let i = 0; i < index; i++) {
        newStats[i] ??= createEmptyStats();
      }
      newStats[index] = playerStats;
      return newStats;
    });
  };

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
    addScore,
    stats,
    setPlayerStats,
    preferInstrumental,
    setPreferInstrumental,
    pitches,
    playerCount,
    finishing,
    micDelay,
    pitchTimeline: livePitch.timeline,
    streamTimeout: livePitch.timeout,
  };

  const Provider = (props: { children: JSX.Element }) => (
    <GameContext.Provider value={values}>{props.children}</GameContext.Provider>
  );

  return {
    GameProvider: Provider,
    finish,
    ...values,
  };
}
