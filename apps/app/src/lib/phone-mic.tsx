import { microphoneConstraints, type PitchCapture, startPitchCapture } from "@tuneperfect/pitch/capture";
import wasmUrl from "@tuneperfect/pitch/pitch.wasm?url";
import workletUrl from "@tuneperfect/pitch/worklet?worker&url";
import { encodeMicFrames, type MicFrame, type MicState, PHONE_MIC_FEATURE } from "@tuneperfect/webrtc/contracts/game";
import {
  type Accessor,
  createContext,
  createEffect,
  createSignal,
  type JSX,
  on,
  onCleanup,
  untrack,
  useContext,
} from "solid-js";

import type { GameConnection } from "~/lib/webrtc/game-connection";
import { connectionStore } from "~/stores/connection";

/**
 * Singing into the game with this phone (see `micContract` in `@tuneperfect/webrtc`). The phone
 * analyses its microphone with the game's own pitch analysis and sends the frames, already on
 * the game's clock, over the `game-mic` channel. No audio leaves the phone.
 */

/** What the phone's own microphone is doing. */
export type CaptureStatus = "idle" | "starting" | "running" | "denied" | "unavailable";

export interface PhoneMic {
  /** Whether the game takes phones as microphones (older games don't); undefined until it said. */
  supported: Accessor<boolean | undefined>;
  /** The game's side: whether it counts this phone as a microphone, and in which colour. Null until known. */
  state: Accessor<MicState | null>;
  capture: Accessor<CaptureStatus>;
  /** The latest peak level (0–1) and pitch (Hz, -1 without one), about 30 times a second. */
  level: Accessor<number>;
  hz: Accessor<number>;
  /** Starts singing with this phone. Call it straight from a tap: browsers only start audio from one. */
  start: () => Promise<void>;
  stop: () => void;
}

/** Until the clock was synced this often, it's synced every second; after that, now and then. */
const CLOCK_WARMUP_SYNCS = 8;
const CLOCK_WARMUP_INTERVAL_MS = 1000;
const CLOCK_INTERVAL_MS = 5000;
/** Syncs kept; the one with the quickest reply is the most exact. */
const CLOCK_SAMPLES = 12;
/** Frames waiting to go out beyond this are dropped: they'd come too late to score anyway. */
const MAX_BUFFERED_BYTES = 32 * 1024;
/** How often the screen's level and pitch update. */
const UI_INTERVAL_MS = 33;

let wasmBytes: Promise<ArrayBuffer> | undefined;
const loadWasm = () => {
  wasmBytes ??= fetch(wasmUrl).then((response) => {
    if (!response.ok) throw new Error(`Couldn't load the pitch analysis (${response.status})`);
    return response.arrayBuffer();
  });
  // A failed load may work next time (a flaky network).
  wasmBytes.catch(() => (wasmBytes = undefined));
  return wasmBytes;
};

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

/** Keeps the screen on while this phone sings: a locked phone stops its microphone. */
function createWakeLock(active: Accessor<boolean>) {
  createEffect(() => {
    if (!active() || !("wakeLock" in navigator)) return;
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
    onCleanup(() => {
      released = true;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release();
    });
  });
}

