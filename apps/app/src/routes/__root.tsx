import type { QueryClient } from "@tanstack/solid-query";
import { createRootRouteWithContext } from "@tanstack/solid-router";

import RootScreen from "~/screens/__root";

interface RouterContext {
  queryClient: QueryClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootScreen,
});
