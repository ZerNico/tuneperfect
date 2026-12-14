import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({
  log: [] as string[],
  startDelay: 0,
  failNext: false,
}));

vi.mock("~/lib/native/client", () => ({
  native: {
    recording: {
      start: async (options: { microphones: { name: string }[] }) => {
        const name = options.microphones[0]?.name ?? "";
        calls.log.push(`start ${name}`);
        await new Promise((resolve) => setTimeout(resolve, calls.startDelay));
        if (calls.failNext) {
          calls.failNext = false;
          throw new Error("no device");
        }
      },
      stop: async () => {
        calls.log.push("stop");
      },
    },
  },
}));

const { recorder } = await import("./recorder");

const options = (name: string) => ({
  microphones: [{ name, channel: 0, gain: 1, threshold: 0, delay: 0, color: "sky", kind: "wired" as const }],
  playbackEnabled: false,
  playbackVolume: 0,
});

beforeEach(() => {
  calls.log.length = 0;
  calls.startDelay = 0;
  calls.failNext = false;
});

describe("recorder", () => {
  it("starts and stops a lease's recording", async () => {
    const lease = recorder.acquire(options("a"));
    expect(await lease.ready).toBe(true);
    await lease.release();
    expect(calls.log).toEqual(["start a", "stop"]);
  });

  it("an older owner's late release leaves a newer recording running", async () => {
    calls.startDelay = 5;
    const meter = recorder.acquire(options("meter"));
    const round = recorder.acquire(options("round"));
    // The meter is torn down after the round took over.
    await meter.release();
    expect(await meter.ready).toBe(false);
    expect(await round.ready).toBe(true);
    expect(calls.log).toEqual(["start round"]);
    await round.release();
    expect(calls.log).toEqual(["start round", "stop"]);
  });

  it("a release while starting stops once the start is through", async () => {
    calls.startDelay = 5;
    const lease = recorder.acquire(options("a"));
    const released = lease.release();
    expect(await lease.ready).toBe(true);
    await released;
    expect(calls.log).toEqual(["start a", "stop"]);
  });

  it("only the newest of quick successive owners starts, and its release still stops it", async () => {
    calls.startDelay = 5;
    const first = recorder.acquire(options("a"));
    const second = recorder.acquire(options("b"));
    await second.release();
    expect(await first.ready).toBe(false);
    expect(await second.ready).toBe(true);
    await first.release();
    expect(calls.log).toEqual(["start b", "stop"]);
  });

  it("reports a failed start and still lets the next owner start", async () => {
    calls.failNext = true;
    const failing = recorder.acquire(options("a"));
    await expect(failing.ready).rejects.toThrow("no device");
    await failing.release();
    const next = recorder.acquire(options("b"));
    expect(await next.ready).toBe(true);
    await next.release();
    expect(calls.log).toEqual(["start a", "start b", "stop"]);
  });
});
