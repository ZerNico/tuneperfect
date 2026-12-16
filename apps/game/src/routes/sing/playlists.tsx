import { createFileRoute } from "@tanstack/solid-router";
import * as v from "valibot";

import PlaylistsScreen from "~/screens/sing/playlists";

export const Route = createFileRoute("/sing/playlists")({
  component: PlaylistsScreen,
  validateSearch: v.object({ id: v.optional(v.string()), from: v.optional(v.literal("settings")) }),
});
