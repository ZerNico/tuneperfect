import { render } from "@solidjs/web";
import { QueryClient, QueryClientProvider } from "@tanstack/solid-query";
import { createRouter, RouterProvider } from "@tanstack/solid-router";

import { RouteError } from "./components/route-error";
import { native, safe } from "./lib/native/client";
import { report, setReportSink } from "./lib/report";
import { roundTransition } from "./lib/round-transition";
import { forwardConsole } from "./lib/utils/console";
import { routeTree } from "./routeTree.gen";

import "./styles.css";

forwardConsole("warn", (message) => native.app.log({ level: "warn", message }));
forwardConsole("error", (message) => native.app.log({ level: "error", message }));
setReportSink({
  report: (error) => safe(native.reports.add(error)),
  count: (key) => safe(native.reports.count(key)),
});
// A promise that fails with nobody waiting on it would otherwise never reach the log file.
window.addEventListener("unhandledrejection", (event) => {
  // A route's view transition is skipped when the next navigation starts before it ran: nothing went wrong.
  if (event.reason instanceof DOMException && event.reason.name === "AbortError") {
    event.preventDefault();
    return;
  }
  console.error("Unhandled rejection:", event.reason);
  report("window.error", event.reason);
});
window.addEventListener("error", (event) => {
  // Without an error it's a notice, like a resize observer that gets another turn.
  if (event.error) report("window.error", event.error);
});

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000,
      retry: false,
      refetchOnWindowFocus: true,
    },
  },
});

const router = createRouter({
  routeTree,
  context: {
    queryClient,
  },
  scrollRestoration: true,
  // Every route gets the error screen, so a screen that throws doesn't take the root (lobby
  // connections, toasts, popups) down with it.
  defaultErrorComponent: RouteError,
  defaultPreload: false,
  defaultPreloadStaleTime: 0,
  defaultViewTransition: {
    types: ({ fromLocation, toLocation }) => roundTransition(fromLocation?.pathname, toLocation.pathname),
  },
});

declare module "@tanstack/solid-router" {
  interface Register {
    router: typeof router;
  }
}

declare global {
  var appRootDispose: (() => void) | undefined;
}

globalThis.appRootDispose?.();

const rootElement = document.getElementById("app");
if (rootElement) {
  globalThis.appRootDispose = render(
    () => (
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    ),
    rootElement,
  );
}
