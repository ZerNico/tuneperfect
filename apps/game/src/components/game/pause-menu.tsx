import { Show } from "solid-js";

import { useNavigation } from "~/hooks/navigation";
import { type ClassValue, cn } from "~/lib/cn";
import { t } from "~/lib/i18n";
import type { Song } from "~/lib/ultrastar/song";
import { libraryStore } from "~/stores/library";

import Menu, { type MenuItem } from "../menu";
import { SongHero } from "../singer-selection/song-hero";

interface PauseMenuProps {
  song: Song;
  onClose?: () => void;
  onRestart?: () => void;
  onNext?: () => void;
  onExit?: () => void;
  showNext?: boolean;
  class?: ClassValue;
  gradient?: "gradient-sing" | "gradient-party";
}

export default function PauseMenu(props: PauseMenuProps) {
  useNavigation({
    layer: 1,
    actions: { back: () => props.onClose?.(), menu: () => props.onClose?.() },
  });

  const menuItems = (): MenuItem[] => [
    {
      type: "button",
      label: t("game.pause.resume"),
      action: () => props.onClose?.(),
    },
    {
      type: "button",
      label: t("game.pause.restart"),
      action: () => props.onRestart?.(),
    },
    ...(props.showNext
      ? [
          {
            type: "button" as const,
            label: t("game.pause.next"),
            action: () => props.onNext?.(),
          },
        ]
      : []),
    {
      type: "button",
      label: t("game.pause.exit"),
      action: () => props.onExit?.(),
    },
  ];

  const cover = () => libraryStore.coverUrl(props.song);

  return (
    <div class={cn("h-full w-full overflow-hidden", props.class)}>
      <Show when={cover()}>
        {(url) => (
          <div class="absolute inset-0 bg-black">
            <img class="size-full scale-110 object-cover opacity-50 blur-2xl" src={url()} alt="" />
          </div>
        )}
      </Show>
      <div class="relative flex size-full flex-col items-center justify-center gap-4 p-16">
        <SongHero title={props.song.title} subtitle={props.song.artist} covers={[cover() ?? ""]} />
        <Menu class="h-auto w-full grow-0" items={menuItems()} layer={1} gradient={props.gradient} />
      </div>
    </div>
  );
}
