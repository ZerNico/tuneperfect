import { encodeMicFrames } from "@tuneperfect/webrtc/contracts/game";
import { createRoot, createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setReportSink } from "~/lib/report";

const [connected, setConnectedSignal] = createSignal<ReadonlySet<string>>(new Set());
// Signal writes show after a flush; the store reads its own state right away.
const setConnected = (ids: ReadonlySet<string>) => {
  setConnectedSignal(ids);
  flush();
};

const { phoneMics, watchPhoneMic } = await import("./index");
// oxlint-disable-next-line solid/reactivity -- read inside the store's memos
phoneMics.setConnectedSource((userId) => connected().has(userId));

const song = { title: "Song", artist: "Artist" };

afterEach(() => {
  phoneMics.setSinging([], null);
  setConnected(new Set<string>());
  vi.useRealTimers();
});

describe("phoneMics", () => {
  it("is off until the phone's player sings", () => {
    expect(phoneMics.state("a")).toEqual({ status: "off", color: null, song: null });
    phoneMics.setSinging([{ userId: "a", color: "blue" }], song);
    expect(phoneMics.state("a")).toEqual({ status: "singing", color: "blue", song });
    phoneMics.setSinging([], null);
    expect(phoneMics.state("a").status).toBe("off");
  });

  it("lets an older round's release leave a newer round's phones singing", () => {
    const first = phoneMics.setSinging([{ userId: "a", color: "blue" }], song);
    phoneMics.setSinging([{ userId: "b", color: "pink" }], song);
    first();
    expect(phoneMics.state("a").status).toBe("off");
    expect(phoneMics.state("b").status).toBe("singing");
  });

  it("follows the connection source as a function, not as a derived value", () => {
    expect(typeof phoneMics.isConnected).toBe("function");
    expect(phoneMics.isConnected("nobody")).toBe(false);
  });

  it("keeps timing with each connected phone, not the player or the slot", async () => {
    const first = watchPhoneMic("a");
    const other = watchPhoneMic("b");
    await first.next();
    await other.next();
    phoneMics.sync("a", { status: "idle", delayMs: 0 });
    phoneMics.sync("b", "running");
    expect(phoneMics.delay("a")).toBe(0);
    expect(phoneMics.delay("b")).toBe(200);
    phoneMics.setSinging([{ userId: "a", color: "pink" }], song);
    phoneMics.sync("a", { status: "running", delayMs: 370 });
    expect(phoneMics.delay("a")).toBe(370);
    const replacement = watchPhoneMic("a");
    await replacement.next();
    await first.return(undefined);
    expect(phoneMics.delay("a")).toBe(200);
    await replacement.return(undefined);
    await other.return(undefined);
    expect(phoneMics.delay("a")).toBeUndefined();
  });

  it("requires both an open mic channel and a current watch, including across reconnects", async () => {
    setConnected(new Set(["a"]));
    expect(phoneMics.isConnected("a")).toBe(false);
    const old = watchPhoneMic("a");
    await old.next();
    expect(phoneMics.isConnected("a")).toBe(true);
    setConnected(new Set<string>());
    expect(phoneMics.isConnected("a")).toBe(false);
    const current = watchPhoneMic("a");
    await current.next();
    setConnected(new Set(["a"]));
    await old.return(undefined);
    expect(phoneMics.isConnected("a")).toBe(true);
    await current.return(undefined);
    expect(phoneMics.isConnected("a")).toBe(false);
  });

  it("waits for valid frames, exposes permission errors and recovers after a stall", async () => {
    vi.useFakeTimers();
    const watch = watchPhoneMic("a");
    await watch.next();
    setConnected(new Set(["a"]));
    phoneMics.setSinging([{ userId: "a", color: "sky" }], song);
    const problem = () => phoneMics.problem("a");
    for (const status of ["needs-tap", "denied", "unavailable"] as const) {
      phoneMics.sync("a", status);
      vi.advanceTimersByTime(250);
      expect(problem()).toBe(status);
    }
    phoneMics.sync("a", "running");
    phoneMics.receive("a", new ArrayBuffer(7), performance.now());
    vi.advanceTimersByTime(250);
    expect(problem()).toBe("starting");
    const data = encodeMicFrames([{ time: 100, hz: -1, level: 0 }]);
    phoneMics.receive("a", data, performance.now());
    vi.advanceTimersByTime(250);
    expect(problem()).toBeUndefined();
    vi.advanceTimersByTime(1250);
    expect(problem()).toBe("unavailable");
    phoneMics.receive("a", data, performance.now());
    vi.advanceTimersByTime(250);
    expect(problem()).toBeUndefined();
    phoneMics.setSinging([{ userId: "a", color: "sky" }], song);
    expect(problem()).toBe("starting");
    await watch.return(undefined);
    expect(problem()).toBe("offline");
  });

  it("returns only the current round's room threshold", () => {
    const first = phoneMics.subscribe(
      "a",
      () => {},
      () => ({ threshold: 0.04, hint: "closer" }),
    );
    const next = phoneMics.subscribe(
      "a",
      () => {},
      () => ({ threshold: 0.08, hint: "room" }),
    );
    first();
    expect(phoneMics.sync("a")).toMatchObject({ threshold: 0.08, hint: "room" });
    expect(phoneMics.sync("b").hint).toBeUndefined();
    next();
    expect(phoneMics.sync("a").threshold).toBeUndefined();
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

  it("counts how each phone did once the song is over", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
    const counted: string[] = [];
    setReportSink({ count: (key) => counted.push(key.join(" ")) });
    const singers = ["good", "gone", "denied", "silent", "away"].map((userId) => ({ userId, color: "blue" }));
    for (const id of ["good", "gone", "denied", "silent"]) await watchPhoneMic(id).next();
    const sing = (id: string) =>
      phoneMics.receive(id, encodeMicFrames([{ time: 0, hz: 440, level: 0.5 }]), performance.now());

    phoneMics.setSinging(singers, song);
    phoneMics.sync("denied", "denied");
    sing("gone");
    for (let second = 0; second < 5; second++) {
      sing("good");
      vi.advanceTimersByTime(900);
    }
    expect(counted).toEqual([]);
    phoneMics.setSinging([], null);
    expect(counted).toEqual([
      "phones.microphone worked",
      "phones.stay worked",
      "phones.microphone worked",
      "phones.stay failed",
      "phones.microphone denied",
      "phones.microphone failed",
    ]);

    // Left before the phones had a chance to start.
    phoneMics.setSinging(singers, song);
    phoneMics.setSinging([], null);
    expect(counted).toHaveLength(6);
    setReportSink({});
  });
});
