import { isRap, type Note } from "../ultrastar/note";
import { frequencyToMidi } from "../utils/midi";

export type Difficulty = "easy" | "medium" | "hard";

export function getGapTolerance(difficulty: Difficulty): number {
  switch (difficulty) {
    case "easy":
      return 2;
    case "medium":
      return 1;
    case "hard":
      return 0.5;
    default:
      return 2;
  }
}

const NO_PITCH = -1;

export class PitchProcessor {
  private hasJoker = false;
  private gapTolerance: number;

  constructor(difficulty: Difficulty = "easy") {
    this.gapTolerance = getGapTolerance(difficulty);
  }

  public process(frequency: number, note: Note) {
    const rawMidiNote = frequency > 0 ? frequencyToMidi(frequency) : NO_PITCH;
    const correctedMidiNote = this.applyCorrection(rawMidiNote, note);
    const midiNote = this.applyJoker(correctedMidiNote, note);

    return { midiNote, rawMidiNote };
  }

  private applyCorrection(detectedMidiNote: number, targetNote: Note) {
    if (detectedMidiNote <= 0) {
      return NO_PITCH;
    }

    // Skip pitch correction for rap notes since exact pitch doesn't matter
    if (isRap(targetNote)) {
      return Math.round(detectedMidiNote);
    }

    // How far off the nearest octave of the note, signed: -6 (below) to 6 (above).
    const offset = ((((detectedMidiNote - targetNote.midiNote) % 12) + 18) % 12) - 6;
    if (Math.abs(offset) <= this.gapTolerance) return targetNote.midiNote;

    // A wrong pitch is drawn where it rounds to, so it must round to something outside the tolerance too: 2.3
    // semitones off on easy (tolerance 2) would round to 2 and be drawn touching the note, as if nearly right.
    const rounded = Math.round(detectedMidiNote);
    return Math.abs(Math.round(offset)) <= this.gapTolerance ? rounded + Math.sign(offset) : rounded;
  }

  private applyJoker(detectedMidiNote: number, targetNote: Note) {
    const isCorrect = isRap(targetNote) ? detectedMidiNote > 0 : detectedMidiNote === targetNote.midiNote;
    const isDropout = detectedMidiNote <= 0;

    if (isCorrect) {
      this.hasJoker = true;
      return detectedMidiNote;
    }

    if (isDropout) {
      this.hasJoker = false;
      return detectedMidiNote;
    }

    if (this.hasJoker) {
      this.hasJoker = false;
      return targetNote.midiNote;
    }

    return detectedMidiNote;
  }
}
