import {
  type CaptureStatus,
  decodeMicFrames,
  DEFAULT_PHONE_DELAY_MS,
  type MicClockInput,
  type MicHint,
  type MicState,
} from "@tuneperfect/webrtc/contracts/game";
import { createRoot, createSignal } from "solid-js";

import { count } from "~/lib/report";
import { watchState } from "~/lib/utils/watch-state";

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
  // Plain maps are the truth (frames and clock calls read them right away); a version signal per
  // kind of change lets reactive readers follow them. Both are bookkeeping that is also written
  // while a round's screen is torn down (its release), hence `ownedWrite`.
  const [singingVersion, bumpSinging] = createSignal(0, { ownedWrite: true });
  const [problemsVersion, bumpProblems] = createSignal(0, { ownedWrite: true });
  const [watchingVersion, bumpWatching] = createSignal(0, { ownedWrite: true });
  // Boxed: a function as a signal's value would be taken for an updater.
  const [connection, setConnection] = createSignal(
    { isConnected: (_userId: string): boolean => false },
    { ownedWrite: true },
  );

  // Timing belongs to the watch, not the account. Another phone can reconnect as the same user.
  const watching = new Map<string, { delayMs: number }>();
  /** Phones singing in the round that's running. */
  let singing: ReadonlyMap<string, Assignment> = new Map();

  const listeners = new Map<string, Set<PhoneFrameListener>>();
  /** When the latest frame came from each singing phone. */
  const lastFrameAt = new Map<string, number>();
  const problems = new Map<string, MicProblem>();
  const reports = new Map<string, CaptureStatus>();
  /** Phones that went quiet during this song. */
  const interrupted = new Set<string>();
  type Feedback = () => { threshold: number; hint?: MicHint };
  const feedback = new Map<string, Feedback>();
  let checkTimer: ReturnType<typeof setInterval> | undefined;

  const connected = (userId: string) => {
    watchingVersion();
    return connection().isConnected(userId) && watching.has(userId);
  };

  const assignment = (userId: string) => {
    singingVersion();
    return singing.get(userId);
  };
  const isMicrophone = (userId: string) => singing.has(userId);

  const state = (userId: string): MicState => {
    const current = assignment(userId);
    if (!current) return { status: "off", color: null, song: null };
    return { status: "singing", color: current.color, song: current.song };
  };

  const setProblem = (id: string, problem: MicProblem | undefined) => {
    if (problems.get(id) === problem) return;
    if (problem) problems.set(id, problem);
    else problems.delete(id);
    bumpProblems((version) => version + 1);
  };

  /** How the phones did in the song that's over. Ones that never connected say nothing about microphones. */
  const countSong = () => {
    for (const id of singing.keys()) {
      const problem = problems.get(id);
      if (lastFrameAt.has(id)) {
        count("phones.microphone", "worked");
        count("phones.stay", interrupted.has(id) ? "failed" : "worked");
      } else if (problem === "denied") count("phones.microphone", "denied");
      else if (watching.has(id) && problem !== "starting") count("phones.microphone", "failed");
    }
    interrupted.clear();
  };

  /** Starts over watching the singing phones; only actual frames establish readiness, not a running AudioContext. */
  const assign = (next: ReadonlyMap<string, Assignment>) => {
    countSong();
    singing = next;
    bumpSinging((version) => version + 1);
    clearInterval(checkTimer);
    checkTimer = undefined;
    lastFrameAt.clear();
    reports.clear();
    problems.clear();
    for (const id of next.keys()) problems.set(id, "starting");
    bumpProblems((version) => version + 1);
    if (!next.size) return;
    const since = performance.now();
    checkTimer = setInterval(() => {
      const now = performance.now();
      for (const id of next.keys()) {
        const last = lastFrameAt.get(id);
        const status = reports.get(id);
        if (last !== undefined && now - last > PAUSED_AFTER_MS) interrupted.add(id);
        if (status === "denied" || status === "needs-tap" || status === "unavailable") setProblem(id, status);
        else if (last !== undefined && now - last <= PAUSED_AFTER_MS) setProblem(id, undefined);
        else setProblem(id, last === undefined && now - since < STARTUP_MS ? "starting" : "unavailable");
      }
    }, PAUSED_CHECK_MS);
  };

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
      assign(assignments);
      return () => {
        if (singing === assignments) assign(new Map());
      };
    },
    problem: (userId: string): MicProblem | undefined => {
      if (!connected(userId)) return "offline";
      problemsVersion();
      return problems.get(userId);
    },
    /** The phone's delay, kept current by its clock calls (not reactive: the round polls it every frame). */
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
    setConnectedSource: (source: (userId: string) => boolean) => setConnection({ isConnected: source }),
    /** Registers a phone's watch; returns its end, which leaves a newer watch of the same user alone. */
    watch: (userId: string) => {
      const watch = { delayMs: DEFAULT_PHONE_DELAY_MS };
      watching.set(userId, watch);
      bumpWatching((version) => version + 1);
      return () => {
        if (watching.get(userId) !== watch) return;
        watching.delete(userId);
        bumpWatching((version) => version + 1);
      };
    },
  };
}

export const phoneMics = createRoot(createPhoneMics);

/** `userId`'s microphone state for their phone, now and after every change, until `signal` aborts. */
export async function* watchPhoneMic(userId: string, signal?: AbortSignal): AsyncGenerator<MicState> {
  // A reconnect can start a new watch before the old one has finished closing.
  const end = phoneMics.watch(userId);
  try {
    yield* watchState(() => phoneMics.state(userId), { signal });
  } finally {
    end();
  }
}
