import type { JSX } from "@solidjs/web";
import { type Accessor, createSignal, For, Show } from "solid-js";
import IconDuet from "~icons/ph/users-fill";

import { type ClassValue, cn } from "~/lib/cn";
import { effectsEnabled } from "~/lib/fx";
import { t } from "~/lib/i18n";

/** What the title panel shows for a song, independent of where it comes from. */
export interface SongInfo {
  id: string;
  /** A USDB song's cover, for phones (they load it themselves). */
  coverUrl?: string;
  artist: string;
  title: string;
  /** Small muted chips, e.g. year, genre, language. */
  meta: string[];
  duet: boolean;
  isNew: boolean;
  /** Extra badges after the meta chips, e.g. rating stars for online songs. */
  extras?: JSX.Element;
}

/** Info chip under the title: year, genre, duet, new. */
export const CHIP =
  "inline-flex items-center gap-[0.4cqw] rounded-[0.5cqw] px-[0.9cqw] py-[0.2cqw] text-[0.85cqw] font-bold backdrop-blur-sm";

// "Fade through": the old text leaves first, then the new one enters. Overlapping
// them reads as ghosting, especially when consecutive titles are similar.
const EXIT_MS = 100;

interface SongTitleProps {
  song: SongInfo | null | undefined;
  /** Tailwind max-width class for the title. */
  maxWidthClass?: ClassValue;
}

interface Layer {
  id: number;
  song: SongInfo;
  leaving: boolean;
  createdAt: number;
}

/**
 * Artist, title and badges of the selected song. Changes fade through: the old
 * text drifts up and out, then the new one rises in (artist, title, badges), so
 * fast scrolling stays calm instead of flashing.
 */
function SongLayers(props: { song: SongInfo | null | undefined; children: (song: Accessor<SongInfo>) => JSX.Element }) {
  // Derive the new layer in the same update as the selection. Only the outgoing
  // layer's lifetime is controlled by its animation, never by a second clock.
  const [layers, setLayers] = createSignal<Layer[]>((previous = []) => {
    const song = props.song;
    const current = previous.find((layer) => !layer.leaving);
    if (current && current.song.id === song?.id) return previous;
    const now = performance.now();
    const next = effectsEnabled()
      ? previous
          .filter((layer) => layer.leaving || now - layer.createdAt >= EXIT_MS)
          .map((layer) => (layer.leaving ? layer : { ...layer, leaving: true }))
      : [];
    if (song) next.push({ id: (previous.at(-1)?.id ?? 0) + 1, song, leaving: false, createdAt: now });
    return next;
  });

  return (
    // Keyed by id: a layer that starts leaving keeps its elements, the class change starts its exit.
    <For each={layers()} keyed={(layer) => layer.id}>
      {(layer) => (
        <div
          inert={layer().leaving}
          onAnimationEnd={(event) => {
            if (event.target !== event.currentTarget || !layer().leaving) return;
            const id = layer().id;
            setLayers((current) => current.filter((l) => l.id !== id));
          }}
          class={cn("col-start-1 row-start-1 flex h-full min-w-0 flex-col justify-end", {
            "pointer-events-none animate-title-out": layer().leaving,
          })}
        >
          {props.children(() => layer().song)}
        </div>
      )}
    </For>
  );
}

export function SongTitle(props: SongTitleProps) {
  return (
    // Reserve room for two lines, with each layer anchored to the bottom.
    <div class="relative grid min-h-[12.7cqw]">
      {/* Soft scrim keeps the title readable over bright preview videos. `closest-side` fades it out
          inside its box, so the box edge never shows as a line next to the song grid. */}
      <div
        class="pointer-events-none absolute -inset-y-[5cqw] -right-[10cqw] -left-[6cqw] -z-1"
        style={{
          background:
            "radial-gradient(closest-side, rgb(0 0 0 / 0.34), rgb(0 0 0 / 0.26) 35%, rgb(0 0 0 / 0.12) 72%, transparent)",
        }}
      />
      <SongLayers song={props.song}>
        {(song) => (
          <>
            <p
              class={cn("truncate text-[1.4cqw] leading-tight font-bold text-white/80", {
                "animate-title-in [animation-delay:100ms]": effectsEnabled(),
              })}
            >
              {song().artist}
            </p>
            <div class={cn("max-w-full", props.maxWidthClass)}>
              <span
                class={cn(
                  "mt-[0.3cqw] line-clamp-2 pb-[0.1em] text-[3.8cqw] leading-[1.05] font-black tracking-tight",
                  { "animate-title-in [animation-delay:130ms]": effectsEnabled() },
                )}
              >
                {song().title}
              </span>
            </div>
            <div
              class={cn("mt-[0.5cqw] flex h-[1.8cqw] origin-left items-center gap-[0.5cqw]", {
                "animate-badge-in": effectsEnabled(),
              })}
            >
              <Show when={song().isNew}>
                <span class={["gradient-sing bg-linear-to-r", CHIP]}>{t("sing.badge.new")}</span>
              </Show>
              <For each={song().meta}>{(value) => <span class={["bg-white/15", CHIP]}>{value}</span>}</For>
              <Show when={song().duet}>
                <span class={["bg-white/15", CHIP]}>
                  <IconDuet />
                  {t("sing.badge.duet")}
                </span>
              </Show>
              {song().extras}
            </div>
          </>
        )}
      </SongLayers>
    </div>
  );
}
