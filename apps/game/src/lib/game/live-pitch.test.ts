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
}));

vi.mock("~/lib/audio/pitch-stream", () => ({
  subscribePitchStream: (listener: NativeListener) => {
    listeners.native.push(listener);
    return () => listeners.native.splice(listeners.native.indexOf(listener), 1);
  },
}));
vi.mock("~/lib/phone-mic", () => ({
  phoneMics: {
    subscribe: (userId: string, listener: PhoneListener) => {
      listeners.phones.set(userId, listener);
      return () => listeners.phones.delete(userId);
    },
  },
}));

const { createLivePitch } = await import("./live-pitch");

describe("createLivePitch", () => {
  it("puts native and phone frames on their players' timelines, in song time", () => {
    // Player 0 and 2 on wired microphones (native 0 and 1), player 1 on a phone.
    const live = createLivePitch({ native: [0, 2], phones: [{ player: 1, userId: "u", quietUntilMs: 0 }] });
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
