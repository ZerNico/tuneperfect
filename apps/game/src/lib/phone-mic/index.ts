import { ReactiveMap } from "@solid-primitives/map";
import { decodeMicFrames, type MicCapture, type MicState } from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createRoot, createSignal } from "solid-js";

import { settingsStore } from "~/stores/settings";

/**
 * Phones as microphones (see `micContract` in `@tuneperfect/webrtc`). The game decides who sings
 * on a phone: a player picked for a phone spot in the song setup (`pick`), or singing in a round
 * (`setSinging`). Their phone follows that, opens its microphone and sends pitch frames already on
 * the game's clock: `time` is the `performance.now()` time it was sung at. Rounds read them with
 * `subscribe`, like the native pitch stream.
 */

/** A phone's frames as they arrive: on the game's clock, and when they arrived. */
export type PhoneFrameListener = (time: number, hz: number, level: number, receivedAt: number) => void;

/** A player singing on their phone, in the colour of their spot. */
export interface PhoneSinger {
  userId: string;
  color: string;
}

/** What a phone spot shows about its phone. */
export type PhoneStatus = "offline" | "waiting" | "needs-tap" | "denied" | "unavailable" | "ready";

export interface PhoneSong {
  title: string;
  artist: string;
}

interface Assignment {
  color: string;
  song: PhoneSong | null;
}

/** How often the setup screen's activity rings get a new level. */
const LEVEL_INTERVAL_MS = 100;
/** A phone sending nothing for this long counts as paused (locked, or out of range). */
const PAUSED_AFTER_MS = 1000;

const toAssignments = (singers: readonly PhoneSinger[], song: PhoneSong | null) =>
  new Map(singers.map((singer) => [singer.userId, { color: singer.color, song }]));

function createPhoneMics() {
  const [isConnected, setIsConnected] = createSignal<(userId: string) => boolean>(() => false);
  /** Players in a phone spot of the song setup. */
  const [picked, setPicked] = createSignal<ReadonlyMap<string, Assignment>>(new Map());
  /** Phones singing in the round that's running. */
  const [singing, setSingingMap] = createSignal<ReadonlyMap<string, Assignment>>(new Map());

  const listeners = new Map<string, Set<PhoneFrameListener>>();
  /** Loudest frame since the last level tick, and when the latest frame came. */
  const peaks = new Map<string, number>();
  const lastFrameAt = new Map<string, number>();
  const levels = new ReactiveMap<string, number>();
  const paused = new ReactiveMap<string, boolean>();
  const captures = new ReactiveMap<string, MicCapture>();
  let levelTimer: ReturnType<typeof setInterval> | undefined;

  const enabled = () => settingsStore.general().phoneMicrophones;

  const assignment = (userId: string) => (enabled() ? (singing().get(userId) ?? picked().get(userId)) : undefined);
  const isMicrophone = (userId: string) => assignment(userId) !== undefined;

  const state = (userId: string): MicState => {
    const current = assignment(userId);
    if (!current) return { status: "off", color: null, song: null };
    return { status: singing().has(userId) ? "singing" : "picked", color: current.color, song: current.song };
  };

  const tickLevels = () => {
    const now = performance.now();
    for (const userId of new Set([...picked().keys(), ...singing().keys()])) {
      levels.set(userId, peaks.get(userId) ?? 0);
      peaks.set(userId, 0);
      const last = lastFrameAt.get(userId);
      paused.set(userId, last === undefined || now - last > PAUSED_AFTER_MS);
    }
  };

  // Levels tick while some phone is a microphone; a phone that stops being one starts over.
  createEffect((previous: ReadonlySet<string>) => {
    const current = new Set(enabled() ? [...picked().keys(), ...singing().keys()] : []);
    for (const userId of previous) {
      if (current.has(userId)) continue;
      peaks.delete(userId);
      lastFrameAt.delete(userId);
      levels.delete(userId);
      paused.delete(userId);
      captures.delete(userId);
    }
    if (current.size > 0) levelTimer ??= setInterval(tickLevels, LEVEL_INTERVAL_MS);
    else if (levelTimer !== undefined) {
      clearInterval(levelTimer);
      levelTimer = undefined;
    }
    return current;
  }, new Set<string>());

  /** A `game-mic` message from `userId`'s phone. */
  const receive = (userId: string, data: ArrayBuffer, receivedAt: number) => {
    if (!isMicrophone(userId)) return;
    const subscribers = listeners.get(userId);
    let peak = peaks.get(userId) ?? 0;
    decodeMicFrames(data, (time, hz, level) => {
      peak = Math.max(peak, level);
      if (subscribers) for (const listener of subscribers) listener(time, hz, level, receivedAt);
    });
    peaks.set(userId, peak);
    lastFrameAt.set(userId, receivedAt);
  };

  /** Calls `listener` with every frame from `userId`'s phone until the returned function is called. */
  const subscribe = (userId: string, listener: PhoneFrameListener) => {
    let set = listeners.get(userId);
    if (!set) {
      set = new Set();
      listeners.set(userId, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) listeners.delete(userId);
    };
  };

  /** What `userId`'s phone spot shows: whether the phone is there and hears them. Reactive. */
  const status = (userId: string): PhoneStatus => {
    if (!isConnected()(userId)) return "offline";
    const capture = captures.get(userId);
    if (capture === "needs-tap" || capture === "denied" || capture === "unavailable") return capture;
    // Frames coming in: it works, whatever the phone said last.
    if (paused.get(userId) === false) return "ready";
    return "waiting";
  };

  return {
    enabled,
    state,
    status,
    receive,
    subscribe,
    /** The players in the song setup's phone spots, and the song (or medley) they're picked for. */
    pick: (singers: readonly PhoneSinger[], song: PhoneSong | null) => setPicked(toAssignments(singers, song)),
    /** The phones singing in the running round (none between rounds). */
    setSinging: (singers: readonly PhoneSinger[], song: PhoneSong | null) =>
      setSingingMap(toAssignments(singers, song)),
    /** How `userId`'s phone says its microphone is doing. */
    report: (userId: string, capture: MicCapture) => {
      if (isMicrophone(userId)) captures.set(userId, capture);
    },
    /** `userId`'s phone's recent peak level (0–1), about ten times a second. Reactive. */
    level: (userId: string): number => levels.get(userId) ?? 0,
    /** `userId`'s phone is a microphone but nothing came from it for a moment. Reactive. */
    paused: (userId: string): boolean => paused.get(userId) ?? false,
    /** Whether `userId`'s phone is connected to the game. Reactive. */
    isConnected: (userId: string) => isConnected()(userId),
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
    signal?.removeEventListener("abort", onAbort);
    dispose();
  }
}
