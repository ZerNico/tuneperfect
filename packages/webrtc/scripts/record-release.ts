/**
 * Saves example messages of a released game's contract in `released/<tag>.json`, which `src/contracts/released.test.ts`
 * checks today's contract against. Run it once after a release: `bun run record-release v0.6.0`.
 */
import fs from "node:fs";
import path from "node:path";

import { $ } from "bun";

import { routes } from "./contract";
import { messages } from "./samples";

const tag = Bun.argv[2];
if (!tag || !/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error("Usage: bun run record-release v1.2.3");

const root = path.resolve(import.meta.dir, "..");
const repository = path.resolve(root, "../..");
// Inside the package, so the old contract finds its imports.
const dir = fs.mkdtempSync(path.join(root, ".release-"));
try {
  await $`git -C ${repository} archive ${tag} packages/webrtc/src/contracts | tar -x -C ${dir}`;
  const released = path.join(dir, "packages/webrtc/src/contracts/game.ts");
  const { gameContract } = (await import(released)) as { gameContract: object };

  const recorded = Object.fromEntries(
    [...routes(gameContract)].map(([route, { input, output }]) => [
      route,
      { ...(input ? { input: messages(input) } : {}), ...(output ? { output: messages(output) } : {}) },
    ]),
  );
  fs.mkdirSync(path.join(root, "released"), { recursive: true });
  fs.writeFileSync(path.join(root, "released", `${tag}.json`), `${JSON.stringify(recorded)}\n`);
  console.log(`Recorded ${Object.keys(recorded).length} routes of ${tag}`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
