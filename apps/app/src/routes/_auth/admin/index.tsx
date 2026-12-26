import { createFileRoute } from "@tanstack/solid-router";
import * as v from "valibot";

import OverviewScreen from "~/screens/_auth/admin/index";

const day = v.optional(v.fallback(v.optional(v.pipe(v.string(), v.isoDate())), undefined));

export const Route = createFileRoute("/_auth/admin/")({
  component: OverviewScreen,
  validateSearch: v.object({
    days: v.optional(v.fallback(v.picklist([7, 28, 84, 364]), 28)),
    /** Custom dates, instead of `days`. */
    from: day,
    to: day,
  }),
});
