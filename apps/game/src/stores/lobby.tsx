import { requestModeSchema, type RequestMode } from "@tuneperfect/webrtc/contracts/game";
import { createSignal, snapshot, untrack } from "solid-js";
import * as v from "valibot";

import { orpcAs } from "~/lib/orpc-as";
import { createPersistentStore } from "~/lib/utils/store";

import { localStore } from "./local";

const lobbyDataSchema = v.object({
  token: v.string(),
  lobby: v.object({
    id: v.string(),
  }),
  createdAt: v.number(),
});

const lobbyStoreSchema = v.object({
  version: v.literal("1.0.0"),
  data: v.nullable(lobbyDataSchema),
  localPlayerIds: v.optional(v.array(v.string()), []),
  /** Online players allowed to control the whole game from their phone. */
  remoteControlIds: v.optional(v.array(v.string()), []),
  requestMode: v.optional(requestModeSchema, "open"),
});

type LobbyStore = v.InferOutput<typeof lobbyStoreSchema>;
type LobbyData = v.InferOutput<typeof lobbyDataSchema>;

const defaultLobbySettings: LobbyStore = {
  version: "1.0.0",
  data: null,
  localPlayerIds: [],
  remoteControlIds: [],
  requestMode: "open",
};

const lobbyStoreInstance = createPersistentStore({
  filename: "lobby.json",
  schema: lobbyStoreSchema,
  defaults: defaultLobbySettings,
});

const deleteLobby = (token: string) => orpcAs(token).lobby.deleteLobby();

function createLobbyStore() {
  const state = lobbyStoreInstance.state;
  const setState = lobbyStoreInstance.setState;

  // Persisted alongside the lobby so local players survive an app restart while the lobby exists.
  const localPlayerIds = () => state.localPlayerIds;
  const setLocalPlayerIds = (ids: string[]) =>
    setState((draft) => {
      draft.localPlayerIds = [...ids];
    });

  const remoteControlIds = () => state.remoteControlIds;
  const setRemoteControl = (userId: string, allowed: boolean) => {
    setState((draft) => {
      const others = draft.remoteControlIds.filter((id) => id !== userId);
      draft.remoteControlIds = allowed ? [...others, userId] : others;
    });
  };

  const lobby = () => state.data;
  /** The lobby right now, for code outside Solid's tracking (request headers, query functions): a deliberate peek. */
  const lobbyNow = () => untrack(() => snapshot(lobby()));

  // The club the lobby has selected, as of the last lobby query (not persisted: the API owns it).
  const [selectedClubId, setSelectedClubId] = createSignal<string | null>(null);

  const setLobby = (newLobby: LobbyData | undefined) => {
    setState((draft) => {
      draft.data = newLobby ?? null;
    });
  };

  // Clears the local state in one write, so a lobby created right afterwards (a later write) can't be wiped by it,
  // then deletes the old lobby in the background with its own token (the shared client reads the token lazily).
  const clearLobby = () => {
    // Read from the draft: it already holds a lobby set earlier in the same tick.
    // Without an online lobby there's nothing to leave: offline play keeps its local players.
    let cleared = false;
    let token: string | undefined;
    setState((draft) => {
      if (!draft.data) return;
      cleared = true;
      token = draft.data.token;
      draft.data = null;
      draft.localPlayerIds = [];
      draft.remoteControlIds = [];
    });
    if (!cleared) return;
    setSelectedClubId(null);
    if (token) deleteLobby(token).catch((error: unknown) => console.warn("Couldn't delete the old lobby:", error));
  };

  const addLocalPlayer = (playerId: string) => {
    setState((draft) => {
      if (!draft.localPlayerIds.includes(playerId)) draft.localPlayerIds.push(playerId);
    });
  };

  const removeLocalPlayer = (playerId: string) => {
    setState((draft) => {
      draft.localPlayerIds = draft.localPlayerIds.filter((id) => id !== playerId);
    });
  };

  const localPlayersInLobby = () => {
    return localPlayerIds()
      .map((id) => localStore.getPlayer(id))
      .filter((player): player is NonNullable<typeof player> => player !== null);
  };

  return {
    lobby,
    lobbyNow,
    setLobby,
    clearLobby,
    localPlayerIds,
    setLocalPlayerIds,
    addLocalPlayer,
    removeLocalPlayer,
    localPlayersInLobby,
    remoteControlIds,
    setRemoteControl,
    requestMode: () => state.requestMode,
    setRequestMode: (mode: RequestMode) =>
      setState((draft) => {
        draft.requestMode = mode;
      }),
    selectedClubId,
    setSelectedClubId,
  };
}

export const lobbyStore = createLobbyStore();
export const initializeLobbySettings = lobbyStoreInstance.initialize;
