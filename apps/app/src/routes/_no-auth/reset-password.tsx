import { createFileRoute } from "@tanstack/solid-router";
import * as v from "valibot";

import ResetPasswordScreen from "~/screens/_no-auth/reset-password";

export const Route = createFileRoute("/_no-auth/reset-password")({
  component: ResetPasswordScreen,
  validateSearch: v.object({
    token: v.optional(v.string()),
    redirect: v.optional(v.string()),
  }),
});
