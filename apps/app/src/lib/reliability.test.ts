import { expect, it } from "vitest";

import { attention, rate, sortReliability } from "./reliability";

const row = (event: string, worked: number, failed: number, before = { worked: 0, failed: 0 }) => ({
  event,
  worked,
  failed,
  before,
});

it("says nothing with too few tries", () => {
  expect(rate({ worked: 0, failed: 0 })).toBeNull();
  expect(rate({ worked: 20, failed: 9 })).toBeNull();
  expect(rate({ worked: 15, failed: 15 })).toBe(0.5);
});

it("puts the worst first and what can't be judged last", () => {
  const rows = [row("few", 1, 9), row("good", 99, 1), row("bad", 50, 50), row("none", 0, 0)];
  expect(sortReliability(rows).map(({ event }) => event)).toEqual(["bad", "good", "few", "none"]);
});

it("points at what works badly or got clearly worse", () => {
  const rows = [
    row("bad", 80, 20),
    row("few", 0, 10),
    row("worse", 93, 7, { worked: 99, failed: 1 }),
    row("slightly worse", 96, 4, { worked: 99, failed: 1 }),
    row("few before", 93, 7, { worked: 10, failed: 0 }),
  ];
  expect(attention(rows).map(({ event }) => event)).toEqual(["bad", "worse"]);
});
