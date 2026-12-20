import { createFileRoute } from "@tanstack/solid-router";

import ClubsIndexScreen from "~/screens/_auth/clubs/index";

export const Route = createFileRoute("/_auth/clubs/")({
  component: ClubsIndexScreen,
});
