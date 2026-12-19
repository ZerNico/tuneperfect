import { useNavigation } from "~/hooks/navigation";
import { type ClassValue, cn } from "~/lib/cn";
import { t } from "~/lib/i18n";

import Menu, { type MenuItem } from "../menu";

interface PauseMenuProps {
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

  return (
    <div class={cn("h-full w-full p-16", props.class)}>
      <Menu items={menuItems()} layer={1} gradient={props.gradient} />
    </div>
  );
}
