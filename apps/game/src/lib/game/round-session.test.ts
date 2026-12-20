import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PitchTimeline } from "~/lib/audio/pitch-timeline";
import type { RecordingLease } from "~/lib/audio/recorder";
import type { Note, NoteType } from "~/lib/native/types.gen";
import type { Song } from "~/lib/ultrastar/song";
import type { Voice } from "~/lib/ultrastar/voice";
import type { PlayerSelection, Score } from "~/stores/round";

import type { LivePitch } from "./live-pitch";
import type { NoteEvent } from "./player-context";
import type { PhraseRatingEvent } from "./player-session";
import { RoundSession, type RoundSessionOptions } from "./round-session";
import { STREAM_TIMEOUT_MS } from "./score-loop";
import { createSimulatedSinger } from "./simulated-singer";

// The simulated live pitch shares its module with the native one, which subscribes to the stream.
vi.mock("~/lib/audio/pitch-stream", () => ({ subscribePitchStream: () => () => {} }));
vi.mock("~/lib/phone-mic", () => ({ phoneMics: { delay: () => undefined, subscribe: () => () => {} } }));

const { createSimulatedLivePitch } = await import("./live-pitch");

const note = (startBeat: number, length: number, midiNote = 60, type: NoteType = "Normal"): Note => ({
  type,
  startBeat,
  length,
  text: "",
  txtPitch: 0,
  midiNote,
});

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

// 15 bars per minute: one beat a second, so song time in ms is the beat × 1000.
// One phrase whose last note ends right where the song does (beat 4, 4000 ms).
const voice: Voice = { phrases: [{ disappearBeat: 4, notes: [note(0, 4)] }] };
const song = { bpm: 15, gap: 0, title: "Song", artist: "Artist", voices: [voice] } as unknown as Song;

const player = (delay: number): PlayerSelection => ({
  player: { id: "p", username: "p" } as PlayerSelection["player"],
  voice: 0,
  microphone: { kind: "wired", name: "mic", channel: 0, color: "sky", delay, gain: 1, threshold: 1 },
});

/** A live pitch the test sings into itself: frames land on the timeline whenever it says. */
function fakeLivePitch() {
  const timeline = new PitchTimeline();
  const live = {
    timeline,
    disposed: false,
    paused: 0,
    pitch: {
      timeline: () => timeline,
      timeout: () => STREAM_TIMEOUT_MS,
      frame: (_perfMs: number, _songMs: number, playing: boolean) => {
        if (!playing) live.paused++;
      },
      dispose: () => {
        live.disposed = true;
      },
    } satisfies LivePitch,
  };
  return live;
}

/** Sings `midi` on the timeline from `fromMs` to `toMs` (song time), a frame every 10 ms. */
function sing(timeline: PitchTimeline, fromMs: number, toMs: number, midi = 60) {
  for (let time = fromMs; time <= toMs; time += 10) timeline.push(time, hz(midi), 0.5);
}

function setup(options: { delay?: number } & Partial<RoundSessionOptions> = {}) {
  const live = fakeLivePitch();
  const published = {
    scores: [] as Score[],
    scoredBeats: [] as number[],
    notes: [] as NoteEvent[],
    phrases: [] as PhraseRatingEvent[],
  };
  const session = new RoundSession({
    song,
    players: [player(options.delay ?? 0)],
    difficulty: "hard",
    livePitch: () => live.pitch,
    presenter: {
      score: (_player, score) => published.scores.push(score),
      scoredBeat: (_player, beat) => published.scoredBeats.push(beat),
      note: (_player, event) => published.notes.push(event),
      phrase: (_player, event) => published.phrases.push(event),
    },
    ...options,
  });
  return { session, live, published };
}

/** Plays the song from `fromMs` to `toMs` in 100 ms frames, sung in tune and without delay. */
function play(session: RoundSession, live: ReturnType<typeof fakeLivePitch>, fromMs: number, toMs: number) {
  for (let ms = fromMs; ms <= toMs; ms += 100) {
    sing(live.timeline, Math.max(0, ms - 100), ms);
    session.tick({ perfMs: ms, songMs: ms });
  }
}

