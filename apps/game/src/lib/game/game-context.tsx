import { type Accessor, createContext, type Setter, type Store, useContext } from "solid-js";

import type { PitchTimeline } from "~/lib/audio/pitch-timeline";
import type { Song } from "~/lib/ultrastar/song";
import type { Score } from "~/stores/round";

import type { PlayerSession } from "./player-session";

export interface GameContextValue {
  start: () => Promise<boolean>;
  stop: () => void;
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
  /** The scoring of a player slot (none for an empty slot). */
  session: (index: number) => PlayerSession | undefined;
  preferInstrumental: Accessor<boolean>;
  setPreferInstrumental: Setter<boolean>;
  playerCount: Accessor<number>;
  /** Current scoring offset in milliseconds for this player. */
  micDelay?: (index: number) => number;
  /** The live pitch of a mic (by player slot) in song time, in the scrolling view. */
  pitchTimeline?: (mic: number) => PitchTimeline | undefined;
  /** How long past a beat's end scoring waits for a player's frames; longer for phones. */
  streamTimeout?: (mic: number) => number;
}

export const GameContext = createContext<GameContextValue>();

export function useGame() {
  return useContext(GameContext);
}
