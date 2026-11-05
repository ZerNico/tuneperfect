/** Frames per second, the same grid as the game's native analysis. */
export const FRAME_RATE = 100;
/** Most samples one `push` takes at a time; longer input is split up. */
export const INPUT_CAPACITY = 4096;
/** Numbers per frame in the module's output: end sample, Hz, level. */
const FRAME_STRIDE = 3;

interface PitchExports {
  memory: WebAssembly.Memory;
  pitch_create(sampleRate: number, threshold: number): number;
  pitch_input(session: number): number;
  pitch_push(session: number, length: number): number;
  pitch_output(session: number): number;
  pitch_set_threshold(session: number, threshold: number): void;
  pitch_destroy(session: number): void;
}

/** Called for every frame: the sample it ends at (counted from the first one pushed), Hz (-1 without a pitch) and peak level. */
export type FrameVisitor = (endSample: number, hz: number, level: number) => void;

/**
 * The game's pitch analysis (`packages/pitch/rust`) running as WebAssembly: samples in, a frame
 * every 10 ms of audio out, exactly like a microphone in the game.
 */
export class PitchAnalyzer {
  private constructor(
    private readonly exports: PitchExports,
    private session: number,
  ) {}

  /** `module` is the compiled `pitch.wasm`; `threshold` is in percent of full scale, like a microphone's setting. */
  static create(module: WebAssembly.Module, sampleRate: number, threshold: number): PitchAnalyzer {
    // Synchronous on purpose: it also runs in an AudioWorklet, where nothing can be awaited. The module is about 20 KB.
    const instance = new WebAssembly.Instance(module, {});
    const exports = instance.exports as unknown as PitchExports;
    return new PitchAnalyzer(exports, exports.pitch_create(sampleRate, threshold));
  }

  /** Analyses `samples` (in order, after the ones before) and calls `visit` for each frame they complete. */
  push(samples: Float32Array, visit: FrameVisitor) {
    this.assertOpen();
    for (let offset = 0; offset < samples.length; offset += INPUT_CAPACITY) {
      const part = samples.subarray(offset, Math.min(samples.length, offset + INPUT_CAPACITY));
      // Views are made again for every call: memory may grow during one, which detaches older views.
      new Float32Array(this.exports.memory.buffer, this.exports.pitch_input(this.session), part.length).set(part);
      const count = this.exports.pitch_push(this.session, part.length);
      if (count === 0) continue;

      const output = new Float64Array(
        this.exports.memory.buffer,
        this.exports.pitch_output(this.session),
        count * FRAME_STRIDE,
      );
      for (let i = 0; i < count; i++) {
        const base = i * FRAME_STRIDE;
        visit(output[base]!, output[base + 1]!, output[base + 2]!);
      }
    }
  }

  setThreshold(threshold: number) {
    this.assertOpen();
    this.exports.pitch_set_threshold(this.session, threshold);
  }

  dispose() {
    if (this.session === 0) return;
    this.exports.pitch_destroy(this.session);
    this.session = 0;
  }

  private assertOpen() {
    if (this.session === 0) throw new Error("PitchAnalyzer was disposed");
  }
}
