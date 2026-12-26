import { render } from "@solidjs/web";
import { QueryClient, QueryClientProvider } from "@tanstack/solid-query";
import { createRouter, RouterProvider } from "@tanstack/solid-router";

import ErrorScreen from "./components/error-screen";

import "./styles.css";
import { applyMode } from "./lib/mode";
import { report } from "./lib/reports";
import { routeTree } from "./routeTree.gen";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000,
      retry: false,
    },
  },
});

const router = createRouter({
  routeTree,
  context: {
    queryClient,
  },
  scrollRestoration: true,
  defaultPreload: "intent",
  defaultPreloadStaleTime: 0,
  defaultErrorComponent: ErrorScreen,
});

// Section colours follow navigation; set outside Solid's reactivity, straight from the router.
applyMode(window.location.pathname);
router.subscribe("onBeforeNavigate", ({ toLocation }) => applyMode(toLocation.pathname));

declare module "@tanstack/solid-router" {
  interface Register {
    router: typeof router;
  }
}

window.addEventListener("unhandledrejection", (event) => report("window.error", event.reason));
window.addEventListener("error", (event) => {
  // Without an error it's a notice, or one from another site's script.
  if (event.error) report("window.error", event.error);
});

const rootElement = document.getElementById("app");
if (rootElement) {
  render(
    () => (
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    ),
    rootElement,
  );
}
