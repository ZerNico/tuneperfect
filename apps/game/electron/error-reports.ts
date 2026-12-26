import {
  describeError,
  describeForPlayer,
  formatFrame,
  type GameErrorReport,
  type RawFrame,
} from "@tuneperfect/telemetry";

import type { CaughtError } from "../src/lib/native/reports";

/** Kept while the player hasn't answered yet or the game is offline. */
const MAX_WAITING = 50;

export interface ErrorReportOptions {
  version: string;
  system: GameErrorReport["system"];
  /** Whether the player shares errors; `undefined` as long as they weren't asked. */
  sharing: () => Promise<boolean | undefined>;
  send: (report: GameErrorReport) => Promise<unknown>;
  /** Reads the source maps for a stack, and returns what turns its frames into the original ones. */
  sources: (stack: string) => Promise<(frame: RawFrame) => RawFrame>;
  /** The first error since the start, whether it's sent or not. */
  onFirst?: () => void;
}

/**
 * Sends errors to the API, for the window and the main process. Only what `describeError` lets through leaves the
 * computer, only for players who agreed, and the same error once per start. Nothing waits for it and it never throws.
 */
export function createErrorReports({ version, system, sharing, send, sources, onFirst }: ErrorReportOptions) {
  const seen = new Set<string>();
  let waiting: GameErrorReport[] = [];
  let sending: Promise<void> | undefined;

  const deliver = async () => {
    while (waiting.length > 0) {
      const share = await sharing();
      if (share === undefined) return;
      if (!share) {
        waiting = [];
        return;
      }
      const next = waiting[0]!;
      try {
        await send(next);
      } catch (error) {
        // The API turned it down: it would again. Without an answer (offline) it waits for the next error.
        if (!isRefusal(error)) return;
      }
      waiting = waiting.filter((report) => report !== next);
    }
  };

  /** Sends what's waiting, e.g. once the player has answered. */
  const flush = () =>
    (sending ??= deliver()
      .catch(() => {})
      .finally(() => {
        sending = undefined;
      }));

  const prepare = async (error: CaughtError, describe: typeof describeError | typeof describeForPlayer) => ({
    ...describe(error, await sources(error.stack)),
    code: error.code,
    version,
    system,
  });

  return {
    flush,

    async report(error: CaughtError): Promise<void> {
      try {
        const report = await prepare(error, describeError);
        const key = JSON.stringify([report.code, report.name, report.message, report.frames[0]]);
        if (seen.has(key) || waiting.length >= MAX_WAITING) return;
        if (seen.size === 0) onFirst?.();
        seen.add(key);
        waiting.push(report);
        await flush();
      } catch {
        // An error about an error helps nobody.
      }
    },

    /** Exactly what `sendByHand` sends, to read before. */
    async preview(error: CaughtError): Promise<string> {
      const { code, name, message, frames } = await prepare(error, describeForPlayer);
      const title = message ? `${name}: ${message}` : name;
      return [title, ...frames.map((frame) => `  ${formatFrame(frame)}`), "", `${code}, ${version}, ${system}`].join(
        "\n",
      );
    },

    /** The player pressed "Send report": that's the permission for this one. Fails when it didn't arrive. */
    async sendByHand(error: CaughtError): Promise<void> {
      await send(await prepare(error, describeForPlayer));
    },
  };
}

export type ErrorReports = ReturnType<typeof createErrorReports>;

/** The API answered, and said no. */
export const isRefusal = (error: unknown) => {
  const status = (error as { status?: unknown } | null | undefined)?.status;
  return typeof status === "number" && status >= 400 && status < 500;
};
