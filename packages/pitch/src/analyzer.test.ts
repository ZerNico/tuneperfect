import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { FRAME_RATE, PitchAnalyzer } from "./analyzer";

const RATE = 48_000;
const module = new WebAssembly.Module(await Bun.file(join(import.meta.dir, "pitch.wasm")).arrayBuffer());

function sine(hz: number, seconds: number, amplitude: number) {
  const samples = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < samples.length; i++) samples[i] = Math.sin((i * hz * 2 * Math.PI) / RATE) * amplitude;
  return samples;
}

function frames(samples: Float32Array, chunk: number, threshold = 1) {
  const analyzer = PitchAnalyzer.create(module, RATE, threshold);
  const out: { endSample: number; hz: number; level: number }[] = [];
  for (let offset = 0; offset < samples.length; offset += chunk) {
    analyzer.push(samples.subarray(offset, offset + chunk), (endSample, hz, level) =>
      out.push({ endSample, hz, level }),
    );
  }
  analyzer.dispose();
  return out;
}

const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

describe("PitchAnalyzer (WebAssembly)", () => {
  test("detects a steady pitch in every frame", () => {
    for (const hz of [110, 220, 440]) {
      const result = frames(sine(hz, 1, 0.5), 128);
      expect(result.length).toBeGreaterThan(0);
      for (const frame of result) expect(Math.abs(cents(frame.hz, hz))).toBeLessThan(5);
    }
  });

  test("frames are 10 ms apart however the samples arrive, like the native analysis", () => {
    const samples = sine(220, 2, 0.5);
    const reference = frames(samples, 4096);
    for (const chunk of [1, 128, 480, 10_000]) expect(frames(samples, chunk)).toEqual(reference);

    const hop = RATE / FRAME_RATE;
    expect(reference[0]!.endSample).toBe(Math.ceil(2048 / hop) * hop);
    for (let i = 1; i < reference.length; i++) {
      expect(reference[i]!.endSample - reference[i - 1]!.endSample).toBe(hop);
    }
  });

  test("silence and sound under the threshold have no pitch", () => {
    expect(frames(new Float32Array(RATE), 128).every((frame) => frame.hz === -1 && frame.level === 0)).toBe(true);
    expect(frames(sine(220, 0.5, 0.005), 128).every((frame) => frame.hz === -1)).toBe(true);
    // The same quiet sine counts with a lower threshold.
    expect(frames(sine(220, 0.5, 0.005), 128, 0.1).every((frame) => frame.hz > 0)).toBe(true);
  });

  test("limits handling spikes by window energy without attenuating a sustained note", () => {
    const samples = sine(330, 1, 0.019);
    samples.fill(0.9, 3000, 3200);
    const spike = frames(samples, 128);
    expect(Math.max(...spike.map((frame) => frame.level))).toBeLessThan(0.02);
    const clicks = new Float32Array(RATE);
    for (let i = 0; i < clicks.length; i += 256) clicks[i] = 0.1;
    expect(frames(clicks, 128)[0]!.level).toBeCloseTo((3 * 0.1) / Math.sqrt(256), 5);
    const held = frames(sine(220, 0.5, 0.03), 128);
    expect(held.every((frame) => frame.level > 0.029 && frame.hz > 0)).toBe(true);
  });

  test("a disposed analyzer refuses work", () => {
    const analyzer = PitchAnalyzer.create(module, RATE, 1);
    analyzer.dispose();
    expect(() => analyzer.push(new Float32Array(128), () => {})).toThrow();
  });
});
