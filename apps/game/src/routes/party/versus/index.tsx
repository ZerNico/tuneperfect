import { createFileRoute } from "@tanstack/solid-router";

import { takeDuelResult } from "~/lib/party/common";
import VersusScreen from "~/screens/party/versus/index";
import { versusStore } from "~/stores/party/versus";

export const Route = createFileRoute("/party/versus/")({
  component: VersusScreen,
  loader: async () => {
    const result = takeDuelResult("/party/versus");
    if (result) versusStore.resolveDuel(result);
  },
});
