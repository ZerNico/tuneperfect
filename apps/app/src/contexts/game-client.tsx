import type { JSX } from "@solidjs/web";
import type { GameClient } from "@tuneperfect/webrtc/contracts/game";
import { type Accessor, createContext, useContext } from "solid-js";

/** The lobby's game connection: the client while connected, null otherwise. Provided by the lobby layout. */
const GameConnectionContext = createContext<{
  client: Accessor<GameClient | null>;
  features: Accessor<readonly string[] | undefined>;
}>();

export function GameConnectionProvider(props: {
  client: Accessor<GameClient | null>;
  features: Accessor<readonly string[] | undefined>;
  children: JSX.Element;
}) {
  return <GameConnectionContext value={props}>{props.children}</GameConnectionContext>;
}

export function useGameFeatures() {
  return useContext(GameConnectionContext).features;
}

/** The game client, or null while not connected. For lobby screens that also work without a connection. */
export function useGameConnection() {
  return useContext(GameConnectionContext).client;
}

interface GameClientContextType {
  client: GameClient;
}

const GameClientContext = createContext<GameClientContextType>();

export function GameClientProvider(props: { client: GameClient; children: JSX.Element }) {
  const value = {
    get client() {
      return props.client;
    },
  };
  return <GameClientContext value={value}>{props.children}</GameClientContext>;
}

/**
 * The game client inside the connected layout, which only renders while connected. An accessor: a reconnect can
 * bring a new client while the screen stays.
 */
export function useGameClient(): Accessor<GameClient> {
  const context = useContext(GameClientContext);
  return () => context.client;
}
