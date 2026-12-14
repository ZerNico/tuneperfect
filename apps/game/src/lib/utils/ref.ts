import { type Accessor, createEffect, type Ref } from "solid-js";

/**
 * Hands `content` (e.g. an imperative API object) to a component's `ref` prop once mounted, again whenever either
 * changes. An effect, not a render effect: the ref is often a signal setter, and render effects may not write.
 */
export function createRefContent<T>(ref: Accessor<Ref<T> | undefined>, content: Accessor<T>) {
  createEffect(
    () => ({ ref: ref(), value: content() }),
    ({ ref: refProp, value }) => {
      assign(refProp, value);
    },
  );
}

// Solid hands refs down as functions, or arrays of them when several are combined.
function assign<T>(ref: Ref<T> | undefined, value: T) {
  if (!ref) return;
  if (Array.isArray(ref)) {
    for (const entry of ref) assign(entry, value);
    return;
  }
  if (typeof ref !== "function") {
    throw new Error("Should never happen, as solid always passes refs as functions");
  }
  (ref as (value: T) => void)(value);
}
