/**
 * Plays a whole round through the real scoring (RoundSession, player sessions, the pitch timeline, beat pitch,
 * combo and phrase rules) with scripted singers instead of microphones. Only the mic input and the clock are
 * stand-ins. Tests using `finish` need fake timers (`vi.useFakeTimers()`): the round waits out the mics' delay.
 */
import { vi } from "vitest";

import { PitchTimeline } from "~/lib/audio/pitch-timeline";
import type { Difficulty } from "~/lib/game/pitch";
import { RoundSession, type RoundResult } from "~/lib/game/round-session";
import { PHONE_STREAM_TIMEOUT_MS, STREAM_TIMEOUT_MS } from "~/lib/game/score-loop";
import type { User } from "~/lib/types";
import { beatToMs } from "~/lib/ultrastar/bpm";
import type { Song } from "~/lib/ultrastar/song";
import type { PlayerSelection, Score } from "~/stores/round";

/** What a singer sings at a moment of the song (ms, as they hear it): a MIDI note, or `null` for silence. */
export type Singing = (songMs: number) => number | null;

export interface TestSinger {
  sings: Singing;
  voice?: number;
  /** "phone": sings into a phone (the phone's delay and stream timeout apply). Default "wired". */
  mic?: "wired" | "phone";
  /** A wired mic's delay in ms (its frames are that much later in song time). */
  delay?: number;
  /** How late the stream delivers frames, in ms (WiFi, a busy machine). */
  lateMs?: number;
}

/** One analysis frame every 10 ms, like the native pitch stream. */
const FRAME_MS = 10;

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** The notes of a voice as [start, end, midi] spans in song time (freestyle notes aren't sung). */
function noteSpans(song: Song, voiceIndex: number) {
  return (song.voices[voiceIndex]?.phrases ?? []).flatMap((phrase) =>
    phrase.notes
      .filter((n) => n.type !== "Freestyle")
      .map((n) => ({
        start: beatToMs(song, n.startBeat),
        end: beatToMs(song, n.startBeat + n.length),
        midi: n.midiNote,
        beat: n.startBeat,
      })),
  );
}

/**
 * Sings every note of a voice in tune for its whole length. `shift` moves it by semitones (12: an octave up),
 * `wrong` picks beats (of the song) sung a fifth off instead.
 */
export function singsVoice(
  song: Song,
  voiceIndex = 0,
  options: { shift?: number; wrong?: (beat: number) => boolean } = {},
): Singing {
  const spans = noteSpans(song, voiceIndex);
  const beatMs = beatToMs(song, 1) - beatToMs(song, 0);
  return (ms) => {
    const span = spans.find((s) => ms >= s.start && ms < s.end);
    if (!span) return null;
    const beat = span.beat + Math.floor((ms - span.start) / beatMs);
    return span.midi + (options.shift ?? 0) + (options.wrong?.(beat) ? 7 : 0);
  };
}

export const silent: Singing = () => null;

export interface TestRoundOptions {
  song: Song;
  /** One per player slot; `undefined` leaves the slot empty. */
  singers: readonly (TestSinger | undefined)[];
  difficulty?: Difficulty;
  /**
   * The game's output latency: the round's clock (what singers hear) is this far behind the media's. `clock`,
   * `play`, `seek` and `finish` all go by the media's time, like the song player's.
   */
  outputLatencyMs?: number;
}

export function createTestRound(options: TestRoundOptions) {
  const { song, singers } = options;
  const timelines = singers.map(() => new PitchTimeline());

  const players = singers.map((singer, index): PlayerSelection | undefined => {
    if (!singer) return undefined;
    const player = { id: `user-${index}`, username: `Singer ${index + 1}`, image: null } as User;
    if (singer.mic === "phone") {
      return {
        player,
        voice: singer.voice ?? 0,
        microphone: { kind: "phone", color: "sky" },
        phone: { userId: player.id },
      };
    }
    return {
      player,
      voice: singer.voice ?? 0,
      microphone: {
        kind: "wired",
        name: `Mic ${index + 1}`,
        channel: 0,
        color: "sky",
        delay: singer.delay ?? 0,
        gain: 1,
        threshold: 1,
      },
    };
  });

  const session = new RoundSession({
    song,
    players,
    difficulty: options.difficulty ?? "hard",
    livePitch: () => ({
      timeline: (index) => timelines[index],
      timeout: (index) => (singers[index]?.mic === "phone" ? PHONE_STREAM_TIMEOUT_MS : STREAM_TIMEOUT_MS),
      frame: () => {},
      dispose: () => {},
    }),
  });

  let clock = 0;
  /** Per player: the song time of the next frame the stream hasn't delivered yet. */
  const nextFrame = singers.map(() => 0);

  /** Delivers every frame that has arrived by song time `arrivedMs`. */
  const deliver = (arrivedMs: number) => {
    singers.forEach((singer, index) => {
      if (!singer) return;
      // A frame at song time T carries what was sung at T minus the mic's delay.
      const delay = session.micDelay(index);
      const upTo = arrivedMs - (singer.lateMs ?? 0);
      for (; nextFrame[index]! <= upTo; nextFrame[index]! += FRAME_MS) {
        const at = nextFrame[index]!;
        const midi = singer.sings(at - delay);
        timelines[index]!.push(at, midi === null ? 0 : hz(midi), midi === null ? 0 : 0.5);
      }
    });
  };

  const latency = options.outputLatencyMs ?? 0;
  const tick = (mediaMs: number) => {
    clock = mediaMs;
    deliver(mediaMs - latency);
    session.tick({ perfMs: mediaMs, songMs: mediaMs - latency });
  };

  return {
    session,
    get clock() {
      return clock;
    },
    async start(atMs = 0) {
      clock = atMs;
      nextFrame.fill(atMs);
      return session.start();
    },
    /**
     * Plays on to `toMs` in frames of `steps` ms (one size, or a pattern repeated: irregular frame times).
     * The default is 60 frames a second.
     */
    play(toMs: number, steps: number | readonly number[] = 1000 / 60) {
      const pattern = typeof steps === "number" ? [steps] : steps;
      for (let i = 0, at = clock; at < toMs; i++) {
        at = Math.min(toMs, at + pattern[i % pattern.length]!);
        tick(at);
      }
    },
    /** Jumps to `toMs` (a skip): nothing is sung or delivered for the time in between. */
    seek(toMs: number) {
      nextFrame.fill(toMs - latency);
      tick(toMs);
    },
    pause: () => session.pause(clock),
    resume: () => session.resume(),
    /**
     * Ends the round at the current clock: the song has stopped, but the mics' late frames keep arriving while the
     * round waits for them. Resolves with the final result.
     */
    async finish(): Promise<RoundResult | undefined> {
      const state = { settled: false };
      // The media stopped at `clock`; the game keeps reporting that (minus the latency) while the round finishes.
      const finishing = session.finish({ endMs: clock }).finally(() => {
        state.settled = true;
      });
      for (let waited = 0; waited < 10_000; waited += FRAME_MS) {
        if (state.settled) break;
        deliver(clock - latency + waited);
        session.tick({ perfMs: clock + waited, songMs: clock - latency });
        await vi.advanceTimersByTimeAsync(FRAME_MS);
      }
      return finishing;
    },
  };
}

export const totalOf = (score: Score | undefined) => (score ? score.normal + score.golden + score.bonus : 0);
