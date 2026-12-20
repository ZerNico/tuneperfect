import { useNavigate, getRouteApi } from "@tanstack/solid-router";
import { onSettled } from "solid-js";

import { useJoinLobby } from "~/hooks/use-join-lobby";
import { t } from "~/lib/i18n";
import { notify } from "~/lib/toast";

const route = getRouteApi("/_auth/_no-lobby/join/$id");

/** A join link (the game's QR code): joins right away, or goes to the code form with what went wrong. */
export default function JoinByCodeScreen() {
  const params = route.useParams();
  const navigate = useNavigate();
  const joinLobby = useJoinLobby();

  // Once, when the link opens: not a computation that could join again.
  onSettled(() => {
    joinLobby(params().id).catch((error: unknown) => {
      notify({ message: error instanceof Error ? error.message : t("error.unknown"), intent: "error" });
      void navigate({ to: "/join" });
    });
  });

  return <div />;
}
