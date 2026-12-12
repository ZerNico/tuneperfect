import { describe, expect, test } from "bun:test";

import { ContextClock } from "./capture";

describe("ContextClock", () => {
  test("takes the fastest recent delivery as the offset", () => {
    const clock = new ContextClock();
    expect(clock.toLocal(0)).toBeUndefined();
    clock.observe(1000, 5010);
    clock.observe(1010, 5025); // 5 ms slower
    clock.observe(1020, 5024); // 6 ms faster than the first
    expect(clock.toLocal(2000)).toBe(6004);
  });

  test("preserves capture times when 300 ms of worklet messages arrive together", () => {
    const clock = new ContextClock();
    clock.observe(0, 1005);
    for (let sent = 10; sent <= 300; sent += 10) {
      clock.observe(sent, 1305);
      expect(clock.toLocal(sent)).toBe(1005 + sent);
    }
  });

  test("starts over when the audio context signals a suspension", () => {
    const clock = new ContextClock();
    clock.observe(1000, 5010);
    clock.reset();
    expect(clock.toLocal(1010)).toBeUndefined();
    clock.observe(1010, 7020);
    expect(clock.toLocal(1010)).toBe(7020);
  });

  test("forgets deliveries older than a few seconds", () => {
    const clock = new ContextClock();
    clock.observe(0, 4000); // fast, but old by the end
    clock.observe(10_000, 14_010);
    expect(clock.toLocal(10_000)).toBe(14_010);
    clock.observe(20_000, 24_010);
    expect(clock.toLocal(20_000)).toBe(24_010);
  });
});
