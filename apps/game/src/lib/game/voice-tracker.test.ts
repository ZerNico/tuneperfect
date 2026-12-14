import { describe, expect, it, vi } from "vitest";

vi.mock("~/stores/round", () => ({ roundStore: {} }));

const { phraseIndexAt } = await import("./voice-tracker");

describe("phraseIndexAt", () => {
  const phrases = [{ disappearBeat: 10 }, { disappearBeat: 20 }, { disappearBeat: 30 }];

  it("is the first phrase that hasn't disappeared", () => {
    expect(phraseIndexAt(phrases, -5)).toBe(0);
    expect(phraseIndexAt(phrases, 9.9)).toBe(0);
    expect(phraseIndexAt(phrases, 10)).toBe(1);
    expect(phraseIndexAt(phrases, 25)).toBe(2);
  });

  it("is past the last phrase once all are over", () => {
    expect(phraseIndexAt(phrases, 30)).toBe(3);
    expect(phraseIndexAt([], 0)).toBe(0);
  });

  it("lands on the right phrase after a seek either way", () => {
    expect(phraseIndexAt(phrases, 29)).toBe(2);
    expect(phraseIndexAt(phrases, 11)).toBe(1);
    expect(phraseIndexAt(phrases, 0)).toBe(0);
  });

  it("finds the first phrase still shown when a file's phrases don't disappear in order", () => {
    const unordered = [{ disappearBeat: 100 }, { disappearBeat: 80 }, { disappearBeat: 200 }];
    expect(phraseIndexAt(unordered, 90)).toBe(0);
    expect(phraseIndexAt(unordered, 150)).toBe(2);
    expect(phraseIndexAt(unordered, 250)).toBe(3);
  });
});
