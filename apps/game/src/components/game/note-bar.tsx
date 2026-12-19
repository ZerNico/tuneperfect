import { For, Show, untrack } from "solid-js";

import { cn } from "~/lib/cn";
import { effectsEnabled } from "~/lib/fx";
import { isGolden, isRap, type Note } from "~/lib/ultrastar/note";

import { NOTE_STAR } from "./note-particles";

function SparkleParticles(props: { length: number }) {
  // Space a few faint stars across the inside, behind the sung fill.
  const count = untrack(() => Math.min(9, Math.ceil(props.length / 3)));
  const particles = Array.from({ length: count }, (_, i) => ({
    delay: -i * 0.79,
    x: ((i + 0.25 + Math.random() * 0.5) * 100) / count,
    y: 25 + Math.random() * 50,
    size: Math.random() * 0.2 + 0.3,
    duration: Math.random() + 1.8,
  }));

  return (
    <div class="pointer-events-none absolute inset-0 overflow-hidden">
      <For each={particles}>
        {(particle) => (
          <div
            class="absolute -translate-1/2 animate-sparkle bg-yellow-200/80 opacity-0"
            style={{
              left: `${particle.x}%`,
              top: `${particle.y}%`,
              width: `${particle.size}cqw`,
              height: `${particle.size}cqw`,
              "animation-delay": `${particle.delay}s`,
              "animation-duration": `${particle.duration}s`,
              "clip-path": NOTE_STAR,
            }}
          />
        )}
      </For>
    </div>
  );
}

/**
 * A note's bar, filling the box it's placed in: both singing views draw their notes with it, so
 * they look the same. Golden notes sparkle, rap notes are dashed.
 */
export default function NoteBar(props: { note: Note }) {
  const golden = () => isGolden(props.note);

  return (
    // One outline, no shadow (a blurred one turns into a grey haze on light videos).
    <div
      class={cn(
        "relative h-full w-full overflow-hidden rounded-full border-[0.22cqw] transition-opacity duration-300",
        {
          "border-yellow-300 bg-yellow-300/25": golden(),
          "border-white bg-black/35": !golden(),
          "border-dashed": isRap(props.note),
        },
      )}
    >
      <Show when={golden() && effectsEnabled()}>
        <SparkleParticles length={props.note.length} />
      </Show>
    </div>
  );
}
