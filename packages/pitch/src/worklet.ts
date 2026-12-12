/**
 * The AudioWorklet that analyses a microphone: it runs the WebAssembly analysis on every block
 * of input and posts the frames to the main thread (see `startPitchCapture`). Load it with
 * `audioWorklet.addModule`, bundled on its own (Vite: `import url from "@tuneperfect/pitch/worklet?worker&url"`).
 */
import { PitchAnalyzer } from "./analyzer";
import { PROCESSOR_NAME, type ProcessorMessage, type ProcessorOptions, type WorkletMessage } from "./protocol";

// The AudioWorklet global scope, which TypeScript's DOM types don't describe.
declare const sampleRate: number;
declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: { processorOptions?: unknown });
}
declare function registerProcessor(name: string, processor: new (options: never) => AudioWorkletProcessor): void;

class PitchProcessor extends AudioWorkletProcessor {
  private readonly analyzer: PitchAnalyzer;
  private gain: number;
  /** Samples analysed so far: the analysis counts its frames' ends in these. */
  private analysed = 0;
  private scaled = new Float32Array(128);
  /** Frames not posted yet, `FRAME_STRIDE` numbers each. */
  private batch: number[] = [];

  constructor(options: { processorOptions: ProcessorOptions }) {
    super(options);
    const { wasm, threshold, gain } = options.processorOptions;
    this.analyzer = PitchAnalyzer.create(new WebAssembly.Module(wasm), sampleRate, threshold);
    this.gain = gain;
    this.port.onmessage = (event: MessageEvent<ProcessorMessage>) => {
      const message = event.data;
      if (message.type === "threshold") this.analyzer.setThreshold(message.value);
      else if (message.type === "gain") this.gain = message.value;
    };
  }

  process(inputs: Float32Array[][]): boolean {
    // Mono: the first channel. A phone's microphone has one; a missing input (not started yet) is skipped.
    const channel = inputs[0]?.[0];
    if (!channel || channel.length === 0) return true;

    if (this.scaled.length !== channel.length) this.scaled = new Float32Array(channel.length);
    for (let i = 0; i < channel.length; i++) this.scaled[i] = channel[i]! * this.gain;

    // Each block is timed by where it is in the context, not by counting samples: a skipped block
    // (no input for a moment) mustn't shift every later frame.
    const blockStart = currentFrame - this.analysed;
    this.analyzer.push(this.scaled, (endSample, hz, level) => {
      this.batch.push((blockStart + endSample) / sampleRate, hz, level);
    });
    this.analysed += channel.length;

    if (this.batch.length > 0) {
      const frames = Float64Array.from(this.batch);
      this.batch = [];
      const message: WorkletMessage = { sentAt: (currentFrame + channel.length) / sampleRate, frames };
      this.port.postMessage(message, [frames.buffer]);
    }
    return true;
  }
}

registerProcessor(PROCESSOR_NAME, PitchProcessor);
