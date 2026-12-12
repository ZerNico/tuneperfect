import { type Accessor, createContext, type Setter, useContext } from "solid-js";

import type { PitchTimeline } from "~/lib/audio/pitch-timeline";
import type { Song } from "~/lib/ultrastar/song";
import type { PlayerStats, Score } from "~/stores/round";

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
  scores: Accessor<Score[]>;
  addScore: (index: number, type: "normal" | "golden" | "bonus", value: number) => void;
  stats: Accessor<PlayerStats[]>;
  setPlayerStats: (index: number, stats: PlayerStats) => void;
  preferInstrumental: Accessor<boolean>;
  setPreferInstrumental: Setter<boolean>;
  pitches: Accessor<(number | null)[]>;
  playerCount: Accessor<number>;
  /** True once the song ended and the last pitch sample is in: players score what's left of it. */
  finishing?: Accessor<boolean>;
  /** Current scoring offset in milliseconds for this player. */
  micDelay?: (index: number) => number;
  /** The live pitch of a mic (by player slot) in song time, in the scrolling view. */
  pitchTimeline?: (mic: number) => PitchTimeline | undefined;
  /** How long past a beat's end scoring waits for a player's frames; longer for phones. */
  streamTimeout?: (mic: number) => number;
}

export const GameContext = createContext<GameContextValue>();

export function useGame() {
  const context = useContext(GameContext);
  if (!context) {
    throw new Error("useGame must be used within a GameProvider");
  }

  return context;
}
