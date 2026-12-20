import { createFileRoute } from "@tanstack/solid-router";

import ChangePasswordScreen from "~/screens/_auth/change-password";

export const Route = createFileRoute("/_auth/change-password")({
  component: ChangePasswordScreen,
});
