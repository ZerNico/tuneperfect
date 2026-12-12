import { type Accessor, createMemo } from "solid-js";

import type { Phrase } from "~/lib/ultrastar/phrase";
import { roundStore } from "~/stores/round";

import { useGame } from "./game-context";

interface CreateVoiceTrackerOptions {
  voiceIndex: number | undefined;
}

/**
 * The phrase being sung at `beat`: the first one that hasn't disappeared yet (`phrases.length`
 * once all have). Phrases disappear in order, so this is a binary search, and a seek either way
 * lands on the right phrase.
 */
export function phraseIndexAt(phrases: readonly Pick<Phrase, "disappearBeat">[], beat: number): number {
  let low = 0;
  let high = phrases.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (phrases[mid]!.disappearBeat <= beat) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** Follows one voice of the current song: the phrase being sung and the one after it. */
export function createVoiceTracker(options: Accessor<CreateVoiceTrackerOptions>) {
  const game = useGame();
  const roundSong = () => roundStore.settings()?.songs[0];

  const voice = createMemo(() => {
    const voiceIndex = options().voiceIndex;
    if (voiceIndex === undefined) {
      return undefined;
    }

    return roundSong()?.song.voices[voiceIndex];
  });

  // Recomputed every frame, but only notifies when the phrase changes (or the voice does).
  const phraseIndex = createMemo(() => phraseIndexAt(voice()?.phrases ?? [], game.beat()));

  const phrase = createMemo(() => voice()?.phrases[phraseIndex()]);
  const nextPhrase = createMemo(() => voice()?.phrases[phraseIndex() + 1]);

  return {
    voice,
    phrase,
    nextPhrase,
  };
}
