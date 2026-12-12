import { type Accessor, createEffect, createSignal } from "solid-js";

/**
 * Becomes true once the element has stayed near the viewport for `delay` ms, and then stays true.
 * The delay skips elements that only fly past (fast scrolling through a long list).
 */
export function useInView(
  element: Accessor<HTMLElement | undefined>,
  { rootMargin = "200px", delay = 0 }: { rootMargin?: string; delay?: number } = {},
): Accessor<boolean> {
  const [inView, setInView] = createSignal(false);

  // Once in view there's nothing left to watch: the element counts as gone, which also closes the observer.
  createEffect(
    () => (inView() ? undefined : element()),
    (target) => {
      if (!target) return;

      let timer: ReturnType<typeof setTimeout> | undefined;
      const observer = new IntersectionObserver(
        (entries) => {
          const visible = entries.some((entry) => entry.isIntersecting);
          clearTimeout(timer);
          if (!visible) return;
          timer = setTimeout(() => {
            setInView(true);
            observer.disconnect();
          }, delay);
        },
        { rootMargin },
      );
      observer.observe(target);
      return () => {
        clearTimeout(timer);
        observer.disconnect();
      };
    },
  );

  return inView;
}
