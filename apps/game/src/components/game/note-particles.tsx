import { createNoteEmitter, type Fleck } from "~/lib/game/note-particles";
import { usePlayer } from "~/lib/game/player-context";

// Enough for a long release overlapping the following note's embers, bounded even in fast passages.
const CAPACITY = 96;
export const NOTE_STAR = "polygon(50% 0, 60% 38%, 92% 50%, 60% 62%, 50% 100%, 40% 62%, 8% 50%, 40% 38%)";

/** A single layer for the whole lane so a finished note's particles can outlive its phrase. */
export function createNoteParticles() {
  const player = usePlayer();
  const layer = (
    <div
      aria-hidden="true"
      class="pointer-events-none absolute top-0 left-0"
      style={{ "--fleck-color": player.micColor(300) }}
    />
  ) as HTMLDivElement;
  const pool: { element: HTMLDivElement; fleck?: Fleck }[] = [];
  let next = 0;
  const emitter = createNoteEmitter((fleck) => {
    // Allocate on demand, then recycle. No layout reads or timers in the frame loop.
    let slot = pool[next];
    if (!slot) {
      const element = document.createElement("div");
      element.className = "absolute top-0 left-0 rounded-full";
      layer.append(element);
      slot = { element };
      pool.push(slot);
    }
    next = (next + 1) % CAPACITY;
    slot.fleck = fleck;
    const style = slot.element.style;
    style.width = style.height = `${Math.max(1.3, fleck.size)}px`;
    style.background = fleck.star ? "#fff3ad" : fleck.gold ? "#ffda63" : "var(--fleck-color)";
    style.clipPath = fleck.star ? NOTE_STAR : "none";
  });

  function draw(now: number) {
    for (const slot of pool) {
      const p = slot.fleck;
      if (!p) continue;
      const age = (now - p.born) / p.life;
      const style = slot.element.style;
      if (age < 0 || age >= 1) {
        style.opacity = "0";
        if (age >= 1) slot.fleck = undefined;
        continue;
      }
      const drift = age * (2 - age);
      const x = p.x + p.dx * (p.ember ? age * (1 - 0.37 * age) : drift);
      const y = p.ember ? p.y + p.dy * age * (1 - 0.71 * age) + p.size * 3.8 * age * age : p.y + p.dy * drift;
      const fade = p.star ? Math.min(1, age * 5, (1 - age) * 1.6) : (1 - age) ** 1.2;
      style.opacity = String(fade);
      style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)${p.star ? ` scale(${fade}) rotate(${age * 38 - 15}deg)` : ""}`;
    }
  }

  return { layer, draw, ...emitter };
}
