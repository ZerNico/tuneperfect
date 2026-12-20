import { createFileRoute } from "@tanstack/solid-router";

import JoinScreen from "~/screens/_auth/_no-lobby/join/index";

export const Route = createFileRoute("/_auth/_no-lobby/join/")({
  component: JoinScreen,
});
