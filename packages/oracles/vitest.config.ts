import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// oracle-gaps needs both the owned module and the tests under the same root.
export default defineConfig({
  root: fileURLToPath(new URL("../../", import.meta.url)),
  resolve: { alias: { "~": fileURLToPath(new URL("../../apps/game/src", import.meta.url)) } },
  ssr: { resolve: { conditions: ["browser"], externalConditions: ["browser"] } },
  test: {
    // --ordinary can also check whether the existing game tests catch a surviving mutant.
    include: ["packages/oracles/*.oracle.test.ts", "apps/game/src/lib/queue/session{,.property}.test.ts"],
    server: { deps: { inline: [/solid-js/, /@solidjs\//] } },
  },
});
