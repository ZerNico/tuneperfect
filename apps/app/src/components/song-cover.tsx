import { useQuery } from "@tanstack/solid-query";
import type { GameClient } from "@tuneperfect/webrtc/contracts/game";
import { createSignal, Show, Loading } from "solid-js";
import IconMusicNotes from "~icons/ph/music-notes-fill";

import { useInView } from "~/hooks/use-in-view";
import { cn } from "~/lib/cn";
import { songCoverQueryOptions } from "~/lib/game-query";

interface SongCoverProps {
  hash: string;
  /** A USDB song's cover image, loaded straight from there instead of through the game. */
  url?: string;
  client: GameClient | null;
  class?: string;
}

/** A song's cover, loaded from the game once it scrolls near the screen; a note placeholder until then. */
export default function SongCover(props: SongCoverProps) {
  const [element, setElement] = createSignal<HTMLDivElement>();
  // Only covers that stay on screen briefly: flicking through a long list shouldn't request every cover passed.
  const inView = useInView(element, { delay: 150 });

  const cover = useQuery(() => ({
    ...songCoverQueryOptions(props.client, props.hash),
    enabled: !!props.client && !props.url && inView(),
  }));
  // Which address failed, not just whether one did: a reused cover (a list row showing another song) tries the new one.
  const [failedUrl, setFailedUrl] = createSignal<string>();

  return (
    <div ref={setElement} class={cn("relative shrink-0 overflow-hidden bg-white/8", props.class)} aria-hidden="true">
      {/*
        Own Loading boundary: reading a loading query suspends the nearest one, and without this that is the
        page's, which blanks the whole list (and resets the scroll) every time a cover starts loading.
      */}
      <Show
        when={props.url && props.url !== failedUrl() ? props.url : undefined}
        fallback={
          <Loading fallback={<Placeholder />}>
            <Show when={cover.data} fallback={<Placeholder />}>
              {(src) => <img src={src()} alt="" class="size-full object-cover" />}
            </Show>
          </Loading>
        }
      >
        {(src) => (
          <>
            <Placeholder />
            {/* Only once it stays on screen, like the game's covers: scrolling past doesn't request each one. */}
            <Show when={inView()}>
              <img
                src={src()}
                alt=""
                loading="lazy"
                decoding="async"
                class="absolute inset-0 size-full object-cover"
                onError={() => setFailedUrl(src())}
              />
            </Show>
          </>
        )}
      </Show>
    </div>
  );
}

/** Stands in for a cover where there is no song yet, looking like a cover that is still loading. */
export function SongCoverPlaceholder(props: { class?: string }) {
  return (
    <div class={cn("relative shrink-0 overflow-hidden bg-white/8", props.class)} aria-hidden="true">
      <Placeholder />
    </div>
  );
}

function Placeholder() {
  return <IconMusicNotes class="absolute inset-0 m-auto size-[40%] text-white/25" />;
}
