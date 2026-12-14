import { flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/native/client", () => ({
  native: { store: { read: async () => null, write: async () => {} } },
}));

const { localStore, localSettings } = await import("./local");

describe("local store", () => {
  it("keeps the best score per player, song and difficulty", () => {
    const player = localStore.addPlayer(" Nina ");
    localStore.addScore(player.id, "song", "easy", 500);
    localStore.addScore(player.id, "song", "easy", 300);
    localStore.addScore(player.id, "song", "hard", 100);
    flush();
    expect(player.username).toBe("Nina");
    expect(localStore.getScore(player.id, "song", "easy")).toBe(500);
    expect(localStore.getScoresForSong("song", "hard")).toEqual([{ user: player, score: 100 }]);
  });

  it("drops a deleted player's scores", () => {
    const player = localStore.addPlayer("Steve");
    localStore.addScore(player.id, "song", "easy", 500);
    localStore.deletePlayer(player.id);
    flush();
    expect(localStore.getPlayer(player.id)).toBeNull();
    expect(localSettings().scores[player.id]).toBeUndefined();
  });
});
