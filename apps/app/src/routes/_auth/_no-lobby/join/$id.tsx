import { createFileRoute, useNavigate } from "@tanstack/solid-router";
import { onSettled } from "solid-js";

import { useJoinLobby } from "~/hooks/use-join-lobby";
import { notify } from "~/lib/toast";

export const Route = createFileRoute("/_auth/_no-lobby/join/$id")({
  component: RouteComponent,
});

/** A join link (the game's QR code): joins right away, or goes to the code form with what went wrong. */
function RouteComponent() {
  const params = Route.useParams();
  const navigate = useNavigate();
  const joinLobby = useJoinLobby();

  // Once, when the link opens: not a computation that could join again.
  onSettled(() => {
    joinLobby(params().id).catch((error: Error) => {
      notify({ message: error.message, intent: "error" });
      void navigate({ to: "/join" });
    });
  });

  return <div />;
}
