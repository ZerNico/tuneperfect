/**
 * Beats to score since the last update, inclusive: `(lastProcessedBeat, currentBeat]`.
 * Scoring every skipped beat keeps it frame-rate independent. A backward jump
 * returns `[]` so beats are never re-scored.
 */
export function beatsToProcess(lastProcessedBeat: number, currentBeat: number): number[] {
  if (currentBeat <= lastProcessedBeat) {
    return [];
  }

  const out: number[] = [];
  for (let beat = lastProcessedBeat + 1; beat <= currentBeat; beat++) {
    out.push(beat);
  }
  return out;
}

/**
 * The last beat that has finished at `delayedBeat` (the song beat shifted by the mic's delay). A
 * pitch sample covers the audio just before it was taken, so beat N is scored once the delayed
 * beat reaches N + 1, with the sample from the end of beat N.
 */
export function lastFinishedBeat(delayedBeat: number): number {
  return Math.floor(delayedBeat) - 1;
}

/**
 * How many of the most recent finished beats one pitch sample may stand in for. A frame drop can
 * finish two beats at once, and the sample still describes them; after a longer stall (a hidden
 * window keeps the audio running) the older beats were never measured.
 */
export const MAX_BEATS_PER_SAMPLE = 2;

/** Whether `beat` is close enough to `lastFinished` to be scored with the sample taken now. */
export function isMeasuredBeat(beat: number, lastFinished: number): boolean {
  return lastFinished - beat < MAX_BEATS_PER_SAMPLE;
}

/**
 * How long past a beat's end its frames may take to arrive. A mic without frames (no device, or
 * stuck) must not hold scoring up: its beats count as silent after this.
 */
export const STREAM_TIMEOUT_MS = 200;

/**
 * The same for a phone. Its frames cross WiFi, where a phone saving power holds packets back for
 * a few hundred ms now and then. Waiting costs nothing while frames keep coming (a beat is scored
 * as soon as they cover it), but scoring a beat silent too early costs its points, the note's
 * hit (and the combo) and the phrase bonus. So it only runs out for a phone that stopped sending.
 */
export const PHONE_STREAM_TIMEOUT_MS = 1000;

/**
 * Whether a beat ending at `endMs` (song time, shifted by the mic's delay) can be scored: the
 * stream has delivered frames up to its end, or they're `timeoutMs` overdue.
 */
export function isBeatCovered(
  endMs: number,
  latestFrameMs: number | undefined,
  nowMs: number,
  timeoutMs = STREAM_TIMEOUT_MS,
): boolean {
  return (latestFrameMs !== undefined && latestFrameMs >= endMs) || nowMs >= endMs + timeoutMs;
}
