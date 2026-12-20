import { createFileRoute } from "@tanstack/solid-router";

import LobbyScreen from "~/screens/_auth/_lobby/index";

export const Route = createFileRoute("/_auth/_lobby/")({
  component: LobbyScreen,
});
