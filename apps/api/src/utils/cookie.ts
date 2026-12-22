import { env } from "../config/env";

export const defaultCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "lax",
  path: "/",
  domain: env.COOKIE_DOMAIN,
} as const;

/** Max-Age is specified in seconds (RFC 6265); Dates and getTime() are milliseconds. */
export function cookieMaxAge(expires: Date) {
  return Math.max(0, Math.floor((expires.getTime() - Date.now()) / 1000));
}
