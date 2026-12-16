import { createFileRoute } from "@tanstack/solid-router";

import RouteScreen from "~/screens/index";
import { initializeCollections } from "~/stores/collections";
import { initializeLobbySettings } from "~/stores/lobby";
import { initializeLocalSettings } from "~/stores/local";
import { initializeSettings } from "~/stores/settings";
import { initializeUsdbStore } from "~/stores/usdb";

export const Route = createFileRoute("/")({
  component: RouteScreen,
  loader: async () => {
    await Promise.all([
      initializeSettings(),
      initializeLocalSettings(),
      initializeCollections(),
      initializeLobbySettings(),
      initializeUsdbStore(),
    ]);
  },
});
