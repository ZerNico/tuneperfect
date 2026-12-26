import { afterEach, expect, it, mock, spyOn } from "bun:test";

import { originalFrames } from "./app-sources";

const map = {
  version: 3,
  sources: ["../../src/lib/round.ts", "../../../../node_modules/solid-js/dist/solid.js"],
  names: [],
  // Column 0 is line 5 of the first source, column 20 is line 2 of the second.
  mappings: "AAIA,oBCHA",
  file: "x.js",
};
const frame = (file: string, column = 1) => ({ name: "start", file, line: 1, column });

afterEach(() => {
  mock.restore();
});

it("finds the original files in the deployed source map, and loads it once", async () => {
  const fetched = spyOn(globalThis, "fetch").mockImplementation((async () => Response.json(map)) as never);
  expect(await originalFrames([frame("assets/index-a1.js"), frame("assets/index-a1.js", 21)])).toEqual([
    { name: "start", file: "src/lib/round.ts", line: 5 },
    { name: "start", file: "solid-js", line: 2 },
  ]);
  expect((fetched.mock.calls[0]![0] as URL).href).toBe("https://app.test.localhost/assets/index-a1.js.map");
  expect(fetched).toHaveBeenCalledTimes(1);
});

it("tells an app that isn't deployed anymore from one that can't be reached", async () => {
  const fetched = spyOn(globalThis, "fetch").mockImplementation(
    (async () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } })) as never,
  );
  expect(await originalFrames([frame("assets/gone-a1.js")])).toBeNull();
  fetched.mockRejectedValue(new Error("down"));
  expect(await originalFrames([frame("assets/other-a1.js")])).toEqual([
    { name: "start", file: "assets/other-a1.js", line: 1 },
  ]);
});

it("tries again a minute after a failure, not for every frame", async () => {
  const fetched = spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("restarting"));
  fetched.mockImplementation((async () => Response.json(map)) as never);
  const now = spyOn(Date, "now").mockReturnValue(1_000_000);
  const late = [frame("assets/late-a1.js"), frame("assets/late-a1.js", 21)];
  expect((await originalFrames(late))![0]!.file).toBe("assets/late-a1.js");
  expect(fetched).toHaveBeenCalledTimes(1);
  now.mockReturnValue(1_061_000);
  expect((await originalFrames(late))![0]!.file).toBe("src/lib/round.ts");
  expect(fetched).toHaveBeenCalledTimes(2);
});

it("asks again when the new app wasn't deployed yet", async () => {
  const fetched = spyOn(globalThis, "fetch").mockImplementationOnce(
    (async () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } })) as never,
  );
  fetched.mockImplementation((async () => Response.json(map)) as never);
  const now = spyOn(Date, "now").mockReturnValue(2_000_000);
  expect(await originalFrames([frame("assets/new-a1.js")])).toBeNull();
  now.mockReturnValue(2_061_000);
  expect((await originalFrames([frame("assets/new-a1.js")]))![0]!.file).toBe("src/lib/round.ts");
});

it("never asks for anything but the app's own bundles", async () => {
  const fetched = spyOn(globalThis, "fetch");
  for (const file of ["assets/../secret.js", "https://evil.example/a.js", "assets/a.js?x", "src/a.js", "unknown"]) {
    await originalFrames([frame(file)]);
  }
  expect(fetched).not.toHaveBeenCalled();
});
