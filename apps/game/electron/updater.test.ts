import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { ed25519 } from "@noble/curves/ed25519.js";
import { blake2b } from "@noble/hashes/blake2.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const app = vi.hoisted(() => ({
  isPackaged: true,
  getVersion: () => "0.5.3",
  relaunch: vi.fn<(options: { execPath: string }) => void>(),
  exit: vi.fn<() => void>(),
  quit: vi.fn<() => void>(),
}));
vi.mock("electron", () => ({ app }));
// Programs the update starts and leaves running. The ones it waits for are real.
const spawn = vi.hoisted(() => vi.fn(() => ({ unref: () => {} })));
vi.mock("node:child_process", async (original) => ({ ...(await original<object>()), spawn }));

const encode = (text: string) => new TextEncoder().encode(text);
const base64 = (...parts: Uint8Array[]) => Buffer.concat(parts).toString("base64");

/** A signing key like the release workflow's, in minisign's format. */
function createKey() {
  const secret = ed25519.utils.randomSecretKey();
  const id = new Uint8Array(8).fill(7);
  const file = (...lines: string[]) => btoa(`${lines.join("\n")}\n`);
  return {
    publicKey: file("untrusted comment: key", base64(encode("Ed"), id, ed25519.getPublicKey(secret))),
    sign: (data: Uint8Array) => {
      const signature = ed25519.sign(blake2b(data, { dkLen: 64 }), secret);
      const trusted = "file:update";
      return file(
        "untrusted comment: signature",
        base64(encode("ED"), id, signature),
        `trusted comment: ${trusted}`,
        base64(ed25519.sign(Buffer.concat([signature, encode(trusted)]), secret)),
      );
    },
  };
}

const key = createKey();
const ENDPOINT = "https://api.test/updates/{{target}}/{{arch}}/{{current_version}}";
const DOWNLOAD = "https://releases.test/update";

let dir: string;
const at = (...parts: string[]) => path.join(dir, ...parts);
const read = (...parts: string[]) => fs.readFileSync(at(...parts), "utf8");

/** What the API and the release page answer. */
function serve(update: object | null, file: Response | Uint8Array = new Response(null, { status: 404 })) {
  const requests: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    requests.push(url);
    if (url === DOWNLOAD) return file instanceof Response ? file : new Response(Buffer.from(file));
    return update ? Response.json(update) : new Response(null, { status: 204 });
  });
  return requests;
}

