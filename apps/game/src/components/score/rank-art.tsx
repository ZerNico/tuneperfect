import { For, Show } from "solid-js";

import { type ClassValue, cn } from "~/lib/cn";
import type { TierId } from "~/lib/utils/score";

const INK = "#1b1b3a";

/** White sticker edge all around, then a soft shadow underneath. */
const STICKER_FILTER = [
  "drop-shadow(0.15cqw 0 0 white)",
  "drop-shadow(-0.15cqw 0 0 white)",
  "drop-shadow(0 0.15cqw 0 white)",
  "drop-shadow(0 -0.15cqw 0 white)",
  "drop-shadow(0 0.5cqw 0.8cqw rgb(0 0 0 / 0.35))",
].join(" ");

const shape = (fill: string) => ({ fill, stroke: INK, "stroke-width": 4, "stroke-linejoin": "round" as const });
const line = (color: string, width: number) => ({
  stroke: color,
  "stroke-width": width,
  "stroke-linecap": "round" as const,
});

/** Four-point sparkle centred on (x, y). */
const sparkle = (x: number, y: number, r: number) =>
  `M${x} ${y - r} Q${x + r * 0.18} ${y - r * 0.18} ${x + r} ${y} Q${x + r * 0.18} ${y + r * 0.18} ${x} ${y + r} Q${x - r * 0.18} ${y + r * 0.18} ${x - r} ${y} Q${x - r * 0.18} ${y - r * 0.18} ${x} ${y - r}Z`;

/** Five-point star centred on (x, y). */
const star = (x: number, y: number, outer: number, inner: number) =>
  Array.from({ length: 10 }, (_, i) => {
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const radius = i % 2 === 0 ? outer : inner;
    return `${i === 0 ? "M" : "L"}${(x + Math.cos(angle) * radius).toFixed(1)} ${(y + Math.sin(angle) * radius).toFixed(1)}`;
  }).join(" ") + "Z";

interface RankArtProps {
  tier: TierId;
  /** Play the rank's idle animation (drops falling, bulbs chasing, …). */
  animated?: boolean;
  class?: ClassValue;
}

/**
 * Sticker illustration for a result rank, drawn on a 120×120 canvas. Parts
 * carry `animate-art-*` classes for their animation, which only run when `animated`.
 */
