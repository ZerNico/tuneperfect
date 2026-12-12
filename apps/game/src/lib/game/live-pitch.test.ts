import { describe, expect, it, vi } from "vitest";

import { PHONE_STREAM_TIMEOUT_MS, STREAM_TIMEOUT_MS } from "./score-loop";

type NativeListener = (
  batch: { sentAt: number; frames: { mic: number; time: number; hz: number; level: number }[] },
  receivedAt: number,
) => void;
type PhoneListener = (time: number, hz: number, level: number, receivedAt: number) => void;

const listeners = vi.hoisted(() => ({
  native: [] as NativeListener[],
  phones: new Map<string, PhoneListener>(),
  delays: new Map<string, number>(),
}));

vi.mock("~/lib/audio/pitch-stream", () => ({
  subscribePitchStream: (listener: NativeListener) => {
    listeners.native.push(listener);
    return () => listeners.native.splice(listeners.native.indexOf(listener), 1);
  },
}));
vi.mock("~/lib/phone-mic", () => ({
  phoneMics: {
    delay: (userId: string) => listeners.delays.get(userId),
    subscribe: (userId: string, listener: PhoneListener) => {
      listeners.phones.set(userId, listener);
      return () => listeners.phones.delete(userId);
    },
  },
}));

const { createLivePitch } = await import("./live-pitch");

describe("createLivePitch", () => {
  it("takes each phone's delay at song start and adjusts it without rewinding the scoring clock", () => {
    const live = createLivePitch({
      native: [0],
      phones: [
        { player: 1, userId: "a", quiet: [], notes: [] },
        { player: 2, userId: "b", quiet: [], notes: [] },
      ],
    });
    listeners.delays.set("a", 0);
    live.frame(0, 0, true);
    expect(live.phoneDelay?.(0)).toBeUndefined();
    expect(live.phoneDelay?.(1)).toBe(0);
    expect(live.phoneDelay?.(2)).toBe(200);
    listeners.delays.set("a", 500);
    let previous = 0;
    for (let t = 10; t <= 2000; t += 10) {
      live.frame(t, t, true);
      const now = t - live.phoneDelay!(1)!;
      expect(now).toBeGreaterThan(previous);
      previous = now;
    }
    expect(live.phoneDelay?.(1)).toBe(500);
    listeners.delays.delete("a");
    live.frame(2010, 2010, true);
    expect(live.phoneDelay?.(1)).toBe(500);
    listeners.delays.set("a", 100);
    live.frame(2110, 2110, true);
    expect(live.phoneDelay?.(1)).toBe(475);
    expect(live.phoneDelay?.(2)).toBe(200);
    live.frame(2120, 8000, true);
    expect(live.phoneDelay?.(1)).toBe(100);
    live.dispose();
    listeners.delays.clear();
  });

  it("resets the gate and its note cursor after a seek and ignores late frames from the old timeline", () => {
    const live = createLivePitch({
      native: [],
      phones: [{ player: 0, userId: "singer", quiet: [[-Infinity, 5000]], notes: [[5000, 9000]] }],
    });
    const send = listeners.phones.get("singer")!;
    live.frame(0, 4000, true);
    for (let t = 0; t < 1000; t += 10) send(t, 220, 0.04, t);
    send(1020, 220, 0.05, 1020);
    expect(live.timeline(0)?.latest()?.hz).toBe(-1);
    live.frame(1100, 5000, true);
    live.frame(1200, 10000, true);
    send(1210, 220, 0.05, 1210);
    expect(live.timeline(0)?.latest()?.hz).toBe(220);
    live.frame(1300, 5300, true);
    send(1220, 220, 0.45, 1310);
    expect(live.timeline(0)?.size).toBe(0);
    send(1310, 220, 0.04, 1320);
    send(1320, 220, 0.02, 1330);
    expect(live.timeline(0)?.latest()?.hz).toBe(220);
    live.dispose();
  });

  it("puts native and phone frames on their players' timelines, in song time", () => {
    // Player 0 and 2 on wired microphones (native 0 and 1), player 1 on a phone.
    const live = createLivePitch({ native: [0, 2], phones: [{ player: 1, userId: "u", quiet: [], notes: [] }] });
    // Song time 5000 at performance time 1000, playing.
    live.frame(1000, 5000, true);
    live.frame(1010, 5010, true);

    listeners.native[0]!({ sentAt: 1010, frames: [{ mic: 1, time: 1005, hz: 330, level: 0.3 }] }, 1010);
    listeners.phones.get("u")!(1008, 220, 0.5, 1050);

    expect(live.timeline(2)?.latest()).toEqual({ time: 5005, hz: 330, level: expect.closeTo(0.3) });
    expect(live.timeline(1)?.latest()).toEqual({ time: 5008, hz: 220, level: 0.5 });
    expect(live.timeline(0)).toBeUndefined();

    expect(live.timeout(1)).toBe(PHONE_STREAM_TIMEOUT_MS);
    expect(live.timeout(0)).toBe(STREAM_TIMEOUT_MS);

    live.dispose();
    expect(listeners.native).toHaveLength(0);
    expect(listeners.phones.size).toBe(0);
  });
});
