import { expect, it } from "vitest";

import { change, labelled, lastDays, scaleFor, toPoints } from "./chart-data";

it("ends today", () => {
  expect(lastDays(7, Date.parse("2026-12-26T23:59:00Z"))).toEqual({ from: "2026-12-20", to: "2026-12-26" });
});

it("makes a point per day, or per whole week for long ranges", () => {
  expect(toPoints("2026-12-25", { now: [1, 2], before: [3, 4] })).toEqual([
    { date: new Date("2026-12-25"), now: 1, before: 3 },
    { date: new Date("2026-12-26"), now: 2, before: 4 },
  ]);
  const weeks = toPoints("2026-01-01", { now: Array(108).fill(1), before: Array(108).fill(2) });
  expect(weeks).toHaveLength(15);
  expect(weeks[1]).toEqual({ date: new Date("2026-01-08"), now: 7, before: 14 });
});

it("picks round steps", () => {
  expect(scaleFor(0)).toEqual({ step: 1, top: 1 });
  expect(scaleFor(7)).toEqual({ step: 2, top: 8 });
  expect(scaleFor(100)).toEqual({ step: 50, top: 100 });
  expect(scaleFor(4321)).toEqual({ step: 2000, top: 6000 });
});

it("labels a few points and compares periods", () => {
  const points = toPoints("2026-12-01", { now: Array(28).fill(1), before: Array(28).fill(1) });
  expect(labelled(points, 7).map((date) => date.getUTCDate())).toEqual([1, 5, 9, 13, 17, 21, 25]);
  expect(change(110, 100)).toBe(10);
  expect(change(5, 0)).toBeNull();
});
