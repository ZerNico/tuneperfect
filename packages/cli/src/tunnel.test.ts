import { expect, test } from "bun:test";
import { join } from "node:path";
import { parseEnv } from "node:util";

import { checkStreaming, createProbeServer, quickUrl, startGateway, waitForHttp } from "./tunnel";

const root = join(import.meta.dir, "../../..");

test("the API example and local coturn service share the same development secret", async () => {
  const example = parseEnv(await Bun.file(join(root, "apps/api/.env.example")).text());
  const compose = Bun.YAML.parse(await Bun.file(join(root, "docker-compose.dev.yml")).text()) as {
    services: { coturn: { command: string[] } };
  };
  expect(Boolean(example.TURN_SECRET)).toBe(true);
  expect(compose.services.coturn.command.includes(`--static-auth-secret=${example.TURN_SECRET}`)).toBe(true);
});

test("tunnel preflight warns about insecure or missing configuration without printing secrets", async () => {
  const check = async (env: Record<string, string>) => {
    const child = Bun.spawn(
      [process.execPath, "--env-file=.env.example", join(import.meta.dir, "check-tunnel-env.ts")],
      {
        cwd: join(root, "apps/api"),
        env,
        stderr: "pipe",
      },
    );
    const output = await new Response(child.stderr).text();
    expect(await child.exited).toBe(0);
    return output;
  };
  expect(await check({})).toContain("JWT_SECRET");
  const configured = { JWT_SECRET: "test-only-key" };
  expect(await check(configured)).toBe("");
  const warning = await check({ ...configured, TURN_SECRET: "" });
  expect(warning).toContain("TURN_SECRET");
  expect(warning).not.toContain(configured.JWT_SECRET);
  expect(await check({ ...configured, TURN_URLS: "" })).toContain("TURN_URLS");
});

const hostname = "127.0.0.1";
const logs = (...lines: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const line of lines) controller.enqueue(new TextEncoder().encode(line));
      controller.close();
    },
  });

test("reads a Quick Tunnel URL across log chunks, ignoring other hosts", async () => {
  const stream = logs(
    "https://api.trycloudflare.com\nhttps://wrong.trycloudflare.com.example.org\n",
    "INF | https://random-",
    "words.trycloudflare.com |\r\n",
  );
  expect(await quickUrl(stream, AbortSignal.timeout(1000))).toBe("https://random-words.trycloudflare.com");
  await expect(quickUrl(logs("connector stopped\n"), AbortSignal.timeout(1000))).rejects.toThrow("without providing");
});

test("tunnel discovery respects cancellation even when the signal was already aborted", async () => {
  const aborted = AbortSignal.abort();
  await expect(quickUrl(logs("https://random-words.trycloudflare.com\n"), aborted)).rejects.toBe(aborted.reason);
});

test("the probe requires an event before EOF and respects cancellation", async () => {
  const control = createProbeServer();
  const url = new URL(control.checkPath, control.server.url).href;
  try {
    await checkStreaming(url, control.probe, AbortSignal.timeout(2000));
    await expect(checkStreaming(url, "other", AbortSignal.timeout(2000))).rejects.toThrow("did not stream");
    await expect(checkStreaming(url, control.probe, AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    control.disable();
    expect((await fetch(url)).status).toBe(404);
  } finally {
    await control.server.stop(true);
  }
});

test("a buffered stream fails instead of hanging startup", async () => {
  const server = Bun.serve({
    hostname,
    port: 0,
    fetch: () => new Response(new ReadableStream(), { headers: { "Content-Type": "text/event-stream" } }),
  });
  try {
    await expect(checkStreaming(server.url.href, "unused", new AbortController().signal, 100)).rejects.toThrow(
      "did not stream",
    );
  } finally {
    await server.stop(true);
  }
});

test.skipIf(!Bun.which("caddy"))(
  "fresh browsers can open lobby and account links while the API still controls authentication",
  async () => {
    const c = createProbeServer();
    const app = Bun.serve({
      hostname,
      port: 0,
      fetch: (req) => {
        const { pathname, search } = new URL(req.url);
        return new Response(`app:${pathname}${search}`);
      },
    });
    const api = Bun.serve({
      hostname,
      port: 0,
      fetch(req) {
        const { pathname, search } = new URL(req.url);
        if (pathname === "/v1.0/auth/verify-email") return new Response(`api:${pathname}${search}`);
        if (!req.headers.has("cookie")) return new Response(null, { status: 401 });
        return new Response(req.headers.get("cookie"), { headers: { "set-cookie": "test=ok; Secure" } });
      },
    });
    const spare = Bun.listen({ hostname, port: 0, socket: { data() {} } });
    const gatewayPort = spare.port;
    spare.stop(true);
    const origin = `http://${hostname}:${gatewayPort}`;
    const gateway = startGateway(c, { gatewayPort, appPort: app.port!, apiPort: api.port! });
    try {
      const signal = AbortSignal.timeout(4000);
      await waitForHttp(origin + c.checkPath, "local Caddy", signal, c.probe);
      await checkStreaming(origin + c.checkPath, c.probe, signal);
      c.disable();
      for (const path of ["/", "/@vite/client", "/join", "/join/ABCDEF23", "/reset-password?token=sample"]) {
        const response = await fetch(origin + path, { redirect: "manual" });
        expect(response.status).toBe(200);
        expect(await response.text()).toBe(`app:${path}`);
        expect(response.headers.has("set-cookie")).toBe(false);
        expect(response.headers.get("cache-control")).toContain("no-store");
      }
      const verify = "/v1.0/auth/verify-email?token=sample&redirect=%2Fjoin";
      expect(await (await fetch(origin + verify)).text()).toBe(`api:${verify}`);
      expect((await fetch(origin + "/rpc/echo", { method: "POST" })).status).toBe(401);
      const headers = { cookie: "session=sample" };
      const rpc = await fetch(origin + "/rpc/echo", { headers, method: "POST" });
      expect(await rpc.text()).toContain("session=sample");
      expect(rpc.headers.get("set-cookie")).toBe("test=ok; Secure");
      expect((await fetch(origin + "/__open-in-editor", { headers })).status).toBe(404);
    } finally {
      gateway.kill();
      await Promise.all([gateway.exited, c.server.stop(true), app.stop(true), api.stop(true)]);
    }
  },
);
