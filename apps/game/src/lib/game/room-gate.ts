/**
 * The level a phone's frame needs to count as singing. A phone hears the whole room, the TV
 * included, and the TV plays the song's own vocals: picked up, they would score for a player who
 * isn't singing. A voice right at the phone is far louder than the TV across the room, so frames
 * quieter than the room count as silence.
 *
 * The room's level is measured while nobody should sing yet: before the voice's first note.
 */

/**
 * The lowest level that counts, before (or without) a measurement: about -32 dBFS. Measured on an
 * Android phone held in hand: singing peaks at 0.03 to 0.1, the TV's vocals across the room at 0.01 to 0.02.
 */
export const PHONE_MIN_LEVEL = 0.025;
/** The highest it goes, however loud the room: a singer at the phone stays above it. */
export const PHONE_MAX_LEVEL = 0.15;
/** How far above the room's typical level a frame must be. */
const ROOM_MARGIN = 2;
/** Frames (10 ms each) needed before the measurement counts: half a second of room. */
const MIN_ROOM_FRAMES = 50;
/** The measurement is redone every this many frames, not on every one. */
const UPDATE_EVERY = 25;

export class RoomGate {
  private levels: number[] = [];
  private gate = PHONE_MIN_LEVEL;

  /** `quietUntilMs`: song time of the voice's first note, minus a margin; the room is measured before it. */
  constructor(private readonly quietUntilMs: number) {}

  /** The level a frame needs now. */
  get threshold() {
    return this.gate;
  }

  /** A frame at song time `songMs`: its pitch, or -1 if it's too quiet to be the singer. */
  filter(songMs: number, hz: number, level: number): number {
    if (songMs < this.quietUntilMs) {
      this.levels.push(level);
      if (this.levels.length >= MIN_ROOM_FRAMES && this.levels.length % UPDATE_EVERY === 0) this.measure();
    }
    return level >= this.gate ? hz : -1;
  }

  private measure() {
    // The median: someone talking over the intro for a moment doesn't move it much.
    const sorted = this.levels.toSorted((a, b) => a - b);
    const room = sorted[Math.floor(sorted.length / 2)]!;
    this.gate = Math.min(PHONE_MAX_LEVEL, Math.max(PHONE_MIN_LEVEL, room * ROOM_MARGIN));
  }
}
