import { createFileRoute } from "@tanstack/solid-router";

import DevicesScreen from "~/screens/_auth/devices";

export const Route = createFileRoute("/_auth/devices")({
  component: DevicesScreen,
});
