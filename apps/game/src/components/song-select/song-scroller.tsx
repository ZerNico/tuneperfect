import type { JSX } from "@solidjs/web";
import { type Accessor, createEffect, createMemo, createSignal, For, onSettled, type Ref, untrack } from "solid-js";

import { useNavigation } from "~/hooks/navigation";
import { cn } from "~/lib/cn";
import { createRefContent } from "~/lib/utils/ref";

export interface SongScrollerRef {
  /**
   * Spins `steps` items forward for `durationMs` and lands there (slot-machine style). Settles when it landed, or
   * when the scroller goes away first.
   */
  spinBy: (steps: number, durationMs: number) => Promise<void>;
}

interface VisibleItem<T> {
  item: T;
  position: number;
}

/** Default slot width as a share of the scroller's width. */
const ITEM_WIDTH = 0.12;
const MAX_SCALE = 1.3;

export interface ScrollerItemState {
  scale: number;
  /** 0 at rest, 1 when centred. */
  emphasis: number;
  /** Signed distance from the centre in item widths (negative = left). */
  offset: number;
}
const OVERSCAN = 3;

const mod = (n: number, m: number) => ((n % m) + m) % m;

interface SongScrollerProps<T> {
  ref?: Ref<SongScrollerRef>;
  /** Already filtered and sorted. */
  items: T[];
  getId: (item: T) => string;
  /**
   * The index of the item to centre. The strip goes there whenever it (or the list) changes; scrolling there
   * itself, it reports the centred item through `onCenteredItemChange` and expects it back here.
   */
  selectedIndex: number;
  children: (item: T, position: number, state: Accessor<ScrollerItemState>) => JSX.Element;
  onCenteredItemChange?: (item: T, index: number) => void;
  onConfirm?: (item: T) => void;
  /** Slot width as a share of the scroller's width; items fill their slot. */
  itemSize?: number;
  /** When false, the strip ignores keys, wheel, drag and clicks (driven only through the ref). */
  interactive?: boolean;
  class?: string;
}

