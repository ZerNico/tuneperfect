import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";

import { call } from "@orpc/server";

import { authedContext, expectORPCError, lobbyContext, makeUser } from "../../test/helpers";
import { lobbyRouter } from "./router";
import { lobbyService } from "./service";

afterEach(() => {
  mock.restore();
});

const LOBBY_ID = "ABCD1234";
const CLUB_ID = "11111111-0000-4000-8000-000000000001";
const OTHER_CLUB_ID = "22222222-0000-4000-8000-000000000002";

function makeUpdatedLobby(clubId: string | null) {
  return {
    id: LOBBY_ID,
    clubId,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe("updateSelectedClub", () => {
  it("rejects unavailable clubs when the conditional update matches no row", async () => {
    spyOn(lobbyService, "updateLobbySelectedClub").mockResolvedValue(undefined);
    await expectORPCError(
      call(lobbyRouter.updateSelectedClub, { clubId: OTHER_CLUB_ID }, { context: await lobbyContext(LOBBY_ID) }),
      "FORBIDDEN",
    );
  });

  it("selects an available club without listing all clubs", async () => {
    const list = spyOn(lobbyService, "getAvailableClubsForLobby");
    const updated = makeUpdatedLobby(CLUB_ID);
    const update = spyOn(lobbyService, "updateLobbySelectedClub").mockResolvedValue(updated);
    expect(
      await call(lobbyRouter.updateSelectedClub, { clubId: CLUB_ID }, { context: await lobbyContext(LOBBY_ID) }),
    ).toEqual(updated);
    expect(update).toHaveBeenCalledWith(LOBBY_ID, CLUB_ID);
    expect(list).not.toHaveBeenCalled();
  });

  it("allows clubId: null without checking available clubs, calls updateLobbySelectedClub with null", async () => {
    const availableSpy = spyOn(lobbyService, "getAvailableClubsForLobby");
    const updateSpy = spyOn(lobbyService, "updateLobbySelectedClub").mockResolvedValue(
      makeUpdatedLobby(null) as Awaited<ReturnType<typeof lobbyService.updateLobbySelectedClub>>,
    );

    await call(lobbyRouter.updateSelectedClub, { clubId: null }, { context: await lobbyContext(LOBBY_ID) });

    expect(availableSpy).not.toHaveBeenCalled();
    expect(updateSpy).toHaveBeenCalledWith(LOBBY_ID, null);
  });
});

describe("leaveLobby", () => {
  it("detaches the user when called with a user (access) token", async () => {
    const user = makeUser();
    const leaveSpy = spyOn(lobbyService, "leaveLobby").mockResolvedValue();
    const deleteSpy = spyOn(lobbyService, "deleteLobby").mockResolvedValue();

    await call(lobbyRouter.leaveLobby, undefined, { context: await authedContext(user) });

    expect(leaveSpy).toHaveBeenCalledWith(user.id);
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it("deletes the lobby when called with a lobby (host) token", async () => {
    const leaveSpy = spyOn(lobbyService, "leaveLobby").mockResolvedValue();
    const deleteSpy = spyOn(lobbyService, "deleteLobby").mockResolvedValue();

    await call(lobbyRouter.leaveLobby, undefined, { context: await lobbyContext(LOBBY_ID) });

    expect(deleteSpy).toHaveBeenCalledWith(LOBBY_ID);
    expect(leaveSpy).not.toHaveBeenCalled();
  });
});
