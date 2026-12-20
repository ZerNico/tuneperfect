import type { AccessToken } from "../auth/models";
import { authService } from "../auth/service";
import { init } from "../lib/orpc";
import type { LobbyToken } from "./models";
import { lobbyService } from "./service";

export const requireLobby = init
  .errors({
    UNAUTHORIZED: {
      status: 401,
    },
  })
  .middleware(async ({ context, next, errors }) => {
    const lobbyToken = context.headers?.get("authorization")?.split(" ")[1];

    if (!lobbyToken) {
      throw errors.UNAUTHORIZED();
    }

    const payload = await lobbyService.verifyLobbyToken(lobbyToken);

    if (!payload) {
      throw errors.UNAUTHORIZED();
    }

    return next({
      context: {
        payload,
      },
    });
  });

type NextContext =
  | {
      payload: LobbyToken;
      type: "lobby";
    }
  | {
      payload: AccessToken;
      type: "access";
    };

export const requireLobbyOrUser = init
  .errors({
    UNAUTHORIZED: {
      status: 401,
    },
  })
  .middleware(async ({ context, next, errors }) => {
    // Both verifiers return null for invalid tokens. Never catch errors from the downstream handler here.
    const lobbyToken = context.headers?.get("authorization")?.split(" ")[1];
    const lobby = lobbyToken && (await lobbyService.verifyLobbyToken(lobbyToken));
    if (lobby) return next<NextContext>({ context: { payload: lobby, type: "lobby" } });

    const accessToken = context.cookies?.get("access_token");
    const user = accessToken && (await authService.verifyAccessToken(accessToken));
    if (!user) throw errors.UNAUTHORIZED();
    return next<NextContext>({ context: { payload: user, type: "access" } });
  });
