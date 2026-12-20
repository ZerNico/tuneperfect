import { createFileRoute } from "@tanstack/solid-router";

import ForgotPasswordScreen from "~/screens/_no-auth/forgot-password";

export const Route = createFileRoute("/_no-auth/forgot-password")({
  component: ForgotPasswordScreen,
});
