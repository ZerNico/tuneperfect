import * as v from "valibot";
import { describe, expect, it } from "vitest";

import { settingsStoreSchema } from "./settings-schema";

const mic = { kind: "wired", name: "Mic", channel: 1, color: "red", delay: 120, gain: 2, threshold: 3 };

describe("settingsStoreSchema", () => {
  it("fills a missing file with defaults", () => {
    const result = v.parse(settingsStoreSchema, {});
    expect(result.general.language).toBe("en");
    expect(result.volume.preview).toBe(0.5);
    expect(result.microphones).toEqual([]);
    expect(result.songs.paths).toEqual([]);
  });

  it("resets only the broken field, keeping microphones and song folders", () => {
    const result = v.parse(settingsStoreSchema, {
      general: { language: 42, difficulty: "hard" },
      microphones: [mic],
      songs: { paths: ["/songs"] },
    });
    expect(result.general.language).toBe("en");
    expect(result.general.difficulty).toBe("hard");
    expect(result.microphones).toEqual([mic]);
    expect(result.songs.paths).toEqual(["/songs"]);
  });

  it("drops a broken microphone but keeps the others", () => {
    const result = v.parse(settingsStoreSchema, { microphones: [{ channel: 0 }, mic, "nonsense"] });
    expect(result.microphones).toEqual([mic]);
  });

  it("reads a microphone without a kind as wired, and keeps phone slots", () => {
    const result = v.parse(settingsStoreSchema, {
      microphones: [
        { name: "Old mic" },
        { kind: "phone", name: "", color: "pink", delay: 480 },
        { kind: "phone", color: "blue" },
      ],
    });
    expect(result.microphones[0]?.kind).toBe("wired");
    expect(result.microphones.slice(1)).toEqual([
      { kind: "phone", color: "pink" },
      { kind: "phone", color: "blue" },
    ]);
  });

  it("fills missing microphone fields", () => {
    const result = v.parse(settingsStoreSchema, { microphones: [{ name: "Old mic" }] });
    expect(result.microphones).toEqual([
      { kind: "wired", name: "Old mic", channel: 0, color: "sky", delay: 0, gain: 1, threshold: 1 },
    ]);
  });

  it("replaces a section of the wrong type with its defaults", () => {
    const result = v.parse(settingsStoreSchema, { volume: "loud", songs: null });
    expect(result.volume.master).toBe(1);
    expect(result.songs.paths).toEqual([]);
  });

  it("keeps the singing view and falls back to classic", () => {
    expect(v.parse(settingsStoreSchema, {}).general.singingView).toBe("classic");
    expect(v.parse(settingsStoreSchema, { general: { singingView: "scrolling" } }).general.singingView).toBe(
      "scrolling",
    );
    expect(v.parse(settingsStoreSchema, { general: { singingView: "sideways" } }).general.singingView).toBe("classic");
  });
});
