import type { GameErrorCode } from "@tuneperfect/error-report";

/** An error on its way to the main process, where it's cleaned. */
export interface CaughtError {
  code: GameErrorCode;
  name: string;
  message: string;
  stack: string;
}

/** Anything thrown, as it's passed on inside the game. */
export function caught(code: GameErrorCode, error: unknown): CaughtError {
  const { name, message, stack } = (typeof error === "object" && error !== null ? error : {}) as Partial<Error>;
  return {
    code,
    name: typeof name === "string" ? name : "Error",
    message: typeof message === "string" ? message : typeof error === "string" ? error : "",
    stack: typeof stack === "string" ? stack : "",
  };
}
