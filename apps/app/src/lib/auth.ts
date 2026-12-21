import { ORPCError } from "@orpc/client";
import { queryOptions, useQuery } from "@tanstack/solid-query";
import { createContext, useContext } from "solid-js";
import { joinURL, withQuery } from "ufo";

import { tryCatch } from "~/lib/utils/try-catch";

import { client } from "./orpc";

export function sessionQueryOptions() {
  return queryOptions({
    queryKey: ["session"],
    staleTime: 0,
    gcTime: 0,
    queryFn: async () => {
      const [error, session] = await tryCatch(client.user.getMe.call());

      // Only the API saying "not signed in" ends the session. A network error throws, so a page that
      // already has the session keeps it instead of tearing down the game connection.
      if (error) {
        if (error instanceof ORPCError && error.status === 401) return null;
        throw error;
      }

      return session;
    },
  });
}

/** One observer for the whole app. Mounting another screen or nav bar must not refetch the session. */
export const createSessionQuery = () => useQuery(sessionQueryOptions);
export const SessionContext = createContext<ReturnType<typeof createSessionQuery>>();
export const useSessionQuery = () => useContext(SessionContext);

/**
 * The session for what sits outside the pages' loading boundaries (header, footer): `null` until it's known, when
 * signed out, and when the check failed, instead of waiting or throwing like reading the query's data would.
 */
export function useSessionIfKnown() {
  const query = useSessionQuery();
  return () => (!query.isPending && !query.isLoadingError ? query.data : null);
}

/**
 * Where the email verification link lands: sign-in, with the address filled in and a "verified" note.
 * The API only accepts links back to this app, so this stays an absolute URL on our own origin.
 */
export function emailVerifiedUrl(email: string, redirect?: string) {
  return withQuery(joinURL(window.location.origin, "/sign-in"), { verified: "1", email, redirect });
}
