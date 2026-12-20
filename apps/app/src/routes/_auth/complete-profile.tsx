import { createFileRoute } from "@tanstack/solid-router";
import * as v from "valibot";

import CompleteProfileScreen from "~/screens/_auth/complete-profile";

export const Route = createFileRoute("/_auth/complete-profile")({
  component: CompleteProfileScreen,
  validateSearch: v.object({
    redirect: v.optional(v.string()),
  }),
});
