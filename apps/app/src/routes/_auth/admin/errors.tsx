import { createFileRoute } from "@tanstack/solid-router";
import * as v from "valibot";

import ErrorsScreen from "~/screens/_auth/admin/errors";

export const Route = createFileRoute("/_auth/admin/errors")({
  component: ErrorsScreen,
  validateSearch: v.object({
    status: v.optional(v.fallback(v.picklist(["open", "fixed", "ignored"]), "open")),
    id: v.optional(v.string()),
  }),
});
