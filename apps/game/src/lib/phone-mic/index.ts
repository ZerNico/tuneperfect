import { ReactiveMap } from "@solid-primitives/map";
import { decodeMicFrames, type MicState } from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createMemo, createRoot, createSignal } from "solid-js";

import { MIC_COLORS } from "~/lib/utils/color";
import { MAX_MICROPHONES, settingsStore } from "~/stores/settings";

/**
 * Phones as microphones (see `micContract` in `@tuneperfect/webrtc`). A phone in the lobby turns
 * its microphone on, then it sends pitch frames already on the game's clock: `time` is the
 * `performance.now()` time it was sung at. Rounds read them with `subscribe`, like the native
 * pitch stream.
 *
 * A phone is a microphone while the setting allows it, it asked to be one, it's connected and
 * there's room next to the wired microphones. A phone that's singing stays one through a dropout.
 */

/** A phone's frames as they arrive: on the game's clock, and when they arrived. */
export type PhoneFrameListener = (time: number, hz: number, level: number, receivedAt: number) => void;

/** How often the setup screen's activity rings get a new level. */
const LEVEL_INTERVAL_MS = 100;
/** A phone sending nothing for this long counts as paused (locked, or out of range). */
const PAUSED_AFTER_MS = 1000;

function createPhoneMics() {
  const [isConnected, setIsConnected] = createSignal<(userId: string) => boolean>(() => false);
  /** Phones that asked to be a microphone, in the order they did. */
  const [requested, setRequested] = createSignal<readonly string[]>([]);
  /** Phones singing in the round that's running. */
  const [singing, setSinging] = createSignal<ReadonlySet<string>>(new Set());

  const listeners = new Map<string, Set<PhoneFrameListener>>();
  /** Loudest frame since the last level tick, and when the latest frame came. */
  const peaks = new Map<string, number>();
  const lastFrameAt = new Map<string, number>();
  const levels = new ReactiveMap<string, number>();
  const paused = new ReactiveMap<string, boolean>();
  let levelTimer: ReturnType<typeof setInterval> | undefined;

  const enabled = () => settingsStore.general().phoneMicrophones;

  /** The phones that are microphones right now, in the order they asked. */
  const active = createMemo(
    () => {
      if (!enabled()) return [];
      const room = Math.max(0, MAX_MICROPHONES - settingsStore.microphones().length);
      const singers = singing();
      // Singers keep their spot through a dropout, ahead of anyone waiting; the rest have to be
      // there to take one.
      const present = requested().filter((userId) => singers.has(userId) || isConnected()(userId));
      const kept = new Set([...present.filter((userId) => singers.has(userId)), ...present].slice(0, room));
      return present.filter((userId) => kept.has(userId));
    },
    [],
    { equals: (a, b) => a.length === b.length && a.every((id, i) => id === b[i]) },
  );

  /**
   * A colour per active phone, one the wired microphones don't use. A phone keeps its colour while
   * it stays a microphone: it's what its phone and its lane show.
   */
  const colors = createMemo((previous: ReadonlyMap<string, string>) => {
    const taken = new Set(settingsStore.microphones().map((microphone) => microphone.color));
    const free: string[] = MIC_COLORS.filter((color) => !taken.has(color));
    const palette: string[] = free.length > 0 ? free : [...MIC_COLORS];
    const next = new Map<string, string>();
    for (const userId of active()) {
      const color = previous.get(userId);
      if (color && palette.includes(color) && ![...next.values()].includes(color)) next.set(userId, color);
    }
    for (const userId of active()) {
      if (next.has(userId)) continue;
      const used = new Set(next.values());
      next.set(userId, palette.find((color) => !used.has(color)) ?? palette[next.size % palette.length]!);
    }
    return next;
  }, new Map());

  const state = (userId: string): MicState => {
    if (!enabled()) return { status: "disabled", color: null };
    if (!requested().includes(userId)) return { status: "off", color: null };
    const color = colors().get(userId);
    if (!color) return { status: "full", color: null };
    return { status: singing().has(userId) ? "singing" : "ready", color };
  };

  const tickLevels = () => {
    const now = performance.now();
    for (const userId of requested()) {
      levels.set(userId, peaks.get(userId) ?? 0);
      peaks.set(userId, 0);
      const last = lastFrameAt.get(userId);
      paused.set(userId, last === undefined || now - last > PAUSED_AFTER_MS);
    }
  };

  const set = (userId: string, on: boolean) => {
    // Phones say it again on every reconnect: that mustn't send them to the back of the queue.
    if (on === requested().includes(userId)) return;
    const others = requested().filter((id) => id !== userId);
    setRequested(on ? [...others, userId] : others);
    if (!on) {
      peaks.delete(userId);
      lastFrameAt.delete(userId);
      levels.delete(userId);
      paused.delete(userId);
    }

    if (requested().length > 0) levelTimer ??= setInterval(tickLevels, LEVEL_INTERVAL_MS);
    else if (levelTimer !== undefined) {
      clearInterval(levelTimer);
      levelTimer = undefined;
    }
  };

  /** A `game-mic` message from `userId`'s phone. */
  const receive = (userId: string, data: ArrayBuffer, receivedAt: number) => {
    if (!enabled() || !requested().includes(userId)) return;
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

  return {
    enabled,
    active,
    state,
    set,
    receive,
    subscribe,
    /** The colour `userId`'s phone sings in, while it's a microphone. */
    color: (userId: string): string | undefined => colors().get(userId),
    /** `userId`'s phone's recent peak level (0–1), about ten times a second. Reactive. */
    level: (userId: string): number => levels.get(userId) ?? 0,
    /** `userId`'s phone is a microphone but nothing came from it for a moment. Reactive. */
    paused: (userId: string): boolean => paused.get(userId) ?? false,
    /** The phones singing in the running round (none between rounds). */
    setSinging: (userIds: Iterable<string>) => setSinging(new Set(userIds)),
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
