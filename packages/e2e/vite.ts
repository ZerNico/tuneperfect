import { copyFile, symlink } from "node:fs/promises";
import { basename, join, resolve } from "node:path";

import { createServer, searchForWorkspaceRoot } from "vite";

// A separate optimizer cache keeps a running development session untouched.
const project = basename(process.cwd());
const dir = process.env.E2E_DIR!;
const cacheDir = join(dir, `vite-${project}`);
if (project === "game") {
  // The main bundle embeds the test API origin in the CSP. Never replace a normal dev or release bundle.
  const { buildElectron } = await import("../../apps/game/scripts/build-electron.ts");
  const desktop = join(dir, "desktop");
  await buildElectron(join(desktop, "dist-electron"));
  await copyFile("package.json", join(desktop, "package.json"));
  for (const folder of ["native", "resources"]) await symlink(resolve(folder), join(desktop, folder), "junction");
}
const server = await createServer({
  cacheDir,
  envFile: false,
  server: {
    host: project === "game" ? "localhost" : "127.0.0.1",
    port: project === "game" ? 1420 : 42301,
    strictPort: true,
    hmr: false,
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), cacheDir] },
  },
});
await server.listen();
