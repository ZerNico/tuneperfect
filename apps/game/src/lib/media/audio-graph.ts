/** The parts of an `AudioParam` playback changes: enough for a stand-in in tests. */
export type GainParam = Pick<
  AudioParam,
  "value" | "setValueAtTime" | "linearRampToValueAtTime" | "cancelScheduledValues"
>;

/** A gain to set and automate, on its context's clock. */
export interface GainControl {
  readonly param: GainParam;
  /** The context's time, in s, which scheduled values refer to. */
  now(): number;
}

/** What playback needs from the Web Audio side. */
export interface PlaybackGraph {
  /** Missing when the element couldn't be routed through Web Audio: it then plays at its own volume. */
  readonly gain: GainControl | undefined;
  /** Resumes the context if it's suspended (it starts so without a user gesture). Never rejects. */
  resume(): Promise<void>;
  dispose(): void;
}

type GraphContext = Pick<
  AudioContext,
  "state" | "resume" | "currentTime" | "destination" | "createGain" | "createMediaElementSource"
>;

/**
 * The factor that brings a track to the ReplayGain reference loudness, held below clipping when
 * the peak is known.
 */
export function replayGainFactor(gainDb: number | null | undefined, peak: number | null | undefined): number {
  if (gainDb == null) return 1;
  const factor = 10 ** (gainDb / 20);
  return peak && peak > 0 ? Math.min(factor, 1 / peak) : factor;
}

/**
 * Routes a media element through a gain node (volume, replay gain, fades). Made once per element:
 * `createMediaElementSource` can only be called once for it, and re-creating elements leaks
 * decoders on macOS/WebKit.
 */
export class AudioGraph implements PlaybackGraph {
  readonly gain: GainControl | undefined;
  private source: AudioNode | undefined;
  private node: GainNode | undefined;

  constructor(
    private readonly context: GraphContext,
    element: HTMLMediaElement,
  ) {
    try {
      this.source = context.createMediaElementSource(element);
      this.node = context.createGain();
      this.source.connect(this.node);
      this.node.connect(context.destination);
      this.gain = { param: this.node.gain, now: () => context.currentTime };
    } catch (error) {
      console.warn("Failed to create audio source:", error);
      this.dispose();
    }
  }

  async resume() {
    if (this.context.state !== "suspended") return;
    try {
      await this.context.resume();
    } catch (error) {
      console.warn("Failed to resume audio context:", error);
    }
  }

  dispose() {
    try {
      this.source?.disconnect();
      this.node?.disconnect();
    } catch {
      // Already disconnected.
    }
    this.source = undefined;
    this.node = undefined;
  }
}
