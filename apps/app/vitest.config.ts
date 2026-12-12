import { fileURLToPath } from "node:url";

import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [solid()],
  resolve: { alias: { "~": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Solid's server build skips effects, including microphone cleanup.
  ssr: { resolve: { conditions: ["browser"], externalConditions: ["browser"] } },
  test: { environment: "node", include: ["src/**/*.test.ts"], server: { deps: { inline: [/solid-js/] } } },
});