export default function RankArt(props: RankArtProps) {
  // `art-part` makes SVG transforms pivot around each part's own centre.
  const anim = (name: string) => (props.animated ? `art-part ${name}` : undefined);
  const delay = (ms: number) => ({ "animation-delay": `${ms}ms` });

  return (
    <div class={cn("relative", props.class)}>
      <Show when={props.tier === "c"}>
        {/* Not part of the sticker: its white edge would make the light a solid shape. */}
        <div
          class={cn(
            "absolute -inset-x-[12%] -top-[35%] bottom-[4%] bg-linear-to-b from-yellow-200/0 via-yellow-200/35 to-yellow-200/15 blur-[0.3cqw] [clip-path:polygon(42%_0,58%_0,96%_100%,4%_100%)]",
            { "animate-art-flicker": props.animated },
          )}
          aria-hidden="true"
        />
      </Show>
      <svg
        viewBox="0 0 120 120"
        class="relative size-full overflow-visible"
        style={{ filter: STICKER_FILTER }}
        aria-hidden="true"
      >
        <Show when={props.tier === "e"}>
          {/* A dropped mic with a tangled cable, squealing */}
          <path
            d="M46 78 Q22 92 16 78 Q12 64 28 66 Q48 70 40 92 Q34 110 58 106 Q84 102 74 92 Q64 84 62 98 Q62 114 106 108"
            fill="none"
            {...line(INK, 7)}
          />
          <g transform="rotate(38 62 50)">
            <path d="M52 48 H72 L68 90 H56 Z" {...shape("#475569")} />
            <rect x="49" y="42" width="26" height="10" rx="4" {...shape("#e2e8f0")} />
            <circle cx="62" cy="28" r="18" {...shape("#94a3b8")} />
            <path d="M49 22 H75 M47 30 H77 M52 38 H72" {...line(INK, 2.5)} />
          </g>
          <For
            each={["M98 38 L108 34 L104 46 L116 42", "M84 8 L90 2 L92 12 L102 6", "M100 62 L108 64 L102 72 L112 76"]}
          >
            {(d, i) => (
              <path
                d={d}
                fill="none"
                class={anim("animate-art-flash")}
                style={delay(i() * 180)}
                {...line("#f87171", 5)}
              />
            )}
          </For>
        </Show>

        <Show when={props.tier === "d"}>
          {/* A rubber duck singing under the shower */}
          <path d="M6 30 V16 Q6 8 14 8 H24" fill="none" {...line(INK, 12)} />
          <path d="M6 30 V16 Q6 8 14 8 H24" fill="none" {...line("#cbd5e1", 5)} />
          <path d="M16 22 Q18 8 32 8 Q46 8 48 22 Z" {...shape("#e2e8f0")} />
          <For each={[22, 32, 42]}>
            {(x, i) => (
              <path
                d={`M${x} 31 V42`}
                class={anim("animate-art-drop")}
                style={delay(i() * 170)}
                {...line("#38bdf8", 5)}
              />
            )}
          </For>
          <path
            d="M24 80 Q8 74 10 58 Q24 60 34 70 Q44 74 56 68 L100 70 Q108 108 62 110 Q24 110 24 80 Z"
            {...shape("#facc15")}
          />
          <circle cx="76" cy="48" r="24" {...shape("#facc15")} />
          <path d="M56 58 Q54 74 44 78 L92 82 Q96 74 94 62 Q76 78 56 58 Z" fill="#facc15" />
          <path d="M38 84 Q56 76 66 86 Q58 100 42 96 Z" {...shape("#fbbf24")} />
          <path d="M94 40 Q110 34 117 42 Q110 50 97 49 Z" {...shape("#fb923c")} />
          <path d="M97 52 Q108 54 112 62 Q102 68 93 60 Z" {...shape("#fb923c")} />
          <path d="M76 44 Q81 37 86 44" fill="none" {...line(INK, 4.5)} />
          <path d="M60 36 Q64 29 71 28" fill="none" {...line("#fef9c3", 5)} />
          {/* Foam along the bottom, and two bubbles that got away */}
          <For
            each={[
              { x: 18, y: 104, r: 9 },
              { x: 100, y: 104, r: 9 },
              { x: 33, y: 107, r: 10 },
              { x: 86, y: 107, r: 10 },
              { x: 50, y: 109, r: 9 },
              { x: 68, y: 108, r: 11 },
            ]}
          >
            {(foam) => <circle cx={foam.x} cy={foam.y} r={foam.r} {...shape("#e0f2fe")} />}
          </For>
          <circle cx="112" cy="82" r="6" class={anim("animate-art-bubble")} {...shape("#e0f2fe")} />
          <circle cx="54" cy="16" r="4.5" class={anim("animate-art-bubble")} style={delay(700)} {...shape("#e0f2fe")} />
        </Show>

        <Show when={props.tier === "c"}>
          {/* A classic stage mic on a small wooden stage (its light is behind the sticker, see below) */}
          <path d="M22 92 H98 L112 106 V114 H8 V106 Z" {...shape("#92400e")} />
          <path d="M22 92 H98 L112 106 H8 Z" {...shape("#d97706")} />
          <path d="M46 93 L38 105 M74 93 L82 105" {...line(INK, 2.5)} />
          <ellipse cx="60" cy="97" rx="15" ry="4.5" {...shape("#334155")} />
          <path d="M60 72 V96" {...line(INK, 11)} />
          <path d="M60 74 V95" {...line("#94a3b8", 4)} />
          <path d="M36 28 Q36 6 60 6 Q84 6 84 28 V50 Q84 74 60 74 Q36 74 36 50 Z" {...shape("#e2e8f0")} />
          <path
            d="M47 14 V34 M56 11 V34 M64 11 V34 M73 14 V34 M47 48 V64 M56 48 V68 M64 48 V68 M73 48 V64"
            {...line("#475569", 4)}
          />
          <rect x="33" y="35" width="54" height="12" rx="4" {...shape("#ef4444")} />
          <path d="M41 24 Q42 14 50 11" fill="none" {...line("#ffffff", 4)} />
        </Show>

        <Show when={props.tier === "b"}>
          {/* A star-shaped electric guitar */}
          <g class={anim("animate-art-twinkle")}>
            <g transform="rotate(42 60 60)">
              <rect x="54" y="-8" width="12" height="62" rx="2" {...shape("#b45309")} />
              <path d="M54 4 H66 M54 14 H66 M54 24 H66 M54 34 H66" {...line("#fde68a", 2)} />
              <path d="M51 -8 L54 -28 H70 L67 -8 Z" {...shape("#ec4899")} />
              <path d="M50 -22 H46 M49 -14 H45 M71 -22 H75 M70 -14 H74" {...line(INK, 5)} />
              <path d={star(60, 78, 42, 21)} {...shape("#facc15")} />
              <path d={star(60, 78, 24, 13)} fill="#ec4899" />
              <rect x="50" y="62" width="20" height="6" rx="2" {...shape("#f8fafc")} />
              <rect x="48" y="86" width="24" height="6" rx="2" {...shape("#f8fafc")} />
              <path d="M57 -6 V86 M60 -6 V86 M63 -6 V86" {...line("#f8fafc", 1)} />
            </g>
          </g>
          <path d={sparkle(24, 26, 12)} class={anim("animate-art-flash")} style={delay(300)} {...shape("#ffffff")} />
          <path d={sparkle(102, 92, 9)} class={anim("animate-art-flash")} style={delay(900)} {...shape("#ffffff")} />
        </Show>

        <Show when={props.tier === "a"}>
          {/* Marquee sign with chasing light bulbs */}
          <path d="M34 90 V114 M86 90 V114" {...line(INK, 7)} />
          <rect x="10" y="22" width="100" height="70" rx="12" {...shape("#ec4899")} />
          <rect x="24" y="36" width="72" height="42" rx="6" {...shape("#fdf2f8")} />
          <text x="60" y="66" text-anchor="middle" font-size="22" font-weight="900" fill={INK}>
            LIVE
          </text>
          <For each={[18, 32, 46, 60, 74, 88, 102]}>
            {(x, i) => (
              <>
                <circle
                  cx={x}
                  cy="29"
                  r="4.5"
                  class={anim("animate-art-chase")}
                  style={delay(i() * 110)}
                  {...shape("#fde047")}
                />
                <circle
                  cx={x}
                  cy="85"
                  r="4.5"
                  class={anim("animate-art-chase")}
                  style={delay((6 - i()) * 110)}
                  {...shape("#fde047")}
                />
              </>
            )}
          </For>
        </Show>

        <Show when={props.tier === "aplus"}>
          {/* A framed gold record */}
          <rect x="10" y="6" width="100" height="108" rx="8" {...shape("#7c2d12")} />
          <rect x="19" y="15" width="82" height="90" rx="4" {...shape("#fef3c7")} />
          <circle cx="60" cy="53" r="33" {...shape("#facc15")} />
          <circle cx="60" cy="53" r="25" fill="none" {...line("#ca8a04", 2)} />
          <circle cx="60" cy="53" r="19" fill="none" {...line("#ca8a04", 2)} />
          <path
            d="M42 33 Q50 26 60 26 M78 73 Q70 80 60 80"
            fill="none"
            class={anim("animate-art-glint")}
            {...line("#fffbeb", 5)}
          />
          <circle cx="60" cy="53" r="11" {...shape("#ec4899")} />
          <circle cx="60" cy="53" r="2.5" fill={INK} />
          <rect x="38" y="92" width="44" height="9" rx="2" {...shape("#facc15")} />
          <path d={sparkle(100, 16, 11)} class={anim("animate-art-flash")} {...shape("#ffffff")} />
          <path d={sparkle(18, 96, 8)} class={anim("animate-art-flash")} style={delay(600)} {...shape("#ffffff")} />
        </Show>

        <Show when={props.tier === "s"}>
          {/* Star in sunglasses with camera flashes popping around it */}
          <path d={sparkle(18, 22, 13)} class={anim("animate-art-flash")} {...shape("#ffffff")} />
          <path d={sparkle(104, 18, 10)} class={anim("animate-art-flash")} style={delay(350)} {...shape("#ffffff")} />
          <path d={sparkle(106, 100, 12)} class={anim("animate-art-flash")} style={delay(700)} {...shape("#ffffff")} />
          <path d={sparkle(14, 96, 8)} class={anim("animate-art-flash")} style={delay(1050)} {...shape("#ffffff")} />
          <g class={anim("animate-art-twinkle")}>
            <path d={star(60, 66, 46, 21)} {...shape("#facc15")} />
            <path
              d="M36 50 H57 Q57 65 46.5 65 Q36 65 36 50 Z M63 50 H84 Q84 65 73.5 65 Q63 65 63 50 Z"
              {...shape(INK)}
            />
            <path d="M55 52 H65" {...line(INK, 4)} />
            <path d="M42 54 L47 54 M69 54 L74 54" {...line("#ffffff", 3)} />
            <path d="M49 70 H71 Q70 82 60 82 Q50 82 49 70 Z" {...shape("#ffffff")} stroke-width={3.5} />
          </g>
        </Show>

        <Show when={props.tier === "splus"}>
          {/* A big jewelled crown with a mic in the middle. Its fireworks are on the whole screen (see `Fireworks`). */}
          <path d="M20 66 Q60 34 100 66 V84 H20 Z" {...shape("#be123c")} />
          <path d="M16 86 L6 34 L34 60 L60 14 L86 60 L114 34 L104 86 Q60 102 16 86 Z" {...shape("#facc15")} />
          <path d="M60 24 L84 66 L107 46 L100 84 Q82 91 60 92 Z" fill="#f59e0b" opacity="0.55" />
          <path d="M17 52 L22 78" {...line("#fef9c3", 5)} />
          <path d="M16 86 Q60 102 104 86 V102 Q60 119 16 102 Z" {...shape("#f59e0b")} />
          <For
            each={[
              { x: 7, y: 32, r: 6.5 },
              { x: 60, y: 13, r: 8.5 },
              { x: 113, y: 32, r: 6.5 },
            ]}
          >
            {(ball) => <circle cx={ball.x} cy={ball.y} r={ball.r} {...shape("#fde047")} />}
          </For>
          <path d="M55 66 H65 L63 86 H57 Z" {...shape("#475569")} />
          <circle cx="60" cy="57" r="10.5" {...shape("#e2e8f0")} />
          <path d="M52 54 H68 M52 60 H68" {...line(INK, 2.5)} />
          <ellipse cx="33" cy="99" rx="7" ry="5.5" {...shape("#38bdf8")} />
          <path d="M60 97.5 L67 103.5 L60 109.5 L53 103.5 Z" {...shape("#f43f5e")} />
          <ellipse cx="87" cy="99" rx="7" ry="5.5" {...shape("#4ade80")} />
          {/* Only the shine blinks: fading a whole jewel fades its outline too */}
          <circle cx="31" cy="97.5" r="2" fill="white" class={anim("animate-art-flash")} />
          <circle cx="59" cy="102" r="2" fill="white" class={anim("animate-art-flash")} style={delay(300)} />
          <circle cx="85" cy="97.5" r="2" fill="white" class={anim("animate-art-flash")} style={delay(600)} />
          <path d={sparkle(30, 14, 10)} class={anim("animate-art-flash")} {...shape("#ffffff")} />
          <path d={sparkle(92, 12, 8)} class={anim("animate-art-flash")} style={delay(700)} {...shape("#ffffff")} />
        </Show>
      </svg>
    </div>
  );
}
