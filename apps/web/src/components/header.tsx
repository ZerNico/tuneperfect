import { Link, useLocation } from "@tanstack/solid-router";
import { createSignal, onSettled, Show } from "solid-js";
import IconGithub from "~icons/ph/github-logo-fill";
import IconQrCode from "~icons/ph/qr-code-bold";

import { cn } from "~/lib/cn";
import { usePlatform } from "~/lib/platform";

import Button from "./ui/button";

interface HeaderProps {
  appUrl: string;
  githubUrl: string;
}

export default function Header(props: HeaderProps) {
  const location = useLocation();
  const platform = usePlatform();
  const [scrolled, setScrolled] = createSignal(false);
  const showJoin = () => !platform.mobile() || location().pathname !== "/" || scrolled();
  onSettled(() => {
    const update = () => setScrolled(window.scrollY > 8);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  });

  return (
    <header class="fixed inset-x-0 top-0 z-30">
      <div
        class={cn(
          "absolute inset-0 bg-black/60 backdrop-blur-xl transition-opacity duration-300",
          !scrolled() && "opacity-0",
        )}
      />
      <div class="relative mx-auto flex h-16 max-w-6xl items-center px-5">
        <Link to="/" class="flex items-center gap-2 text-lg font-bold">
          <img src="/favicon.svg" alt="" class="size-8" />
          Tune Perfect
        </Link>
        <div class="ml-auto flex items-center gap-2">
          <a
            href={props.githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="GitHub"
            class={cn(
              "flex size-10 items-center justify-center rounded-[10px] text-xl text-white hover:bg-white/8",
              showJoin() && "max-sm:hidden",
            )}
          >
            <IconGithub />
          </a>
          <Show when={showJoin()}>
            <Button href={`${props.appUrl}/join`} intent="gradient-lobby" size="sm">
              <IconQrCode class="text-base" />
              Join a lobby
            </Button>
          </Show>
        </div>
      </div>
    </header>
  );
}
