/** What the main thread and the pitch worklet tell each other. */

export const PROCESSOR_NAME = "tuneperfect-pitch";

/** Numbers per frame in a posted batch: context time (s), Hz, level. */
export const FRAME_STRIDE = 3;

export interface ProcessorOptions {
  /** The bytes of `pitch.wasm`; the worklet compiles them itself. */
  wasm: ArrayBuffer;
  /** Percent of full scale a window must exceed to have a pitch. */
  threshold: number;
  gain: number;
}

export type ProcessorMessage = { type: "threshold"; value: number } | { type: "gain"; value: number };

export interface WorkletMessage {
  /** Context time (s) just after the last sample the worklet had when it posted this. */
  sentAt: number;
  /** `[contextTime (s), hz, level] × n`, oldest first. */
  frames: Float64Array;
}
