import { SourceMap } from "node:module";

import { type BundledFrame, cleanFrame, type ReportFrame } from "@tuneperfect/telemetry";

import { env } from "../config/env";

/** Only our own bundles, and only their names: the address is always the app's. */
const BUNDLE = /^assets\/([\w-]+\.js)$/;
/** The app's biggest map is about 5 MB, and errors rarely come from many files at once. */
const KEPT = 3;
const MAX_BYTES = 20_000_000;
const TIMEOUT_MS = 5000;

/** The app may just be restarting. Long enough that one report with many frames asks only once. */
const RETRY_MS = 60_000;

interface Entry {
  map: Promise<SourceMap | "gone" | null>;
  loadedAt: number;
  found: boolean;
}

const maps = new Map<string, Entry>();

/** `gone`: not part of the deployed app anymore. `null`: couldn't be asked right now. */
async function load(file: string): Promise<SourceMap | "gone" | null> {
  try {
    const response = await fetch(new URL(`/assets/${file}.map`, env.APP_URL), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // A file that's gone since the last release is answered with the app's page.
    if (response.status === 404 || response.headers.get("content-type")?.includes("html")) return "gone";
    if (!response.ok) return null;
    const text = await response.text();
    return text.length > MAX_BYTES ? null : new SourceMap(JSON.parse(text) as never);
  } catch {
    return null;
  }
}

function open(file: string): Entry {
  const entry: Entry = { map: load(file), loadedAt: Date.now(), found: false };
  entry.map = entry.map.then((map) => {
    // "Gone" can also be the old app, still answering while the new one is being deployed.
    entry.found = map !== null && map !== "gone";
    return map;
  });
  return entry;
}

function sourceMap(file: string) {
  const known = maps.get(file);
  // Back to the end, so the one that wasn't used for the longest time goes first.
  maps.delete(file);
  const entry = known && (known.found || Date.now() - known.loadedAt < RETRY_MS) ? known : open(file);
  maps.set(file, entry);
  if (maps.size > KEPT) maps.delete(maps.keys().next().value!);
  return entry.map;
}

/** Empty when the map has nothing for a place. */
interface Original {
  originalSource: string;
  originalLine: number;
}

/**
 * Turns places in the deployed phone app into the original files and lines. What can't be found stays as it is.
 * `null` when they're from an app that isn't deployed anymore.
 */
export async function originalFrames(frames: readonly BundledFrame[]): Promise<ReportFrame[] | null> {
  const originals: ReportFrame[] = [];
  for (const { column, ...frame } of frames) {
    const file = BUNDLE.exec(frame.file)?.[1];
    const map = file ? await sourceMap(file) : null;
    if (map === "gone") return null;
    const entry = map?.findEntry(frame.line - 1, column - 1) as Partial<Original> | undefined;
    originals.push(
      entry?.originalSource && entry.originalLine !== undefined
        ? cleanFrame({ name: frame.name, file: entry.originalSource, line: entry.originalLine + 1, column: 0 })
        : frame,
    );
  }
  return originals;
}
