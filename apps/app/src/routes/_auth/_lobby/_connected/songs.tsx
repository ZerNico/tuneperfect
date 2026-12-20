import { createFileRoute } from "@tanstack/solid-router";

import SongsScreen from "~/screens/_auth/_lobby/_connected/songs";

export const Route = createFileRoute("/_auth/_lobby/_connected/songs")({
  component: SongsScreen,
});
