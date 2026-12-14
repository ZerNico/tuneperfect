import type { GainControl } from "./audio-graph";

/** How long a fade in or out takes, in s. */
export const FADE_S = 3;

/**
 * The playback gain: a target level (volume × replay gain), a fade in when a song first starts and a
 * fade out timed to end with the song. Without a gain (no Web Audio graph) it does nothing.
 */
export class PlaybackFades {
  private target = 1;
  private fadeOutTimeout: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly gain: GainControl | undefined) {}

  /** The level to play at. Set at once, even during a fade. */
  setTarget(value: number) {
    this.target = value;
    this.gain?.param.setValueAtTime(value, this.gain.now());
  }

  /** Drops any fade, scheduled or running, and goes back to the target level (a new song). */
  reset() {
    this.cancelFadeOut();
    if (!this.gain) return;
    const now = this.gain.now();
    this.gain.param.cancelScheduledValues(now);
    this.gain.param.setValueAtTime(this.target, now);
  }

  /** Rises from silence to the target level. */
  fadeIn() {
    if (!this.gain) return;
    const now = this.gain.now();
    this.gain.param.cancelScheduledValues(now);
    this.gain.param.setValueAtTime(0, now);
    this.gain.param.linearRampToValueAtTime(this.target, now + FADE_S);
  }

  /** Falls from the current level to silence. */
  fadeOut() {
    if (!this.gain) return;
    const now = this.gain.now();
    const current = this.gain.param.value;
    this.gain.param.cancelScheduledValues(now);
    this.gain.param.setValueAtTime(current, now);
    this.gain.param.linearRampToValueAtTime(0, now + FADE_S);
  }

  /**
   * Fades out so it's silent at `endS`, playback being at `positionS` now. Already within the fade:
   * starts it now. Replaces a fade out scheduled before.
   */
  scheduleFadeOut(positionS: number, endS: number) {
    this.cancelFadeOut();
    const untilFadeOut = endS - positionS - FADE_S;
    if (untilFadeOut > 0) {
      this.fadeOutTimeout = setTimeout(() => this.fadeOut(), untilFadeOut * 1000);
    } else if (untilFadeOut > -FADE_S) {
      this.fadeOut();
    }
  }

  /** Forgets a scheduled fade out (playback stopped). A fade that's running goes on. */
  cancelFadeOut() {
    clearTimeout(this.fadeOutTimeout);
    this.fadeOutTimeout = undefined;
  }
}
