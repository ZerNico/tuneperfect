import { createEventListener } from "@solid-primitives/event-listener";
import { useQuery, useQueryClient } from "@tanstack/solid-query";
import { Outlet, useNavigate } from "@tanstack/solid-router";
import { createEffect, createMemo, onCleanup } from "solid-js";

import { sessionQueryOptions } from "~/lib/auth";
import { startConnection, stopConnection } from "~/stores/connection";

export default function AuthLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useQuery(() => sessionQueryOptions());

  createEventListener(window, "session:expired", () => {
    // Otherwise sign-in finds the cached session and sends us straight back
    queryClient.setQueryData(sessionQueryOptions().queryKey, null);
    void navigate({ to: "/sign-in", search: { redirect: location.pathname } });
  });

  // Only a different user or lobby changes the connection, not every session refetch.
  const lobbyMember = createMemo(
    () => {
      const user = session.data;
      return user?.id && user.lobbyId ? { userId: user.id, lobbyId: user.lobbyId } : null;
    },
    { equals: (a, b) => a?.userId === b?.userId && a?.lobbyId === b?.lobbyId },
  );
  createEffect(lobbyMember, (member, previous) => {
    // A different lobby is a different game: start over (the first run continues `beforeLoad`'s start).
    if (previous || !member) stopConnection();
    if (member) startConnection(member.userId);
  });

  onCleanup(() => {
    stopConnection();
  });

  return <Outlet />;
}