/** Puts a program first on the PATH. */
function program(name: string, script: string) {
  fs.mkdirSync(at("bin"), { recursive: true });
  fs.writeFileSync(at("bin", name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
}

const loadUpdater = async () => {
  vi.resetModules();
  return import("./updater");
};

/** Finds and installs the update; `beforeExit` says whether the stores were saved. */
async function install() {
  const { checkForUpdate, installUpdate } = await loadUpdater();
  expect(await checkForUpdate()).toMatchObject({ version: "0.6.0" });
  const beforeExit = vi.fn(async () => {});
  await installUpdate(() => {}, beforeExit);
  return { beforeExit };
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-updater-"));
  fs.mkdirSync(at("tmp"));
  vi.spyOn(os, "tmpdir").mockReturnValue(at("tmp"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("PATH", `${at("bin")}:${process.env.PATH}`);
  vi.stubEnv("TUNEPERFECT_UPDATE_ENDPOINT", ENDPOINT);
  vi.stubEnv("TUNEPERFECT_UPDATE_PUBKEY", key.publicKey);
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fs.rmSync(dir, { recursive: true, force: true });
});

const update = (data: Uint8Array) => ({ version: "0.6.0", url: DOWNLOAD, signature: key.sign(data) });

describe("checking for an update", () => {
  beforeEach(() => {
    vi.spyOn(process, "platform", "get").mockReturnValue("linux");
    vi.spyOn(process, "arch", "get").mockReturnValue("x64");
    vi.stubEnv("APPIMAGE", at("game.AppImage"));
  });

  it("asks for this platform and version", async () => {
    const requests = serve(null);
    const { checkForUpdate } = await loadUpdater();
    expect(await checkForUpdate()).toBeNull();
    expect(requests).toEqual(["https://api.test/updates/linux/x86_64/0.5.3"]);
  });

  it.each(["0.5.3", "0.5.2", "v0.4.9"])("never goes back or sideways to %s", async (version) => {
    serve({ version, url: DOWNLOAD, signature: "" });
    const { checkForUpdate } = await loadUpdater();
    expect(await checkForUpdate()).toBeNull();
  });

  it("leaves a deb or rpm install to the package manager", async () => {
    vi.stubEnv("APPIMAGE", undefined);
    const requests = serve(update(encode("x")));
    const { checkForUpdate, installUpdate } = await loadUpdater();
    expect(await checkForUpdate()).toBeNull();
    expect(requests).toEqual([]);
    await expect(
      installUpdate(
        () => {},
        async () => {},
      ),
    ).rejects.toThrow("No update available");
  });
});

describe("updating an AppImage", () => {
  const image = encode("new version");

  beforeEach(() => {
    vi.spyOn(process, "platform", "get").mockReturnValue("linux");
    vi.stubEnv("APPIMAGE", at("game.AppImage"));
    fs.writeFileSync(at("game.AppImage"), "old version", { mode: 0o755 });
  });

  /** The installed game is as it was, and nothing restarted. */
  const expectUntouched = () => {
    expect(read("game.AppImage")).toBe("old version");
    expect(fs.existsSync(at("game.AppImage.update"))).toBe(false);
    expect(app.exit).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
  };

  it("replaces the file, saves and restarts", async () => {
    serve(update(image), image);
    const { beforeExit } = await install();
    expect(read("game.AppImage")).toBe("new version");
    expect(fs.statSync(at("game.AppImage")).mode & 0o111).toBe(0o111);
    expect(beforeExit).toHaveBeenCalledOnce();
    expect(app.exit).toHaveBeenCalledOnce();
  });

  it.each([
    ["a download that isn't there", () => new Response(null, { status: 404 })],
    ["a download cut short", () => image.slice(0, -1)],
    ["a changed download", () => encode("evil version")],
  ])("changes nothing after %s", async (_, file) => {
    serve(update(image), file());
    await expect(install()).rejects.toThrow(/Download failed|signature is invalid/);
    expectUntouched();
  });

  it("changes nothing when the connection breaks", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(image.slice(0, 3));
        controller.error(new Error("connection reset"));
      },
    });
    serve(update(image), new Response(body));
    await expect(install()).rejects.toThrow("connection reset");
    expectUntouched();
  });

  it("changes nothing when it's signed with another key", async () => {
    serve({ ...update(image), signature: createKey().sign(image) }, image);
    await expect(install()).rejects.toThrow("signature is invalid");
    expectUntouched();
  });

  it("changes nothing when the new file can't be put in place", async () => {
    serve(update(image), image);
    vi.spyOn(fs, "renameSync").mockImplementation(() => {
      throw new Error("EACCES");
    });
    await expect(install()).rejects.toThrow("EACCES");
    expectUntouched();
  });

  it("restarts even when saving fails, and removes earlier downloads", async () => {
    fs.mkdirSync(at("tmp", "tuneperfect-update-old"));
    fs.mkdirSync(at("tmp", "someone-elses"));
    serve(update(image), image);
    const { checkForUpdate, installUpdate } = await loadUpdater();
    await checkForUpdate();
    await installUpdate(
      () => {},
      async () => {
        throw new Error("disk full");
      },
    );
    expect(app.exit).toHaveBeenCalledOnce();
    expect(fs.existsSync(at("tmp", "tuneperfect-update-old"))).toBe(false);
    expect(fs.existsSync(at("tmp", "someone-elses"))).toBe(true);
  });
});

