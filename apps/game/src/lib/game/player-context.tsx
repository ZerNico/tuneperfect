import { type Accessor, createContext, useContext } from "solid-js";

import type { Phrase } from "~/lib/ultrastar/phrase";
import type { Voice } from "~/lib/ultrastar/voice";
import type { Score } from "~/stores/round";
import type { Microphone } from "~/stores/settings";

import type { User } from "../types";
import type { Note } from "../ultrastar/note";
import type { ColorShade } from "../utils/color";
import type { PhraseRating } from "../utils/score";

export interface NoteEvent {
  id: number;
  hit: boolean;
  combo: number;
  milestone: boolean;
  brokenCombo: number;
}

/** A scored beat the player sang with some pitch. */
export interface ProcessedBeat {
  note: Note;
  midiNote: number;
  rawMidiNote: number;
  isFirstInNote: boolean;
}

export interface PlayerContextValue {
  /** The player's slot in the round, which is also their mic's index. */
  index: Accessor<number>;
  voice: Accessor<Voice | undefined>;
  phrase: Accessor<Phrase | undefined>;
  microphone: Accessor<Microphone>;
  /** The mic's colour as a CSS variable. */
  micColor: (shade: ColorShade) => string;
  delayedBeat: Accessor<number>;
  /**
   * A scored beat the player sang with some pitch. Not reactive: beats are scored in order, so
   * read the ones up to `scoredBeat()` after subscribing to it.
   */
  processedBeat: (beat: number) => ProcessedBeat | undefined;
  /** The last beat scored, `null` before the first. Scoring waits for the voice, so it trails `delayedBeat`. */
  scoredBeat: Accessor<number | null>;
  score: Accessor<Score>;
  maxScore: Accessor<{ normal: number; golden: number; bonus: number }>;
  player: Accessor<User | null>;
  phraseRating: Accessor<{ id: number; rating: PhraseRating; bonus: boolean } | null>;
  combo: Accessor<number>;
  /** Fires once per finished (non-freestyle) note. */
  noteEvent: Accessor<NoteEvent | null>;
}

export const PlayerContext = createContext<PlayerContextValue>();

export function usePlayer() {
  return useContext(PlayerContext);
}
