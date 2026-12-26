export { APP_ERROR_CODES, APP_SYSTEMS, type AppErrorCode, type AppErrorReport, type BundledFrame } from "./app";
import type { BundledFrame } from "./app";

export { createReportQueue, isRefusal } from "./queue";
export { type CountEvent, type CountKey, COUNTS, type GameCounts, isCount, MAX_COUNT, MAX_COUNTS } from "./counts";
export { GAME_ERROR_CODES, type GameErrorCode, type GameErrorReport, SYSTEMS } from "./game";

/** One line of a stack, as the engine wrote it. */
export interface RawFrame {
  name: string;
  file: string;
  line: number;
  column: number;
}

export interface ReportFrame {
  name: string;
  file: string;
  line: number;
}

export interface ErrorDescription {
  name: string;
  message: string;
  frames: ReportFrame[];
}

/** What's left of an error after it crossed a process border. */
export interface ErrorLike {
  name?: unknown;
  message?: unknown;
  stack?: unknown;
}

export const MAX_FRAMES = 20;
export const MAX_NAME = 60;
export const MAX_MESSAGE = 300;
export const MAX_FUNCTION = 80;
export const MAX_FILE = 120;

const IDENTIFIER = String.raw`[\w$.]{1,60}`;

/** The key in `list[key]` is a value: it could be a player's name. */
const withoutKey = (message: string) =>
  message.replace(/^(Cannot (?:read|set) properties of (?:undefined|null)) \((?:reading|setting) '.*'\)$/s, "$1");

/** Messages JavaScript writes itself, with nothing in them but names from our code. */
const KNOWN_MESSAGES = [
  /^Cannot (read|set) properties of (undefined|null)$/,
  new RegExp(
    String.raw`^${IDENTIFIER}(\(\.\.\.\))?(\.${IDENTIFIER})? is not (a function|a constructor|defined|iterable)$`,
  ),
  new RegExp(String.raw`^(undefined|null) is not an object \(evaluating '${IDENTIFIER}'\)$`),
  new RegExp(String.raw`^Cannot access '${IDENTIFIER}' before initialization$`),
  /^Assignment to constant variable\.$/,
  /^Maximum call stack size exceeded\.?$/,
  /^Invalid (array length|time value|string length)$/,
  /^Failed to fetch$/,
  /^fetch failed$/,
];

/** Folders our code is in. What comes before them is where the player installed the game. */
const ROOTS = "(?:src|electron|dist|dist-electron|assets)";
/** From a source map, relative to the bundle: the first of our folders. */
const RELATIVE_SOURCE = new RegExp(String.raw`(?:^|/)(${ROOTS}/[\w$@.\-/]+)$`);
/** On a disk or a server: only the last one is surely ours, the others can be where the game was installed. */
const ABSOLUTE_SOURCE = new RegExp(String.raw`^.*/(${ROOTS}/[\w$@.\-/]+)$`);
const DEPENDENCY = /\/node_modules\/(?:\.bun\/[^/]+\/node_modules\/)?((?:@[\w.-]+\/)?[\w.-]+)\//;

/** Reads V8's `at name (file:1:2)` and JavaScriptCore's `name@file:1:2`. Lines that are neither are left out. */
export function parseStack(stack: string): RawFrame[] {
  const frames: RawFrame[] = [];
  for (const text of stack.split("\n")) {
    const line = text.trim();
    // Only real frame lines: the message above them can span lines and say anything.
    const match = /^at (?:(.*?) \()?(.*?):(\d+):(\d+)\)?$/.exec(line) ?? /^([\w$.<>/]*)@(.*?):(\d+):(\d+)$/.exec(line);
    if (!match?.[2]) continue;
    frames.push({ name: match[1] ?? "", file: match[2], line: Number(match[3]), column: Number(match[4]) });
    if (frames.length === MAX_FRAMES) break;
  }
  return frames;
}

/** The file inside our code or the package it's from, never the folders above. */
function cleanFile(file: string): string {
  const path = file.replaceAll("\\", "/").replace(/[?#].*$/, "");
  const dependency = DEPENDENCY.exec(path)?.[1];
  if (dependency) return dependency.slice(0, MAX_FILE);
  if (/^node:[\w/]+$/.test(path)) return path.slice(0, MAX_FILE);
  const source = /^(\/|[A-Za-z][\w+.-]*:)/.test(path) ? ABSOLUTE_SOURCE : RELATIVE_SOURCE;
  return (source.exec(path)?.[1] ?? "unknown").slice(0, MAX_FILE);
}

export function cleanFrame(frame: RawFrame): ReportFrame {
  const name = frame.name.replace(/^(async|new) /, "").replace(/ \[as .*\]$/, "");
  return {
    name: /^[\w$.<>#]+$/.test(name) ? name.slice(0, MAX_FUNCTION) : "anonymous",
    file: cleanFile(frame.file),
    line: frame.line,
  };
}

function errorLike(error: unknown): ErrorLike {
  return typeof error === "object" && error !== null ? error : {};
}

const cleanName = (name: unknown) =>
  (typeof name === "string" && /^[A-Za-z][\w.]*( [\w.]+)?$/.test(name) ? name : "Error").slice(0, MAX_NAME);

/** What of an error may be sent without anyone looking at it. `resolve` turns a frame of a bundle into its source. */
export function describeError(error: unknown, resolve: (frame: RawFrame) => RawFrame = (frame) => frame) {
  const { name, message, stack } = errorLike(error);
  const text = typeof message === "string" ? withoutKey(message) : "";
  return {
    name: cleanName(name),
    message: KNOWN_MESSAGES.some((known) => known.test(text)) ? text.slice(0, MAX_MESSAGE) : "",
    frames: typeof stack === "string" ? parseStack(stack).map((frame) => cleanFrame(resolve(frame))) : [],
  } satisfies ErrorDescription;
}

/** The same with columns, for a minified bundle whose source maps are elsewhere. */
export function describeBundled(error: unknown): Omit<ErrorDescription, "frames"> & { frames: BundledFrame[] } {
  const description = describeError(error);
  const { stack } = errorLike(error);
  const raw = typeof stack === "string" ? parseStack(stack) : [];
  return {
    ...description,
    frames: description.frames.map((frame, index) => ({ ...frame, column: raw[index]!.column })),
  };
}

/** The same with the message, for a report the player reads before sending it. Folders are cut off even here. */
export function describeForPlayer(error: unknown, resolve?: (frame: RawFrame) => RawFrame): ErrorDescription {
  const { message } = errorLike(error);
  const text = typeof message === "string" ? message : typeof error === "string" ? error : "";
  return {
    ...describeError(error, resolve),
    message: text.replace(/(?:[A-Za-z]:|~)?(?:[\\/][^\\/\n"'`:]+)+[\\/]/g, "…/").slice(0, MAX_MESSAGE),
  };
}

export const formatFrame = (frame: ReportFrame) => `at ${frame.name} (${frame.file}:${frame.line})`;
