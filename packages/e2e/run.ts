import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { $ } from "bun";

// Give each invocation its own databases, published only on random loopback ports. Never pass
// a developer's POSTGRES_URL or REDIS_URL to the test API, even when running from the root.
const project = `tp-e2e-${crypto.randomUUID()}`;
const compose = ["docker", "compose", "-f", "compose.yaml", "-p", project];
const dir = await mkdtemp(join(tmpdir(), "tp-e2e-"));

async function port(service: string, internal: number) {
  const address = (await $`${compose} port ${service} ${internal}`.text()).trim();
  const match = /^127\.0\.0\.1:(\d+)$/.exec(address);
  if (!match) throw new Error(`Missing local ${service} port`);
  return match[1];
}

try {
  await $`${compose} up -d --wait --wait-timeout 60`;
  const postgres = await port("postgres", 5432);
  const redis = await port("redis", 6379);
  const password = crypto.randomUUID();
  const result = await $`playwright test ${Bun.argv.slice(2)}`
    .env({
      ...process.env,
      E2E_DIR: dir,
      E2E_PROJECT: project,
      E2E_PASSWORD: password,
      E2E_PASSWORD_HASH: await Bun.password.hash(password),
      E2E_POSTGRES_PORT: postgres,
      E2E_REDIS_PORT: redis,
    })
    .nothrow();
  process.exitCode = result.exitCode;
} finally {
  await $`${compose} down --volumes`.nothrow();
  await rm(dir, { recursive: true, force: true });
}
