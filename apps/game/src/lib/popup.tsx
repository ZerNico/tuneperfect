import type { JSX } from "@solidjs/web";
import { createSignal, getOwner, onCleanup, runWithOwner } from "solid-js";

interface PopupConfig {
  render: (resolve: (value: unknown) => void) => JSX.Element;
  modal?: boolean;
  /** Glass panels supply their own contrast. Full-screen pickers need the stronger backdrop. */
  backdrop?: "fullscreen" | "panel";
}

export interface PopupState {
  id: string;
  config: Required<PopupConfig>;
  resolve: (value: unknown) => void;
}

// Immutable descriptors, appended and removed whole. Removal may happen while an owner is disposed (see below).
const [stack, setStack] = createSignal<readonly PopupState[]>([], { ownedWrite: true });
/** The open popups right away (the signal only has them after the update), for closing them all. */
const open = new Set<PopupState>();

/**
 * Opens a popup above everything and resolves with what it resolves with. It also closes, resolving with null,
 * when the component that opened it goes away (if opened from its setup) or when the popup container does.
 */
function show<T>(config: PopupConfig): Promise<T | null> {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    const state: PopupState = {
      id,
      config: { modal: true, backdrop: "fullscreen", ...config },
      resolve: (value) => {
        if (!open.delete(state)) return;
        setStack((current) => current.filter((popup) => popup !== state));
        resolve(value as T | null);
      },
    };

    const owner = getOwner();
    if (owner) runWithOwner(owner, () => onCleanup(() => state.resolve(null)));

    open.add(state);
    setStack((current) => [...current, state]);
  });
}

/** Closes every open popup, resolving each with null (e.g. when the container that shows them goes away). */
function closeAll() {
  // Deleting from a Set while iterating it is fine: removed entries are just not visited.
  for (const popup of open) popup.resolve(null);
}

export const popup = { show, closeAll, stack };
