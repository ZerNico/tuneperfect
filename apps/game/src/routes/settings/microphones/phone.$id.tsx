import { createFileRoute } from "@tanstack/solid-router";

import PhoneSlotScreen from "~/screens/settings/microphones/phone";

export const Route = createFileRoute("/settings/microphones/phone/$id")({
  component: PhoneSlotScreen,
});
