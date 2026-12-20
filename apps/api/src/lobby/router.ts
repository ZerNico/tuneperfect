import { os } from "@orpc/server";
import * as v from "valibot";

import { requireUser } from "../auth/middleware";
import { base } from "../base";
import { requireLobby, requireLobbyOrUser } from "./middleware";
import { lobbyService } from "./service";

export const lobbyRouter = os.prefix("/lobbies").router({
  createLobby: base
    .meta({
      rateLimit: {
        limit: 10,
        windowMs: 1000 * 60 * 5,
      },
    })
    .handler(async ({ errors }) => {
      const lobby = await lobbyService.createLobby();

      if (!lobby) {
        throw errors.INTERNAL_SERVER_ERROR({
          message: "Failed to create lobby",
        });
      }

      const token = await lobbyService.generateLobbyToken(lobby.id);

      return {
        lobbyId: lobby.id,
        token,
      };
    }),

  currentLobby: base
    .use(requireLobbyOrUser)
    .errors({
      NOT_FOUND: {
        status: 404,
      },
    })
    .handler(async ({ context, errors }) => {
      const id =
        context.payload.type === "lobby" ? context.payload.sub : await lobbyService.getUserLobbyId(context.payload.sub);
      const lobby = id ? await lobbyService.getLobbyById(id) : undefined;
      if (!lobby) throw errors.NOT_FOUND({ message: "Lobby not found" });
      return lobby;
    }),

  joinLobby: base
    .use(requireUser)
    .errors({
      NOT_FOUND: {
        status: 404,
      },
    })
    .meta({
      rateLimit: {
        limit: 50,
        windowMs: 1000 * 60 * 5,
      },
    })
    .input(
      v.object({
        lobbyId: v.string(),
      }),
    )
    .handler(async ({ context, errors, input }) => {
      if (!(await lobbyService.exists(input.lobbyId))) {
        throw errors.NOT_FOUND({
          message: "Lobby not found",
        });
      }

      await lobbyService.joinLobby(input.lobbyId, context.payload.sub);
    }),

  leaveLobby: base.use(requireLobbyOrUser).handler(async ({ context }) => {
    if (context.payload.type === "lobby") {
      await lobbyService.deleteLobby(context.payload.sub);
      return;
    }

    await lobbyService.leaveLobby(context.payload.sub);
  }),

  kickUser: base
    .use(requireLobby)
    .input(v.object({ userId: v.pipe(v.string(), v.uuid()) }))
    .handler(async ({ context, input }) => {
      await lobbyService.kickUser(context.payload.sub, input.userId);
    }),

  deleteLobby: base.use(requireLobby).handler(async ({ context }) => {
    await lobbyService.deleteLobby(context.payload.sub);
  }),

  updateSelectedClub: base
    .use(requireLobby)
    .errors({
      FORBIDDEN: {
        status: 403,
      },
    })
    .input(v.object({ clubId: v.nullable(v.pipe(v.string(), v.uuid())) }))
    .handler(async ({ context, errors, input }) => {
      const lobby = await lobbyService.updateLobbySelectedClub(context.payload.sub, input.clubId);
      if (!lobby && input.clubId !== null) throw errors.FORBIDDEN({ message: "Club is not available for this lobby" });
      return lobby;
    }),

  getAvailableClubs: base.use(requireLobby).handler(async ({ context }) => {
    return await lobbyService.getAvailableClubsForLobby(context.payload.sub);
  }),
});
