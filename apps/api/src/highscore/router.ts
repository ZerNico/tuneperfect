import { os } from "@orpc/server";
import * as v from "valibot";

import { base } from "../base";
import { requireLobby } from "../lobby/middleware";
import { lobbyService } from "../lobby/service";
import { highscoreService } from "./service";

export const highscoreRouter = os.prefix("/highscores").router({
  setHighscore: base
    .use(requireLobby)
    .input(
      v.object({
        hash: v.pipe(v.string(), v.nonEmpty(), v.maxLength(256)),
        userId: v.string(),
        score: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(100_000)),
        difficulty: v.fallback(v.picklist(["easy", "medium", "hard"]), "easy"),
      }),
    )
    .errors({
      NOT_FOUND: {
        status: 404,
      },
      UNAUTHORIZED: {
        status: 401,
      },
    })
    .handler(async ({ context, input, errors }) => {
      const lobbyId = context.payload.sub;
      if ((await lobbyService.getUserLobbyId(input.userId)) !== lobbyId) {
        // Only a rejected submission needs to distinguish an expired lobby from a player who left.
        if (!(await lobbyService.exists(lobbyId))) throw errors.NOT_FOUND({ message: "Lobby not found" });
        throw errors.UNAUTHORIZED({ message: "User not in lobby" });
      }

      await highscoreService.setHighscore(input.hash, input.userId, input.score, input.difficulty);
    }),

  getHighscores: base
    .use(requireLobby)
    .meta({
      rateLimit: {
        windowMs: 1000 * 60 * 5,
        limit: 5000,
      },
    })
    .input(
      v.object({
        hash: v.string(),
        difficulty: v.optional(v.picklist(["easy", "medium", "hard"])),
      }),
    )
    .handler(async ({ context, input }) => {
      return await highscoreService.getHighscoresForLobby(context.payload.sub, input.hash, input.difficulty);
    }),
});
