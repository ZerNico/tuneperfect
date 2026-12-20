import { eventIterator, ORPCError, os } from "@orpc/server";

import { requireUser } from "../auth/middleware";
import { base } from "../base";
import { requireLobby, requireLobbyOrUser } from "../lobby/middleware";
import { lobbyService } from "../lobby/service";
import { SendSignalInputSchema, SignalSchema } from "./models";
import { signalingPublisher } from "./publisher";

export const signalingRouter = os.prefix("/signaling").router({
  // Game client (host) subscribes to receive signals from mobile apps (guests)
  subscribeAsHost: base
    .use(requireLobby)
    .output(eventIterator(SignalSchema))
    .handler(async function* ({ context, signal }) {
      const lobbyId = context.payload.sub;
      const channel = `lobby:${lobbyId}:host`;

      for await (const event of signalingPublisher.subscribe(channel, { signal })) {
        yield event;
      }
    }),

  // Mobile app (guest) subscribes to receive signals from game client (host)
  subscribeAsGuest: base
    .use(requireUser)
    .output(eventIterator(SignalSchema))
    .handler(async function* ({ context, signal }) {
      const userId = context.payload.sub;

      const lobbyId = await lobbyService.getUserLobbyId(userId);
      if (!lobbyId) {
        throw new ORPCError("PRECONDITION_FAILED", { message: "User is not in a lobby" });
      }

      const channel = `lobby:${lobbyId}:guest:${userId}`;

      for await (const event of signalingPublisher.subscribe(channel, { signal })) {
        yield event;
      }
    }),

  // Send a signal (offer, answer, or ICE candidate)
  // Both host and guest use this endpoint
  sendSignal: base
    .use(requireLobbyOrUser)
    .input(SendSignalInputSchema)
    .handler(async ({ context, input }) => {
      const { signal, to } = input;

      if (context.type === "lobby") {
        // Host (game client) sending to guest (mobile app)
        const lobbyId = context.payload.sub;
        if (!to) {
          throw new ORPCError("BAD_REQUEST", { message: "Target user ID required when host sends signal" });
        }

        // Ensure the target is actually a member of this lobby so a host cannot
        // push signals into arbitrary users' guest channels.
        if ((await lobbyService.getUserLobbyId(to)) !== lobbyId) {
          throw new ORPCError("FORBIDDEN", { message: "Target user is not a member of this lobby" });
        }

        const channel = `lobby:${lobbyId}:guest:${to}`;
        signalingPublisher.publish(channel, signal);
      } else {
        // Guest (mobile app) sending to host (game client)
        const lobbyId = await lobbyService.getUserLobbyId(context.payload.sub);
        if (!lobbyId) {
          throw new ORPCError("PRECONDITION_FAILED", { message: "User is not in a lobby" });
        }
        const channel = `lobby:${lobbyId}:host`;
        // Override signal.from with the authenticated userId to prevent spoofing
        const authenticatedSignal = { ...signal, from: context.payload.sub };
        signalingPublisher.publish(channel, authenticatedSignal);
      }
    }),
});
