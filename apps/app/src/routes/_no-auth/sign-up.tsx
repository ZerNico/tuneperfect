import { createFileRoute } from "@tanstack/solid-router";
import * as v from "valibot";

import SignUpScreen from "~/screens/_no-auth/sign-up";

export const Route = createFileRoute("/_no-auth/sign-up")({
  component: SignUpScreen,

  validateSearch: v.object({
    redirect: v.optional(v.string()),
  }),
});
