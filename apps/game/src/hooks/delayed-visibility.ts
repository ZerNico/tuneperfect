import { type Accessor, createEffect, createSignal } from "solid-js";

/**
 * A loading indicator that doesn't flash. The value only shows once `source` has stayed set for
 * `delay` ms, and once shown it stays for at least `minimum` ms, keeping the last value meanwhile.
 * Quick loads never show anything.
 */
export function createDelayedVisibility<T>(
  source: Accessor<T | null | undefined | false>,
  delay = 400,
  minimum = 500,
): Accessor<T | undefined> {
  const [shown, setShown] = createSignal<T | undefined>();
  let shownAt = 0;
  // Mirrors `shown` for the effect, which mustn't read the signal it writes.
  let showing = false;
  const show = (value: T | undefined) => {
    showing = value !== undefined;
    setShown(() => value);
  };
  createEffect(source, (value) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (value) {
      if (showing) show(value);
      else
        timer = setTimeout(() => {
          shownAt = performance.now();
          show(value);
        }, delay);
    } else if (showing) {
      const rest = minimum - (performance.now() - shownAt);
      if (rest <= 0) show(undefined);
      else timer = setTimeout(() => show(undefined), rest);
    }
    return () => clearTimeout(timer);
  });
  return shown;
}
