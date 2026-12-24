import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";

import { call } from "@orpc/server";

import { env } from "../config/env";
import { updateRouter } from "./router";
import { updateService } from "./service";

const context = { cookies: new Bun.CookieMap(), headers: new Headers(), resHeaders: new Headers() };
const input = { target: "linux", arch: "x86_64", currentVersion: "0.3.0" };
const original = {
  VERSION: env.VERSION,
  TAURI_VERSION: env.TAURI_VERSION,
  TAURI_MIGRATION_ENABLED: env.TAURI_MIGRATION_ENABLED,
  GITHUB_REPO: env.GITHUB_REPO,
};

function stubRelease() {
  return spyOn(updateService, "resolveUpdate").mockImplementation(async ({ releaseVersion }) => ({
    version: releaseVersion.replace(/^v/, ""),
    url: `https://example.com/${releaseVersion}`,
    signature: "c2ln",
  }));
}

afterEach(() => {
  mock.restore();
  Object.assign(env, original);
});

describe("getUpdate (installed Tauri versions)", () => {
  it("offers nothing while TAURI_VERSION is unset, even when a newer release exists", async () => {
    Object.assign(env, { VERSION: "v0.5.0", TAURI_VERSION: undefined });
    const resolve = stubRelease();

    expect(await call(updateRouter.getUpdate, input, { context })).toEqual({ status: 204 });
    expect(resolve).not.toHaveBeenCalled();
  });

  it("offers TAURI_VERSION, never the latest release", async () => {
    Object.assign(env, { VERSION: "v0.5.0", TAURI_VERSION: "v0.3.1" });
    stubRelease();

    const result = await call(updateRouter.getUpdate, input, { context });
    expect(result).toMatchObject({ status: 200, body: { version: "0.3.1" } });
  });
});

describe("getElectronUpdate", () => {
  const ask = (currentVersion: string) =>
    call(updateRouter.getElectronUpdate, { ...input, currentVersion }, { context });

  it.each(["0.3.3", "0.4.0", "0.6.0"])("offers the latest release to %s", async (version) => {
    Object.assign(env, { VERSION: "v0.7.0", TAURI_VERSION: "v0.3.3" });
    stubRelease();

    expect(await ask(version)).toMatchObject({ status: 200, body: { version: "0.7.0" } });
  });

  it("lets older Tauri versions update to TAURI_VERSION before they move", async () => {
    Object.assign(env, { VERSION: "v0.7.0", TAURI_VERSION: "v0.3.3" });
    stubRelease();

    expect(await ask("0.3.2")).toEqual({ status: 204 });
    expect(await call(updateRouter.getUpdate, { ...input, currentVersion: "0.3.2" }, { context })).toMatchObject({
      status: 200,
      body: { version: "0.3.3" },
    });
  });

  it("offers the latest release while TAURI_VERSION is unset", async () => {
    Object.assign(env, { VERSION: "v0.7.0", TAURI_VERSION: undefined });
    stubRelease();

    expect(await ask("0.3.2")).toMatchObject({ status: 200, body: { version: "0.7.0" } });
  });
});

describe("getTauriMigration", () => {
  const ask = (target: string) => call(updateRouter.getTauriMigration, { target }, { context });

  it("is off everywhere while TAURI_MIGRATION_ENABLED is unset", async () => {
    Object.assign(env, { TAURI_MIGRATION_ENABLED: [] });

    expect(await ask("darwin")).toEqual({ enabled: false });
    expect(await ask("windows")).toEqual({ enabled: false });
  });

  it("is on only for the listed platforms", async () => {
    Object.assign(env, { TAURI_MIGRATION_ENABLED: ["darwin", "linux"] });

    expect(await ask("darwin")).toEqual({ enabled: true });
    expect(await ask("linux")).toEqual({ enabled: true });
    expect(await ask("windows")).toEqual({ enabled: false });
  });

  it("is on for every platform with all", async () => {
    Object.assign(env, { TAURI_MIGRATION_ENABLED: ["all"] });

    expect(await ask("windows")).toEqual({ enabled: true });
  });
});