describe("updating on macOS", () => {
  // A path with everything a shell or AppleScript could trip over.
  const APP = `Nina's "Games" $HOME \\ Tune Perfect.app`;
  let archive: Uint8Array;

  const bundle = (root: string, version: string) => {
    fs.mkdirSync(path.join(root, "Contents", "MacOS"), { recursive: true });
    fs.writeFileSync(path.join(root, "Contents", "version"), version);
  };
  const installed = () => read("Applications", APP, "Contents", "version");
  const leftovers = () => fs.readdirSync(at("Applications")).filter((entry) => entry !== APP);

  beforeEach(() => {
    vi.spyOn(process, "platform", "get").mockReturnValue("darwin");
    bundle(at("Applications", APP), "old");
    bundle(at("release", "Tune Perfect.app"), "new");
    execFileSync("tar", ["-czf", at("update.tar.gz"), "-C", at("release"), "Tune Perfect.app"]);
    archive = fs.readFileSync(at("update.tar.gz"));
    vi.spyOn(process, "execPath", "get").mockReturnValue(at("Applications", APP, "Contents", "MacOS", "tuneperfect"));

    // The Mac's own tools, so this also runs on Linux.
    program("ditto", 'cp -R "$1" "$2"');
    program("xattr", "exit 0");
    program("plutil", "echo tuneperfect-next");
    program("osascript", `echo asked >> '${at("asked")}'; exit 1`);
  });

  it("swaps the app and starts the new one's binary", async () => {
    serve(update(archive), archive);
    await install();
    expect(installed()).toBe("new");
    expect(leftovers()).toEqual([]);
    expect(app.relaunch.mock.calls[0]?.[0].execPath).toBe(
      at("Applications", APP, "Contents", "MacOS", "tuneperfect-next"),
    );
    expect(fs.existsSync(at("asked"))).toBe(false);
  });

  it("keeps the installed app when copying the new one fails", async () => {
    // Half a copy, like on a full disk. Also when it's tried again as administrator.
    program("ditto", 'mkdir -p "$2/Contents"; exit 1');
    serve(update(archive), archive);
    await expect(install()).rejects.toThrow();
    expect(installed()).toBe("old");
    expect(leftovers()).toEqual([]);
    expect(app.exit).not.toHaveBeenCalled();
  });

  it("puts the installed app back when the new one can't take its place", async () => {
    program("mv", 'case "$1" in *.update) exit 1;; esac; exec /bin/mv "$@"');
    serve(update(archive), archive);
    await expect(install()).rejects.toThrow();
    expect(installed()).toBe("old");
    expect(leftovers()).toEqual([]);
  });

  it("asks for an administrator when it may not replace the app", async () => {
    // The first attempt has no permission; the one with a password does.
    program("ditto", `[ -e '${at("asked")}' ] || exit 1; cp -R "$1" "$2"`);
    program("osascript", `echo "$2" > '${at("asked")}'`);
    serve(update(archive), archive);
    await install();

    // Run what AppleScript would hand to the shell.
    const [, literal] = /^do shell script "(.*)" with administrator privileges\n$/s.exec(read("asked"))!;
    execFileSync("/bin/sh", ["-c", literal!.replace(/\\(["\\])/g, "$1")]);
    expect(installed()).toBe("new");
    expect(leftovers()).toEqual([]);
  });
});

describe("updating on Windows", () => {
  it("runs the verified installer and quits", async () => {
    vi.spyOn(process, "platform", "get").mockReturnValue("win32");
    const setup = encode("setup");
    serve(update(setup), setup);
    await install();
    const [file, args] = spawn.mock.calls[0] as unknown as [string, string[]];
    expect(fs.readFileSync(file, "utf8")).toBe("setup");
    expect(args).toEqual(["/S", "--updated", "--force-run"]);
    expect(app.quit).toHaveBeenCalledOnce();
  });
});
