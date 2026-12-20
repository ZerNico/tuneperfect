import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { supervise } from "./processes";

const loopback = "127.0.0.1";
const gatewayPort = 3003;
const appPort = 3001;
const apiPort = 3002;

/** A unique probe verifies that both routes reach this process, not a stale gateway. */
export function createProbeServer() {
  const probe = crypto.randomUUID();
  const checkPath = `/_dev/${probe}`;
  let active = true;
  const server = Bun.serve({
    hostname: loopback,
    port: 0,
    development: false,
    idleTimeout: 10,
    maxRequestBodySize: 1024,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (active && pathname === checkPath) {
        if (request.method === "GET") return new Response(probe);
        if (request.method === "POST") {
          // Never send EOF. A proxy that buffers events until close must fail the check.
          const stream = new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(`data: ${probe}\n\n`));
            },
          });
          return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
        }
      }
      return new Response(null, { status: 404 });
    },
  });
  return { server, probe, checkPath, disable: () => (active = false) };
}

export function startGateway(control: ReturnType<typeof createProbeServer>, ports = { gatewayPort, appPort, apiPort }) {
  return Bun.spawn(
    ["caddy", "run", "--adapter", "caddyfile", "--config", join(import.meta.dir, "../Caddyfile.tunnel")],
    {
      stdout: "inherit",
      stderr: "inherit",
      env: {
        ...process.env,
        TUNNEL_PORT: String(ports.gatewayPort),
        TUNNEL_APP_PORT: String(ports.appPort),
        TUNNEL_API_PORT: String(ports.apiPort),
        TUNNEL_CONTROL_PORT: String(control.server.port),
      },
    },
  );
}

export async function waitForHttp(url: string, label: string, signal: AbortSignal, expected?: string) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(120_000)]);
  while (!deadline.aborted) {
    try {
      const res = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.any([deadline, AbortSignal.timeout(4000)]),
      });
      const body = await res.text();
      if (res.ok && (expected === undefined || body === expected)) return;
    } catch {
      // A Quick Tunnel can be registered before its hostname resolves.
    }
    await delay(1000, undefined, { signal: deadline }).catch(() => {});
  }
  signal.throwIfAborted();
  throw new Error(`${label} did not become reachable within two minutes.`);
}

/** oRPC subscriptions use POST, not EventSource GET. Quick Tunnels do not guarantee SSE. */
export async function checkStreaming(url: string, probe: string, signal: AbortSignal, timeout = 8000) {
  const controller = new AbortController();
  try {
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.any([signal, controller.signal, AbortSignal.timeout(timeout)]),
    });
    if (!response.ok || !response.headers.get("content-type")?.startsWith("text/event-stream") || !response.body) {
      throw new Error(`Unexpected response (${response.status})`);
    }
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let data = "";
    while (!data.includes("\n\n")) {
      const chunk = await reader.read();
      if (chunk.done || data.length > 1024) throw new Error("Missing event");
      data += chunk.value;
    }
    if (data !== `data: ${probe}\n\n`) throw new Error("Unexpected event");
  } catch (error) {
    signal.throwIfAborted();
    throw new Error("Cloudflare did not stream the POST event needed for phone signaling. Try restarting --tunnel.", {
      cause: error,
    });
  } finally {
    controller.abort();
  }
}

export async function quickUrl(logs: ReadableStream<Uint8Array>, signal: AbortSignal) {
  signal.throwIfAborted();
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  let settled = false;
  const fail = (error: unknown) => {
    if (settled) return;
    settled = true;
    reject(error);
  };
  const expired = () =>
    fail(signal.reason ?? new Error("cloudflared did not provide a Quick Tunnel URL within 30 seconds."));
  deadline.addEventListener("abort", expired, { once: true });
  // Keep draining stderr after discovery so a chatty connector cannot block on a full pipe.
  const drain = async () => {
    let pending = "";
    const decoder = new TextDecoder();
    for await (const chunk of logs) {
      const lines = (pending + decoder.decode(chunk, { stream: true })).split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) {
        if (!settled) {
          const url = line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=[\s|]|$)/)?.[0];
          if (url && url !== "https://api.trycloudflare.com") {
            settled = true;
            resolve(url);
          }
        }
        if (/\bERR\b/.test(line) && !signal.aborted) console.error(line);
      }
    }
    fail(new Error("cloudflared exited without providing a Quick Tunnel URL."));
  };
  void drain().catch(fail);
  return promise.finally(() => deadline.removeEventListener("abort", expired));
}

