/**
 * The level a phone's frame needs to count as singing. A phone hears the whole room, the TV
 * included, and the TV plays the song's own vocals: picked up, they would score for a player who
 * isn't singing. A voice right at the phone is far louder than the TV across the room, so frames
 * not clearly louder than the room count as silence.
 *
 * The room is measured whenever the player shouldn't be singing: before their first note, in the
 * gaps between their lines and after the last one. It keeps being measured through the song, so a
 * louder chorus or a turned-up TV raises the level with it.
 */

/**
 * The lowest level that counts, before (or without) a measurement: about -32 dBFS. Measured on an
 * Android phone held in hand: singing peaks at 0.03 to 0.1, the TV's vocals across the room at 0.01 to 0.02.
 */
export const PHONE_MIN_LEVEL = 0.025;
/** The highest it goes, however loud the room: a singer at the phone stays above it. */
export const PHONE_MAX_LEVEL = 0.15;
/**
 * How far above the room a frame must be. The room is measured between lines, where the TV
 * plays without the song's vocals, so this leaves room for those on top.
 */
const ROOM_MARGIN = 2;
/** Which of the room's levels counts: its louder moments, not its average. */
const ROOM_PERCENTILE = 0.9;
/** Frames (10 ms each) needed before the measurement counts: half a second of room. */
const MIN_ROOM_FRAMES = 50;
/** The room's recent frames that count: about 20 seconds, so it follows the song's loudness. */
const MAX_ROOM_FRAMES = 2000;
/** The measurement is redone every this many frames, not on every one. */
const UPDATE_EVERY = 25;

/** Song times (ms) when a player shouldn't be singing, from start to end. */
export type QuietSpan = readonly [start: number, end: number];

/** Around each line, this long isn't quiet: singers come in a bit early and hold the last note. */
const LINE_MARGIN_MS = 500;
/** Gaps shorter than this between lines (after the margins) aren't measured. */
const MIN_SPAN_MS = 300;

/**
 * When a player shouldn't be singing: outside their lines (`[start, end]` song times in ms), with
 * a margin around each. `delayMs` is their microphone's delay: they sing that much after the note.
 */
export function quietSpans(lines: readonly QuietSpan[], delayMs: number): QuietSpan[] {
  const spans: QuietSpan[] = [];
  let quietFrom = -Infinity;
  for (const [start, end] of lines) {
    const quietTo = start + delayMs - LINE_MARGIN_MS;
    if (quietTo - quietFrom >= MIN_SPAN_MS) spans.push([quietFrom, quietTo]);
    quietFrom = Math.max(quietFrom, end + delayMs + LINE_MARGIN_MS);
  }
  spans.push([quietFrom, Infinity]);
  return spans;
}

export class RoomGate {
  /** The room's recent levels, a ring of `MAX_ROOM_FRAMES`. */
  private levels = new Float32Array(MAX_ROOM_FRAMES);
  private added = 0;
  private gate = PHONE_MIN_LEVEL;
  private span = 0;

  constructor(private readonly quiet: readonly QuietSpan[]) {}

  /** The level a frame needs now. */
  get threshold() {
    return this.gate;
  }

  /** A frame at song time `songMs`: its pitch, or -1 if it's too quiet to be the singer. */
  filter(songMs: number, hz: number, level: number): number {
    if (this.isQuiet(songMs)) {
      this.levels[this.added % MAX_ROOM_FRAMES] = level;
      this.added++;
      if (this.added >= MIN_ROOM_FRAMES && this.added % UPDATE_EVERY === 0) this.measure();
    }
    return level >= this.gate ? hz : -1;
  }

  /** Frames come in song order (mostly), so the span to check moves along with them. */
  private isQuiet(songMs: number) {
    while (this.span > 0 && songMs < this.quiet[this.span]![0]) this.span--;
    while (this.span < this.quiet.length - 1 && songMs >= this.quiet[this.span]![1]) this.span++;
    const span = this.quiet[this.span];
    return !!span && songMs >= span[0] && songMs < span[1];
  }

  private measure() {
    const sorted = this.levels.subarray(0, Math.min(this.added, MAX_ROOM_FRAMES)).toSorted();
    const room = sorted[Math.floor((sorted.length - 1) * ROOM_PERCENTILE)]!;
    this.gate = Math.min(PHONE_MAX_LEVEL, Math.max(PHONE_MIN_LEVEL, room * ROOM_MARGIN));
  }
}
