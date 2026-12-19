import type { JSX } from "@solidjs/web";
import { For } from "solid-js";
import IconDownArrowKey from "~icons/sing/down-arrow-key";
import IconEnterKey from "~icons/sing/enter-key";
import IconEscKey from "~icons/sing/esc-key";
import IconGamepadA from "~icons/sing/gamepad-a";
import IconGamepadB from "~icons/sing/gamepad-b";
import IconGamepadDPad from "~icons/sing/gamepad-dpad";
import IconLeftArrowKey from "~icons/sing/left-arrow-key";
import IconRightArrowKey from "~icons/sing/right-arrow-key";
import IconUpArrowKey from "~icons/sing/up-arrow-key";

import { keyMode } from "~/hooks/navigation";
import { t } from "~/lib/i18n";

type HintType = "navigate" | "confirm" | "back";

interface KeyHintsProps {
  hints: HintType[];
  confirmLabel?: string;
  backLabel?: string;
}

export default function KeyHints(props: KeyHintsProps) {
  const getIcon = (type: HintType) => {
    const isGamepad = keyMode() === "gamepad";

    switch (type) {
      case "back":
        return isGamepad ? <IconGamepadB /> : <IconEscKey />;
      case "confirm":
        return isGamepad ? <IconGamepadA /> : <IconEnterKey />;
      case "navigate":
        return isGamepad ? (
          <IconGamepadDPad />
        ) : (
          <div class="flex flex-col items-center gap-0.5 text-xs">
            <IconUpArrowKey />
            <div class="flex gap-0.5">
              <IconLeftArrowKey />
              <IconDownArrowKey />
              <IconRightArrowKey />
            </div>
          </div>
        );
    }
  };

  const label = (hint: HintType) => {
    if (hint === "confirm" && props.confirmLabel) return props.confirmLabel;
    if (hint === "back" && props.backLabel) return props.backLabel;
    return t(`common.keyHints.${hint}`);
  };
  return (
    <div class="flex items-center gap-8 text-base">
      <For each={props.hints}>{(hint) => <KeyHint label={label(hint)} icon={getIcon(hint)} />}</For>
    </div>
  );
}

interface KeyHintProps {
  label: string;
  icon: JSX.Element;
}
function KeyHint(props: KeyHintProps) {
  return (
    <div class="flex items-center gap-2.5 text-white/85">
      <span class="flex text-2xl">{props.icon}</span>
      <span class="text-lg font-bold">{props.label}</span>
    </div>
  );
}
