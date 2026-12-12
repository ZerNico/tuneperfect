import { createRoot, flush } from "solid-js";
import { describe, expect, it } from "vitest";

import { PitchTimeline } from "~/lib/audio/pitch-timeline";
import type { Note, NoteType } from "~/lib/native/types.gen";
import type { Song } from "~/lib/ultrastar/song";
import type { Voice } from "~/lib/ultrastar/voice";

import { createPlayerSession } from "./player-session";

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
const song = { bpm: 15, gap: 0 } as Song;
const voice: Voice = { phrases: [{ disappearBeat: 6, notes: [note(0, 4)] }] };

function setup(delay = 0) {
  const timeline = new PitchTimeline();
  const scores: number[] = [];
  return createRoot((dispose) => {
    const session = createPlayerSession({
      index: 0,
      song,
      voice,
      difficulty: "hard",
      timeline: () => timeline,
      streamTimeout: () => 200,
      micDelay: () => delay,
      onScore: (_type, value) => scores.push(value),
    });
    return { session, timeline, scores, dispose };
  });
}

/** Sings `midi` on the timeline from `fromMs` to `toMs`, a frame every 10 ms. */
function sing(timeline: PitchTimeline, fromMs: number, toMs: number, midi: number) {
  for (let time = fromMs; time <= toMs; time += 10) timeline.push(time, hz(midi), 0.5);
}

describe("createPlayerSession", () => {
  it("scores a beat once its frames have arrived, and publishes the watermark", () => {
    const { session, timeline, dispose } = setup();
    // Starts at the current beat: the first call only sets the start.
    session.advance(0, 0);
    sing(timeline, 0, 2000, 60);
    session.advance(2000, 2);
    flush();
    expect(session.scoredBeat()).toBe(1);
    expect(session.processedBeat(0)?.midiNote).toBe(60);
    expect(session.processedBeat(1)?.midiNote).toBe(60);
    expect(session.processedBeat(2)).toBeUndefined();
    expect(session.score().normal).toBeGreaterThan(0);
    dispose();
  });

  it("waits for late frames before scoring a beat silent", () => {
    const { session, timeline, dispose } = setup();
    session.advance(0, 0);
    sing(timeline, 0, 900, 60);
    // Beat 0 ends at 1000 but frames only go up to 900: not covered yet, and not overdue.
    session.advance(1100, 1.1 + 1);
    flush();
    expect(session.scoredBeat()).toBe(-1);
    sing(timeline, 910, 1000, 60);
    session.advance(1150, 1.15 + 1);
    flush();
    expect(session.scoredBeat()).toBe(0);
    dispose();
  });

  it("finishing scores everything up to the last beat at once and its result is final right away", () => {
    const { session, timeline, scores, dispose } = setup(300);
    session.advance(0, 0);
    sing(timeline, 0, 4000, 60);
    // In the mic's delayed time only beat 0 has finished so far.
    session.advance(1500, 1.5);
    const before = session.score().normal;
    // The song is over: the rest of the note counts, frames arrived or not, without a flush.
    session.advance(1500, 4, true);
    const after = session.score();
    expect(after.normal).toBeGreaterThan(before);
    expect(after.normal + after.golden + after.bonus).toBe(scores.reduce((sum, value) => sum + value, 0));
    expect(session.stats().notesTotal).toBe(1);
    expect(session.stats().notesHit).toBe(1);
    // Finishing twice adds nothing.
    session.advance(1500, 4, true);
    expect(session.score()).toEqual(after);
    dispose();
  });

  it("never scores a beat twice after a seek back", () => {
    const { session, timeline, dispose } = setup();
    session.advance(0, 0);
    sing(timeline, 0, 3000, 60);
    session.advance(3000, 3);
    const score = session.score();
    session.advance(1000, 1);
    session.advance(3000, 3);
    expect(session.score()).toEqual(score);
    dispose();
  });
});
