import { defineConfig } from "vitest/config";

// Solid's server build would skip effects and lifecycle cleanup.
export default defineConfig({
  ssr: { resolve: { conditions: ["browser"], externalConditions: ["browser"] } },
  test: { server: { deps: { inline: [/solid-js/, /@solidjs\//] } } },
});
