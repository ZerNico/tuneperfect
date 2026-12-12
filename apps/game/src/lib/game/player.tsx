import type { JSX } from "@solidjs/web";
import { type Accessor, createMemo } from "solid-js";

import { roundStore } from "~/stores/round";
import { type Microphone } from "~/stores/settings";

import { msToBeatWithoutGap } from "../ultrastar/bpm";
import { type ColorShade, getColorVar } from "../utils/color";
import { getMaxScore } from "../utils/score";
import { useGame } from "./game";
import { PlayerContext, type PlayerContextValue } from "./player-context";
import { createVoiceTracker } from "./voice-tracker";

interface CreatePlayerOptions {
  index: number;
}

export { usePlayer } from "./player-context";

const FALLBACK_MICROPHONE: Microphone = {
  kind: "wired",
  name: "",
  channel: 0,
  color: "sky",
  delay: 0,
  gain: 1,
  threshold: 1,
};

const ZERO_SCORE = { normal: 0, golden: 0, bonus: 0 };

/**
 * One player's lane state: the phrase they're on and what their scoring (owned by the round, see
 * `createPlayerSession`) publishes for drawing.
 */
export function createPlayer(options: Accessor<CreatePlayerOptions>) {
  const game = useGame();
  const roundSong = () => roundStore.settings()?.songs[0];
  const index = createMemo(() => options().index);
  const session = createMemo(() => game.session(index()));

  const { voice, phrase } = createVoiceTracker(() => ({
    voiceIndex: roundSong()?.players[index()]?.voice,
  }));

  const maxScore = createMemo(() => {
    const v = voice();
    return v ? getMaxScore(v) : ZERO_SCORE;
  });

  // The round can be reset while the lanes are still mounted; fall back instead of throwing inside the memo.
  const microphone = createMemo(() => roundSong()?.players[index()]?.microphone ?? FALLBACK_MICROPHONE);
  const micColor = (shade: ColorShade) => getColorVar(microphone().color, shade);

  const delayedBeat = createMemo(() => {
    const song = game.song();
    if (!song) {
      return 0;
    }
    return game.beat() - msToBeatWithoutGap(song, game.micDelay?.(index()) ?? 0);
  });

  const player = () => roundSong()?.players[index()]?.player ?? null;

  const values: PlayerContextValue = {
    index,
    voice,
    phrase,
    microphone,
    micColor,
    delayedBeat,
    processedBeat: (beat) => session()?.processedBeat(beat),
    scoredBeat: () => session()?.scoredBeat() ?? null,
    maxScore,
    player,
    score: () => game.scores[index()] ?? ZERO_SCORE,
    phraseRating: () => session()?.phraseRating() ?? null,
    combo: () => session()?.combo() ?? 0,
    noteEvent: () => session()?.noteEvent() ?? null,
  };

  const Provider = (props: { children: JSX.Element }) => <PlayerContext value={values}>{props.children}</PlayerContext>;

  return {
    ...values,
    PlayerProvider: Provider,
  };
}
