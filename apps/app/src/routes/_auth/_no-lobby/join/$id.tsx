import { createFileRoute } from "@tanstack/solid-router";

import JoinByCodeScreen from "~/screens/_auth/_no-lobby/join/$id";

export const Route = createFileRoute("/_auth/_no-lobby/join/$id")({
  component: JoinByCodeScreen,
});
