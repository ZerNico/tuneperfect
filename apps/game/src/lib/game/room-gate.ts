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
const ROOM_PERCENTILE = 0.7;
/** Ten 10 ms readings form one median. A single handling spike can span several overlapping windows. */
const BLOCK_FRAMES = 10;
const MIN_BLOCKS = 5;
/** A short, quieter rest can undo a stale high threshold, but can't set a louder one. */
const MIN_REST_BLOCKS = 3;
const HISTORY_MS = 8000;
const HOLD_MS = 80;
/** About a semitone and a half either side of the last clear pitch, including vibrato. */
const CONTINUATION_RATIO = 1.09;
const HINT_AFTER_MS = 1600;
const HINT_DURATION_MS = 5000;

/** A long verse can have no safe gaps. Only use unpitched sound as a fallback, never learn
 * a new room level from sustained singing or turn down the gate just because time has passed. */
class RoomLevel {
  private blocks: { time: number; level: number }[] = [];
  private samples: number[] = [];
  private lastGap?: number;
  private lastSample = -Infinity;
  private fallback = false;
  threshold = PHONE_MIN_LEVEL;

  observe(time: number, quiet: boolean, hz: number, level: number) {
    const fallback = !quiet;
    if (quiet || this.lastGap === undefined) this.lastGap = time;
    if (fallback && (time - this.lastGap < HISTORY_MS || hz > 0 || level <= 0)) return;
    if (this.fallback !== fallback) {
      this.fallback = fallback;
      this.blocks.length = 0;
      this.samples.length = 0;
    }
    if (time - this.lastSample > 100) this.samples.length = 0;
    this.lastSample = time;
    this.samples.push(level);
    if (this.samples.length < BLOCK_FRAMES) return;

    const median = this.samples.toSorted((a, b) => a - b)[Math.floor((BLOCK_FRAMES - 1) / 2)]!;
    this.blocks.push({ time, level: median });
    this.samples.length = 0;
    while (this.blocks[0]!.time < time - HISTORY_MS) this.blocks.shift();
    if (this.blocks.length < (quiet ? MIN_REST_BLOCKS : MIN_BLOCKS)) return;

    // A block loses half its influence every three seconds of playback, including sung time.
    const sorted = this.blocks
      .map((block) => ({
        level: block.level,
        weight: 2 ** ((block.time - time) / 3000),
      }))
      .toSorted((a, b) => a.level - b.level);
    let remaining = ROOM_PERCENTILE * sorted.reduce((sum, block) => sum + block.weight, 0);
    const room = sorted.find((block) => {
      remaining -= block.weight;
      return remaining <= 0;
    })!.level;
    const target = Math.min(PHONE_MAX_LEVEL, Math.max(PHONE_MIN_LEVEL, room * ROOM_MARGIN));
    if (this.blocks.length < MIN_BLOCKS && target > this.threshold) return;
    // During a verse even unpitched sounds can be consonants. Ease toward that less certain estimate.
    this.threshold = quiet ? target : this.threshold + (target - this.threshold) * 0.15;
  }
}

/** Half-open interval on the song clock in milliseconds. */
export type SongSpan = readonly [start: number, end: number];

/** Leave room for early entries and held consonants on both sides of a rest. */
const LINE_MARGIN_MS = 300;
const MIN_SPAN_MS = 300;

/**
 * When a player shouldn't be singing: outside their lines (`[start, end]` song times in ms), with
 * a margin around each. Keep spans in chart time so changing phones doesn't rebuild them.
 */
export function quietSpans(lines: readonly SongSpan[]): SongSpan[] {
  const spans: SongSpan[] = [];
  let quietFrom = -Infinity;
  for (const [start, end] of lines) {
    const quietTo = start - LINE_MARGIN_MS;
    if (quietTo - quietFrom >= MIN_SPAN_MS) spans.push([quietFrom, quietTo]);
    quietFrom = Math.max(quietFrom, end + LINE_MARGIN_MS);
  }
  spans.push([quietFrom, Infinity]);
  return spans;
}

