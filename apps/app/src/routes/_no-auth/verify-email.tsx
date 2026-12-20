import { createFileRoute } from "@tanstack/solid-router";
import * as v from "valibot";

import VerifyEmailScreen from "~/screens/_no-auth/verify-email";

export const Route = createFileRoute("/_no-auth/verify-email")({
  component: VerifyEmailScreen,
  validateSearch: v.object({
    redirect: v.optional(v.string()),
    /** The address the link went to, when we know it (after sign-up or sign-in). */
    email: v.optional(v.string()),
  }),
});
