import { renderErrorDigest } from "@tuneperfect/email";
import { Cron } from "croner";

import { env } from "../config/env";
import { sendEmail } from "../lib/email";
import { logger } from "../lib/logger";
import { fetchDownloads } from "./downloads";
import { telemetryService } from "./service";

/** More than this in one email helps nobody, the page has them all. */
const LISTED = 10;

/** One email with everything new or back since the last one. */
export async function announceErrors() {
  const errors = await telemetryService.unannouncedErrors();
  if (errors.length === 0) return;
  const emails = await telemetryService.adminEmails();
  if (emails.length === 0) return;

  const first = errors[0]!;
  const { html, text } = await renderErrorDigest({
    errors: errors.slice(0, LISTED).map((error) => ({
      code: error.code,
      // Without the message: one sent by hand can say anything, and emails aren't deleted after 90 days.
      title: error.name,
      returned: error.returnedAt !== null,
    })),
    more: Math.max(0, errors.length - LISTED),
    url: new URL("/admin/errors", env.APP_URL).href,
  });
  const subject = errors.length === 1 ? `Error: ${first.code}` : `${errors.length} new errors`;
  const results = await Promise.allSettled(emails.map((email) => sendEmail(email, subject, html, text)));
  const failures = results.flatMap((result) => (result.status === "rejected" ? [result.reason as unknown] : []));
  // When the mail server is down, the next run tries again. One bad address mustn't repeat the email for the others.
  if (failures.length === emails.length) throw failures[0];
  for (const failure of failures) logger.error(failure, "Failed to email new errors to one admin");
  await telemetryService.markAnnounced(errors.map((error) => error.id));
}

export function setupTelemetryJobs() {
  // `protect`: a slow mail server mustn't make the next run send the same errors again.
  const announce = new Cron("*/15 * * * *", { protect: true }, async () => {
    try {
      await announceErrors();
    } catch (error) {
      logger.error(error, "Failed to email new errors");
    }
  });
  const cleanUp = new Cron("30 3 * * *", async () => {
    try {
      logger.info(`Deleted ${await telemetryService.deleteOldErrors()} old errors`);
    } catch (error) {
      logger.error(error, "Failed to delete old errors");
    }
  });
  const { GITHUB_REPO } = env;
  if (GITHUB_REPO) {
    const downloads = new Cron("5 * * * *", { protect: true }, async () => {
      try {
        await telemetryService.addDownloads(await fetchDownloads(GITHUB_REPO));
      } catch (error) {
        logger.warn(error, "Couldn't count downloads");
      }
    });
    logger.info(`Download count scheduled: ${String(downloads.nextRun())}`);
  }
  logger.info(`Error jobs scheduled: ${String(announce.nextRun())}, ${String(cleanUp.nextRun())}`);
}
