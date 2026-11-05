import { encodeMicFrames } from "@tuneperfect/webrtc/contracts/game";
import { createRoot, createSignal } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";

const settings = vi.hoisted(() => ({ phoneMicrophones: true, microphones: [] as { color: string }[] }));
const [connected, setConnected] = createSignal<ReadonlySet<string>>(new Set());

vi.mock("~/stores/settings", async () => {
  const { createSignal } = await import("solid-js");
  const [general, setGeneral] = createSignal({ phoneMicrophones: settings.phoneMicrophones });
  const [microphones, setMicrophones] = createSignal(settings.microphones);
  return {
    MAX_MICROPHONES: 4,
    settingsStore: { general, microphones },
    testSettings: { setGeneral, setMicrophones },
  };
});

const { phoneMics } = await import("./index");
const { testSettings } = (await import("~/stores/settings")) as unknown as {
  testSettings: {
    setGeneral: (general: { phoneMicrophones: boolean }) => void;
    setMicrophones: (microphones: { color: string }[]) => void;
  };
};
// oxlint-disable-next-line solid/reactivity -- read inside the store's memos
phoneMics.setConnectedSource((userId) => connected().has(userId));

const reset = () => {
  for (const userId of ["a", "b", "c", "d", "e"]) phoneMics.set(userId, false);
  phoneMics.setSinging([]);
  setConnected(new Set<string>());
  testSettings.setGeneral({ phoneMicrophones: true });
  testSettings.setMicrophones([]);
};
afterEach(reset);

describe("phoneMics", () => {
  it("makes a connected phone that asked a microphone, with a colour", () => {
    setConnected(new Set(["a"]));
    expect(phoneMics.state("a")).toEqual({ status: "off", color: null });
    phoneMics.set("a", true);
    expect(phoneMics.state("a")).toEqual({ status: "ready", color: "sky" });
    expect(phoneMics.active()).toEqual(["a"]);
  });

  it("is off for everyone while the setting is", () => {
    setConnected(new Set(["a"]));
    phoneMics.set("a", true);
    testSettings.setGeneral({ phoneMicrophones: false });
    expect(phoneMics.state("a").status).toBe("disabled");
    expect(phoneMics.active()).toEqual([]);
  });

  it("shares the player spots with the wired microphones and skips their colours", () => {
    testSettings.setMicrophones([{ color: "sky" }, { color: "red" }]);
    setConnected(new Set(["a", "b", "c"]));
    for (const userId of ["a", "b", "c"]) phoneMics.set(userId, true);
    expect(phoneMics.active()).toEqual(["a", "b"]);
    expect(phoneMics.state("a")).toEqual({ status: "ready", color: "blue" });
    expect(phoneMics.state("b")).toEqual({ status: "ready", color: "green" });
    expect(phoneMics.state("c")).toEqual({ status: "full", color: null });

    // A spot frees up: the next in line gets it.
    phoneMics.set("a", false);
    expect(phoneMics.active()).toEqual(["b", "c"]);
  });

  it("keeps a phone's place and colour when it says it's on again (a reconnect)", () => {
    testSettings.setMicrophones([{ color: "sky" }, { color: "red" }]);
    setConnected(new Set(["a", "b", "c"]));
    for (const userId of ["a", "b", "c"]) phoneMics.set(userId, true);
    phoneMics.set("a", true);
    expect(phoneMics.active()).toEqual(["a", "b"]);
    expect(phoneMics.state("a").color).toBe("blue");
    expect(phoneMics.state("c").status).toBe("full");
  });

  it("gives a singer's spot priority over a phone waiting before it", () => {
    testSettings.setMicrophones([{ color: "sky" }, { color: "red" }, { color: "blue" }]);
    setConnected(new Set(["a", "b"]));
    phoneMics.set("a", true);
    phoneMics.set("b", true);
    // "b" got the spot while "a" was away, then "a" comes back during the song.
    phoneMics.setSinging(["b"]);
    expect(phoneMics.active()).toEqual(["b"]);
    expect(phoneMics.state("a").status).toBe("full");
  });

  it("keeps colours stable when an earlier phone leaves", () => {
    setConnected(new Set(["a", "b"]));
    phoneMics.set("a", true);
    phoneMics.set("b", true);
    expect(phoneMics.state("b").color).toBe("red");
    phoneMics.set("a", false);
    expect(phoneMics.state("b").color).toBe("red");
  });

  it("keeps a singing phone through a dropout, but not one that's only set up", () => {
    setConnected(new Set(["a", "b"]));
    phoneMics.set("a", true);
    phoneMics.set("b", true);
    phoneMics.setSinging(["a"]);
    setConnected(new Set<string>());
    expect(phoneMics.state("a").status).toBe("singing");
    expect(phoneMics.active()).toEqual(["a"]);
  });

  it("hands frames to subscribers, only from phones that are on", () => {
    const frames: number[][] = [];
    const unsubscribe = createRoot(() => phoneMics.subscribe("a", (time, hz, level) => frames.push([time, hz, level])));
    const data = encodeMicFrames([{ time: 100, hz: 220, level: 0.5 }]);

    phoneMics.receive("a", data, 120);
    expect(frames).toEqual([]);

    setConnected(new Set(["a"]));
    phoneMics.set("a", true);
    phoneMics.receive("a", data, 120);
    expect(frames).toEqual([[100, 220, 0.5]]);

    unsubscribe();
    phoneMics.receive("a", data, 130);
    expect(frames).toHaveLength(1);
  });
});