/** Follows the game's microphone state and runs this phone's microphone. Create it once per lobby. */
export function createPhoneMic(connection: GameConnection): PhoneMic {
  const client = connection.client;
  const supported = () => connection.features()?.includes(PHONE_MIC_FEATURE);
  const [state, setState] = createSignal<MicState | null>(null);
  const [capture, setCapture] = createSignal<CaptureStatus>("idle");
  const [level, setLevel] = createSignal(0);
  const [hz, setHz] = createSignal(-1);
  /** The user wants to sing with this phone (until they stop, or the game turns phones off). */
  const [wanted, setWanted] = createSignal(false);

  const clock = new GameClock();
  let context: AudioContext | undefined;
  let stream: MediaStream | undefined;
  let pitch: PitchCapture | undefined;
  /** The capture's input latency (s) as the browser reports it; frames are moved back by it. */
  let inputLatencyMs = 0;
  let peak = 0;
  let latestHz = -1;

  const sendFrames = (frames: { time: number; hz: number; level: number }[]) => {
    for (const frame of frames) {
      peak = Math.max(peak, frame.level);
      latestHz = frame.hz;
    }

    const channel = connectionStore.connection()?.gameMicChannel;
    const offset = clock.offset;
    const status = untrack(state)?.status;
    if (!channel || channel.readyState !== "open" || offset === undefined) return;
    if (status !== "ready" && status !== "singing") return;
    if (channel.bufferedAmount > MAX_BUFFERED_BYTES) return;

    const out: MicFrame[] = frames.map((frame) => ({
      time: frame.time - inputLatencyMs + offset,
      hz: frame.hz,
      level: frame.level,
    }));
    channel.send(encodeMicFrames(out));
  };

  const release = () => {
    pitch?.stop();
    pitch = undefined;
    for (const track of stream?.getTracks() ?? []) track.stop();
    stream = undefined;
    void context?.close().catch(() => {});
    context = undefined;
    setLevel(0);
    setHz(-1);
  };

  const start = async () => {
    if (capture() === "starting" || capture() === "running") return;
    setCapture("starting");
    // Made in the tap, before anything is awaited: iOS only starts audio from a user gesture.
    const audio = new AudioContext({ latencyHint: "interactive" });
    context = audio;

    try {
      const [media, wasm] = await Promise.all([
        navigator.mediaDevices.getUserMedia({ audio: microphoneConstraints() }),
        loadWasm(),
      ]);
      if (context !== audio) {
        for (const track of media.getTracks()) track.stop();
        return;
      }
      stream = media;
      // Chrome reports it; TypeScript's types don't have it yet.
      const settings = media.getAudioTracks()[0]?.getSettings() as { latency?: unknown } | undefined;
      const latency = settings?.latency;
      inputLatencyMs = typeof latency === "number" && Number.isFinite(latency) ? latency * 1000 : 0;

      // A phone call or another app can take the microphone: that ends the track.
      for (const track of media.getAudioTracks()) {
        track.addEventListener("ended", () => {
          if (stream !== media) return;
          release();
          setWanted(false);
          setCapture("unavailable");
        });
      }

      pitch = await startPitchCapture({ context: audio, stream: media, workletUrl, wasm, onFrames: sendFrames });
      if (context !== audio) {
        pitch.stop();
        return;
      }
      setCapture("running");
      // Only now: the game shows a phone in the song setup once it can really sing.
      setWanted(true);
    } catch (error) {
      if (context !== audio) return;
      release();
      const denied = error instanceof DOMException && error.name === "NotAllowedError";
      if (!denied) console.warn("[Mic] Couldn't start the microphone:", error);
      setCapture(denied ? "denied" : "unavailable");
    }
  };

  const stop = () => {
    setWanted(false);
    release();
    setCapture("idle");
  };

  // Follow the game's state while connected and in the foreground, like the remote does.
  createEffect(() => {
    // oxlint-disable-next-line solid/reactivity
    const game = client();
    if (!game || connectionStore.status() !== "connected" || !supported()) {
      setState(null);
      return;
    }
    if (!connectionStore.visible()) return;

    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      try {
        for await (const next of await game.mic.watch(undefined, { signal })) setState(next);
      } catch (error) {
        if (!signal.aborted) console.warn("[Mic] Stopped following the game:", error);
      }
    })();
    onCleanup(() => controller.abort());
  });

  // Tell the game whether this phone wants to sing: on every (re)connection, and when it changes.
  createEffect(() => {
    // oxlint-disable-next-line solid/reactivity
    const game = client();
    const on = wanted();
    if (!game || connectionStore.status() !== "connected" || !supported()) return;
    game.mic.set({ on }).then(setState, (error: unknown) => console.warn("[Mic] The game didn't take it:", error));
  });

  // The game switched phones off: let go of the microphone.
  createEffect(
    on(
      () => state()?.status,
      (status) => {
        if (status === "disabled" && untrack(wanted)) stop();
      },
    ),
  );

  // Sync the clock while singing; every new connection starts over (the game may have restarted).
  createEffect(() => {
    // oxlint-disable-next-line solid/reactivity
    const game = client();
    if (!game || !wanted() || connectionStore.status() !== "connected" || !connectionStore.visible()) return;
    clock.reset();
    let syncs = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const sync = async () => {
      const sentAt = performance.now();
      try {
        const { time } = await game.mic.clock();
        clock.add(sentAt, time, performance.now());
        syncs++;
      } catch {
        // The next one will do.
      }
      if (!stopped) timer = setTimeout(sync, syncs < CLOCK_WARMUP_SYNCS ? CLOCK_WARMUP_INTERVAL_MS : CLOCK_INTERVAL_MS);
    };
    void sync();
    onCleanup(() => {
      stopped = true;
      clearTimeout(timer);
    });
  });

  // The screen's level and pitch, a few dozen times a second instead of on every frame.
  createEffect(() => {
    if (capture() !== "running") return;
    const timer = setInterval(() => {
      setLevel(peak);
      setHz(latestHz);
      peak = 0;
    }, UI_INTERVAL_MS);
    onCleanup(() => clearInterval(timer));
  });

  // Back from the background (or a call), the audio may have been suspended.
  createEffect(() => {
    if (!connectionStore.visible() || capture() !== "running" || !context) return;
    if (context.state !== "running") void context.resume().catch(() => {});
  });

  createWakeLock(() => wanted() && capture() === "running");

  onCleanup(release);

  return { supported, state, capture, level, hz, start, stop };
}

const PhoneMicContext = createContext<PhoneMic>();

export function PhoneMicProvider(props: { mic: PhoneMic; children: JSX.Element }) {
  // oxlint-disable-next-line solid/reactivity
  return <PhoneMicContext.Provider value={props.mic}>{props.children}</PhoneMicContext.Provider>;
}

export function usePhoneMic() {
  const context = useContext(PhoneMicContext);
  if (!context) throw new Error("usePhoneMic must be used within PhoneMicProvider");
  return context;
}
