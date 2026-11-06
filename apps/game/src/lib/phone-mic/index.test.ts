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
  phoneMics.setSinging([], null);
  setConnected(new Set<string>());
  testSettings.setGeneral({ phoneMicrophones: true });
});

describe("phoneMics", () => {
  it("is off until the phone's player sings", () => {
    expect(phoneMics.state("a")).toEqual({ status: "off", color: null, song: null });
    phoneMics.setSinging([{ userId: "a", color: "blue" }], song);
    expect(phoneMics.state("a")).toEqual({ status: "singing", color: "blue", song });
    phoneMics.setSinging([], null);
    expect(phoneMics.state("a").status).toBe("off");
  });

  it("is off for everyone while the setting is", () => {
    phoneMics.setSinging([{ userId: "a", color: "blue" }], song);
    testSettings.setGeneral({ phoneMicrophones: false });
    expect(phoneMics.state("a").status).toBe("off");
  });

  it("knows which phones are connected", () => {
    expect(phoneMics.isConnected("a")).toBe(false);
    setConnected(new Set(["a"]));
    expect(phoneMics.isConnected("a")).toBe(true);
  });

  it("hands frames to subscribers, only from phones that sing", () => {
    const frames: number[][] = [];
    const unsubscribe = createRoot(() => phoneMics.subscribe("a", (time, hz, level) => frames.push([time, hz, level])));
    const data = encodeMicFrames([{ time: 100, hz: 220, level: 0.5 }]);

    phoneMics.receive("a", data, 120);
    expect(frames).toEqual([]);

    phoneMics.setSinging([{ userId: "a", color: "blue" }], song);
    phoneMics.receive("a", data, 120);
    expect(frames).toEqual([[100, 220, 0.5]]);

    unsubscribe();
    phoneMics.receive("a", data, 130);
    expect(frames).toHaveLength(1);
  });
});
