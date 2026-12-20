import { createFileRoute, redirect } from "@tanstack/solid-router";
import * as v from "valibot";

import { OfflineErrorUI, SessionPendingUI } from "~/components/connection-state";
import { sessionQueryOptions } from "~/lib/auth";
import { tryCatch } from "~/lib/utils/try-catch";
import AuthLayout from "~/screens/_auth";
import { startConnection } from "~/stores/connection";

export const Route = createFileRoute("/_auth")({
  component: AuthLayout,
  errorComponent: OfflineErrorUI,
  pendingComponent: SessionPendingUI,
  validateSearch: v.object({
    redirect: v.optional(v.string()),
  }),
  beforeLoad: async ({ context, location, search }) => {
    const [error, session] = await tryCatch(context.queryClient.ensureQueryData(sessionQueryOptions()));

    // Couldn't ask (offline, server trouble): not the same as signed out, so no trip to sign-in
    if (error) throw error;
    if (session === null) {
      throw redirect({ to: "/sign-in", search: { redirect: search.redirect ?? location.pathname } });
    }

    if (session.username === null) {
      if (location.pathname === "/complete-profile") {
        return;
      }

      throw redirect({ to: "/complete-profile", search: { redirect: search.redirect ?? location.pathname } });
    }

    if (session.id && session.lobbyId) {
      startConnection(session.id);
    }
  },
});
