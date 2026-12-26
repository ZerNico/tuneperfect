import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { describeError } from "@tuneperfect/error-report";
import * as esbuild from "esbuild";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createSourceMaps } from "./source-maps";

let dir: string;
beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "tp-maps-"));
  await fs.mkdir(path.join(dir, "src/lib"), { recursive: true });
  await fs.writeFile(
    path.join(dir, "src/lib/round.ts"),
    [
      "interface Round {",
      "  players: string[];",
      "}",
      "",
      "export function start(round?: Round) {",
      "  return round!.players;",
      "}",
    ].join("\n"),
  );
  await esbuild.build({
    entryPoints: [path.join(dir, "src/lib/round.ts")],
    outfile: path.join(dir, "assets/index-DYLbSxFv.js"),
    format: "cjs",
    sourcemap: "external",
  });
});
afterAll(() => fs.rm(dir, { recursive: true, force: true }));

it("names the original file and line of a bundled error", async () => {
  const code = await fs.readFile(path.join(dir, "assets/index-DYLbSxFv.js"), "utf8");
  const line = code.split("\n").findIndex((text) => text.includes("round.players")) + 1;
  const stack = [
    "TypeError: x",
    `    at start (app://tuneperfect/assets/index-DYLbSxFv.js:${line}:10)`,
    "    at other (app://tuneperfect/assets/gone-DYLbSxFv.js:3:4)",
  ].join("\n");

  const resolve = await createSourceMaps({ assets: path.join(dir, "assets"), "dist-electron": dir })(stack);
  expect(describeError({ name: "TypeError", stack }, resolve).frames).toEqual([
    { name: "start", file: "src/lib/round.ts", line: 6 },
    { name: "other", file: "assets/gone-DYLbSxFv.js", line: 3 },
  ]);
});
