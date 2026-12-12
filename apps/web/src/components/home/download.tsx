import { Link } from "@tanstack/solid-router";
import { clsx } from "clsx";
import { For, Show } from "solid-js";
import { Dynamic } from "solid-js/web";
import IconDownload from "~icons/ph/download-simple-bold";
import IconGithub from "~icons/ph/github-logo-fill";

import Glow from "~/components/glow";
import { PLATFORMS, usePlatform } from "~/lib/platform";

import Reveal from "./reveal";

export default function Download(props: { version?: string; githubUrl: string }) {
  const platform = usePlatform();
  return (
    <section id="download" class="relative scroll-mt-16 px-5 py-20 md:py-32">
      <Glow mode="sing" strength={0.9} />
      <Reveal class="mx-auto max-w-4xl text-center">
        <h2 class="text-[clamp(2.25rem,8vw,5.5rem)] leading-none font-black tracking-[-0.04em]">Get Tune Perfect</h2>
        <p class="mt-5 text-lg text-balance text-white/75">Choose the computer you’ll play on.</p>
        <div class="mt-10 grid gap-3 md:grid-cols-3">
          <For each={PLATFORMS}>
            {(os) => {
              const selected = () => platform.desktop()?.id === os.id;
              return (
                <Link
                  to={`/download/${os.id}`}
                  class={clsx(
                    "flex items-center gap-4 rounded-2xl p-5 text-left text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white md:flex-col md:items-start md:gap-5 md:p-6",
                    selected() ? "gradient-sing hover:brightness-110" : "bg-white/10 hover:bg-white/15",
                  )}
                >
                  <Dynamic component={os.icon} class="shrink-0 text-3xl md:text-4xl" />
                  <div class="flex w-full min-w-0 flex-col gap-1">
                    <span class="flex items-center justify-between text-xl font-black">
                      {os.name} <IconDownload class="text-lg" />
                    </span>
                    <span class="text-sm">{os.detail}</span>
                  </div>
                </Link>
              );
            }}
          </For>
        </div>
        <div class="mt-8 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm font-bold text-white/65">
          <Show when={props.version}>
            <span>Version {props.version}</span>
            <span aria-hidden="true">·</span>
          </Show>
          <a
            href={props.githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            class="flex items-center gap-1.5 hover:text-white"
          >
            <IconGithub /> Source on GitHub
          </a>
        </div>
      </Reveal>
    </section>
  );
}
