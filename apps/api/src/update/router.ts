import { os } from "@orpc/server";
import semver from "semver";
import * as v from "valibot";

import { base } from "../base";
import { env } from "../config/env";
import { updateService } from "./service";

const updateInput = v.object({
  target: v.string(),
  arch: v.string(),
  currentVersion: v.string(),
});

async function respond(input: v.InferOutput<typeof updateInput>, releaseVersion: string | undefined) {
  if (!releaseVersion) return { status: 204 };
  const update = await updateService.resolveUpdate({ githubRepo: env.GITHUB_REPO, releaseVersion, ...input });
  return update ? { status: 200, body: update } : { status: 204 };
}

/** Every Electron release has a higher version than the last Tauri one. */
function isOutdatedTauri(version: string) {
  const current = semver.coerce(version);
  const lastTauri = semver.coerce(env.TAURI_VERSION);
  return !!current && !!lastTauri && semver.lt(current, lastTauri);
}

export const updateRouter = os.prefix("/updates").router({
  /**
   * Polled by installed Tauri versions of the game. Serves only `TAURI_VERSION` (the last
   * Tauri release, eventually the one that migrates to Electron) and nothing when it's
   * unset, so these installs never update straight into an Electron build.
   */
  getUpdate: base
    .route({
      path: "/{target}/{arch}/{currentVersion}",
      method: "GET",
      outputStructure: "detailed",
    })
    .input(updateInput)
    .handler(({ input }) => respond(input, env.TAURI_VERSION)),

  /**
   * Asked by the last Tauri release before it moves the install to Electron. Controlled
   * by `TAURI_MIGRATION_ENABLED`, so the rollout can go per platform and be switched off.
   */
  getTauriMigration: base
    .route({ path: "/tauri-migration/{target}", method: "GET" })
    .input(v.object({ target: v.string() }))
    .output(v.object({ enabled: v.boolean() }))
    .handler(({ input }) => {
      const enabled = env.TAURI_MIGRATION_ENABLED;
      return { enabled: enabled.includes("all") || enabled.includes(input.target.toLowerCase()) };
    }),

  /**
   * Polled by the Electron app, and asked by Tauri versions that move to it. Those send their own
   * version: older ones than `TAURI_VERSION` get nothing here, so they take that update first and
   * move with its fixes. 0.3.2 checks for the move before it checks for updates.
   */
  getElectronUpdate: base
    .route({
      path: "/electron/{target}/{arch}/{currentVersion}",
      method: "GET",
      outputStructure: "detailed",
    })
    .input(updateInput)
    .handler(({ input }) => respond(input, isOutdatedTauri(input.currentVersion) ? undefined : env.VERSION)),
});
