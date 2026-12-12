import { ReactiveMap } from "@solid-primitives/map";
import {
  type CaptureStatus,
  decodeMicFrames,
  DEFAULT_PHONE_DELAY_MS,
  type MicClockInput,
  type MicHint,
  type MicState,
} from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createRoot, createSignal, onCleanup } from "solid-js";

// Timing belongs to this watch, not the account. Another phone can reconnect as the same user.
const watching = new ReactiveMap<string, { delayMs: number }>();
export type MicProblem = "offline" | "starting" | "needs-tap" | "denied" | "unavailable";

/**
 * Phones as microphones (see `micContract` in `@tuneperfect/webrtc`). The game decides who sings
 * on a phone: the players of a running round in phone spots (`setSinging`). Their phone follows
 * that, opens its microphone and sends pitch frames already on the game's clock: `time` is the
 * `performance.now()` time it was sung at. Rounds read them with `subscribe`, like the native pitch
 * stream. The song setup doesn't turn phones on: a player picked there may be using their phone as
 * the controller.
 */

/** A phone's frames as they arrive: on the game's clock, and when they arrived. */
export type PhoneFrameListener = (time: number, hz: number, level: number, receivedAt: number) => void;

/** A player singing on their phone, in the colour of their spot. */
export interface PhoneSinger {
  userId: string;
  color: string;
}

export interface PhoneSong {
  title: string;
  artist: string;
}

interface Assignment {
  color: string;
  song: PhoneSong | null;
}

/** How often a singing phone is checked for having gone quiet. */
const PAUSED_CHECK_MS = 250;
/** A phone sending nothing for this long counts as paused (locked, or out of range). */
const PAUSED_AFTER_MS = 1000;
/** A phone that just started singing gets this long to open its microphone before it counts as paused. */
const STARTUP_MS = 3000;

const toAssignments = (singers: readonly PhoneSinger[], song: PhoneSong | null) =>
  new Map(singers.map((singer) => [singer.userId, { color: singer.color, song }]));

function createPhoneMics() {
  const [isConnected, setIsConnected] = createSignal<(userId: string) => boolean>(() => false);
  /** Phones singing in the round that's running. */
  const [singing, setSingingMap] = createSignal<ReadonlyMap<string, Assignment>>(new Map());

  const listeners = new Map<string, Set<PhoneFrameListener>>();
  /** When the latest frame came from each singing phone. */
  const lastFrameAt = new Map<string, number>();
  const problems = new ReactiveMap<string, MicProblem>();
  const reports = new Map<string, CaptureStatus>();
  type Feedback = () => { threshold: number; hint?: MicHint };
  const feedback = new Map<string, Feedback>();
  const connected = (userId: string) => isConnected()(userId) && watching.has(userId);

  const assignment = (userId: string) => singing().get(userId);
  const isMicrophone = (userId: string) => assignment(userId) !== undefined;

  const state = (userId: string): MicState => {
    const current = assignment(userId);
    if (!current) return { status: "off", color: null, song: null };
    return { status: "singing", color: current.color, song: current.song };
  };

  // Only actual frames establish readiness, not a running AudioContext on its own.
  createEffect(() => {
    const current = singing();
    lastFrameAt.clear();
    reports.clear();
    problems.clear();
    if (!current.size) return;
    const since = performance.now();
    for (const id of current.keys()) problems.set(id, "starting");
    const timer = setInterval(() => {
      const now = performance.now();
      for (const id of current.keys()) {
        const last = lastFrameAt.get(id);
        const status = reports.get(id);
        if (status === "denied" || status === "needs-tap" || status === "unavailable") problems.set(id, status);
        else if (last !== undefined && now - last <= PAUSED_AFTER_MS) problems.delete(id);
        else problems.set(id, last === undefined && now - since < STARTUP_MS ? "starting" : "unavailable");
      }
    }, PAUSED_CHECK_MS);
    onCleanup(() => clearInterval(timer));
  });

  /** A `game-mic` message from `userId`'s phone. */
  const receive = (userId: string, data: ArrayBuffer, receivedAt: number) => {
    if (!isMicrophone(userId)) return;
    const subscribers = listeners.get(userId);
    decodeMicFrames(data, (time, hz, level) => {
      lastFrameAt.set(userId, receivedAt);
      if (subscribers) for (const listener of subscribers) listener(time, hz, level, receivedAt);
    });
  };

  /** Calls `listener` with every frame from `userId`'s phone until the returned function is called. */
  const subscribe = (userId: string, listener: PhoneFrameListener, readFeedback?: Feedback) => {
    if (readFeedback) feedback.set(userId, readFeedback);
    let set = listeners.get(userId);
    if (!set) {
      set = new Set();
      listeners.set(userId, set);
    }
    set.add(listener);
    return () => {
      if (feedback.get(userId) === readFeedback) feedback.delete(userId);
      set.delete(listener);
      if (set.size === 0) listeners.delete(userId);
    };
  };

  return {
    state,
    receive,
    subscribe,
    /**
     * The phones singing in the running round. Returns the function that ends it, which does
     * nothing once a newer round set its own.
     */
    setSinging: (singers: readonly PhoneSinger[], song: PhoneSong | null) => {
      const assignments = toAssignments(singers, song);
      setSingingMap(assignments);
      return () => {
        if (singing() === assignments) setSingingMap(new Map());
      };
    },
    problem: (userId: string): MicProblem | undefined => (connected(userId) ? problems.get(userId) : "offline"),
    delay: (userId: string) => watching.get(userId)?.delayMs,
    sync: (userId: string, input?: MicClockInput) => {
      const watch = watching.get(userId);
      if (watch && typeof input === "object") watch.delayMs = input.delayMs;
      const status = typeof input === "object" ? input.status : input;
      if (status && isMicrophone(userId)) reports.set(userId, status);
      return { time: performance.now(), ...feedback.get(userId)?.() };
    },
    isConnected: connected,
    /** Tells which phones are connected (reactively); the WebRTC store sets it, it can't be imported from here. */
    setConnectedSource: (source: (userId: string) => boolean) => setIsConnected(() => source),
  };
}

export const phoneMics = createRoot(createPhoneMics);

/** `userId`'s microphone state for their phone, now and after every change, until `signal` aborts. */
export async function* watchPhoneMic(userId: string, signal?: AbortSignal): AsyncGenerator<MicState> {
  let pending: MicState | undefined;
  let sent = "";
  let wake: (() => void) | undefined;

  const dispose = createRoot((dispose) => {
    createEffect(() => {
      const state = phoneMics.state(userId);
      const serialized = JSON.stringify(state);
      if (serialized === sent) return;
      sent = serialized;
      pending = state;
      wake?.();
    });
    return dispose;
  });
  // A reconnect can start a new watch before the old one has finished closing.
  const watch = { delayMs: DEFAULT_PHONE_DELAY_MS };
  watching.set(userId, watch);
  const onAbort = () => wake?.();
  signal?.addEventListener("abort", onAbort);

  try {
    for (;;) {
      if (signal?.aborted) return;
      if (!pending) {
        await new Promise<void>((resolve) => (wake = resolve));
        wake = undefined;
        continue;
      }
      const next = pending;
      pending = undefined;
      yield next;
    }
  } finally {
    if (watching.get(userId) === watch) watching.delete(userId);
    signal?.removeEventListener("abort", onAbort);
    dispose();
  }
}
