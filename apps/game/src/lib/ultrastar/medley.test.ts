import { describe, expect, it } from "vitest";

import type { Note, Phrase, Voice } from "~/lib/native/types.gen";

import { getMedleySong } from "./medley";
import type { LocalSong } from "./song";

function makeNote(startBeat: number, length: number, text = "la"): Note {
  return { type: "Normal", startBeat, length, text, txtPitch: 0, midiNote: 0 };
}

function makePhrase(notes: Note[]): Phrase {
  return { disappearBeat: 0, notes };
}

function makeSong(partial: Partial<LocalSong> & { voices: Voice[] }): LocalSong {
  return {
    bpm: 120,
    gap: 0,
    medleyStartBeat: null,
    medleyEndBeat: null,
    medleyStart: null,
    medleyEnd: null,
    ...partial,
  } as unknown as LocalSong;
}

describe("getMedleySong", () => {
  it("returns the original song unchanged when there are no notes", () => {
    const song = makeSong({ voices: [{ phrases: [] }] });
    expect(getMedleySong(song)).toBe(song);
  });

  it("returns the original song unchanged when there are no voices", () => {
    const song = makeSong({ voices: [] });
    expect(getMedleySong(song)).toBe(song);
  });

  it("uses an explicit medley window when it already exceeds the target duration", () => {
    // Window [8, 808] -> duration = 800 * 125 = 100000ms >= 30000ms target.
    const inRange = makePhrase([makeNote(100, 4)]);
    const outOfRange = makePhrase([makeNote(900, 4)]);
    const song = makeSong({
      medleyStartBeat: 8,
      medleyEndBeat: 808,
      voices: [{ phrases: [inRange, outOfRange] }],
    });

    const result = getMedleySong(song);

    // start = beatToMs(8) - 3000 = 1000 - 3000 = -2000
    // end   = beatToMs(808) + 3000 = 101000 + 3000 = 104000
    expect(result.start).toBe(-2000);
    expect(result.end).toBe(104000);

    // The out-of-range phrase is filtered out; only the in-range phrase remains.
    expect(result.voices[0]?.phrases).toEqual([inRange]);
    // Returns a new song object, not the original.
    expect(result).not.toBe(song);
  });

  it("falls back to a window from the phrase nearest the middle when nothing repeats", () => {
    // Distinct phrase texts -> findRepeatedSections finds nothing -> fallback.
    const phrases = [
      makePhrase([makeNote(0, 4, "alpha")]),
      makePhrase([makeNote(20, 4, "beta")]),
      makePhrase([makeNote(40, 4, "gamma")]),
      makePhrase([makeNote(100, 4, "delta")]),
    ];
    const song = makeSong({ voices: [{ phrases }] });

    const result = getMedleySong(song);

    // Song ends at beat 104, middle 52: "gamma" (40) starts nearest. 30 s at 480 beats a minute is 240 beats.
    // start = beatToMs(40) - 3000 = 5000 - 3000 = 2000, end = beatToMs(280) + 3000 = 35000 + 3000 = 38000
    expect(result.start).toBe(2000);
    expect(result.end).toBe(38000);
    expect(result.voices[0]?.phrases.map((p) => p.notes[0]?.text)).toEqual(["gamma", "delta"]);
  });

  it("never falls back to a window without anything to sing", () => {
    // 60 bars a minute (240 beats, 250 ms each): the plain middle of the song (beat 202) is an instrumental.
    const phrases = [
      makePhrase([makeNote(0, 12, "one")]),
      makePhrase([makeNote(160, 8, "two")]),
      makePhrase([makeNote(400, 4, "three")]),
    ];
    const result = getMedleySong(makeSong({ bpm: 60, voices: [{ phrases }] }));
    expect(result.voices[0]?.phrases.length).toBeGreaterThan(0);
  });

  it("plays every note of the phrases it keeps", () => {
    // 60 bars a minute: a phrase overlapping the window's edge is kept whole, so playback must reach its end.
    const phrases = [
      makePhrase([makeNote(0, 12, "a")]),
      makePhrase([makeNote(180, 24, "b")]),
      makePhrase([makeNote(232, 12, "c")]),
      makePhrase([makeNote(316, 24, "d")]),
      makePhrase([makeNote(396, 4, "e")]),
    ];
    const song = makeSong({ bpm: 60, voices: [{ phrases }] });
    const result = getMedleySong(song);

    const kept = result.voices[0]!.phrases.flatMap((p) => p.notes);
    expect(kept.length).toBeGreaterThan(0);
    for (const note of kept) {
      expect(note.startBeat * 250).toBeGreaterThanOrEqual(result.start!);
      expect((note.startBeat + note.length) * 250).toBeLessThanOrEqual(result.end!);
    }
  });

  it("uses medley markers given in ms when there are none in beats", () => {
    // 60 bars a minute: beat = 250 ms. Marked 10 to 40 s, long enough on its own.
    const phrases = [makePhrase([makeNote(40, 4)]), makePhrase([makeNote(140, 4)]), makePhrase([makeNote(400, 4)])];
    const song = makeSong({ bpm: 60, medleyStart: 10_000, medleyEnd: 40_000, voices: [{ phrases }] } as never);
    const result = getMedleySong(song);
    expect(result.start).toBe(7000);
    expect(result.end).toBe(43_000);
    expect(result.voices[0]?.phrases.map((p) => p.notes[0]?.startBeat)).toEqual([40, 140]);
  });

  it("ends a repeated chorus where its last line ends", () => {
    // Six distinct lines, sung twice, each 28 beats long and 32 apart, from beat 40. 60 bars a minute.
    const lines = ["one", "two", "three", "four", "five", "six"];
    const phrases = [...lines, ...lines].map((text, i) => makePhrase([makeNote(40 + i * 32, 28, text)]));
    const result = getMedleySong(makeSong({ bpm: 60, voices: [{ phrases }] }));
    // From beat 40 (10 s) to the end of the sixth line, beat 40 + 5 * 32 + 28 = 228 (57 s).
    expect(result.start).toBe(10_000 - 3000);
    expect(result.end).toBe(57_000 + 3000);
    expect(result.voices[0]?.phrases.map((p) => p.notes[0]?.text)).toEqual(lines);
  });
});
