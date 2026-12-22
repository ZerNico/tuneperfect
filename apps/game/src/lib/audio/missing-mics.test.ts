import { beforeEach, describe, expect, it, vi } from "vitest";

const notify = vi.fn<(options: { message: string; intent: string }) => void>();
let emit: (missing: number[]) => void;

vi.mock("~/lib/toast", () => ({ notify }));
vi.mock("~/lib/i18n", () => ({ t: (key: string, { name }: { name: string }) => `${key} ${name}` }));
vi.mock("~/lib/native/client", () => ({
  native: {
    recording: {
      missing: async () =>
        new ReadableStream<number[]>({
          start: (controller) => {
            emit = (missing) => controller.enqueue(missing);
          },
        }),
    },
  },
}));

const { watchMissingMics } = await import("./missing-mics");

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("watchMissingMics", () => {
  beforeEach(() => notify.mockClear());

  it("says once per device when it drops out and when it's back", async () => {
    const changes: (readonly number[])[] = [];
    const stop = watchMissingMics(["USB Mic", "USB Mic", "Headset"], (missing) => changes.push(missing));
    await settle();

    for (const missing of [[], [0, 1], [0, 1, 2], [2]]) emit(missing);
    await settle();
    expect(notify.mock.calls.map(([options]) => `${options.intent}: ${options.message}`)).toEqual([
      "warning: game.microphone.lost USB Mic",
      "warning: game.microphone.lost Headset",
      "success: game.microphone.back USB Mic",
    ]);
    expect(changes).toEqual([[], [0, 1], [0, 1, 2], [2]]);

    // The round is over: the recording ending isn't news.
    stop();
    emit([]);
    await settle();
    expect(notify).toHaveBeenCalledTimes(3);
  });
});
