import { lobbyStore } from "~/stores/lobby";
import { queueStore } from "~/stores/queue-state";

/** `userId` while they're in the lobby: phones outside it see and change nothing. */
export const lobbyMember = (userId: string) => queueStore.online().find((user) => user.id === userId);

export const isMember = (userId: string) => !!lobbyMember(userId);

/** In the lobby and granted full control there (the lobby toggle): the phone may change the TV's library and queue. */
export const canControl = (userId: string) => isMember(userId) && lobbyStore.remoteControlIds().includes(userId);
