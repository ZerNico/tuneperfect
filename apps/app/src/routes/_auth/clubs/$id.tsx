import { createFileRoute } from "@tanstack/solid-router";

import { client } from "~/lib/orpc";
import ClubDetailScreen from "~/screens/_auth/clubs/$id";

export const Route = createFileRoute("/_auth/clubs/$id")({
  component: ClubDetailScreen,
  beforeLoad: async ({ params, context }) => {
    await context.queryClient.prefetchQuery(client.club.getClub.queryOptions({ input: { clubId: params.id } }));
  },
});
