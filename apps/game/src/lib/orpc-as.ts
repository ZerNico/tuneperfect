import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { Client } from "@tuneperfect/api";
import { joinURL } from "ufo";

/**
 * An API client fixed to one lobby's token, for work that must stay with the lobby it started in (the shared
 * client reads the current lobby's token at request time, which may have changed by then).
 */
export function orpcAs(token: string): Client {
  const link = new RPCLink({
    url: joinURL(import.meta.env.VITE_API_URL ?? "", "/rpc"),
    headers: { Authorization: `Bearer ${token}` },
  });
  return createORPCClient(link);
}
