import {
  FRAME_STRIDE,
  PROCESSOR_NAME,
  type ProcessorMessage,
  type ProcessorOptions,
  type WorkletMessage,
} from "./protocol";

/** A frame on the page's clock: `time` is `performance.now()` time. */
export interface CapturedFrame {
  time: number;
  /** Hz, or -1 without a pitch. */
  hz: number;
  /** Peak level of the frame's window, 0–1 (after gain). */
  level: number;
}

/**
 * What a phone asks the browser for: the raw microphone. Echo cancellation and noise suppression
 * flatten held notes, and automatic gain moves the level the threshold is compared with.
 */
export function microphoneConstraints(deviceId?: string): MediaTrackConstraints {
  return {
    deviceId: deviceId ? { exact: deviceId } : undefined,
    channelCount: 1,
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  };
}

/** How long a fast delivery keeps counting as the reference. */
const CLOCK_WINDOW_MS = 5000;
/**
 * A delivery this much slower than the fastest means the clocks moved apart (the context was
 * suspended). A busy page delays the worklet's messages by tens of ms, never this much.
 */
const STALL_MS = 250;

/**
 * Maps the audio context's time to `performance.now()`. The worklet's messages take a little
 * while to reach the page, more when it's busy; the fastest delivery of the last few seconds is
 * the best guess of the clocks' offset (the same idea as the game's `DeliveryClock`).
 */
export class ContextClock {
  private deliveries: { receivedAt: number; offset: number }[] = [];
  private offset: number | undefined;

  /** A message sent at context time `sentAtMs` arrived at `receivedAt`. */
  observe(sentAtMs: number, receivedAt: number) {
    const offset = receivedAt - sentAtMs;
    // Way slower than the fastest: the context stood still meanwhile (suspended in the background,
    // a call) while the page's clock went on. Its old offsets don't hold anymore.
    if (this.offset !== undefined && offset - this.offset > STALL_MS) this.reset();
    this.deliveries.push({ receivedAt, offset });
    while (this.deliveries.length > 1 && this.deliveries[0]!.receivedAt < receivedAt - CLOCK_WINDOW_MS) {
      this.deliveries.shift();
    }
    let min = Infinity;
    for (const delivery of this.deliveries) min = Math.min(min, delivery.offset);
    this.offset = min;
  }

  toLocal(contextMs: number): number | undefined {
    return this.offset === undefined ? undefined : contextMs + this.offset;
  }

  reset() {
    this.deliveries = [];
    this.offset = undefined;
  }
}

export interface PitchCaptureOptions {
  /**
   * Create it in the tap that starts the microphone, before awaiting anything: iOS only lets a
   * context start from a user gesture.
   */
  context: AudioContext;
  stream: MediaStream;
  /** Where the bundled worklet (`@tuneperfect/pitch/worklet`) is served. */
  workletUrl: string;
  /** The bytes of `@tuneperfect/pitch/pitch.wasm`. */
  wasm: ArrayBuffer;
  /** Percent of full scale; default 1, like a new microphone in the game. */
  threshold?: number;
  gain?: number;
  /** Frames as they're analysed, about every 10 ms. */
  onFrames: (frames: CapturedFrame[]) => void;
  /** A failed AudioWorklet processor stays silent until replaced. */
  onError: () => void;
}

export interface PitchCapture {
  setThreshold: (threshold: number) => void;
  setGain: (gain: number) => void;
  /** Stops analysing. The stream and the context stay the caller's. */
  stop: () => void;
}

const loadedContexts = new WeakSet<BaseAudioContext>();

/** Analyses a microphone stream with the game's pitch analysis, in an AudioWorklet. */
export async function startPitchCapture(options: PitchCaptureOptions): Promise<PitchCapture> {
  const { context } = options;
  if (!loadedContexts.has(context)) {
    await context.audioWorklet.addModule(options.workletUrl);
    loadedContexts.add(context);
  }

  const processorOptions: ProcessorOptions = {
    wasm: options.wasm,
    threshold: options.threshold ?? 1,
    gain: options.gain ?? 1,
  };
  const node = new AudioWorkletNode(context, PROCESSOR_NAME, {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    channelCount: 1,
    channelCountMode: "explicit",
    processorOptions,
  });
  const source = context.createMediaStreamSource(options.stream);
  // Some browsers only run nodes that lead to the speakers; a muted gain keeps it silent.
  const sink = context.createGain();
  sink.gain.value = 0;
  source.connect(node);
  node.connect(sink);
  sink.connect(context.destination);

  const clock = new ContextClock();
  // Suspended and resumed (the background, a call): context time stood still, so start over.
  const onStateChange = () => clock.reset();
  context.addEventListener("statechange", onStateChange);
  node.port.onmessage = (event: MessageEvent<WorkletMessage>) => {
    const receivedAt = performance.now();
    const { sentAt, frames } = event.data;
    clock.observe(sentAt * 1000, receivedAt);

    const out: CapturedFrame[] = [];
    for (let i = 0; i + FRAME_STRIDE <= frames.length; i += FRAME_STRIDE) {
      const time = clock.toLocal(frames[i]! * 1000);
      if (time !== undefined) out.push({ time, hz: frames[i + 1]!, level: frames[i + 2]! });
    }
    if (out.length > 0) options.onFrames(out);
  };

  // Only the caller can prompt for a tap when resume() needs a user gesture.
  node.addEventListener("processorerror", options.onError);

  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- worklet messages have no target origin
  const post = (message: ProcessorMessage) => node.port.postMessage(message);
  return {
    setThreshold: (value) => post({ type: "threshold", value }),
    setGain: (value) => post({ type: "gain", value }),
    stop: () => {
      context.removeEventListener("statechange", onStateChange);
      node.removeEventListener("processorerror", options.onError);
      node.port.onmessage = null;
      source.disconnect();
      node.disconnect();
      sink.disconnect();
    },
  };
}
