import type { JSX } from "@solidjs/web";
import { microphoneConstraints, type PitchCapture, startPitchCapture } from "@tuneperfect/pitch/capture";
import wasmUrl from "@tuneperfect/pitch/pitch.wasm?url";
import workletUrl from "@tuneperfect/pitch/worklet?worker&url";
import {
  type CaptureStatus,
  encodeMicFrames,
  MIC_MAX_FRAMES,
  type MicFrame,
  type MicHint,
  type MicState,
  PHONE_MIC_FEATURE,
  PHONE_TIMING_FEATURE,
} from "@tuneperfect/webrtc/contracts/game";
import { type Accessor, createContext, createEffect, createSignal, onCleanup, untrack, useContext } from "solid-js";

import { phoneTiming } from "~/lib/phone-timing";
import type { GameConnection } from "~/lib/webrtc/game-connection";
import { connectionStore } from "~/stores/connection";

/**
 * Singing into the game with this phone (see `micContract` in `@tuneperfect/webrtc`). The phone
 * analyses its microphone with the game's own pitch analysis and sends the frames, already on
 * the game's clock, over the `game-mic` channel. No audio leaves the phone.
 */

/**
 * What the phone's own microphone is doing:
 * - `idle`: off.
 * - `starting`: asking for the microphone.
 * - `running`: it sends frames.
 * - `needs-tap`: the browser only starts audio after a tap on the phone (iOS).
 * - `denied`: the microphone isn't allowed for the app.
 * - `unavailable`: there's no microphone, or something else took it.
 */
export type { CaptureStatus };

export interface PhoneMic {
  /** The game's side: whether this phone is a microphone, in which colour, for which song. Null until known. */
  state: Accessor<MicState | null>;
  /** This phone's player sings, or did a moment ago: the microphone runs (see `OFF_GRACE_MS`). */
  active: Accessor<boolean>;
  capture: Accessor<CaptureStatus>;
  /** The latest voiced level (0–1), about 30 times a second. */
  level: Accessor<number>;
  hint?: Accessor<MicHint | undefined>;
  /** From a tap: starts the audio the browser held back (`needs-tap`), or tries the microphone again. */
  tap: () => void;
}

/**
 * How long the microphone stays on after this phone's player stopped singing. Going from one song
 * of a medley or party game to the next may pass through `off` for a moment, and on iOS starting
 * again would need a tap.
 */
const OFF_GRACE_MS = 3000;
/** How long `resume()` gets to start the audio before the phone asks for a tap. */
const RESUME_WAIT_MS = 500;
/** The same round trip refreshes the room threshold and any short-lived singing hint. */
const CLOCK_INTERVAL_MS = 1000;
/** Syncs kept; the one with the quickest reply is the most exact. */
const CLOCK_SAMPLES = 12;
/** Frames waiting to go out beyond this (about half a second) are dropped: they'd come too late to score. */
const MAX_BUFFERED_BYTES = 2 * 1024;
/** Frames per message (10 ms each): fewer, slightly fuller messages keep the WiFi radio calmer. */
const FRAMES_PER_MESSAGE = 3;
/** How often the screen's level updates. */
const UI_INTERVAL_MS = 33;

async function loadWasm() {
  const response = await fetch(wasmUrl);
  if (!response.ok) throw new Error(`Couldn't load the pitch analysis (${response.status})`);
  return response.arrayBuffer();
}

/**
 * The offset from this phone's `performance.now()` to the game's: `mic.clock` round trips, each
 * assuming the game answered halfway. The quickest of the recent ones is the most exact.
 */
class GameClock {
  private samples: { rtt: number; offset: number }[] = [];
  offset: number | undefined;

  add(sentAt: number, gameTime: number, receivedAt: number) {
    const rtt = receivedAt - sentAt;
    this.samples.push({ rtt, offset: gameTime - (sentAt + receivedAt) / 2 });
    if (this.samples.length > CLOCK_SAMPLES) this.samples.shift();
    this.offset = this.samples.reduce((best, sample) => (sample.rtt < best.rtt ? sample : best)).offset;
  }

  reset() {
    this.samples = [];
    this.offset = undefined;
  }
}

/** Keeps the screen on while this phone is a microphone: a locked phone stops it. */
function createWakeLock(active: Accessor<boolean>) {
  createEffect(
    () => active() && "wakeLock" in navigator,
    (on) => {
      if (!on) return;
      let lock: WakeLockSentinel | undefined;
      let released = false;
      const acquire = async () => {
        if (document.visibilityState !== "visible" || lock) return;
        try {
          lock = await navigator.wakeLock.request("screen");
          if (released) void lock.release();
          lock.addEventListener("release", () => (lock = undefined));
        } catch {
          // Not allowed right now (battery saver); the screen may lock, the hint on screen says to keep it open.
        }
      };
      void acquire();
      // The browser lets go whenever the page is hidden; coming back takes it again.
      document.addEventListener("visibilitychange", acquire);
      return () => {
        released = true;
        document.removeEventListener("visibilitychange", acquire);
        void lock?.release();
      };
    },
  );
}

