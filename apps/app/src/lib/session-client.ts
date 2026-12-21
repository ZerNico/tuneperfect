import { createORPCClient, ORPCError } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { ClientRetryPlugin, type ClientRetryPluginContext } from "@orpc/client/plugins";
import type { Client } from "@tuneperfect/api";

type Transport = (request: Request, init: RequestInit) => Promise<Response>;

/** One browser client's authenticated requests, including event streams. */
export function createSessionClient(url: string, expire: () => void, transport: Transport = fetch): Client {
  let session = new AbortController();
  let revision = 0;
  let refreshing: Promise<boolean> | undefined;
  let changing: Promise<unknown> | undefined;

  function endSession(reason?: unknown) {
    const old = session;
    session = new AbortController();
    old.abort(reason);
  }

  async function refresh(owner: AbortController) {
    try {
      // A caller can cancel its own retry without cancelling the refresh shared by others.
      await client.auth.refreshToken(undefined, { signal: AbortSignal.timeout(10_000) });
      revision++;
      return true;
    } catch (error) {
      // A temporary failure must reach getMe as such, not as the original access-token 401.
      if (!(error instanceof ORPCError && error.status === 401)) throw error;
      if (session === owner) {
        endSession(error);
        expire();
      }
      return false;
    } finally {
      refreshing = undefined;
    }
  }

  const link = new RPCLink<ClientRetryPluginContext>({
    url,
    fetch: (input, init) => transport(input, { credentials: "include", ...init }),
    plugins: [new ClientRetryPlugin()],
    interceptors: [
      async (options) => {
        const route = options.path.join("/");
        if (route === "auth/refreshToken") return options.next();
        if (route === "auth/signIn" || route === "auth/signOut") {
          // Refresh, sign-in and sign-out all set HttpOnly cookies. Settle the prior write first,
          // but invalidate old requests immediately so they can't replay under another login.
          const previous = changing ?? refreshing;
          const change = Promise.resolve(previous)
            .catch(() => {})
            .then(() => options.next());
          changing = change;
          endSession();
          try {
            return await change;
          } finally {
            if (changing === change) changing = undefined;
          }
        }
        if (changing) throw new DOMException("Session changing", "AbortError");

        const owner = session;
        const sentAt = revision;
        const signal = options.signal ? AbortSignal.any([options.signal, owner.signal]) : owner.signal;
        try {
          return await options.next({
            ...options,
            signal,
            context: {
              ...options.context,
              retry: 1,
              retryDelay: 0,
              shouldRetry: ({ error }) => {
                if (
                  signal.aborted ||
                  !(error instanceof ORPCError) ||
                  error.code !== "UNAUTHORIZED" ||
                  error.status !== 401
                )
                  return false;
                // A sibling may have already rotated the cookie while this response was in flight.
                if (sentAt !== revision) return true;
                return (refreshing ??= refresh(owner));
              },
            },
          });
        } finally {
          // Even a transport that completed just as we cancelled cannot publish a stale session.
          signal.throwIfAborted();
        }
      },
    ],
  });
  const client: Client = createORPCClient(link);
  return client;
}
