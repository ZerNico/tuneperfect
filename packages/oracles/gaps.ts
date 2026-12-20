import { spawnSync } from "node:child_process";

// Keep the mutation targets and Oxlint's production probe rules on the same files.
export const targets = {
  library: ["apps/game/src/lib/ultrastar/rescan-scheduler.ts"],
  queue: [
    "apps/game/src/lib/queue/session.ts",
    "apps/game/src/lib/queue/lineup.ts",
    "apps/game/src/lib/webrtc/queue.ts",
  ],
  game: [
    "apps/game/src/lib/game/scoring.ts",
    "apps/game/src/lib/game/round-session.ts",
    "apps/game/src/lib/game/player-session.ts",
    "apps/game/src/lib/game/live-pitch.ts",
    "apps/game/src/lib/game/scrolling/song-clock.ts",
  ],
  party: [
    "apps/game/src/lib/party/tic-tac-toe.ts",
    "apps/game/src/lib/party/versus/rounds.ts",
    "apps/game/src/lib/party/versus/matchup.ts",
  ],
  connection: ["apps/app/src/lib/webrtc/connection-controller.ts"],
  auth: ["apps/app/src/lib/session-client.ts"],
};

if (import.meta.main) {
  const args = process.argv.slice(2);
  const group = args[0] && !args[0].startsWith("-") ? args.shift() : undefined;
  if (group && !Object.hasOwn(targets, group))
    throw new Error(`Unknown group. Choose ${Object.keys(targets).join(", ")}`);
  const files = group ? targets[group as keyof typeof targets] : Object.values(targets).flat();
  const result = spawnSync(
    "oracle-gaps",
    [
      "--package",
      "../..",
      "--config",
      "packages/oracles/vitest.config.ts",
      "--tsconfig",
      "packages/oracles/tsconfig.json",
      "--source",
      files.join(","),
      "--contexts",
      "2",
      ...args,
    ],
    { stdio: "inherit" },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
