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

  /** What makes two errors the same, however much of the message goes along. */
  const keyOf = async (error: CaughtError) => {
    const { name, message, frames } = describeError(error, await sources(error.stack));
    return JSON.stringify([error.code, name, message, frames[0]]);
  };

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
        const key = await keyOf(error);
        if (seen.has(key)) return;
        if (seen.size === 0) onFirst?.();
        seen.add(key);
        await queue.add(await prepare(error, describeError));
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
      const again = seen.has(await keyOf(error)) && (await sharing()) === true;
      await send({ ...(await prepare(error, describeForPlayer)), ...(again && { again }) });
    },
  };
}

export type ErrorReports = ReturnType<typeof createErrorReports>;
