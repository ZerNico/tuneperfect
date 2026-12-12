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
    // The Start packages install their own nested copies of the router. One copy is required (the router lives in a
    // context), so everything resolves from the root.
    dedupe: ["@tanstack/solid-router", "@tanstack/router-core", "@tanstack/history"],
  },
});
