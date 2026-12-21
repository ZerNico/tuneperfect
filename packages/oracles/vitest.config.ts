import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// oracle-gaps needs both the owned module and the tests under the same root.
export default defineConfig({
  root: fileURLToPath(new URL("../../", import.meta.url)),
  resolve: { alias: { "~": fileURLToPath(new URL("../../apps/game/src", import.meta.url)) } },
  ssr: { resolve: { conditions: ["browser"], externalConditions: ["browser"] } },
  test: {
    // --ordinary also runs the existing suites against surviving mutations.
    include: [
      "packages/oracles/*.oracle.test.ts",
      "apps/game/src/lib/queue/session{,.property}.test.ts",
      "apps/game/src/lib/webrtc/queue.test.ts",
      "apps/game/src/lib/ultrastar/rescan-scheduler.test.ts",
      "apps/game/src/lib/party/{tic-tac-toe,versus/rounds}.test.ts",
      "apps/game/src/lib/game/scoring{,.property}.test.ts",
      "apps/game/src/lib/game/{round-session,round-replay,player-session,live-pitch,scrolling/song-clock}.test.ts",
      "apps/app/src/lib/webrtc/connection-controller.test.ts",
      "apps/app/src/lib/session-client.test.ts",
    ],
    server: { deps: { inline: [/solid-js/, /@solidjs\//] } },
  },
});
