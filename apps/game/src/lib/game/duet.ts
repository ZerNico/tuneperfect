/**
 * Which duet part a player sings by default, by their place in the round: parts are grouped by screen half
 * (three or four players: [0, 0, 1] or [0, 0, 1, 1]), so each half's lyrics bar is the part its singers sing.
 * Alternating would put the same part in both halves.
 */
export function defaultVoice(index: number, playerCount: number, voiceCount: number): number {
  const voices = Math.max(1, voiceCount);
  return Math.min(voices - 1, Math.floor((index * voices) / Math.max(1, playerCount)));
}

/**
 * The player whose part the bottom lyrics bar shows. It's the duet's other part whenever anyone sings it (voices
 * picked by hand can put the same part in both halves): a player of the bottom half singing it, else anyone.
 * Otherwise the first player of the bottom half, and with nobody there the top bar's player.
 */
export function bottomLyricsPlayer<T extends { voice: number }>(
  top: T | undefined,
  bottomHalf: readonly (T | undefined)[],
  everyone: readonly (T | undefined)[],
): T | undefined {
  const otherPart = (list: readonly (T | undefined)[]) => list.find((player) => player && player.voice !== top?.voice);
  return otherPart(bottomHalf) ?? otherPart(everyone) ?? bottomHalf[0] ?? top;
}
