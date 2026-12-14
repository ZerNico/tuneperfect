import type { GameClient, MicClockInput, MicHint, MicState } from "@tuneperfect/webrtc/contracts/game";
import { createRoot, createSignal, flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";

import { createPhoneMic } from "./phone-mic";
import { createPhoneTiming, phoneTiming } from "./phone-timing";

let visible: () => boolean;
vi.mock("~/stores/connection", () => ({
  connectionStore: { status: () => "connected", visible: () => visible() },
}));
vi.mock("@tuneperfect/pitch/pitch.wasm?url", () => ({ default: "pitch.wasm" }));
vi.mock("@tuneperfect/pitch/worklet?worker&url", () => ({ default: "worklet.js" }));

let dispose: () => void;
afterEach(() => {
  dispose?.();
  phoneTiming.change(200);
  flush();
  flush();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function setup(
  options: {
    suspended?: boolean;
    failedDownload?: boolean;
    pendingPermission?: boolean;
    legacy?: boolean;
    idle?: boolean;
  } = {},
) {
  vi.useFakeTimers();
  const [foreground, setVisible] = createSignal(true);
  visible = foreground;
  const stop = vi.fn();
  const track = Object.assign(new EventTarget(), { stop, getSettings: () => ({}) });
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  let allow!: () => void;
  const permission = new Promise<typeof stream>((resolve) => (allow = () => resolve(stream)));
  if (!options.pendingPermission) allow();
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: () => permission } });
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("fetch", async () => ({ ok: !options.failedDownload, arrayBuffer: () => new ArrayBuffer(16) }));
  if (options.failedDownload) vi.spyOn(console, "warn").mockImplementation(() => {});

  const node = { connect: vi.fn(), disconnect: vi.fn(), gain: { value: 0 } };
  const processor = Object.assign(new EventTarget(), node, { port: {} });
  vi.stubGlobal("AudioWorkletNode", function () {
    return processor;
  });
  let unlock = false;
  vi.stubGlobal(
    "AudioContext",
    class extends EventTarget {
      state = options.suspended ? "suspended" : "running";
      audioWorklet = { addModule: async () => {} };
      createMediaStreamSource = () => node;
      createGain = () => node;
      async close() {
        this.state = "closed";
      }
      async resume() {
        if (!unlock) return new Promise<void>(() => {});
        this.state = "running";
      }
    },
  );

  let end!: () => void;
  const feedback: { hint?: MicHint } = {};
  const clock = vi.fn(async (_input: MicClockInput) => ({ time: performance.now(), ...feedback }));
  const game = {
    mic: {
      clock,
      async *watch(): AsyncGenerator<MicState> {
        yield { status: options.idle ? "off" : "singing", color: "sky", song: null };
        await new Promise<void>((resolve) => (end = resolve));
        yield { status: "off", color: null, song: null };
        await new Promise<void>(() => {});
      },
    },
  } as unknown as GameClient;
  const mic = createRoot((cleanup) => {
    dispose = cleanup;
    return createPhoneMic({
      client: () => game,
      features: () => (options.legacy ? ["phone-mic"] : ["phone-mic", "phone-mic-timing"]),
    });
  });
  await vi.advanceTimersByTimeAsync(0);
  return { mic, allow, stop, processor, setVisible, end, feedback, clock, unlock: () => (unlock = true) };
}

it("stores timing in this browser, validates it and still works with blocked storage", () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  const first = createPhoneTiming();
  expect(first.delay()).toBe(200);
  first.change(0);
  flush();
  const next = createPhoneTiming();
  expect(next.delay()).toBe(0);
  for (const ms of [-10, 510, 123, NaN]) next.change(ms);
  expect(next.delay()).toBe(0);
  next.change(500);
  flush();
  expect(createPhoneTiming().delay()).toBe(500);
  vi.stubGlobal("localStorage", {
    getItem: () => "bad data",
    setItem: () => {
      throw new Error("blocked");
    },
  });
  const limited = createPhoneTiming();
  expect(limited.delay()).toBe(200);
  limited.change(70);
  flush();
  expect(limited.delay()).toBe(70);
});

