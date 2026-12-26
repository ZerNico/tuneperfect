import { createFileRoute, redirect } from "@tanstack/solid-router";

export const Route = createFileRoute("/_auth/admin/")({
  beforeLoad: () => {
    throw redirect({ to: "/admin/errors" });
  },
});
