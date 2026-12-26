/** @jsxImportSource react */
export { VerifyEmail } from "./emails/verify-email";

import { render } from "@react-email/render";

import { ErrorDigest, type ErrorDigestProps } from "./emails/error-digest";
import type { ResetPasswordProps } from "./emails/reset-password";
import { ResetPassword } from "./emails/reset-password";
import { VerifyEmail, type VerifyEmailProps } from "./emails/verify-email";

export async function renderVerifyEmail(props: VerifyEmailProps) {
  const html = await render(<VerifyEmail {...props} />);
  const text = await render(<VerifyEmail {...props} />, {
    plainText: true,
  });

  return { html, text };
}

export async function renderResetPassword(props: ResetPasswordProps) {
  const html = await render(<ResetPassword {...props} />);
  const text = await render(<ResetPassword {...props} />, {
    plainText: true,
  });

  return { html, text };
}

export async function renderErrorDigest(props: ErrorDigestProps) {
  const html = await render(<ErrorDigest {...props} />);
  const text = await render(<ErrorDigest {...props} />, {
    plainText: true,
  });

  return { html, text };
}
