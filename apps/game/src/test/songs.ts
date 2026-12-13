/**
 * Songs for tests, built from notes instead of files. Only what scoring and timing read is filled in.
 */
import type { Note, NoteType } from "~/lib/native/types.gen";
import { beatToMs } from "~/lib/ultrastar/bpm";
import type { Song } from "~/lib/ultrastar/song";
import type { Voice } from "~/lib/ultrastar/voice";

export const note = (startBeat: number, length: number, midiNote = 60, type: NoteType = "Normal"): Note => ({
  type,
  startBeat,
  length,
  text: "",
  txtPitch: 0,
  midiNote,
});
export const golden = (startBeat: number, length: number, midiNote = 60) => note(startBeat, length, midiNote, "Golden");
export const rap = (startBeat: number, length: number) => note(startBeat, length, 60, "Rap");
export const freestyle = (startBeat: number, length: number) => note(startBeat, length, 60, "Freestyle");

/** A voice of phrases; each phrase disappears where its last note ends. */
export function voice(...phrases: Note[][]): Voice {
  return {
    phrases: phrases.map((notes) => ({
      notes,
      disappearBeat: Math.max(...notes.map((n) => n.startBeat + n.length)),
    })),
  };
}

export function song(options: { bpm?: number; gap?: number; voices: Voice[]; title?: string }): Song {
  return {
    title: options.title ?? "Test song",
    artist: "Test",
    bpm: options.bpm ?? 60,
    gap: options.gap ?? 0,
    voices: options.voices,
  } as unknown as Song;
}

/** Where the song's last note ends, in ms of song time. */
export function songEndMs(value: Song): number {
  const ends = value.voices.flatMap((v) => v.phrases.flatMap((p) => p.notes.map((n) => n.startBeat + n.length)));
  return beatToMs(value, Math.max(...ends));
}

/**
 * A song with every kind of note: normal ones at different pitches, a rap and a freestyle note, rests inside and
 * between phrases, and a golden note ending the song (its bonus must still count). 60 bars per minute: a beat is
 * 250 ms, after a one second gap.
 */
export const practiceSong = song({
  gap: 1000,
  voices: [
    voice(
      [note(0, 4, 60), note(4, 4, 62), note(10, 2, 64)],
      [rap(16, 4), freestyle(20, 2), note(22, 4, 57)],
      [note(30, 3, 59), golden(34, 6, 64)],
    ),
  ],
});

/** Two voices singing different notes at the same time. */
export const duetSong = song({
  gap: 500,
  voices: [
    voice([note(0, 4, 60), note(4, 4, 62)], [golden(10, 4, 64)]),
    voice([note(0, 4, 55), note(4, 4, 57)], [golden(10, 4, 59)]),
  ],
});
