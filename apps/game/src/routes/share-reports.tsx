import { createFileRoute } from "@tanstack/solid-router";

import ShareReportsScreen from "~/screens/share-reports";

export const Route = createFileRoute("/share-reports")({
  component: ShareReportsScreen,
});
