import type { ApiUser, GuestUser, LocalUser } from "~/lib/types";
import type { PlayerSelection } from "~/stores/round";

export const localUser = (id: string): LocalUser => ({ id, username: `Local ${id}`, type: "local" });
export const apiUser = (id: string): ApiUser => ({ id, username: `Online ${id}`, image: null });
export const guest: GuestUser = { id: "guest", username: "Guest", type: "guest" };

/** A player on a wired mic singing `voice`. */
export function selection(player: PlayerSelection["player"], voice = 0, color = "sky"): PlayerSelection {
  return {
    player,
    voice,
    microphone: { kind: "wired", name: "Mic", channel: 0, color, delay: 0, gain: 1, threshold: 1 },
  };
}