const total = (score: Score | undefined) => (score ? score.normal + score.golden + score.bonus : 0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("RoundSession", () => {
  it("ignores frames until it has started", async () => {
    const { session, live, published } = setup();
    play(session, live, 0, 2000);
    expect(session.ms).toBe(0);
    expect(published.scores).toEqual([]);
    expect(session.result()).toEqual({ scores: [], stats: [] });
    expect(await session.start()).toBe(true);
    expect(session.result().scores).toEqual([{ normal: 0, golden: 0, bonus: 0 }]);
  });

  it("accumulates scores over ticks and publishes them per player", async () => {
    const { session, live, published } = setup();
    await session.start();
    play(session, live, 0, 1000);
    const early = total(session.result().scores[0]);
    play(session, live, 1100, 3000);
    const later = total(session.result().scores[0]);
    expect(early).toBeGreaterThan(0);
    expect(later).toBeGreaterThan(early);
    expect(published.scores.at(-1)).toEqual(session.result().scores[0]);
    expect(published.scoredBeats.at(-1)).toBe(session.player(0)?.scoredBeat());
    expect(session.ms).toBe(3000);
    expect(session.beat).toBe(3);
  });

  it("scores from a simulated singer", async () => {
    const singer = createSimulatedSinger(song, [voice], 1);
    const { session } = setup({ livePitch: ({ delays }) => createSimulatedLivePitch(singer, [...delays]) });
    await session.start();
    for (let ms = 0; ms <= 4000; ms += 16) session.tick({ perfMs: ms, songMs: ms });
    expect(total(session.result().scores[0])).toBeGreaterThan(0);
  });

  it("stops progressing while paused", async () => {
    const { session, live, published } = setup();
    await session.start();
    play(session, live, 0, 1500);
    const score = session.result().scores[0];
    const count = published.scores.length;

    expect(session.pause()).toBe(true);
    expect(session.pause()).toBe(false);
    expect(live.paused).toBe(1);
    play(session, live, 1600, 3000);
    expect(session.ms).toBe(1500);
    expect(session.result().scores[0]).toEqual(score);
    expect(published.scores.length).toBe(count);

    session.resume();
    play(session, live, 1600, 3000);
    expect(session.ms).toBe(3000);
    expect(total(session.result().scores[0])).toBeGreaterThan(total(score));
  });

  it("finishes after the delay tail with every beat scored, including the final phrase bonus", async () => {
    const delay = 300;
    const { session, live, published } = setup({ delay });
    await session.start();
    // The voice reaches the game `delay` ms after the song: by the song's end, frames cover up to
    // its last 300 ms of singing, and the last beat hasn't finished in the mic's delayed time.
    for (let ms = 0; ms <= 4000; ms += 100) {
      sing(live.timeline, Math.max(0, ms - 100), ms);
      session.tick({ perfMs: ms, songMs: ms });
    }
    expect(session.player(0)?.scoredBeat()).toBe(2);
    expect(published.phrases).toEqual([]);

    let result: Awaited<ReturnType<RoundSession["finish"]>> | "pending" = "pending";
    void session.finish().then((value) => {
      result = value;
    });
    expect(session.state).toBe("finishing");
    // The late frames arrive during the tail while the song's clock stands at the end.
    sing(live.timeline, 4000, 4000 + delay);
    session.tick({ perfMs: 4100, songMs: 4000 });

    // Tail: the mic's delay, a beat and the stream's lateness.
    await vi.advanceTimersByTimeAsync(delay + 1000 + STREAM_TIMEOUT_MS - 10);
    expect(result).toBe("pending");
    await vi.advanceTimersByTimeAsync(10);
    expect(result).not.toBe("pending");

    const final = result as unknown as Awaited<ReturnType<RoundSession["finish"]>>;
    expect(session.state).toBe("finished");
    expect(session.player(0)?.scoredBeat()).toBe(4);
    expect(final?.stats[0]?.notesHit).toBe(1);
    expect(final?.stats[0]?.perfectPhrases).toBe(1);
    expect(final?.scores[0]?.bonus).toBeGreaterThan(0);
    expect(published.phrases).toHaveLength(1);
    expect(published.phrases[0]?.bonus).toBe(true);
    // What the UI was told last is the final score.
    expect(published.scores.at(-1)).toEqual(final?.scores[0]);
  });

  it("finishing twice is safe and scores nothing more", async () => {
    const { session, live } = setup();
    await session.start();
    play(session, live, 0, 4000);
    const first = session.finish();
    expect(session.finish()).toBe(first);
    await vi.runAllTimersAsync();
    const result = await first;
    expect(await session.finish()).toEqual(result);
    // Frames after the end move nothing.
    play(session, live, 4100, 6000);
    expect(session.result()).toEqual(result);
  });

  it("settles a pending finish on dispose and never scores afterwards", async () => {
    const lease: RecordingLease = { ready: Promise.resolve(true), release: vi.fn(async () => {}) };
    const stopSinging = vi.fn();
    const { session, live, published } = setup({ record: () => lease, singOnPhones: () => stopSinging });
    session.prepare();
    await session.start();
    play(session, live, 0, 3000);
    const count = published.scores.length;
    const score = session.result().scores[0];

    const finishing = session.finish();
    await session.dispose();
    expect(await finishing).toBeUndefined();
    expect(live.disposed).toBe(true);
    expect(lease.release).toHaveBeenCalledOnce();
    expect(stopSinging).toHaveBeenCalledOnce();

    sing(live.timeline, 3000, 5000);
    await vi.runAllTimersAsync();
    play(session, live, 3100, 5000);
    expect(published.scores.length).toBe(count);
    expect(session.result().scores[0]).toEqual(score);
    // Disposing again does nothing.
    await session.dispose();
    expect(lease.release).toHaveBeenCalledOnce();
  });

  it("doesn't start once disposed while the mics were starting", async () => {
    let ready!: (value: boolean) => void;
    const lease: RecordingLease = {
      ready: new Promise((resolve) => (ready = resolve)),
      release: vi.fn(async () => {}),
    };
    const { session } = setup({ record: () => lease });
    const starting = session.start();
    await session.dispose();
    ready(true);
    expect(await starting).toBe(false);
    expect(lease.release).toHaveBeenCalledOnce();
    expect(await session.finish()).toBeUndefined();
  });

  it("does not report a microphone error to a screen that already left", async () => {
    const ready = Promise.withResolvers<boolean>();
    const { session } = setup({ record: () => ({ ready: ready.promise, release: async () => {} }) });
    const starting = session.start();
    await session.dispose();
    ready.reject(new Error("no device"));
    await expect(starting).resolves.toBe(false);
  });

  it("cannot start a live round on another owner's recording", async () => {
    const { session } = setup({ record: () => ({ ready: Promise.resolve(false), release: async () => {} }) });
    await expect(session.start()).rejects.toThrow("Another recording took over");
    expect(session.state).not.toBe("running");
    await session.dispose();
  });

  it("restarting the round starts a new session from zero", async () => {
    const first = setup();
    await first.session.start();
    play(first.session, first.live, 0, 4000);
    expect(total(first.session.result().scores[0])).toBeGreaterThan(0);
    await first.session.dispose();

    const second = setup();
    await second.session.start();
    expect(second.session.ms).toBe(0);
    expect(second.session.result().scores[0]).toEqual({ normal: 0, golden: 0, bonus: 0 });
    // Joining mid-song starts at the current beat instead of back-filling.
    second.session.tick({ perfMs: 0, songMs: 2500 });
    expect(second.session.player(0)?.scoredBeat()).toBe(1);
    expect(second.session.result().scores[0]).toEqual({ normal: 0, golden: 0, bonus: 0 });
  });

  it("skips to 5 seconds before the next note only when nobody sings for longer", () => {
    const late: Voice = { phrases: [{ disappearBeat: 30, notes: [note(20, 4)] }] };
    const { session } = setup({ song: { ...song, voices: [late] } as Song });
    expect(session.skipTarget(0)).toBe(15);
    expect(session.skipTarget(16_000)).toBeUndefined();
    expect(session.skipTarget(21_000)).toBeUndefined();
  });
});
