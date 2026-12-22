import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";

import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { RPCHandler } from "@orpc/server/fetch";

import { lobbyContext } from "../test/helpers";
import { env } from "./config/env";
import { highscoreRouter } from "./highscore/router";
import { highscoreService } from "./highscore/service";
import { lobbyRouter } from "./lobby/router";
import { lobbyService } from "./lobby/service";
import { signalingPublisher } from "./signaling/publisher";
import { signalingRouter } from "./signaling/router";
import { updateRouter } from "./update/router";
import { updateService } from "./update/service";
import { webrtcRouter } from "./webrtc/router";

/**
 * Games people have installed keep calling the API the way it was when they were released. These are the requests of
 * v0.4 (the first Electron release) and v0.5, as they arrive over HTTP. A change that breaks one breaks those games:
 * add something new next to it instead of editing the request here.
 */
const rpc = new RPCHandler({
  lobby: lobbyRouter,
  highscore: highscoreRouter,
  signaling: signalingRouter,
  webrtc: webrtcRouter,
});

const LOBBY = "ABCDEFGH";
const USER = "00000000-0000-4000-8000-000000000001";
const CLUB = "00000000-0000-4000-8000-000000000002";

/** A game's call, written out the way released oRPC clients send it. */
async function request(path: string, input?: unknown) {
  const { matched, response } = await rpc.handle(
    new Request(`https://api.test/rpc/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ json: input, meta: [] }),
    }),
    { prefix: "/rpc", context: await lobbyContext(LOBBY) },
  );
  expect(matched, `${path} must stay`).toBe(true);
  const body = (await response!.json()) as { json: unknown };
  return { status: response!.status, body: body.json };
}

afterEach(() => {
  mock.restore();
});

describe("calls of released games", () => {
  it("creates a lobby and reads its id and token", async () => {
    const now = new Date();
    spyOn(lobbyService, "createLobby").mockResolvedValue({ id: LOBBY, clubId: null, createdAt: now, updatedAt: now });
    const { status, body } = await request("lobby/createLobby");
    expect(status).toBe(200);
    expect(body).toEqual({ lobbyId: LOBBY, token: expect.any(String) });
  });

  it("leaves, kicks and picks a club", async () => {
    const remove = spyOn(lobbyService, "deleteLobby").mockResolvedValue();
    const kick = spyOn(lobbyService, "kickUser").mockResolvedValue();
    const select = spyOn(lobbyService, "updateLobbySelectedClub").mockResolvedValue(undefined);

    expect((await request("lobby/deleteLobby")).status).toBe(200);
    expect(remove).toHaveBeenCalledWith(LOBBY);
    expect((await request("lobby/kickUser", { userId: USER })).status).toBe(200);
    expect(kick).toHaveBeenCalledWith(LOBBY, USER);
    await request("lobby/updateSelectedClub", { clubId: CLUB });
    expect(select).toHaveBeenCalledWith(LOBBY, CLUB);
    expect((await request("lobby/updateSelectedClub", { clubId: null })).status).toBe(200);
  });

  it("saves scores, also without a difficulty", async () => {
    spyOn(lobbyService, "getUserLobbyId").mockResolvedValue(LOBBY);
    const save = spyOn(highscoreService, "setHighscore").mockResolvedValue(undefined);
    const score = { hash: "d41d8cd98f00b204e9800998ecf8427e", userId: USER, score: 100_000 };

    expect((await request("highscore/setHighscore", { ...score, difficulty: "hard" })).status).toBe(200);
    expect((await request("highscore/setHighscore", score)).status).toBe(200);
    expect(save.mock.calls).toEqual([
      [score.hash, USER, 100_000, "hard"],
      [score.hash, USER, 100_000, "easy"],
    ]);
  });

  it("asks for the lobby, its clubs and its scores", async () => {
    spyOn(lobbyService, "getLobbyById").mockResolvedValue(undefined);
    spyOn(lobbyService, "getAvailableClubsForLobby").mockResolvedValue([]);
    const scores = spyOn(highscoreService, "getHighscoresForLobby").mockResolvedValue([]);

    // A game takes this for "the lobby is gone" and makes a new one.
    expect(await request("lobby/currentLobby")).toMatchObject({ status: 404, body: { code: "NOT_FOUND" } });
    expect((await request("lobby/getAvailableClubs")).body).toEqual([]);
    await request("highscore/getHighscores", { hash: "song", difficulty: "medium" });
    await request("highscore/getHighscores", { hash: "song" });
    expect(scores.mock.calls).toEqual([
      [LOBBY, "song", "medium"],
      [LOBBY, "song", undefined],
    ]);
  });

  it("reads the ICE servers as an array", async () => {
    spyOn(lobbyService, "hasMembers").mockResolvedValue(true);
    const { body } = await request("webrtc/getIceServers");
    expect(body).toEqual([
      { urls: env.STUN_URL },
      { urls: env.TURN_URLS, username: expect.any(String), credential: expect.any(String) },
    ]);
  });

  it.each([
    // v0.4 didn't have sessions yet.
    { type: "answer", sdp: "v=0", from: LOBBY, to: USER },
    { type: "ice-candidate", candidate: "{}", from: LOBBY },
    { type: "answer", sdp: "v=0", from: LOBBY, to: USER, session: "attempt" },
    { type: "ice-candidate", candidate: "{}", from: LOBBY, session: "attempt" },
  ])("passes a signal on to the phone unchanged: %o", async (signal) => {
    spyOn(lobbyService, "getUserLobbyId").mockResolvedValue(LOBBY);
    const publish = spyOn(signalingPublisher, "publish").mockImplementation(() => {});
    expect((await request("signaling/sendSignal", { signal, to: USER })).status).toBe(200);
    expect(publish).toHaveBeenCalledWith(`lobby:${LOBBY}:guest:${USER}`, signal as never);
  });
});

describe("update checks of released games", () => {
  const original = { VERSION: env.VERSION, TAURI_VERSION: env.TAURI_VERSION };
  afterEach(() => {
    Object.assign(env, original);
  });

  // The address is built into every install: when it changes, those games never update again.
  it.each([
    ["Electron", "/v1.0/updates/electron/windows/x86_64/0.5.0", "0.6.0"],
    ["Tauri", "/v1.0/updates/darwin/aarch64/0.3.1", "0.3.2"],
  ])("offers %s installs an update", async (_, path, version) => {
    Object.assign(env, { VERSION: "v0.6.0", TAURI_VERSION: "v0.3.2" });
    spyOn(updateService, "resolveUpdate").mockImplementation(async ({ releaseVersion }) => ({
      version: releaseVersion.slice(1),
      url: "https://example.com/file",
      signature: "c2ln",
    }));
    const { response } = await new OpenAPIHandler({ update: updateRouter }).handle(
      new Request(`https://api.test${path}`),
      { prefix: "/v1.0", context: { cookies: new Bun.CookieMap(), headers: new Headers() } },
    );
    expect(response?.status).toBe(200);
    expect(await response?.json()).toEqual({ version, url: "https://example.com/file", signature: "c2ln" });
  });
});
