import { describeError } from "@tuneperfect/error-report";

import { logger } from "../lib/logger";
import { apiVersion, telemetryService } from "./service";

const pending = new Set<Promise<void>>();

async function count(error: unknown, code: string) {
  const description = describeError(error);
  // What Postgres says is wrong, e.g. 23505. The error around it is the same for every query.
  const sqlState = (error as { cause?: { errno?: unknown } } | null | undefined)?.cause?.errno;
  const name =
    typeof sqlState === "string" && /^\w{5}$/.test(sqlState) ? `${description.name} ${sqlState}` : description.name;
  try {
    await telemetryService.recordError({
      ...description,
      name,
      source: "api",
      code: code.slice(0, 100),
      version: apiVersion,
      system: "server",
    });
  } catch (failure) {
    logger.warn(failure, "Couldn't count an error");
  }
}

async function forget(counting: Promise<void>) {
  await counting;
  pending.delete(counting);
}

/** Counts an error of the API itself. The log has the details: messages of failed queries hold what people typed. */
export function captureError(error: unknown, code: string) {
  const counting = count(error, code);
  pending.add(counting);
  void forget(counting);
}

/** Waits for errors still being counted, before the process exits. */
export async function flushErrors() {
  await Promise.all(pending);
}
