import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { connect, createServer, type Server, type Socket } from "node:net";

const { TEST_POSTGRES_URL, TEST_REDIS_URL } = process.env;

/** Redis behind a switch, so that a test can take it away from a running API. */
class RedisSwitch {
  private server: Server | undefined;
  private readonly sockets = new Set<Socket>();
  private stalled = false;
  port = 0;

  constructor(private readonly target: URL) {}

  async up() {
    this.stalled = false;
    this.server = createServer((client) => {
      const redis = connect(Number(this.target.port || 6379), this.target.hostname);
      for (const [from, to] of [
        [client, redis],
        [redis, client],
      ] as const) {
        this.sockets.add(from);
        from.on("data", (data) => {
          if (!this.stalled) to.write(data);
        });
        from.on("error", () => undefined);
        from.on("close", () => {
          this.sockets.delete(from);
          to.destroy();
        });
      }
    });
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    this.server.once("error", reject).listen(this.port, "127.0.0.1", resolve);
    await promise;
    const address = this.server.address();
    if (address && typeof address === "object") this.port = address.port;
  }

  /** Connections close and new ones are refused, like a stopped Redis. */
  down() {
    this.server?.close();
    for (const socket of this.sockets) socket.destroy();
  }

  /** Connections stay open but nothing answers, like a frozen Redis or a dropped network. */
  stall() {
    this.stalled = true;
  }
}

/** The whole server as it's deployed: the unit tests replace Redis with a stub that never fails. */
describe.skipIf(!TEST_POSTGRES_URL || !TEST_REDIS_URL)("without Redis", () => {
  let redis: RedisSwitch;
  let api: Bun.Subprocess<"ignore", "pipe", "inherit">;
  let url: string;

  // Every test is another player, so none of them runs into the limit of an earlier one.
  async function createLobby(ip: string) {
    const start = performance.now();
    const response = await fetch(`${url}rpc/lobby/createLobby`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "app://tuneperfect", "x-forwarded-for": ip },
      body: "{}",
      signal: AbortSignal.timeout(20_000),
    });
    await response.body?.cancel();
    return {
      status: response.status,
      limited: response.headers.has("RateLimit-Limit"),
      ms: performance.now() - start,
    };
  }

  async function untilLimited(ip: string) {
    const deadline = Date.now() + 10_000;
    while (!(await createLobby(ip)).limited) {
      if (Date.now() > deadline) throw new Error("Redis is back but requests still aren't counted");
      await Bun.sleep(200);
    }
  }

  beforeAll(async () => {
    redis = new RedisSwitch(new URL(TEST_REDIS_URL!));
    // Take a port, then leave it closed: the API has to start while Redis is gone.
    await redis.up();
    redis.down();

    api = Bun.spawn([process.execPath, "--no-env-file", "src/index.ts"], {
      // test/setup.ts filled in the rest.
      env: { ...process.env, POSTGRES_URL: TEST_POSTGRES_URL, REDIS_URL: `redis://127.0.0.1:${redis.port}` },
      stdout: "pipe",
      stderr: "inherit",
    });
    const { promise, resolve, reject } = Promise.withResolvers<string>();
    const timeout = setTimeout(() => reject(new Error("The API didn't start without Redis")), 10_000);
    void (async () => {
      let output = "";
      const decoder = new TextDecoder();
      for await (const chunk of api.stdout) {
        output += decoder.decode(chunk, { stream: true });
        const started = /Server is running on (http:\S+\/)/.exec(output)?.[1];
        if (started) resolve(started);
      }
      reject(new Error(`The API stopped:\n${output}`));
    })();
    url = await promise.finally(() => clearTimeout(timeout));
  }, 15_000);

  afterAll(async () => {
    api?.kill("SIGKILL");
    await api?.exited;
    redis?.down();
  });

  it("starts, counts once Redis is there, and serves through every kind of outage", async () => {
    const before = await createLobby("192.0.2.1");
    expect(before).toMatchObject({ status: 200, limited: false });
    expect(before.ms).toBeLessThan(1500);

    await redis.up();
    await untilLimited("192.0.2.2");

    redis.down();
    const stopped = await createLobby("192.0.2.3");
    expect(stopped).toMatchObject({ status: 200, limited: false });
    expect(stopped.ms).toBeLessThan(1500);

    await redis.up();
    await untilLimited("192.0.2.4");

    redis.stall();
    const stalled = await createLobby("192.0.2.5");
    expect(stalled).toMatchObject({ status: 200, limited: false });
    expect(stalled.ms).toBeLessThan(1500);
  }, 60_000);

  it("shuts down while Redis doesn't answer", async () => {
    api.kill("SIGTERM");
    expect(await Promise.race([api.exited, Bun.sleep(4000).then(() => "still running")])).toBe(0);
  });
});
