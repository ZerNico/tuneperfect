import { createFileRoute, Outlet, redirect } from "@tanstack/solid-router";

import { sessionQueryOptions } from "~/lib/auth";

/** Only hides the pages: the API checks the role itself on every request. */
export const Route = createFileRoute("/_auth/admin")({
  component: Outlet,
  beforeLoad: async ({ context }) => {
    const session = await context.queryClient.ensureQueryData(sessionQueryOptions());
    if (session?.role !== "admin") throw redirect({ to: "/" });
  },
});