export class RoomGate {
  private room = new RoomLevel();
  private span = 0;
  private note = 0;
  private lastMs = -Infinity;
  private anchorMs = -Infinity;
  private anchorHz = 0;
  private clearMs = 0;
  private singerLevel = 0;
  private weakMs = 0;
  private hintSince = -Infinity;
  private advice: "closer" | "room" | undefined;

  constructor(
    private readonly quiet: readonly SongSpan[],
    private readonly notes?: readonly SongSpan[],
  ) {}

  get threshold() {
    return this.room.threshold;
  }

  get hint() {
    return this.advice;
  }

  /** A soft continuation must still be a real detected pitch. It never prolongs its own hold. */
  filter(songMs: number, hz: number, level: number, delayMs = 0): number {
    if (songMs <= this.lastMs) return -1;
    const elapsed = songMs - this.lastMs;
    this.lastMs = songMs;
    const chartMs = songMs - delayMs;
    const quiet = this.isQuiet(chartMs);
    this.room.observe(songMs, quiet, hz, level);
    const clear = hz > 0 && level >= this.threshold;
    const expected = !quiet && this.inNote(chartMs);
    const step = Math.min(elapsed, 20);
    if (elapsed > HOLD_MS) {
      this.clearMs = 0;
      this.weakMs = 0;
    }
    if (clear && expected) {
      this.anchorMs = songMs;
      this.anchorHz = hz;
      this.clearMs += step;
      // Learn only from clear, sustained input. A loud singer doesn't raise the bar for the next note.
      if (this.clearMs >= 150) this.singerLevel += (level - this.singerLevel) * (this.singerLevel ? 0.01 : 1);
    } else {
      this.clearMs = 0;
    }
    const ratio = this.singerLevel ? Math.min(0.82, Math.max(0.66, this.singerLevel / (2 * this.threshold))) : 0.71;
    const continuation =
      expected &&
      songMs - this.anchorMs <= HOLD_MS &&
      level >= this.threshold * ratio &&
      hz >= this.anchorHz / CONTINUATION_RATIO &&
      hz <= this.anchorHz * CONTINUATION_RATIO;
    const passed = clear || continuation;
    const borderline = expected && hz > 0 && level >= this.threshold * 0.6;
    this.updateHint(songMs, step, borderline, passed, quiet);
    return passed ? hz : -1;
  }

  private inNote(time: number) {
    if (!this.notes) return true;
    while (this.note > 0 && this.notes[this.note - 1]![1] > time) this.note--;
    while (this.note < this.notes.length && this.notes[this.note]![1] <= time) this.note++;
    const note = this.notes[this.note];
    return !!note && note[0] <= time;
  }

  private updateHint(time: number, step: number, borderline: boolean, passed: boolean, quiet: boolean) {
    // Accumulate across brief rests, but don't prompt during a break or a partner's part.
    const change = passed ? -3 : borderline ? 1 : -1;
    this.weakMs = quiet ? 0 : Math.min(HINT_AFTER_MS, Math.max(0, this.weakMs + step * change));
    if (time - this.hintSince >= HINT_DURATION_MS || this.clearMs >= 300 || quiet) this.advice = undefined;
    if (this.weakMs >= HINT_AFTER_MS && time - this.hintSince > 30000) {
      this.advice = this.threshold >= 0.1 ? "room" : "closer";
      this.hintSince = time;
      this.weakMs = 0;
    }
  }

  /** Frames come in song order (mostly), so the span to check moves along with them. */
  private isQuiet(songMs: number) {
    while (this.span > 0 && songMs < this.quiet[this.span]![0]) this.span--;
    while (this.span < this.quiet.length - 1 && songMs >= this.quiet[this.span]![1]) this.span++;
    const span = this.quiet[this.span];
    return !!span && songMs >= span[0] && songMs < span[1];
  }
}
