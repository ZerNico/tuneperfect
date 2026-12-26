import { expect, it } from "bun:test";

import { parseDownloads } from "./downloads";

const asset = (name: string, download_count: number) => ({ name, download_count, size: 1 });

it("adds up installers per version and system", () => {
  expect(
    parseDownloads([
      {
        tag_name: "v0.7.0",
        draft: false,
        assets: [
          asset("Tune.Perfect_0.7.0_x64-setup.exe", 10),
          asset("Tune.Perfect_0.7.0_arm64-setup.exe", 2),
          asset("Tune.Perfect_0.7.0_x64-setup.exe.sig", 900),
          asset("Tune.Perfect_0.7.0_aarch64.dmg", 5),
          asset("Tune.Perfect_0.7.0_aarch64.app.tar.gz", 300),
          asset("Tune.Perfect_0.7.0_amd64.AppImage", 3),
          asset("Tune.Perfect-0.7.0-1.x86_64.rpm", 1),
        ],
      },
      { tag_name: "v0.8.0", draft: true, assets: [asset("Tune.Perfect_0.8.0_x64-setup.exe", 1)] },
      { tag_name: "nightly", draft: false, assets: [asset("Tune.Perfect_x64-setup.exe", 1)] },
    ]),
  ).toEqual([
    { version: "0.7.0", system: "windows", total: 12 },
    { version: "0.7.0", system: "macos", total: 5 },
    { version: "0.7.0", system: "linux", total: 4 },
  ]);
});

it("doesn't take anything else for releases", () => {
  expect(() => parseDownloads({ message: "API rate limit exceeded" })).toThrow();
});
