await Bun.build({
  entrypoints: ["./src/index.ts"],
  outdir: "./dist",
  target: "bun",
  format: "esm",
  env: "disable",
  // Bun reads it when an error happens, so reports name the real files.
  sourcemap: "linked",
  external: ["sharp", "react", "react-dom", "react-dom/server"],
});