/** Whether the audio started within `RESUME_WAIT_MS`; without a tap, browsers may hold it back. */
async function resumeAudio(context: AudioContext): Promise<boolean> {
  if (context.state === "running") return true;
  await Promise.race([context.resume().catch(() => {}), new Promise((resolve) => setTimeout(resolve, RESUME_WAIT_MS))]);
  return (context.state as AudioContextState) === "running";
}

/**
 * Follows the game's microphone state and runs this phone's microphone: on while this phone's
 * player sings, off otherwise. Create it once per lobby.
 */
export function createPhoneMic(connection: GameConnection): PhoneMic {
  const client = connection.client;
  const supported = () => connection.features()?.includes(PHONE_MIC_FEATURE);
  const [state, setState] = createSignal<MicState | null>(null);
  const [capture, setCapture] = createSignal<CaptureStatus>("idle");
  // Also reset while the lobby is left (disposal), which Solid only allows for signals that opt in.
  const [level, setLevel] = createSignal(0, { ownedWrite: true });
  const [hint, setHint] = createSignal<MicHint>();

  const singing = () => state()?.status === "singing";
  // Singing, or was a moment ago.
  const [active, setActive] = createSignal(false);
  createEffect(
    () => ({ singing: singing(), state: state() }),
    (current) => {
      if (current.singing) {
        setActive(true);
        return;
      }
      // Only an explicit off between songs gets a grace period. A hidden or disconnected phone stops now.
      if (!current.state || untrack(capture) !== "running") {
        setActive(false);
        return;
      }
      const timer = setTimeout(() => setActive(false), OFF_GRACE_MS);
      return () => clearTimeout(timer);
    },
  );

  const clock = new GameClock();
  let context: AudioContext | undefined;
  let stream: MediaStream | undefined;
  let pitch: PitchCapture | undefined;
  let wasmBytes: ArrayBuffer | undefined;
  /** The capture's input latency (s) as the browser reports it; frames are moved back by it. */
  let inputLatencyMs = 0;
  let peak = 0;
  let threshold = 0;
  /** Frames not sent yet: they go out a few at a time. */
  let pending: MicFrame[] = [];

  const sendFrames = (frames: { time: number; hz: number; level: number }[]) => {
    const channel = connectionStore.connection()?.gameMicChannel;
    const offset = clock.offset;
    if (!channel || channel.readyState !== "open" || offset === undefined || !untrack(singing)) {
      pending = [];
      return;
    }

    for (const frame of frames) {
      pending.push({ time: frame.time - inputLatencyMs + offset, hz: frame.hz, level: frame.level });
    }
    if (pending.length < FRAMES_PER_MESSAGE) return;
    // After a stall, only the newest fit in one message.
    const out = pending.slice(-MIC_MAX_FRAMES);
    pending = [];
    if (channel.bufferedAmount > MAX_BUFFERED_BYTES) return;
    channel.send(encodeMicFrames(out));
    // Quiet frames still go to the game so it can measure the room.
    for (const frame of out) {
      if (frame.hz > 0 && frame.level >= threshold) peak = Math.max(peak, frame.level);
    }
  };

  const release = () => {
    pitch?.stop();
    pitch = undefined;
    for (const track of stream?.getTracks() ?? []) track.stop();
    stream = undefined;
    void context?.close().catch(() => {});
    context = undefined;
    pending = [];
    peak = 0;
    setLevel(0);
  };

  const resume = async (audio: AudioContext) => {
    const running = await resumeAudio(audio);
    if (context === audio) setCapture(running ? "running" : "needs-tap");
  };

  const start = async () => {
    if (context || !untrack(singing)) return;
    setCapture("starting");
    let audio: AudioContext;
    try {
      audio = new AudioContext({ latencyHint: "interactive" });
      context = audio;
    } catch {
      setCapture("unavailable");
      return;
    }

    const interrupted = () => {
      if (context !== audio) return;
      release();
      setCapture("unavailable");
    };
    try {
      const [media, wasm] = await Promise.all([
        navigator.mediaDevices.getUserMedia({ audio: microphoneConstraints() }).then((media) => {
          // Permission may arrive after the download failed or this song ended.
          if (context !== audio) {
            for (const track of media.getTracks()) track.stop();
            return;
          }
          stream = media;
          for (const track of media.getAudioTracks()) track.addEventListener("ended", interrupted, { once: true });
          return media;
        }),
        wasmBytes ?? loadWasm(),
      ]);
      if (!media || context !== audio) return;
      // Chrome reports it; TypeScript's types don't have it yet.
      const settings = media.getAudioTracks()[0]?.getSettings() as { latency?: unknown } | undefined;
      const latency = settings?.latency;
      inputLatencyMs = typeof latency === "number" && Number.isFinite(latency) ? latency * 1000 : 0;

      const processor = await startPitchCapture({
        context: audio,
        stream: media,
        workletUrl,
        wasm,
        onFrames: sendFrames,
        onError: () => {
          wasmBytes = undefined;
          interrupted();
        },
      });
      if (context !== audio) {
        processor.stop();
        return;
      }
      wasmBytes = wasm;
      pitch = processor;
      await resume(audio);
    } catch (error) {
      if (context !== audio) return;
      release();
      const denied = error instanceof DOMException && error.name === "NotAllowedError";
      if (!denied) console.warn("[Mic] Couldn't start the microphone:", error);
      setCapture(denied ? "denied" : "unavailable");
    }
  };

  const stop = () => {
    release();
    setCapture("idle");
  };

  const tap = () => {
    const audio = context;
    if (capture() === "needs-tap" && audio) {
      // Straight from the tap, before anything is awaited.
      void resume(audio);
      return;
    }
    if (capture() === "denied" || capture() === "unavailable") void start();
  };

  // Follow the game's state while connected and in the foreground, like the remote does.
  createEffect(
    () => {
      const game = client();
      return game && connectionStore.status() === "connected" && supported() && connectionStore.visible() ? game : null;
    },
    (game) => {
      if (!game) return;

      const controller = new AbortController();
      const { signal } = controller;
      let retry: ReturnType<typeof setTimeout> | undefined;
      const watch = async () => {
        try {
          for await (const next of await game.mic.watch(undefined, { signal })) {
            if (signal.aborted) return;
            setState(next);
          }
        } catch (error) {
          if (!signal.aborted) console.warn("[Mic] Stopped following the game:", error);
        }
        if (signal.aborted) return;
        setState(null);
        retry = setTimeout(watch, 1500);
      };
      void watch();
      return () => {
        controller.abort();
        clearTimeout(retry);
        setState(null);
      };
    },
  );

  // Singing: the microphone goes on by itself. A blocked one waits for a tap on "Try again", or
  // the next song.
  createEffect(active, (on) => {
    clock.reset();
    threshold = 0;
    if (on) void start();
    else stop();
  });

  // Sync the clock while a microphone; every new connection starts over (the game may have restarted).
  createEffect(
    () => {
      const game = client();
      if (!game || !state() || connectionStore.status() !== "connected" || !connectionStore.visible()) return null;
      // Send once when the watch opens (also after reconnecting), then on edits and with every active sync.
      const timing = connection.features()?.includes(PHONE_TIMING_FEATURE);
      if (!singing() && !timing) return null;
      const initialStatus = singing() ? capture() : "idle";
      const initialInput = timing ? { status: initialStatus, delayMs: phoneTiming.delay() } : initialStatus;
      return { game, initialStatus, initialInput };
    },
    (run) => {
      setHint(undefined);
      if (!run) return;
      const { game, initialStatus, initialInput } = run;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let stopped = false;
      const sync = async () => {
        const sentAt = performance.now();
        try {
          const response = await game.mic.clock(initialInput);
          if (stopped || initialStatus === "idle") return;
          threshold = response.threshold ?? 0;
          clock.add(sentAt, response.time, performance.now());
          if (initialStatus === "running") setHint(response.hint);
        } catch {
          if (!stopped) setHint(undefined);
        }
        if (!stopped) timer = setTimeout(sync, CLOCK_INTERVAL_MS);
      };
      void sync();
      return () => {
        stopped = true;
        clearTimeout(timer);
      };
    },
  );

  // The screen's level, a few dozen times a second instead of on every frame.
  createEffect(
    () => capture() === "running",
    (running) => {
      if (!running) return;
      const timer = setInterval(() => {
        setLevel(peak);
        // Ease out across brief dips without altering any of the frames sent for scoring.
        peak = peak > 0.005 ? peak * 0.6 : 0;
      }, UI_INTERVAL_MS);
      return () => clearInterval(timer);
    },
  );

  createEffect(
    () => capture() === "running",
    (running) => {
      const audio = context;
      if (!running || !audio) return;
      const recover = () => {
        if (context === audio && audio.state !== "running") void resume(audio);
      };
      audio.addEventListener("statechange", recover);
      return () => audio.removeEventListener("statechange", recover);
    },
  );

  createWakeLock(active);

  onCleanup(release);

  return { state, active, capture, level, hint, tap };
}

const PhoneMicContext = createContext<PhoneMic>();

export function PhoneMicProvider(props: { mic: PhoneMic; children: JSX.Element }) {
  // oxlint-disable-next-line solid/reactivity
  return <PhoneMicContext value={props.mic}>{props.children}</PhoneMicContext>;
}

export function usePhoneMic() {
  const context = useContext(PhoneMicContext);
  if (!context) throw new Error("usePhoneMic must be used within PhoneMicProvider");
  return context;
}
