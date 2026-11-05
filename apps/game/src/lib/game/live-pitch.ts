import { DeliveryClock } from "~/lib/audio/delivery-clock";
import { subscribePitchStream } from "~/lib/audio/pitch-stream";
import { PitchTimeline } from "~/lib/audio/pitch-timeline";
import { phoneMics } from "~/lib/phone-mic";

import { RoomGate } from "./room-gate";
import { PHONE_STREAM_TIMEOUT_MS, STREAM_TIMEOUT_MS } from "./score-loop";
import { SongClock } from "./scrolling/song-clock";
import type { SimulatedSinger } from "./simulated-singer";

export interface LivePitch {
  /** The pitch history of a mic (by player slot), in song time. */
  timeline: (mic: number) => PitchTimeline | undefined;
  /** How long past a beat's end scoring waits for a player's frames (see `isBeatCovered`). */
  timeout: (mic: number) => number;
  /** The game loop's frame: song time `songMs` at `perfMs`. */
  frame: (perfMs: number, songMs: number, playing: boolean) => void;
  dispose: () => void;
}

/** One simulated frame every 10 ms, like the native analysis. */
const SIMULATED_FRAME_MS = 10;

/**
 * Live pitch from a simulated singer instead of microphones (development): frames are made on
 * the song's own clock, every 10 ms, delayed by each mic's `delays` like a real voice would be.
 */
export function createSimulatedLivePitch(singer: SimulatedSinger, delays: number[]): LivePitch {
  const timelines = delays.map(() => new PitchTimeline());
  let last: number | undefined;

  return {
    timeline: (mic) => timelines[mic],
    timeout: () => STREAM_TIMEOUT_MS,
    frame: (_perfMs, songMs, playing) => {
      if (!playing) return;
      if (last === undefined || songMs < last || songMs - last > 1000) {
        for (const timeline of timelines) timeline.clear();
        last = songMs;
        return;
      }
      for (let time = last + SIMULATED_FRAME_MS; time <= songMs; time += SIMULATED_FRAME_MS) {
        for (const [mic, timeline] of timelines.entries()) {
          timeline.push(time, singer.hzAt(mic, time - (delays[mic] ?? 0)), 0.5);
        }
        last = time;
      }
    },
    dispose: () => {},
  };
}

export interface LivePitchSources {
  /** The player of each native microphone, by its position in the recording. */
  native: readonly number[];
  /**
   * Players singing with their phone. `quietUntilMs`: song time of their voice's first note (less a
   * margin), until which the phone measures how loud the room is (see `RoomGate`).
   */
  phones: readonly { player: number; userId: string; quietUntilMs: number }[];
}

/**
 * The live pitch, placed in song time: each frame lands where it was sung. Native frames come
 * on the audio clock (mapped through the delivery clock), phones' already on `performance.now()`
 * time. A seek starts the timelines over, since frames from before it would land in the wrong place.
 */
export function createLivePitch(sources: LivePitchSources): LivePitch {
  const songClock = new SongClock();
  const delivery = new DeliveryClock();
  const timelines = new Map<number, PitchTimeline>();
  const phonePlayers = new Set(sources.phones.map((phone) => phone.player));
  let epoch = songClock.epoch;

  const push = (player: number, perfMs: number, hz: number, level: number, gate?: RoomGate) => {
    if (songClock.epoch !== epoch) {
      epoch = songClock.epoch;
      for (const timeline of timelines.values()) timeline.clear();
    }
    const song = songClock.songAt(perfMs);
    if (song === undefined) return;

    let timeline = timelines.get(player);
    if (!timeline) {
      timeline = new PitchTimeline();
      timelines.set(player, timeline);
    }
    timeline.push(song, gate ? gate.filter(song, hz, level) : hz, level);
  };

  const unsubscribers = [
    subscribePitchStream((batch, receivedAt) => {
      delivery.observe(batch.sentAt, receivedAt);
      for (const frame of batch.frames) {
        const player = sources.native[frame.mic];
        const local = delivery.toLocal(frame.time);
        if (player !== undefined && local !== undefined) push(player, local, frame.hz, frame.level);
      }
    }),
    ...sources.phones.map(({ player, userId, quietUntilMs }) => {
      const gate = new RoomGate(quietUntilMs);
      return phoneMics.subscribe(userId, (time, hz, level) => push(player, time, hz, level, gate));
    }),
  ];

  return {
    timeline: (mic) => timelines.get(mic),
    timeout: (mic) => (phonePlayers.has(mic) ? PHONE_STREAM_TIMEOUT_MS : STREAM_TIMEOUT_MS),
    frame: (perfMs, songMs, playing) => songClock.frame(perfMs, songMs, playing),
    dispose: () => {
      for (const unsubscribe of unsubscribers) unsubscribe();
    },
  };
}
