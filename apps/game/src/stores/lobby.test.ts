import { flush } from "solid-js";
import { expect, it, vi } from "vitest";

const previous = { version: "1.0.0", data: null, localPlayerIds: ["alex"], remoteControlIds: ["host"] };
const write = vi.fn(async (_input: { file: string; data: unknown }) => {});
vi.mock("~/lib/native/client", () => ({ native: { store: { read: async () => previous, write } } }));
vi.mock("./local", () => ({ localStore: {} }));
const { initializeLobbySettings, lobbyStore } = await import("./lobby");

it("opens requests on older lobbies and saves the host's choice without resetting players or permissions", async () => {
  await initializeLobbySettings();
  flush();
  expect(lobbyStore.requestMode()).toBe("open");
  lobbyStore.setRequestMode("approval");
  flush();
  expect(write).toHaveBeenLastCalledWith({ file: "lobby.json", data: { ...previous, requestMode: "approval" } });
});