/** The local coturn container is on the development machine, not the phone's localhost. */
function iceEnvironment(): Record<string, string> {
  const ip = Object.values(networkInterfaces())
    .flat()
    .find(
      (iface) =>
        iface &&
        !iface.internal &&
        iface.family === "IPv4" &&
        /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(iface.address),
    )?.address;
  if (!ip) return {};
  return {
    STUN_URL: process.env.STUN_URL ?? `stun:${ip}:3478`,
    TURN_URLS: process.env.TURN_URLS ?? `turn:${ip}:3478?transport=udp,turn:${ip}:3478?transport=tcp`,
  };
}

export async function tunnelDev() {
  for (const command of ["cloudflared", "caddy"]) {
    if (!Bun.which(command)) throw new Error(`Install ${command} and put it on PATH to use --tunnel.`);
  }
  // Don't accidentally forward another project's dev server if one of our ports is occupied.
  for (const port of [appPort, apiPort, gatewayPort]) {
    try {
      const listener = Bun.listen({ hostname: loopback, port, socket: { data() {} } });
      listener.stop(true);
    } catch {
      throw new Error(`Port ${port} is unavailable. Stop the other dev server before using --tunnel.`);
    }
  }

  const ice = iceEnvironment();
  const checkEnv = Bun.spawn([process.execPath, join(import.meta.dir, "check-tunnel-env.ts")], {
    cwd: "apps/api",
    env: { ...process.env, ...ice },
    stderr: "inherit",
  });
  if ((await checkEnv.exited) !== 0) throw new Error("Could not check the API environment.");

  const control = createProbeServer();
  const run = supervise();
  const { signal } = run;
  try {
    const gateway = `http://${loopback}:${gatewayPort}`;
    run.track("Caddy", startGateway(control));
    await waitForHttp(gateway + control.checkPath, "Local gateway", signal, control.probe);
    console.warn(
      "Starting a public HTTPS tunnel. Anyone with the URL can reach the dev app and API. Use test data only.",
    );
    const connector = run.track(
      "cloudflared",
      Bun.spawn(["cloudflared", "tunnel", "--no-autoupdate", "--metrics", "127.0.0.1:0", "--url", gateway], {
        stdout: "ignore",
        stderr: "pipe",
      }),
    );
    const origin = await quickUrl(connector.stderr, signal);
    console.log(`Waiting for ${origin} to resolve (up to two minutes)…`);
    const check = origin + control.checkPath;
    await waitForHttp(check, "Cloudflare tunnel", signal, control.probe);
    console.log("Checking live event delivery…");
    await checkStreaming(check, control.probe, signal);
    control.disable();
    console.log("POST streaming works. Starting the API and companion…");

    run.dev("API", "apps/api", {
      PORT: String(apiPort),
      API_URL: origin,
      APP_URL: origin,
      COOKIE_DOMAIN: new URL(origin).hostname,
      ...ice,
    });
    // The companion's Turbo task builds the pitch WASM module first.
    run.dev("companion", ".", { VITE_API_URL: origin }, [
      "--filter=@tuneperfect/app",
      "--",
      "--host",
      loopback,
      "--strictPort",
    ]);
    const localApi = `http://${loopback}:${apiPort}`;
    await Promise.all([
      waitForHttp(localApi, "API", signal, "Hello World"),
      waitForHttp(`http://${loopback}:${appPort}`, "Companion", signal),
    ]);
    console.log(`Scan the lobby QR code or open ${origin}/join. Ctrl+C closes the tunnel.`);
    run.dev("game", "apps/game", { VITE_APP_URL: origin, VITE_API_URL: localApi });
    await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
    signal.throwIfAborted();
  } catch (error) {
    if (!signal.aborted) throw error;
    if (signal.reason?.name !== "AbortError") throw signal.reason;
  } finally {
    await Promise.all([run.close(), control.server.stop(true)]);
  }
}
