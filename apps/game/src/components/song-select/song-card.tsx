import { createEffect, createSignal, Show, untrack } from "solid-js";
import IconCloud from "~icons/ph/cloud-fill";
import IconHeart from "~icons/ph/heart-fill";
import IconMusic from "~icons/ph/music-notes-fill";

import { cn } from "~/lib/cn";
import { coverTransition } from "~/lib/round-transition";

interface CoverProps {
  coverUrl: string | null;
  title: string;
  /** Delay loading the image briefly, so fast scrolling doesn't fetch every cover (remote catalogues). */
  lazy?: boolean;
  online?: boolean;
  favorite?: boolean;
  selected?: boolean;
}

/** Covers shown before. Switching libraries rebuilds every card, and those must not wait and flash again. */
const shown = new Set<string>();

// Move the entire selected sleeve, not just the image: the black backing and selection
// outline must leave the browser snapshot too, in both directions.
const artwork = (props: CoverProps) => (props.selected ? coverTransition(props.coverUrl) : "none");

function Cover(props: CoverProps) {
  // On return the selected art needs to be in the first snapshot. Don't bypass the delay while scrolling.
  const returning = untrack(
    () => props.lazy && props.selected && document.documentElement.matches(":active-view-transition-type(artwork)"),
  );
  // Lazy covers wait a moment before loading, the timer restarting if the card stays mounted for another song.
  const [ready, setReady] = createSignal(
    () => !props.lazy || returning || (!!props.coverUrl && shown.has(props.coverUrl)),
  );
  createEffect(
    () => props.lazy && !(props.coverUrl && shown.has(props.coverUrl)),
    (lazy) => {
      if (!lazy) return;
      const timer = setTimeout(() => setReady(true), 150);
      return () => clearTimeout(timer);
    },
  );

  return (
    <Show
      when={ready() && props.coverUrl}
      fallback={
        <div class="flex h-full w-full items-center justify-center bg-white/8">
          <IconMusic class="text-4xl opacity-25" />
        </div>
      }
    >
      {(url) => (
        <img
          class="h-full w-full rounded-[1cqw] object-cover"
          src={url()}
          alt={props.title}
          draggable={false}
          decoding="async"
          onLoad={() => shown.add(url())}
        />
      )}
    </Show>
  );
}

function Marks(props: Pick<CoverProps, "favorite" | "online">) {
  return (
    <div class="pointer-events-none absolute inset-x-[.46cqw] top-[.46cqw] flex justify-between text-[1.14cqw]">
      <Show when={props.online}>
        <span class="rounded-[.42cqw] bg-black/65 p-[.31cqw]">
          <IconCloud />
        </span>
      </Show>
      <Show when={props.favorite}>
        <span class="ml-auto rounded-[.42cqw] bg-red-500 p-[.31cqw] text-white">
          <IconHeart />
        </span>
      </Show>
    </div>
  );
}

interface SongCardProps extends CoverProps {
  /** 0 = at rest, 1 = centred/selected. The centred cover lifts and brightens. */
  emphasis?: number;
  /** Pointer cursor and press feedback; off for covers that can't be clicked. Defaults to true. */
  clickable?: boolean;
}

/** Cover in the coverflow. */
export function SongCard(props: SongCardProps) {
  const emphasis = () => props.emphasis ?? 0;

  return (
    <button
      type="button"
      class={cn("relative aspect-square w-[84%]", {
        "cursor-pointer active:scale-95 active:transition-transform active:duration-250": props.clickable !== false,
        "cursor-default": props.clickable === false,
      })}
    >
      {/* Emphasis changes every frame while scrolling, so it only moves and fades layers: a dark
          overlay instead of a brightness filter, a separate outline instead of recolouring one. */}
      <div
        class="song-art relative h-full w-full"
        style={{ "--art": artwork(props), transform: `translateY(${-emphasis() * 0.6}cqw)` }}
      >
        <div class="relative h-full w-full overflow-hidden rounded-[1cqw] bg-black">
          <Cover coverUrl={props.coverUrl} title={props.title} lazy={props.lazy} selected={props.selected} />
          <div class="absolute inset-0 bg-black" style={{ opacity: 0.4 * (1 - emphasis()) }} />
        </div>
        <Marks favorite={props.favorite} online={props.online} />
        {/* The centred cover gets a white outline, fading in as it arrives; no glow around images. */}
        <div
          class="pointer-events-none absolute inset-0 rounded-[1cqw] outline-[0.18cqw] outline-white outline-solid"
          style={{ opacity: emphasis() }}
        />
      </div>
    </button>
  );
}

interface SongGridCardProps extends CoverProps {
  selected: boolean;
}

/** Cover in the grid: same look as the coverflow's centred cover when selected. */
export function SongGridCard(props: SongGridCardProps) {
  return (
    <div
      style={{ "--art": artwork(props) }}
      class={cn(
        "song-art relative aspect-square w-full cursor-pointer overflow-hidden rounded-[1cqw] bg-black transition-[translate,scale,filter] duration-200 ease-out active:scale-95",
        {
          "-translate-y-[0.4cqw] scale-106 outline-[0.22cqw] outline-white": props.selected,
          "brightness-65": !props.selected,
        },
      )}
    >
      <Cover coverUrl={props.coverUrl} title={props.title} lazy={props.lazy} selected={props.selected} />
      <Marks favorite={props.favorite} online={props.online} />
    </div>
  );
}
