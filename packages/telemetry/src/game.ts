import type { ErrorDescription } from ".";

/** Where in the game something went wrong. Released games send these: add new ones, never remove one. */
export const GAME_ERROR_CODES = [
  "window.error",
  "window.crashed",
  "main.error",
  "process.crashed",
  "game.crashed",
  "screen.failed",
  "round.start",
  "song.play",
  "video.play",
  "youtube.play",
  "microphones.open",
  "microphones.stream",
  "songs.load",
  "settings.read",
  "settings.save",
  "update.install",
  "lobby.check",
  "scores.upload",
  "phone.signaling",
  "phone.connection",
  "usdb.login",
  "usdb.sync",
] as const;

export const SYSTEMS = [
  "windows-x64",
  "windows-arm64",
  "macos-x64",
  "macos-arm64",
  "linux-x64",
  "linux-arm64",
] as const;

export type GameErrorCode = (typeof GAME_ERROR_CODES)[number];

/** What a game sends to the API's `telemetry.reportError`. */
export interface GameErrorReport extends ErrorDescription {
  code: GameErrorCode;
  version: string;
  system: (typeof SYSTEMS)[number];
  /** Sent by hand after it already went out by itself: adds the message, but isn't another error. */
  again?: boolean;
}
