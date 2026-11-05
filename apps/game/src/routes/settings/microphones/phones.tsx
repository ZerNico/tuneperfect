import { createFileRoute } from "@tanstack/solid-router";

import PhonesScreen from "~/screens/settings/microphones/phones";

export const Route = createFileRoute("/settings/microphones/phones")({
  component: PhonesScreen,
});
