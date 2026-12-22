import { afterEach, beforeEach, expect, test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";

let cwd: string;
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "tp-setup-"));
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

function setup() {
  const child = Bun.spawnSync([process.execPath, "--no-env-file", join(import.meta.dir, "index.ts"), "setup"], { cwd });
  return { code: child.exitCode, output: child.stdout.toString() + child.stderr.toString() };
}

test("creates the app env files once, replacing only the API signing key", () => {
  const apps = ["api", "app", "game", "web"];
  for (const app of apps) {
    const dir = join(cwd, "apps", app);
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(import.meta.dir, "../../../apps", app, ".env.example"), join(dir, ".env.example"));
  }
  const read = (app: string, file = ".env") => readFileSync(join(cwd, "apps", app, file), "utf8");
  const first = setup();
  expect(first.code).toBe(0);
  const key = parseEnv(read("api")).JWT_SECRET!;
  expect(key).toMatch(/^[a-f0-9]{64}$/);
  expect(first.output).not.toContain(key);
  expect(read("api")).toBe(read("api", ".env.example").replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${key}`));
  for (const app of apps.slice(1)) expect(read(app)).toBe(read(app, ".env.example"));

  writeFileSync(join(cwd, "apps/app/.env"), "CUSTOM=local\n");
  rmSync(join(cwd, "apps/web/.env"));
  expect(setup().code).toBe(0);
  expect(parseEnv(read("api")).JWT_SECRET).toBe(key);
  expect(read("app")).toBe("CUSTOM=local\n");
  expect(read("web")).toBe(read("web", ".env.example"));
});

test("does not write an API configuration without a signing key", () => {
  const dir = join(cwd, "apps/api");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, ".env.example"), "PORT=3002\n");
  const result = setup();
  expect(result.code).toBe(1);
  expect(result.output).toContain("Missing JWT_SECRET");
  expect(() => readFileSync(join(dir, ".env"))).toThrow(/ENOENT/);
});

test("reports a missing checkout instead of silently succeeding", () => {
  const result = setup();
  expect(result.code).toBe(1);
  expect(result.output).toContain("repository root");
});
