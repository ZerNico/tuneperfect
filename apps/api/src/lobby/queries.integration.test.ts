import { expect, it } from "bun:test";

import { describePostgres } from "../../test/postgres";
import { HighscoreService } from "../highscore/service";
import { clubMembers, clubs, lobbies, users } from "../lib/db/schema";
import { LobbyService } from "./service";

describePostgres("lobby queries", (db, queries) => {
  const lobby = new LobbyService(db);
  const scores = new HighscoreService(db);

  async function setup() {
    const lobbyId = crypto.randomUUID();
    const clubId = crypto.randomUUID();
    const otherClubId = crypto.randomUUID();
    const both = crypto.randomUUID();
    const present = crypto.randomUUID();
    const absent = crypto.randomUUID();
    const outsider = crypto.randomUUID();
    await db.insert(clubs).values([
      { id: clubId, name: "Selected" },
      { id: otherClubId, name: "Other" },
    ]);
    await db.insert(lobbies).values({ id: lobbyId, clubId });
    await db.insert(users).values(
      [both, present, absent, outsider].map((id) => ({
        id,
        email: `${id}@example.invalid`,
        lobbyId: id === both || id === present ? lobbyId : null,
      })),
    );
    await db.insert(clubMembers).values([
      { clubId, userId: both, role: "owner" },
      { clubId, userId: absent },
      { clubId: otherClubId, userId: outsider, role: "owner" },
    ]);
    return { lobbyId, clubId, otherClubId, both, present, absent, outsider };
  }

  it("checks membership with one narrow lookup and handles invalid and missing IDs", async () => {
    const { lobbyId, both, outsider } = await setup();
    queries.length = 0;
    expect(await lobby.getUserLobbyId(both)).toBe(lobbyId);
    expect(queries).toHaveLength(1);
    expect(queries[0]).not.toMatch(/join|password|email|username|image/i);
    expect(await lobby.getUserLobbyId("not-an-id")).toBeNull();
    expect(await lobby.getUserLobbyId(outsider)).toBeNull();
    expect(await lobby.getUserLobbyId(crypto.randomUUID())).toBeNull();
    expect(await lobby.hasMembers(lobbyId)).toBe(true);
    expect(await lobby.hasMembers("gone")).toBe(false);
    expect(await lobby.exists("gone")).toBe(false);
  });

  it("returns each eligible score once, including absent club members but not unrelated players", async () => {
    const { lobbyId, both, present, absent, outsider } = await setup();
    const hash = crypto.randomUUID();
    await scores.setHighscore(hash, both, 200);
    await scores.setHighscore(hash, both, 400, "hard");
    await scores.setHighscore(hash, present, 100);
    await scores.setHighscore(hash, absent, 300);
    await scores.setHighscore(hash, outsider, 500);
    await scores.setHighscore("another-song", present, 600);
    queries.length = 0;
    const easy = await scores.getHighscoresForLobby(lobbyId, hash, "easy");
    expect(queries).toHaveLength(1);
    expect(easy.map((row) => row.user.id)).toEqual([absent, both, present]);
    expect(easy[0]?.user).toEqual({ id: absent, username: null, image: null });
    expect((await scores.getHighscoresForLobby(lobbyId, hash)).map((row) => row.score)).toEqual([400, 300, 200, 100]);
    await lobby.updateLobbySelectedClub(lobbyId, null);
    expect((await scores.getHighscoresForLobby(lobbyId, hash, "easy")).map((row) => row.userId)).toEqual([
      both,
      present,
    ]);
    expect(await scores.getHighscoresForLobby("gone", hash)).toEqual([]);
  });

  // The fields v0.5 games read. More may come, these stay.
  it("answers released games with the lobby, clubs and scores they know", async () => {
    const { lobbyId, clubId, both, present } = await setup();
    const user = { id: expect.any(String), username: null, image: null };

    const current = await lobby.getLobbyById(lobbyId);
    expect(current).toMatchObject({ id: lobbyId, selectedClub: { id: clubId, name: "Selected" } });
    expect(current?.users.map((row) => row.id).toSorted()).toEqual([both, present].toSorted());
    expect(current?.users[0]).toEqual(user);

    expect(await lobby.getAvailableClubsForLobby(lobbyId)).toMatchObject([{ id: clubId, name: "Selected" }]);

    const hash = crypto.randomUUID();
    await scores.setHighscore(hash, both, 200, "medium");
    expect(await scores.getHighscoresForLobby(lobbyId, hash)).toMatchObject([
      { hash, userId: both, score: 200, difficulty: "medium", user: { ...user, id: both } },
    ]);
  });

  it("deduplicates available clubs and clears the selection when the last member leaves", async () => {
    const { lobbyId, clubId, otherClubId, both, absent, outsider } = await setup();
    expect(await lobby.updateLobbySelectedClub(lobbyId, otherClubId)).toBeUndefined();
    await lobby.joinLobby(lobbyId, absent);
    queries.length = 0;
    expect((await lobby.getAvailableClubsForLobby(lobbyId)).map((club) => club.id)).toEqual([clubId]);
    expect(queries).toHaveLength(1);
    await lobby.joinLobby(lobbyId, outsider);
    expect((await lobby.getLobbyById(lobbyId))?.clubId).toBe(clubId);
    await lobby.leaveLobby(both);
    expect((await lobby.getLobbyById(lobbyId))?.clubId).toBe(clubId);
    await lobby.kickUser(lobbyId, absent);
    expect((await lobby.getLobbyById(lobbyId))?.clubId).toBeNull();
    expect((await lobby.updateLobbySelectedClub(lobbyId, otherClubId))?.clubId).toBe(otherClubId);
  });
});
