import tailwindcss from "@tailwindcss/vite";
import { TanStackRouterVite } from "@tanstack/router-plugin/vite";
import { FileSystemIconLoader } from "unplugin-icons/loaders";
import icons from "unplugin-icons/vite";
import { defineConfig } from "vite";
import solidPlugin from "vite-plugin-solid";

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
  resolve: {
    alias: { "~": "/src" },
    // The root node_modules holds Solid 2 (app and web). Solid 1 libraries hoisted there (Kobalte, Solid Virtual)
    // must still get the game's Solid 1, from this app's node_modules.
    dedupe: ["solid-js"],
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
  },
});
