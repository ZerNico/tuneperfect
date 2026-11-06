import { ReactiveMap } from "@solid-primitives/map";
import { decodeMicFrames, type MicState } from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createRoot, createSignal } from "solid-js";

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
  const paused = new ReactiveMap<string, boolean>();
  let pausedTimer: ReturnType<typeof setInterval> | undefined;

  const assignment = (userId: string) => singing().get(userId);
  const isMicrophone = (userId: string) => assignment(userId) !== undefined;

  const state = (userId: string): MicState => {
    const current = assignment(userId);
    if (!current) return { status: "off", color: null, song: null };
    return { status: "singing", color: current.color, song: current.song };
  };

  const checkPaused = () => {
    const now = performance.now();
    for (const userId of singing().keys()) {
      const last = lastFrameAt.get(userId);
      paused.set(userId, last === undefined || now - last > PAUSED_AFTER_MS);
    }
  };

  // Checked while some phone sings; a phone that stops singing starts over.
  createEffect((previous: ReadonlySet<string>) => {
    const current = new Set(singing().keys());
    for (const userId of previous) {
      if (current.has(userId)) continue;
      lastFrameAt.delete(userId);
      paused.delete(userId);
    }
    for (const userId of current) {
      if (!previous.has(userId)) lastFrameAt.set(userId, performance.now() + STARTUP_MS - PAUSED_AFTER_MS);
    }
    if (current.size > 0) pausedTimer ??= setInterval(checkPaused, PAUSED_CHECK_MS);
    else if (pausedTimer !== undefined) {
      clearInterval(pausedTimer);
      pausedTimer = undefined;
    }
    return current;
  }, new Set<string>());

  /** A `game-mic` message from `userId`'s phone. */
  const receive = (userId: string, data: ArrayBuffer, receivedAt: number) => {
    if (!isMicrophone(userId)) return;
    const subscribers = listeners.get(userId);
    if (subscribers) {
      decodeMicFrames(data, (time, hz, level) => {
        for (const listener of subscribers) listener(time, hz, level, receivedAt);
      });
    }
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
