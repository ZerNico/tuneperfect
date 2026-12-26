import {
  createReportQueue,
  describeError,
  describeForPlayer,
  formatFrame,
  type GameErrorReport,
  type RawFrame,
} from "@tuneperfect/telemetry";

import type { CaughtError } from "../src/lib/native/reports";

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
  const queue = createReportQueue({ sharing, send });

  const prepare = async (error: CaughtError, describe: typeof describeError | typeof describeForPlayer) => ({
    ...describe(error, await sources(error.stack)),
    code: error.code,
    version,
    system,
  });

  return {
    /** Sends what's waiting, e.g. once the player has answered. */
    flush: queue.flush,

    async report(error: CaughtError): Promise<void> {
      try {
        const report = await prepare(error, describeError);
        const key = JSON.stringify([report.code, report.name, report.message, report.frames[0]]);
        if (seen.has(key)) return;
        if (seen.size === 0) onFirst?.();
        seen.add(key);
        await queue.add(report);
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
