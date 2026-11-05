import { eventIterator, oc } from "@orpc/contract";
import * as v from "valibot";

/**
 * Phones as microphones. A phone runs the game's pitch analysis itself (`@tuneperfect/pitch`) and
 * sends the frames, not the audio, over the `game-mic` data channel (`WEBRTC_CONFIG.channels`).
 * Each frame carries the time it was sung on the game's clock (`mic.clock` syncs it), so network
 * delay never moves where it lands. Only games listing `PHONE_MIC_FEATURE` in `ping` answer `mic`.
 *
 * The game decides who sings on a phone: whoever is picked for a player spot without a wired
 * microphone. The phone follows `mic.watch`, opens its microphone while it's picked, and says how
 * that went with `mic.report`.
 */
export const PHONE_MIC_FEATURE = "phone-mic";

export const MicStateSchema = v.object({
  /**
   * - `off`: this phone isn't a microphone.
   * - `picked`: its player is in a phone spot of the song setup; the microphone should be on.
   * - `singing`: a song is running with this phone as a player.
   */
  status: v.picklist(["off", "picked", "singing"]),
  /** The colour of its spot, while it's a microphone. */
  color: v.nullable(v.string()),
  /** The song it's picked for or singing, for the phone to show. */
  song: v.nullable(v.object({ title: v.string(), artist: v.string() })),
});

export type MicState = v.InferOutput<typeof MicStateSchema>;
export type MicStatus = MicState["status"];

/**
 * What the phone's microphone is doing:
 * - `starting`: asking for the microphone.
 * - `running`: it sends frames.
 * - `needs-tap`: the browser only starts audio after a tap on the phone (iOS).
 * - `denied`: the microphone isn't allowed for the app.
 * - `unavailable`: there's no microphone, or something else took it.
 */
export const MicCaptureSchema = v.picklist(["starting", "running", "needs-tap", "denied", "unavailable"]);
export type MicCapture = v.InferOutput<typeof MicCaptureSchema>;

export const micContract = {
  /** This phone's microphone state, now and after every change, until the phone stops listening. */
  watch: oc.output(eventIterator(MicStateSchema)),
  /** How the phone's microphone is doing, while it's picked or singing; the game shows it on the spot. */
  report: oc.input(v.object({ capture: MicCaptureSchema })),
  /** The game's clock (`performance.now()`), for the phone to put its frames on it. */
  clock: oc.output(v.object({ time: v.number() })),
};

/** Numbers per frame on the `game-mic` channel: time (game clock, ms), Hz (-1 without a pitch), level (0–1). */
export const MIC_FRAME_STRIDE = 3;
/** Most frames in one message: about half a second, so a message stays small. */
export const MIC_MAX_FRAMES = 50;

export interface MicFrame {
  time: number;
  hz: number;
  level: number;
}

/** One `game-mic` message: `[time, hz, level] × n` as little-endian float64. */
export function encodeMicFrames(frames: readonly MicFrame[]): ArrayBuffer {
  const out = new Float64Array(Math.min(frames.length, MIC_MAX_FRAMES) * MIC_FRAME_STRIDE);
  for (let i = 0; i * MIC_FRAME_STRIDE < out.length; i++) {
    const frame = frames[i]!;
    out[i * MIC_FRAME_STRIDE] = frame.time;
    out[i * MIC_FRAME_STRIDE + 1] = frame.hz;
    out[i * MIC_FRAME_STRIDE + 2] = frame.level;
  }
  return out.buffer;
}

/** Calls `visit` for each frame of a `game-mic` message; a malformed one (wrong size, too long) is ignored. */
export function decodeMicFrames(data: ArrayBuffer, visit: (time: number, hz: number, level: number) => void) {
  const bytesPerFrame = MIC_FRAME_STRIDE * Float64Array.BYTES_PER_ELEMENT;
  if (data.byteLength % bytesPerFrame !== 0 || data.byteLength > MIC_MAX_FRAMES * bytesPerFrame) return;
  const values = new Float64Array(data);
  for (let i = 0; i < values.length; i += MIC_FRAME_STRIDE) {
    const time = values[i]!;
    const hz = values[i + 1]!;
    const level = values[i + 2]!;
    if (!Number.isFinite(time) || !Number.isFinite(hz) || !Number.isFinite(level)) continue;
    visit(time, hz, level);
  }
}
