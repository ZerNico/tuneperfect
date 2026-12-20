import { createFileRoute } from "@tanstack/solid-router";

import EditProfileScreen from "~/screens/_auth/edit-profile";

export const Route = createFileRoute("/_auth/edit-profile")({
  component: EditProfileScreen,
});
