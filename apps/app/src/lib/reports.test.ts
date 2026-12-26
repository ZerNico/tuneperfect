import { beforeEach, expect, it, vi } from "vitest";

const stored = new Map<string, string>();
const fetched = vi.fn<(request: Request, init?: RequestInit) => Promise<Response>>();

/** The module as after opening the page, with what's stored on the phone. */
async function open() {
  vi.resetModules();
  const module = await import("./reports");
  // Stored values come in with the first update.
  await Promise.resolve();
  return module;
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  stored.clear();
  fetched.mockReset().mockImplementation(async () => Response.json({ json: null, meta: [] }));
  vi.stubGlobal("fetch", fetched);
  vi.stubGlobal("navigator", { userAgent: "iPhone" });
  vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  vi.doMock("./config", () => ({ config: { API_URL: "https://api.example" } }));
});

const failure = () => new TypeError("a.b is not a function");

it("waits for the answer, then sends without the session", async () => {
  const reports = await open();
  reports.report("window.error", failure());
  await settled();
  expect(fetched).not.toHaveBeenCalled();

  await reports.setSharing(true);
  await settled();
  expect(fetched).toHaveBeenCalledTimes(1);
  const [request, init] = fetched.mock.calls[0]!;
  expect(init?.credentials).toBe("omit");
  expect(await request.json()).toMatchObject({
    json: { code: "window.error", name: "TypeError", message: "a.b is not a function", system: "ios" },
  });
});

it("remembers the answer the next time", async () => {
  await (await open()).setSharing(true);
  await settled();
  const reports = await open();
  reports.report("window.error", failure());
  reports.report("window.error", new TypeError("Failed to fetch"));
  await settled();
  expect(fetched).toHaveBeenCalledTimes(1);
});

it("notices when another tab turned it off", async () => {
  const reports = await open();
  await reports.setSharing(true);
  stored.set("share-reports", "false");
  reports.report("window.error", failure());
  await settled();
  expect(fetched).not.toHaveBeenCalled();
});

it("sends nothing after a no", async () => {
  await (await open()).setSharing(false);
  await settled();
  const reports = await open();
  reports.report("window.error", failure());
  await settled();
  expect(fetched).not.toHaveBeenCalled();
});
