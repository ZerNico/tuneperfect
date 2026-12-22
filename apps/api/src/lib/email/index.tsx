import nodemailer from "nodemailer";

import { env } from "../../config/env";
import { logger } from "../logger";

export const mailer = nodemailer.createTransport(env.EMAIL_SMTP_URL);

const sending = new Set<Promise<void>>();

/**
 * Sends an email without waiting for it. How long the mail server takes would otherwise tell whether an address
 * has an account.
 */
export function sendEmailInBackground(...email: Parameters<typeof sendEmail>) {
  const delivery = sendEmail(...email)
    .catch((error: unknown) => logger.error(error, "Failed to send email"))
    .finally(() => sending.delete(delivery));
  sending.add(delivery);
}

/** Waits for emails still being sent, before the process exits. */
export async function flushEmails() {
  await Promise.all(sending);
}

export async function sendEmail(to: string, subject: string, html: string, text?: string) {
  await mailer.sendMail({
    from: env.EMAIL_FROM,
    to,
    subject,
    html,
    text,
  });
}
