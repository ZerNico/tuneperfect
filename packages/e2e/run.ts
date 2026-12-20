import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { $ } from "bun";

// Give each invocation its own databases, published only on random loopback ports. Never pass
// a developer's POSTGRES_URL or REDIS_URL to the test API, even when running from the root.
const project = `tp-e2e-${crypto.randomUUID()}`;
const compose = ["docker", "compose", "-f", "compose.yaml", "-p", project];

// Let Playwright close its web servers and Electron before removing their files. Its graceful
// shutdown signal is SIGINT, including when a CI runner sent us SIGTERM.
let interrupted = 0;
let active: Bun.Subprocess | undefined;
function interrupt(signal: NodeJS.Signals) {
  if (interrupted) return;
  interrupted = signal === "SIGINT" ? 130 : 143;
  active?.kill("SIGINT");
}

async function run(command: string[], env = process.env) {
  if (interrupted) return interrupted;
  active = Bun.spawn(command, { env, stdout: "inherit", stderr: "inherit" });
  try {
    return await active.exited;
  } finally {
    active = undefined;
  }
}

async function port(service: string, internal: number) {
  const address = (await $`${compose} port ${service} ${internal}`.text()).trim();
  const match = /^127\.0\.0\.1:(\d+)$/.exec(address);
  if (!match) throw new Error(`Missing local ${service} port`);
  return match[1];
}

const dir = await mkdtemp(join(tmpdir(), "tp-e2e-"));
process.on("SIGINT", () => interrupt("SIGINT"));
process.on("SIGTERM", () => interrupt("SIGTERM"));
try {
  const startup = await run([...compose, "up", "-d", "--wait", "--wait-timeout", "60"]);
  if (startup || interrupted) {
    process.exitCode = startup;
  } else {
    const password = crypto.randomUUID();
    process.exitCode = await run(["playwright", "test", ...Bun.argv.slice(2)], {
      ...process.env,
      E2E_DIR: dir,
      E2E_PROJECT: project,
      E2E_PASSWORD: password,
      E2E_PASSWORD_HASH: await Bun.password.hash(password),
      E2E_POSTGRES_PORT: await port("postgres", 5432),
      E2E_REDIS_PORT: await port("redis", 6379),
    });
  }
} finally {
  const cleanup = await $`${compose} down --volumes`.nothrow();
  await rm(dir, { recursive: true, force: true });
  process.exitCode = interrupted || process.exitCode || cleanup.exitCode;
}
