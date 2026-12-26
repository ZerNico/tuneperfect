import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, expect, it } from "vitest";

import { createUpdateOutcome } from "./update-outcome";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-outcome-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

it("says once whether the new version runs", () => {
  const outcome = createUpdateOutcome(dir);
  expect(outcome.take("0.8.0")).toBeUndefined();
  outcome.expect("0.9.0");
  expect(outcome.take("0.9.0")).toBe("worked");
  expect(outcome.take("0.9.0")).toBeUndefined();
  outcome.expect("v0.10.0");
  expect(outcome.take("0.9.0")).toBe("failed");
});

it("never gets in the way of an update", () => {
  const outcome = createUpdateOutcome(path.join(dir, "gone"));
  expect(() => outcome.expect("0.9.0")).not.toThrow();
  expect(() => outcome.forget()).not.toThrow();
  expect(outcome.take("0.9.0")).toBeUndefined();
});
