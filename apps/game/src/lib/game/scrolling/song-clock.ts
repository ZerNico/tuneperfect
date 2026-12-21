/** A song-time jump bigger than this between frames is a seek, not jitter. */
const SEEK_MS = 250;

/**
 * Maps `performance.now()` times to song time, from the game loop's frames, so pitch frames
 * (captured at a known `performance.now()` time) land where they were sung.
 *
 * The mapping holds from when the song (re)started playing until it was paused, so frames sung
 * just before a pause still land once they arrive. A seek starts a new `epoch`, and times from
 * before it map to nothing, so stale frames are dropped instead of being drawn in the wrong place.
 */
export class SongClock {
  private perf = 0;
  private song = 0;
  private playing = false;
  /** The span of `performance.now()` times the mapping holds for. */
  private from = Number.POSITIVE_INFINITY;
  // A phone batch captured before a pause may arrive after playback has already resumed.
  private readonly past: { from: number; until: number; offset: number }[] = [];
  /** Increases on every seek, and when playback first starts. */
  epoch = 0;

  /** The game loop's latest frame: song time `songMs` at `perfMs`. */
  frame(perfMs: number, songMs: number, playing: boolean) {
    if (!playing) {
      if (this.playing) this.past.push({ from: this.from, until: perfMs, offset: this.song - this.perf });
      this.playing = false;
      return;
    }

    // A stalled frame (including at the song's end) leaves the last running clock in force.
    if (this.playing && songMs === this.song) return;

    // Wall time spent paused doesn't advance the song. Only a seek invalidates earlier spans.
    const expected = this.playing ? this.song + (perfMs - this.perf) : this.song;
    const seek = this.from === Number.POSITIVE_INFINITY || Math.abs(songMs - expected) > SEEK_MS;
    if (seek) {
      this.epoch++;
      this.past.length = 0;
    }
    if (!this.playing || seek) this.from = perfMs;

    this.perf = perfMs;
    this.song = songMs;
    this.playing = true;
  }

  /** Use the mapping at capture time. Nothing maps from a pause or from before a seek. */
  songAt(perfMs: number): number | undefined {
    if (this.playing && perfMs >= this.from) return this.song + (perfMs - this.perf);
    const span = this.past.findLast(({ from }) => perfMs >= from);
    return span && perfMs <= span.until ? perfMs + span.offset : undefined;
  }
}