it("sends the phone setting on connect and return without turning on the mic", async () => {
  phoneTiming.change(130);
  flush();
  const { clock, mic, setVisible } = await setup({ idle: true });
  expect(clock).toHaveBeenLastCalledWith({ status: "idle", delayMs: 130 });
  await vi.advanceTimersByTimeAsync(2500);
  expect(clock).toHaveBeenCalledTimes(1);
  setVisible(false);
  flush();
  phoneTiming.change(150);
  flush();
  setVisible(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(clock).toHaveBeenLastCalledWith({ status: "idle", delayMs: 150 });
  expect(mic.capture()).toBe("idle");
});

it("pushes live changes without restarting capture", async () => {
  const { clock, mic, stop } = await setup();
  expect(clock).toHaveBeenLastCalledWith({ status: "running", delayMs: 200 });
  phoneTiming.change(80);
  flush();
  expect(clock).toHaveBeenLastCalledWith({ status: "running", delayMs: 80 });
  expect(mic.capture()).toBe("running");
  expect(stop).not.toHaveBeenCalled();
});

it("keeps the original status-only clock call for older games", async () => {
  const { clock } = await setup({ legacy: true });
  phoneTiming.change(90);
  await vi.advanceTimersByTimeAsync(1050);
  expect(clock).toHaveBeenLastCalledWith("running");
});

it("updates singing advice without restarting capture and drops it between songs", async () => {
  const { mic, feedback, end, stop } = await setup();
  feedback.hint = "closer";
  await vi.advanceTimersByTimeAsync(1050);
  expect(mic.hint?.()).toBe("closer");
  delete feedback.hint;
  await vi.advanceTimersByTimeAsync(1050);
  expect(mic.hint?.()).toBeUndefined();
  feedback.hint = "room";
  await vi.advanceTimersByTimeAsync(1050);
  expect(mic.hint?.()).toBe("room");
  end();
  await vi.advanceTimersByTimeAsync(0);
  expect(mic.hint?.()).toBeUndefined();
  expect(stop).not.toHaveBeenCalled();
});

it("stops immediately on hiding, even when the song ends in the background", async () => {
  const { mic, stop, setVisible, end } = await setup();
  expect(mic.capture()).toBe("running");
  setVisible(false);
  flush();
  expect(stop).toHaveBeenCalledOnce();
  end();
  await vi.advanceTimersByTimeAsync(4000);
  expect(mic.state()).toBeNull();
  expect(mic.capture()).toBe("idle");
});

it("only keeps a running mic warm during the short gap between songs", async () => {
  const { mic, stop, end } = await setup();
  end();
  await vi.advanceTimersByTimeAsync(100);
  expect(mic.state()?.status).toBe("off");
  expect(stop).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(3000);
  expect(stop).toHaveBeenCalledOnce();
});

it.each([true, false])("stops tracks if WASM fails with pending permission: %s", async (pendingPermission) => {
  const { mic, stop, allow } = await setup({ failedDownload: true, pendingPermission });
  expect(mic.capture()).toBe("unavailable");
  allow();
  await vi.advanceTimersByTimeAsync(0);
  expect(stop).toHaveBeenCalledOnce();
});

it("offers a tap when resume never settles and retries from the gesture", async () => {
  const { mic, unlock } = await setup({ suspended: true });
  await vi.advanceTimersByTimeAsync(501);
  expect(mic.capture()).toBe("needs-tap");
  unlock();
  mic.tap();
  await vi.advanceTimersByTimeAsync(0);
  expect(mic.capture()).toBe("running");
});

it("releases a failed processor and allows retry", async () => {
  const { mic, stop, processor } = await setup();
  processor.dispatchEvent(new Event("processorerror"));
  flush();
  expect(stop).toHaveBeenCalledOnce();
  expect(mic.capture()).toBe("unavailable");
  mic.tap();
  await vi.advanceTimersByTimeAsync(0);
  expect(mic.capture()).toBe("running");
});
