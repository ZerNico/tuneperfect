import { encodeMicFrames } from "@tuneperfect/webrtc/contracts/game";
import { createRoot, createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";

const [connected, setConnected] = createSignal<ReadonlySet<string>>(new Set());

vi.mock("~/stores/settings", async () => {
  const { createSignal } = await import("solid-js");
  const [general, setGeneral] = createSignal({ phoneMicrophones: true });
  return {
    MAX_MICROPHONES: 4,
    settingsStore: { general },
    testSettings: { setGeneral },
  };
});

const { phoneMics } = await import("./index");
const { testSettings } = (await import("~/stores/settings")) as unknown as {
  testSettings: { setGeneral: (general: { phoneMicrophones: boolean }) => void };
};
// oxlint-disable-next-line solid/reactivity -- read inside the store's memos
phoneMics.setConnectedSource((userId) => connected().has(userId));

const song = { title: "Song", artist: "Artist" };

afterEach(() => {
  phoneMics.pick([], null);
  phoneMics.setSinging([], null);
  setConnected(new Set<string>());
  testSettings.setGeneral({ phoneMicrophones: true });
});

describe("phoneMics", () => {
  it("is off until the game picks the phone's player", () => {
    expect(phoneMics.state("a")).toEqual({ status: "off", color: null, song: null });
    phoneMics.pick([{ userId: "a", color: "blue" }], song);
    expect(phoneMics.state("a")).toEqual({ status: "picked", color: "blue", song });
    phoneMics.pick([], null);
    expect(phoneMics.state("a").status).toBe("off");
  });

  it("sings while a round runs, whatever the setup picked", () => {
    phoneMics.pick([{ userId: "a", color: "blue" }], song);
    phoneMics.setSinging([{ userId: "a", color: "red" }], { title: "Other", artist: "" });
    expect(phoneMics.state("a")).toEqual({ status: "singing", color: "red", song: { title: "Other", artist: "" } });
    // The setup screen lets go when the round starts: the phone keeps singing.
    phoneMics.pick([], null);
    expect(phoneMics.state("a").status).toBe("singing");
  });

  it("is off for everyone while the setting is", () => {
    phoneMics.pick([{ userId: "a", color: "blue" }], song);
    testSettings.setGeneral({ phoneMicrophones: false });
    expect(phoneMics.state("a").status).toBe("off");
  });

  it("tells a spot whether the phone is there and hears its singer", () => {
    phoneMics.pick([{ userId: "a", color: "blue" }], song);
    expect(phoneMics.status("a")).toBe("offline");

    setConnected(new Set(["a"]));
    expect(phoneMics.status("a")).toBe("waiting");

    phoneMics.report("a", "needs-tap");
    expect(phoneMics.status("a")).toBe("needs-tap");
  });

  it("ignores reports from phones that aren't microphones", () => {
    setConnected(new Set(["a"]));
    phoneMics.report("a", "denied");
    phoneMics.pick([{ userId: "a", color: "blue" }], song);
    expect(phoneMics.status("a")).toBe("waiting");
  });

  it("hands frames to subscribers, only from phones that are microphones", () => {
    const frames: number[][] = [];
    const unsubscribe = createRoot(() => phoneMics.subscribe("a", (time, hz, level) => frames.push([time, hz, level])));
    const data = encodeMicFrames([{ time: 100, hz: 220, level: 0.5 }]);

    phoneMics.receive("a", data, 120);
    expect(frames).toEqual([]);

    phoneMics.pick([{ userId: "a", color: "blue" }], song);
    phoneMics.receive("a", data, 120);
    expect(frames).toEqual([[100, 220, 0.5]]);

    unsubscribe();
    phoneMics.receive("a", data, 130);
    expect(frames).toHaveLength(1);
  });
});
