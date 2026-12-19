import { Show } from "solid-js";

import TagChip from "~/components/fx/tag-chip";
import { cn } from "~/lib/cn";
import { effectsEnabled } from "~/lib/fx";
import { t } from "~/lib/i18n";
import { coverTransition } from "~/lib/round-transition";
import { isLocalSong, type Song } from "~/lib/ultrastar/song";
import { getColorVar } from "~/lib/utils/color";
import { libraryStore } from "~/stores/library";

interface SongIntroProps {
  song: Song;
  started: boolean;
  gradient: string;
  accentColor: string;
}

/** The setup screen's cover and title move here together. Fade this layer off the already
 * playing video, rather than holding playback for a second transition. */
export default function SongIntro(props: SongIntroProps) {
  const coverUrl = () => libraryStore.coverUrl(props.song) ?? undefined;
  const art = () => coverUrl() || (isLocalSong(props.song) && props.song.backgroundUrl);
  return (
    <div
      class={cn("absolute inset-0 z-2 flex items-center justify-center overflow-hidden bg-black", {
        "transition-[opacity,visibility] duration-400 ease-out": effectsEnabled(),
        "pointer-events-none invisible opacity-0": props.started,
      })}
    >
      <div class={cn("absolute inset-0 bg-linear-to-br opacity-25", props.gradient)} />
      <Show when={art()}>
        {(url) => (
          <img class="absolute inset-0 size-full scale-110 object-cover opacity-45 blur-2xl" src={url()} alt="" />
        )}
      </Show>
      <div class="relative flex max-w-[88cqw] items-center gap-[3cqw]">
        <Show when={coverUrl()}>
          {(cover) => (
            <img
              class="song-art size-[19cqw] shrink-0 rounded-[1.4cqw] object-cover"
              style={{ "--art": coverTransition(cover()) }}
              src={cover()}
              alt=""
            />
          )}
        </Show>
        <div
          class={cn("flex min-w-0 flex-col items-start gap-[1cqw]", {
            "items-center text-center": !coverUrl(),
          })}
        >
          <TagChip
            class="text-xl"
            label={t("game.nowSinging")}
            accent={<span class="block max-w-[42cqw] truncate">{props.song.artist}</span>}
            accentColor={getColorVar(props.accentColor, 700)}
          />
          <span
            class={cn("song-heading line-clamp-2 pb-[0.1em] leading-[1.1] font-black tracking-tight text-balance", {
              "text-8xl": props.song.title.length <= 22,
              "text-7xl": props.song.title.length > 22,
            })}
          >
            {props.song.title}
          </span>
        </div>
      </div>
    </div>
  );
}
