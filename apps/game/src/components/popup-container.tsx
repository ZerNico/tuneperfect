import { createMemo, For, onSettled } from "solid-js";

import { NavigationGate } from "~/hooks/navigation";
import { press, release } from "~/hooks/navigation-router";
import { cn } from "~/lib/cn";
import { effectsEnabled } from "~/lib/fx";
import { popup } from "~/lib/popup";
import { createPresenceList } from "~/lib/presence";

const EXIT_MS = 150;

export default function PopupContainer() {
  // A closed popup stays for its fade out, no longer taking input (see NavigationGate).
  const rows = createPresenceList(popup.stack, (state) => state.id, EXIT_MS);

  // Nobody would ever answer the popups left open.
  onSettled(() => () => popup.closeAll());

  return (
    <For each={rows()} keyed={(row) => row.item.id}>
      {(row, index) => {
        // Memos: rows are rebuilt on every stack change, and the popup must not be rendered again for that.
        const item = createMemo(() => row().item);
        const leaving = createMemo(() => row().leaving);
        const panel = () => item().config.backdrop === "panel";
        // Keep the queue mounted behind its song actions without stacking two glass panels.
        const covered = () => panel() && !leaving() && popup.stack().at(-1)?.id !== item().id;
        const handleBackdropClick = () => {
          if (!leaving() && !item().config.modal) item().resolve(null);
        };

        return (
          <div
            class={cn("fixed inset-0", {
              "pointer-events-none": leaving(),
              "opacity-0 transition-opacity duration-150": leaving() && effectsEnabled(),
              invisible: covered() || (leaving() && !effectsEnabled()),
            })}
            data-backdrop={item().config.backdrop}
            style={{ "z-index": 50 + index() }}
          >
            {/* The blur animates via CSS keyframes: fading opacity instead makes Chromium skip the blur until
                the fade ends. */}
            <div class="absolute inset-0 animate-backdrop-in" onClick={handleBackdropClick} />

            {/* A click beside a glass panel is a Back press: a popup that steps back (e.g. ends a move) does that. */}
            <div
              onClick={(event) => {
                const target = event.target as Element;
                if (leaving() || target.closest("[data-popup-panel]")) return;
                if (!event.currentTarget.querySelector("[data-popup-panel]")) return;
                press("pointer:outside", { origin: "keyboard", originalKey: "Escape", actions: ["back"] });
                release("pointer:outside");
              }}
              class={cn("relative z-10 h-full w-full", {
                "transition-[opacity,scale] duration-200 starting:scale-95 starting:opacity-0": effectsEnabled(),
                "scale-95": leaving() && effectsEnabled(),
              })}
            >
              <NavigationGate value={() => !leaving()}>{item().config.render(item().resolve)}</NavigationGate>
            </div>
          </div>
        );
      }}
    </For>
  );
}
