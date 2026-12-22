import { type Accessor, createContext, type Setter, type Store, useContext } from "solid-js";

import type { PitchTimeline } from "~/lib/audio/pitch-timeline";
import type { Song } from "~/lib/ultrastar/song";
import type { Score } from "~/stores/round";

import type { NoteEvent, ProcessedBeat } from "./player-context";
import type { PhraseRatingEvent } from "./player-session";

/** What a player slot's scoring publishes for drawing (see `RoundSession`). */
export interface PlayerPresentation {
  /** Not reactive: read the beats up to `scoredBeat()` after subscribing to it. */
  processedBeat: (beat: number) => ProcessedBeat | undefined;
  scoredBeat: Accessor<number | null>;
  combo: Accessor<number>;
  noteEvent: Accessor<NoteEvent | null>;
  phraseRating: Accessor<PhraseRatingEvent | null>;
}

export interface GameContextValue {
  start: () => Promise<boolean>;
  pause: () => void;
  resume: () => void;
  skip: () => void;
  started: Accessor<boolean>;
  playing: Accessor<boolean>;
  ms: Accessor<number>;
  beat: Accessor<number>;
  song: Accessor<Song | undefined>;
  currentTime: Accessor<number>;
  duration: Accessor<number>;
  /** Each player slot's score, reactive per player. */
  scores: Store<readonly Score[]>;
  /** What a player slot's scoring publishes (none for an empty slot). */
  player: (index: number) => PlayerPresentation | undefined;
  preferInstrumental: Accessor<boolean>;
  setPreferInstrumental: Setter<boolean>;
  playerCount: Accessor<number>;
  /** Whether this player's wired microphone is disconnected right now, reactive. */
  micMissing: (index: number) => boolean;
  /** Current scoring offset in milliseconds for this player, reactive (a phone's moves). */
  micDelay: (index: number) => number;
  /** The live pitch of a mic (by player slot) in song time, in the scrolling view. */
  pitchTimeline: (mic: number) => PitchTimeline | undefined;
  /** How long past a beat's end scoring waits for a player's frames; longer for phones. */
  streamTimeout: (mic: number) => number;
}

export const GameContext = createContext<GameContextValue>();

export function useGame() {
  return useContext(GameContext);
}