/** Infinite horizontal coverflow with momentum, snapping and pointer drag. */
export function SongScroller<T>(props: SongScrollerProps<T>) {
  let containerRef!: HTMLDivElement;

  const [offset, setOffset] = createSignal(0);
  const [containerWidth, setContainerWidth] = createSignal(0);
  // Whether the strip has been moved to the selection once: before that, its position means nothing.
  const [positioned, setPositioned] = createSignal(false);

  const itemSize = () => props.itemSize ?? ITEM_WIDTH;
  const itemWidth = () => containerWidth() * itemSize();
  const measured = createMemo(() => containerWidth() > 0);

  const continuousPosition = createMemo(() => {
    const width = itemWidth();
    return width === 0 ? 0 : offset() / width;
  });

  const currentPosition = createMemo(() => Math.round(continuousPosition()));

  // Follows the selection: a new list, a pick from outside (random) or the first placement move the strip there,
  // keeping the current "cycle" of the infinite scroll. Its own moves come back here already centred.
  createEffect(
    () => ({ items: props.items, index: props.selectedIndex, measured: measured() }),
    ({ items, index, measured }) => {
      if (!measured || items.length === 0 || index < 0) return;
      const length = items.length;
      const position = untrack(currentPosition);
      const target = Math.floor(position / length) * length + index;
      if (target !== position || !untrack(positioned)) {
        stopPhysics();
        setOffset(target * untrack(itemWidth));
      }
      setPositioned(true);
    },
  );

  // Reports where scrolling (keys, wheel, drag, spins) went. Only on a move: a new list doesn't change what's
  // centred by itself, the effect above moves the strip to the selection first.
  createEffect(
    () => (positioned() ? currentPosition() : null),
    (position) => {
      if (position === null) return;
      const items = untrack(() => props.items);
      if (items.length === 0) return;
      const index = mod(position, items.length);
      if (index !== untrack(() => props.selectedIndex)) props.onCenteredItemChange?.(items[index]!, index);
    },
  );

  const visibleRange = createMemo(
    () => {
      const width = itemWidth();
      if (width === 0) return { start: 0, end: 0 };

      const centerPos = continuousPosition();
      const range = Math.ceil(containerWidth() / 2 / width) + OVERSCAN;
      return { start: Math.floor(centerPos) - range, end: Math.ceil(centerPos) + range };
    },
    // Only a changed range should rebuild the visible list, not every frame of movement.
    { equals: (a, b) => a.start === b.start && a.end === b.end },
  );

  const visibleItems = createMemo(() => {
    const items = props.items;
    const length = items.length;
    if (length === 0) return [];

    const { start, end } = visibleRange();
    const result: VisibleItem<T>[] = [];
    for (let position = start; position <= end; position++) {
      const songIndex = mod(position, length);
      result.push({ item: items[songIndex]!, position });
    }
    return result;
  });

  const itemTransforms = createMemo(() => {
    const width = itemWidth();
    const containerW = containerWidth();
    const currentOffset = offset();
    const visible = visibleItems();

    if (width === 0 || visible.length === 0) return new Map<number, { x: number; scale: number; offset: number }>();

    const itemData: { position: number; distance: number; scale: number }[] = [];
    const scaledItems: { distance: number; extra: number }[] = [];

    for (const { position } of visible) {
      const distance = position * width - currentOffset;
      const t = Math.min(Math.abs(distance) / width, 1);
      const scale = MAX_SCALE - t * (MAX_SCALE - 1);
      itemData.push({ position, distance, scale });

      if (scale > 1) {
        scaledItems.push({ distance, extra: ((scale - 1) * width) / 2 });
      }
    }

    const result = new Map<number, { x: number; scale: number; offset: number }>();
    for (const { position, distance, scale } of itemData) {
      let neighborOffset = 0;

      for (const scaled of scaledItems) {
        if (scaled.distance === distance) continue;
        if (distance > 0 && scaled.distance < distance) neighborOffset += scaled.extra;
        else if (distance < 0 && scaled.distance > distance) neighborOffset -= scaled.extra;
      }

      const x = containerW / 2 - width / 2 + distance + neighborOffset;
      result.set(position, { x, scale, offset: distance / width });
    }

    return result;
  });

  let velocity = 0;
  let lastWheelTime = 0;
  let animationFrame: number | undefined;
  let snapTarget: number | null = null;
  let holdDirection = 0;
  let lastFrameTime = 0;

  const TARGET_FRAME_MS = 1000 / 60;

  const animate = (currentTime: number) => {
    const width = itemWidth();
    if (width === 0) {
      animationFrame = undefined;
      return;
    }

    const deltaTime = lastFrameTime === 0 ? TARGET_FRAME_MS : currentTime - lastFrameTime;
    lastFrameTime = currentTime;
    const deltaFactor = deltaTime / TARGET_FRAME_MS;

    const targetPos = snapTarget ?? currentPosition();
    const target = targetPos * width;
    const distance = target - offset();

    let frameVelocity = 0;

    if (snapTarget !== null) {
      if (Math.abs(distance) < 0.5) {
        setOffset(target);
        velocity = 0;
        snapTarget = null;
        animationFrame = undefined;
        lastFrameTime = 0;
        return;
      }
      const lerpFactor = 1 - 0.85 ** deltaFactor;
      frameVelocity = distance * lerpFactor;
      velocity = 0;
    } else if (holdDirection !== 0) {
      const holdSpeed = itemWidth() * 0.13 * deltaFactor;
      frameVelocity = holdDirection * holdSpeed;
    } else {
      if (Math.abs(velocity) < 2) {
        const baseIndex = offset() / width;
        const fractional = baseIndex - Math.floor(baseIndex);
        const velocityBias = Math.abs(velocity) > 1 ? Math.sign(velocity) * 0.15 : 0;

        if (fractional < 0.4 - velocityBias) {
          snapTarget = Math.floor(baseIndex);
        } else if (fractional > 0.6 + velocityBias) {
          snapTarget = Math.ceil(baseIndex);
        } else {
          snapTarget = Math.round(baseIndex + velocityBias);
        }
      } else {
        const baseDamping = Math.abs(velocity) < 5 ? 0.88 : 0.92;
        const dampingFactor = baseDamping ** deltaFactor;
        frameVelocity = (velocity * (1 - dampingFactor)) / -Math.log(baseDamping);
        velocity *= dampingFactor;
      }
    }

    setOffset((o) => o + frameVelocity);
    animationFrame = requestAnimationFrame(animate);
  };

  const startAnimation = () => {
    if (!animationFrame) {
      lastFrameTime = 0;
      animationFrame = requestAnimationFrame(animate);
    }
  };

  const goToPosition = (position: number) => {
    snapTarget = position;
    velocity = 0;
    startAnimation();
  };

  /** One item left/right. Steps from a snap in progress, so quick presses aren't lost. */
  const stepBy = (direction: -1 | 1) => goToPosition((snapTarget ?? currentPosition()) + direction);

  /** Stops momentum, holds and snapping; the caller then owns the offset. */
  const stopPhysics = () => {
    if (animationFrame) cancelAnimationFrame(animationFrame);
    animationFrame = undefined;
    snapTarget = null;
    velocity = 0;
    holdDirection = 0;
  };

  const handleWheel = (e: WheelEvent) => {
    if (props.interactive === false) return;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (delta === 0) return;
    e.preventDefault();

    const now = performance.now();
    const timeDelta = now - lastWheelTime;
    lastWheelTime = now;

    if (timeDelta > 150) {
      stepBy(delta > 0 ? 1 : -1);
      return;
    }

    snapTarget = null;
    const deltaFactor = timeDelta / TARGET_FRAME_MS;
    const scaledDelta = delta * 0.5 * deltaFactor;
    velocity = velocity + scaledDelta;
    velocity = Math.max(-50, Math.min(50, velocity));
    startAnimation();
  };

  // Pointer drag: the strip follows the pointer; on release the drag speed
  // becomes the fling velocity and the regular friction/snap takes over.
  const DRAG_THRESHOLD_PX = 6;
  let dragPointerId: number | null = null;
  let dragStartX = 0;
  let dragLastX = 0;
  let dragLastTime = 0;
  let dragVelocity = 0;
  let dragMoved = false;
  let suppressClick = false;
  const [grabbing, setGrabbing] = createSignal(false);

  const handlePointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || props.interactive === false) return;
    dragPointerId = e.pointerId;
    dragStartX = dragLastX = e.clientX;
    dragLastTime = performance.now();
    dragVelocity = 0;
    dragMoved = false;
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (e.pointerId !== dragPointerId) return;

    if (!dragMoved) {
      if (Math.abs(e.clientX - dragStartX) < DRAG_THRESHOLD_PX) return;
      // Only capture once it's a real drag, so plain clicks still reach the items.
      dragMoved = true;
      setGrabbing(true);
      containerRef.setPointerCapture(e.pointerId);
      stopPhysics();
      dragLastX = e.clientX;
    }

    const now = performance.now();
    const dx = e.clientX - dragLastX;
    const dt = Math.max(1, now - dragLastTime);
    setOffset((o) => o - dx);
    // Smoothed, in the same px-per-frame units the physics uses.
    dragVelocity = 0.7 * ((-dx / dt) * TARGET_FRAME_MS) + 0.3 * dragVelocity;
    dragLastX = e.clientX;
    dragLastTime = now;
  };

  const handlePointerUp = (e: PointerEvent) => {
    if (e.pointerId !== dragPointerId) return;
    dragPointerId = null;
    if (!dragMoved) return;

    setGrabbing(false);
    suppressClick = true;
    requestAnimationFrame(() => (suppressClick = false));
    // A pause before releasing means "place it here", not "fling".
    const idle = performance.now() - dragLastTime > 80;
    velocity = idle ? 0 : Math.max(-50, Math.min(50, dragVelocity));
    snapTarget = null;
    startAnimation();
  };

  let spinFrame: number | undefined;
  let settleSpin: (() => void) | undefined;

  const spinBy = (steps: number, durationMs: number): Promise<void> => {
    const width = itemWidth();
    if (width === 0) return Promise.resolve();

    // Stop the physics loop (and a spin still going); this spin owns the offset until it lands.
    stopPhysics();
    stopSpin();

    const initialOffset = offset();
    const endOffset = (currentPosition() + steps) * width;
    const start = performance.now();
    const easeOutQuart = (t: number) => 1 - (1 - t) ** 4;

    return new Promise((resolve) => {
      settleSpin = resolve;
      const step = (now: number) => {
        const progress = Math.min((now - start) / durationMs, 1);
        setOffset(initialOffset + (endOffset - initialOffset) * easeOutQuart(progress));
        if (progress < 1) {
          spinFrame = requestAnimationFrame(step);
        } else {
          spinFrame = undefined;
          settleSpin = undefined;
          resolve();
        }
      };
      spinFrame = requestAnimationFrame(step);
    });
  };

  /** Ends a spin where it is; whoever waits for it goes on. */
  function stopSpin() {
    if (spinFrame !== undefined) cancelAnimationFrame(spinFrame);
    spinFrame = undefined;
    settleSpin?.();
    settleSpin = undefined;
  }

  createRefContent(
    () => props.ref,
    () => ({ spinBy }),
  );

  /** A step per press; held, the strip keeps scrolling until the key is released. */
  const scrollKey = (direction: -1 | 1) => ({
    down: () => stepBy(direction),
    hold: () => {
      holdDirection = direction;
      snapTarget = null;
      startAnimation();
    },
    up: () => {
      holdDirection = 0;
      velocity = 0;
    },
  });

  useNavigation({
    get enabled() {
      return props.interactive !== false;
    },
    actions: { left: scrollKey(-1), right: scrollKey(1) },
  });

  onSettled(() => {
    const updateSize = () => {
      const prevWidth = containerWidth();
      const newWidth = containerRef.clientWidth;
      const prevItemWidth = prevWidth * itemSize();
      const pos = prevItemWidth > 0 ? Math.round(offset() / prevItemWidth) : 0;

      setContainerWidth(newWidth);

      if (prevWidth > 0 && newWidth !== prevWidth) {
        const newItemWidth = newWidth * itemSize();
        setOffset(pos * newItemWidth);
      }
    };
    updateSize();

    const resizeObserver = new ResizeObserver(updateSize);
    resizeObserver.observe(containerRef);
    containerRef.addEventListener("wheel", handleWheel, { passive: false });

    return () => {
      resizeObserver.disconnect();
      containerRef.removeEventListener("wheel", handleWheel);
      if (animationFrame) cancelAnimationFrame(animationFrame);
      animationFrame = undefined;
      stopSpin();
    };
  });

  const handleItemClick = (item: T, position: number) => {
    const isCentered = position === currentPosition();
    if (props.interactive === false && !isCentered) return;
    if (isCentered) {
      props.onConfirm?.(item);
    } else {
      goToPosition(position);
    }
  };

  return (
    <div
      ref={containerRef}
      class={cn("relative touch-pan-y overflow-hidden select-none", props.class, {
        "cursor-grab": props.interactive !== false && !grabbing(),
        "cursor-grabbing": props.interactive !== false && grabbing(),
      })}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDragStart={(e) => e.preventDefault()}
    >
      {/* Keyed by position + song so a cover keeps its DOM (and loaded image) while visible. The row is read
          reactively: a rescan can hand the same song (same id) over as a new object. */}
      <For each={visibleItems()} keyed={(visible) => `${visible.position}:${props.getId(visible.item)}`}>
        {(visible) => {
          const item = createMemo(() => visible().item);
          const position = createMemo(() => visible().position);
          const t = () => itemTransforms().get(position()) ?? { x: 0, scale: 1, offset: 0 };
          const state = () => ({
            scale: t().scale,
            emphasis: (t().scale - 1) / (MAX_SCALE - 1),
            offset: t().offset,
          });
          return (
            <div
              class="absolute top-0 flex h-full items-center justify-center"
              style={{
                width: `${itemWidth()}px`,
                transform: `translateX(${t().x}px) scale(${t().scale})`,
                "will-change": "transform",
                // No paint containment: cards may draw outside their box (e.g. the vinyl).
                contain: "layout style",
              }}
            >
              <div
                class="flex w-full justify-center"
                onClick={() => !suppressClick && handleItemClick(item(), position())}
                onKeyDown={(e) => e.key === "Enter" && handleItemClick(item(), position())}
              >
                {/* Built again only for a new object of the song. */}
                {props.children(item(), position(), state)}
              </div>
            </div>
          );
        }}
      </For>
    </div>
  );
}
