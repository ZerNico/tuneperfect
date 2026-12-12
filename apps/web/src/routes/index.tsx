import { createFileRoute } from "@tanstack/solid-router";

import Download from "~/components/home/download";
import Features from "~/components/home/features";
import Hero from "~/components/home/hero";
import { githubUrl } from "~/lib/config";

export const Route = createFileRoute("/")({
  component: HomeComponent,
});

function HomeComponent() {
  const context = Route.useRouteContext();
  const config = () => context().config;
  const appUrl = () => config().VITE_APP_URL ?? "";

  return (
    <>
      <Hero appUrl={appUrl()} />
      <Features appUrl={appUrl()} />
      <Download version={config().DOWNLOAD_VERSION?.replace(/^v/, "")} githubUrl={githubUrl(config().GITHUB_REPO)} />
    </>
  );
}
