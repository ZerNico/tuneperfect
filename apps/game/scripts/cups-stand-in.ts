import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Chromium is linked against CUPS for printing, which the game never does, and doesn't start without it. Systems made
 * for a TV, like Batocera, don't have it, so the AppImage brings a library with the same functions that do nothing.
 * The real one would need about 20 more libraries.
 */
export function buildCupsStandIn(electronBinary: string, outputFile: string, compiler: string) {
  const real = execFileSync("ldconfig", ["-p"], { encoding: "utf8" }).match(/libcups\.so\.2 .*=> (.+)/)?.[1];
  if (!real) throw new Error("Packaging for Linux needs libcups (libcups2t64 on Ubuntu) to know its functions.");

  // Taken from the real library, so a function a newer Chromium starts to use is never forgotten.
  const provided = new Set(symbols(real, "--defined-only"));
  const needed = symbols(electronBinary, "--undefined-only").filter((name) => provided.has(name));
  if (needed.length === 0) throw new Error("Chromium doesn't use CUPS anymore: remove the stand-in.");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-cups-"));
  try {
    const source = path.join(dir, "cups.c");
    fs.writeFileSync(source, needed.map((name) => `void *${name}(void) { return 0; }\n`).join(""));
    fs.mkdirSync(path.dirname(outputFile), { recursive: true });
    execFileSync(
      compiler,
      ["-shared", "-fPIC", "-Os", "-s", "-fno-builtin", "-Wl,-soname,libcups.so.2", "-o", outputFile, source],
      { stdio: "inherit" },
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function symbols(file: string, which: "--defined-only" | "--undefined-only") {
  const output = execFileSync("nm", ["-D", which, file], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  // "                 U cupsGetDest@VERSION"
  return output.split("\n").flatMap((line) => line.trim().split(/\s+/).at(-1)?.split("@")[0] || []);
}
