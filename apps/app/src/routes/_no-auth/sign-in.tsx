import { createFileRoute } from "@tanstack/solid-router";
import * as v from "valibot";

import SignInScreen from "~/screens/_no-auth/sign-in";

export const Route = createFileRoute("/_no-auth/sign-in")({
  component: SignInScreen,
  validateSearch: v.object({
    redirect: v.optional(v.string()),
    error: v.optional(v.string()),
    /** Set by the email verification link, together with the address. The router parses `1` as a number. */
    verified: v.optional(v.pipe(v.unknown(), v.transform(Boolean))),
    email: v.optional(v.string()),
  }),
});
