import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/solid-start/plugin/vite";
import { nitro } from "nitro/vite";
import icons from "unplugin-icons/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    tanstackStart(),
    nitro({ preset: "bun" }),
    solid({ ssr: true }),
    icons({
      compiler: "solid",
    }),

    tailwindcss(),
  ],
  resolve: {
    tsconfigPaths: true,
    // The game still pulls Solid 1 packages into the root node_modules, so the Start packages get nested copies of
    // the router. One copy is required (the router lives in a context), so everything resolves from this app.
    dedupe: ["@tanstack/solid-router", "@tanstack/router-core", "@tanstack/history"],
  },
});
