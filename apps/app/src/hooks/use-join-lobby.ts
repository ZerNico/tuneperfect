import { ORPCError } from "@orpc/client";
import { useMutation, useQueryClient } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";

import { sessionQueryOptions } from "~/lib/auth";
import { t } from "~/lib/i18n";
import { client } from "~/lib/orpc";

/**
 * Joins a lobby and goes to it. Resolves once there; rejects with a message to show when the lobby doesn't exist
 * or joining failed. The mutation waits for the refreshed session and lobby, so the lobby screen opens with them.
 */
export function useJoinLobby() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const mutation = useMutation(() =>
    client.lobby.joinLobby.mutationOptions({
      onSuccess: () =>
        Promise.all([
          queryClient.invalidateQueries(sessionQueryOptions()),
          queryClient.invalidateQueries(client.lobby.currentLobby.queryOptions()),
        ]),
    }),
  );

  return async (lobbyId: string) => {
    try {
      await mutation.mutate({ lobbyId });
    } catch (error) {
      throw new Error(
        error instanceof ORPCError && error.code === "NOT_FOUND" ? t("join.lobbyNotFound") : t("error.unknown"),
        { cause: error },
      );
    }
    // After the mutation, not in its onSuccess: navigating holds its own transition.
    await navigate({ to: "/" });
  };
}
