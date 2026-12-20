/** Requests made during a scan buy one more scan, even if the current one fails. While a
 * round holds the library, neither new work nor completed results may reach it. This law
 * controls manual completion. A separate clock law checks settling, focus and stop without real I/O. */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import * as fc from "fast-check";
import { vi } from "vitest";

import { createRescanScheduler } from "~/lib/ultrastar/rescan-scheduler";

type Action = "request" | "hold" | "release" | "success" | "failure";
const action = fc.constantFrom<Action>("request", "hold", "release", "success", "failure");
const retry: Action[] = ["request", "request", "request", "failure", "success"];
const held: Action[] = ["request", "hold", "hold", "request", "success", "release", "release", "success"];

// Number each request. A scan covers all tickets issued by its start, not any issued later.
// A successful scan is visible when no holds remain. Failure never replaces earlier results.
function model(history: Action[]) {
  let tickets = 0;
  let covered = 0;
  let holds = 0;
  let starts = 0;
  const completed: number[] = [];
  const errors: number[] = [];
  let visible: number[] = [];
  return history.map((step) => {
    if (step === "request") tickets++;
    if (step === "hold") holds++;
    if (step === "release" && holds) holds--;
    const busy = () => starts > completed.length + errors.length;
    if (busy() && step === "success") completed.push(starts);
    if (busy() && step === "failure") errors.push(starts);
    if (!holds) {
      visible = [...completed];
      if (!busy() && covered < tickets) {
        starts++;
        covered = tickets;
      }
    }
    return { starts, active: Number(busy()), visible, errors: [...errors] };
  });
}

async function run(history: Action[]) {
  const active: ReturnType<typeof Promise.withResolvers<number>>[] = [];
  const visible: number[] = [];
  const errors: number[] = [];
  const releases: (() => void)[] = [];
  let starts = 0;
  const scheduler = createRescanScheduler<number>({
    run: () => {
      starts++;
      const job = Promise.withResolvers<number>();
      active.push(job);
      return job.promise;
    },
    apply: (ids) => visible.push(...ids),
    onError: (id) => errors.push(Number(id)),
    isPending: () => false,
    interval: 60_000,
    retry: 2_000,
    minGap: 10_000,
  });
  const trace = [];
  // Extra releases and completions with nothing in flight are no-ops. No automatic
  // timer is started. Let each settled promise and its follow-up run before observing.
  for (const step of history) {
    if (step === "request") void scheduler.request();
    if (step === "hold") releases.push(scheduler.hold());
    if (step === "release") releases.pop()?.();
    if (step === "success") active.shift()?.resolve(starts);
    if (step === "failure") active.shift()?.reject(starts);
    await new Promise<void>((resolve) => setImmediate(resolve));
    trace.push({ starts, active: active.length, visible: [...visible], errors: [...errors] });
  }
  return trace;
}

oracleProperty<Action[], ReturnType<typeof model>>({
  id: "rescan-requests",
  owns: ["apps/game/src/lib/ultrastar/rescan-scheduler.ts#createRescanScheduler"],
  law: {
    statement:
      "One active scan. Coalesce newer requests without losing them on failure. Hold results and follow-ups until the last release.",
    authority: "RescanScheduler.request and hold contracts and the queueing examples in rescan-scheduler.test.ts.",
    limits:
      "Manual requests with controlled promise completions, no polling timer, throttle, native scanning or parsing.",
  },
  histories: {
    arbitrary: fc.array(action, { minLength: 1, maxLength: 24 }),
    runs: 60,
    fixedSeeds: [142],
    states: ["follow-up after failure", "held result"],
    constructed: [
      { name: "retry", enters: ["follow-up after failure"], build: (steps) => [...retry, ...steps].slice(0, 24) },
      { name: "nested holds", enters: ["held result"], build: (steps) => [...held, ...steps].slice(0, 24) },
    ],
    fixed: [
      { name: "retry", history: retry },
      { name: "held", history: held },
    ],
  },
  model,
  reached(history, trace) {
    const rows = trace[0]?.value as ReturnType<typeof model>;
    const states = new Set<string>();
    for (const [i, row] of rows.entries()) {
      if (history[i] === "failure" && row.active && row.errors.length) states.add("follow-up after failure");
      if (history[i] === "success" && row.starts > row.errors.length + row.visible.length + row.active)
        states.add("held result");
    }
    return states;
  },
  async driver(history, observe) {
    observe("scan log", await run(history));
  },
  check: (_, trace, expected) => differs("scan log", "requests", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "publishes before release",
      history: { fixed: "held" },
      law: "requests",
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => {
          const rows = structuredClone(value as ReturnType<typeof model>);
          rows[4]!.visible = [1];
          return { checkpoint, value: rows };
        }),
    },
  ],
});

// Focus the window at 9,999 and 10,000 ms after the first regular poll following a copy.
const cadence = [
  { pending: 0, focusAt: 70 },
  { pending: 2, focusAt: 76 },
  { pending: 7, focusAt: 252 },
];
oracleProperty({
  id: "rescan-cadence",
  owns: ["apps/game/src/lib/ultrastar/rescan-scheduler.ts#createRescanScheduler"],
  law: {
    statement:
      "While a copy settles, double the retry from 2 seconds up to 60. A settled scan resets backoff. Focus waits 10 seconds, stop cancels polling.",
    authority:
      "The library timing settings in stores/songs.tsx and the backoff and focus examples in rescan-scheduler.test.ts.",
    limits: "Immediate successful scans, fixed pending streaks and a fake clock. No OS or native timing.",
  },
  histories: cadence,
  label: ({ pending }) => `${pending} pending scans`,
  model: ({ pending, focusAt }) => {
    // Cumulative seconds from the first request, including the 60 s cap.
    const scans = [0, 2, 6, 14, 30, 62, 122, 182].slice(0, pending + 1);
    return [...scans, scans.at(-1)! + 60, focusAt, focusAt + 2];
  },
  async driver({ pending, focusAt }, observe) {
    vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
    const starts: number[] = [];
    let copying = false;
    const scheduler = createRescanScheduler({
      interval: 60_000,
      retry: 2_000,
      minGap: 10_000,
      run: async () => {
        starts.push(performance.now() / 1000);
        return copying || starts.length <= pending;
      },
      apply: () => {},
      isPending: (value) => value,
      onError: (error) => {
        throw error;
      },
    });
    try {
      scheduler.start();
      void scheduler.request();
      await vi.advanceTimersByTimeAsync(focusAt * 1000 - 1);
      copying = true;
      void scheduler.request({ throttle: true });
      await vi.advanceTimersByTimeAsync(1);
      void scheduler.request({ throttle: true });
      await vi.advanceTimersByTimeAsync(2_000);
      scheduler.stop();
      await vi.advanceTimersByTimeAsync(60_000);
      observe("scan times", starts);
    } finally {
      vi.useRealTimers();
    }
  },
  check: (_, trace, expected) => differs("scan times", "cadence", trace[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "retries a second copy too late",
      history: { enumerated: 1 },
      law: "cadence",
      corrupt: (trace) =>
        trace.map(({ checkpoint, value }) => ({ checkpoint, value: [...(value as number[]).slice(0, -1), 80] })),
    },
  ],
});
