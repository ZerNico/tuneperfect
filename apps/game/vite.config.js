import solidPlugin from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { TanStackRouterVite } from "@tanstack/router-plugin/vite";
import { FileSystemIconLoader } from "unplugin-icons/loaders";
import icons from "unplugin-icons/vite";
import { defineConfig } from "vite";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    TanStackRouterVite({ target: "solid", autoCodeSplitting: true }),
    solidPlugin(),
    tailwindcss(),
    icons({
      customCollections: {
        sing: FileSystemIconLoader("./src/assets/icons"),
      },
      compiler: "solid",
    }),
  ],
  resolve: { alias: { "~": "/src" } },
  optimizeDeps: {
    // The game's own pages only: local design sandboxes (gitignored) aren't part of it.
    entries: ["index.html", "playground.html"],
    // ui-sdk's components and the core entries the game imports must share one copy of the core.
    exclude: ["@ui-sdk/core"],
  },
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/native/**", "**/electron/**", "**/dist-electron/**"],
    },
  },
  build: {
    target: "esnext",
    // Unminified, so errors players send in (the error screen shows the stack) name the real
    // functions and point at readable lines. The game loads from disk, so size barely matters.
    minify: false,
    // Packaged with the app: error reports name the original files and lines (`electron/source-maps.ts`).
    sourcemap: "hidden",
  },
});
