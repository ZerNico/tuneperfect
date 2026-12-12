import { createMemo, For, onSettled } from "solid-js";

import { NavigationGate } from "~/hooks/navigation";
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
        const handleBackdropClick = () => {
          if (!leaving() && !item().config.modal) item().resolve(null);
        };

        return (
          <div
            class={cn("fixed inset-0", {
              "pointer-events-none": leaving(),
              "opacity-0 transition-opacity duration-150": leaving() && effectsEnabled(),
              invisible: leaving() && !effectsEnabled(),
            })}
            style={{ "z-index": 50 + index() }}
          >
            {/* The blur animates via CSS keyframes: fading opacity instead makes Chromium skip the blur until
                the fade ends. */}
            <div class="absolute inset-0 animate-backdrop-in" onClick={handleBackdropClick} />

            <div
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
