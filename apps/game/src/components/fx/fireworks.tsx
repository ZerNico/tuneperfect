import { createMemo, For } from "solid-js";

import { type ClassValue, cn } from "~/lib/cn";
import { effectsEnabled, randomBetween } from "~/lib/fx";

const SPARKS = 24;

/** Where and when each one goes off (% of the parent, ms). The times are the bangs in `tier-splus.mp3`. */
const SHELLS = [
  { x: 22, y: 30, at: 0, reach: 17, color: "var(--color-pink-400)" },
  { x: 34, y: 20, at: 90, reach: 10, color: "var(--color-yellow-200)" },
  { x: 74, y: 26, at: 750, reach: 17, color: "var(--color-sky-400)" },
  { x: 63, y: 40, at: 850, reach: 10, color: "var(--color-green-300)" },
  { x: 48, y: 22, at: 1300, reach: 21, color: "var(--color-yellow-300)" },
  { x: 86, y: 44, at: 1420, reach: 12, color: "var(--color-purple-400)" },
];

interface FireworksProps {
  /** Changing this value starts a new show. Nothing renders while it is undefined. */
  trigger: number | undefined;
  class?: ClassValue;
}

/** Fireworks across the parent, which should be relative and clip overflow. */
export default function Fireworks(props: FireworksProps) {
  const shells = createMemo(() => {
    const trigger = props.trigger;
    if (trigger === undefined || !effectsEnabled()) return [];
    return SHELLS.map((shell) => ({
      ...shell,
      trigger,
      sparks: Array.from({ length: SPARKS }, (_, index) => ({
        angle: (index / SPARKS) * 360 + randomBetween(-6, 6),
        // Two rings, so it reads as a ball and not as a wheel.
        distance: shell.reach * (index % 2 ? randomBetween(0.5, 0.65) : randomBetween(0.85, 1)),
      })),
    }));
  });

  return (
    <div class={cn("pointer-events-none absolute inset-0 overflow-hidden", props.class)} aria-hidden="true">
      <For each={shells()}>
        {(shell) => (
          <div
            class="absolute h-0 w-0 animate-firework-fall"
            style={{ left: `${shell.x}%`, top: `${shell.y}%`, "animation-delay": `${shell.at}ms` }}
          >
            {/* The flash of the bang, in a soft glow of its colour */}
            <div
              class="absolute animate-firework-flash rounded-full"
              style={{
                inset: `${-shell.reach * 0.9}cqw`,
                "background-image": `radial-gradient(closest-side, white, ${shell.color} 12%, color-mix(in oklch, ${shell.color} 30%, transparent) 40%, transparent)`,
                "animation-delay": `${shell.at}ms`,
              }}
            />
            <For each={shell.sparks}>
              {(spark) => (
                <div
                  class="absolute -mt-[0.2cqw] h-[0.4cqw] w-[4cqw] origin-left animate-firework rounded-full"
                  style={{
                    "background-image": `linear-gradient(to right, transparent, ${shell.color} 70%, white)`,
                    "--angle": `${spark.angle}deg`,
                    "--distance": `${spark.distance}cqw`,
                    "animation-delay": `${shell.at}ms`,
                  }}
                />
              )}
            </For>
          </div>
        )}
      </For>
    </div>
  );
}
