import { createFileRoute } from "@tanstack/solid-router";

import ControllerScreen from "~/screens/_auth/_lobby/_connected/controller";

export const Route = createFileRoute("/_auth/_lobby/_connected/controller")({
  component: ControllerScreen,
});
