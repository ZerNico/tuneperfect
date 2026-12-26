import importMetaEnv from "@import-meta-env/unplugin";
import solidPlugin from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { TanStackRouterVite } from "@tanstack/router-plugin/vite";
import icons from "unplugin-icons/vite";
import { defineConfig } from "vite";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    TanStackRouterVite({ target: "solid", autoCodeSplitting: true }),
    solidPlugin(),
    tailwindcss(),
    icons({ compiler: "solid" }),
    importMetaEnv.vite({
      example: ".env.example",
      env: ".env",
    }),
  ],
  server: {
    port: 3001,
    // Vite otherwise uses the entire workspace as the file-serving root, including local dev data.
    fs: process.env.VITE_API_URL?.endsWith(".trycloudflare.com")
      ? {
          allow: [
            "index.html",
            "src",
            "public",
            "node_modules",
            "../../node_modules",
            "../../packages/pitch/src",
            "../../packages/webrtc/src",
          ],
        }
      : undefined,
  },
  build: {
    // Deployed next to the bundles but never loaded by phones: the API reads them to name the original
    // files and lines in error reports. The function names stay in the bundle, the maps don't have them.
    sourcemap: "hidden",
    rolldownOptions: { output: { keepNames: true } },
  },
  resolve: { alias: { "~": "/src" } },
  // Only scan the app itself: local scratch pages (like the gitignored *.local folders) aren't part of it.
  // ui-sdk's components and the core entries the app imports must share one copy of the core.
  optimizeDeps: { entries: ["index.html"], exclude: ["@ui-sdk/core"] },
});
