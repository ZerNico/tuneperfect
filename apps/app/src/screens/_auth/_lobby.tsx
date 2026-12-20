import { Outlet } from "@tanstack/solid-router";

import PhoneMicOverlay from "~/components/phone-mic-overlay";
import RemoteSheet from "~/components/remote/remote-sheet";
import { GameConnectionProvider } from "~/contexts/game-client";
import { createLibrary, LibraryContext } from "~/lib/library";
import { createPhoneMic, PhoneMicProvider } from "~/lib/phone-mic";
import { createQueue, QueueContext } from "~/lib/queue";
import { createRemote, RemoteProvider } from "~/lib/remote";
import { createGameConnection } from "~/lib/webrtc/game-connection";

export default function LobbyLayout() {
  // One game link for the whole lobby, so the lobby screen and the song list share it.
  const gameConnection = createGameConnection();
  // Likewise one follow of the game's remote state, so the pop-up works on every lobby screen.
  const remote = createRemote(gameConnection);
  // And one microphone: the game turns it on when it picks this phone's player, on any lobby screen.
  const phoneMic = createPhoneMic(gameConnection);
  // The game's queue and library too: the Songs page and the controller's song card share one follow of each.
  const queue = createQueue(gameConnection);
  const library = createLibrary(gameConnection);

  return (
    <GameConnectionProvider client={gameConnection.client} features={gameConnection.features}>
      <RemoteProvider remote={remote}>
        <QueueContext value={queue}>
          <LibraryContext value={library}>
            <PhoneMicProvider mic={phoneMic}>
              <Outlet />
              <RemoteSheet />
              <PhoneMicOverlay />
            </PhoneMicProvider>
          </LibraryContext>
        </QueueContext>
      </RemoteProvider>
    </GameConnectionProvider>
  );
}
