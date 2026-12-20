import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import IconMove from "~icons/ph/arrows-down-up-bold";
import IconBackspace from "~icons/ph/backspace-fill";
import IconGrip from "~icons/ph/dots-six-vertical-bold";
import IconMore from "~icons/ph/dots-three-bold";
import IconQueue from "~icons/ph/list-plus-bold";
import IconPlay from "~icons/ph/play-fill";
import IconPlus from "~icons/ph/plus-bold";
import IconDelete from "~icons/ph/trash-fill";
import IconWarning from "~icons/ph/warning-circle-fill";
import IconF3 from "~icons/sing/f3-key";
import IconF4 from "~icons/sing/f4-key";
import IconLB from "~icons/sing/gamepad-lb";
import IconRB from "~icons/sing/gamepad-rb";
import IconStart from "~icons/sing/gamepad-start";
import IconX from "~icons/sing/gamepad-x";
import IconY from "~icons/sing/gamepad-y";
import IconLeft from "~icons/sing/left-arrow-key";
import IconRight from "~icons/sing/right-arrow-key";
import IconTab from "~icons/sing/tab-key";

import KeyHints from "~/components/key-hints";
import Layout from "~/components/layout";
import { PlaylistDeck } from "~/components/playlists/art";
import { type Choice, choose } from "~/components/playlists/dialog";
import { slotSummary } from "~/components/playlists/picker";
import { findReplacement } from "~/components/playlists/replacement";
import { Rows, SongLabel } from "~/components/playlists/rows";
import { addSongs, usdbNotice } from "~/components/playlists/search";
import TitleBar from "~/components/title-bar";
import Button from "~/components/ui/button";
import ChipButton from "~/components/ui/chip-button";
import KeyGlyph from "~/components/ui/key-glyph";
import { createListNavigation } from "~/hooks/list-navigation";
import { keyMode } from "~/hooks/navigation";
import { cn } from "~/lib/cn";
import { effectsEnabled } from "~/lib/fx";
import { t } from "~/lib/i18n";
import { playableRefs, playlistSlots, sameSlot, type Slot } from "~/lib/library/slots";
import type { Playlist } from "~/lib/library/types";
import { playSound } from "~/lib/sound";
import { notify } from "~/lib/toast";
import { reordered } from "~/lib/utils/array";
import { collectionsStore, keyOf } from "~/stores/collections";
import { libraryStore } from "~/stores/library";
import { queueStore } from "~/stores/queue-state";

import { createPlaylistDrag } from "./drag";

// The last song focused in each playlist during this session.
const lastSong = new Map<string, number>();

export function PlaylistEditor(props: {
  playlist: Playlist;
  slide: number;
  select: (id?: string) => void;
  step: (direction: -1 | 1) => void;
  play: (playlist: Playlist) => void;
  options: (playlist: Playlist, extra?: Choice[]) => Promise<string | undefined>;
}) {
  const slots = createMemo(() => playlistSlots(props.playlist, libraryStore));
  const ready = createMemo(() => playableRefs(slots()));
  const missing = createMemo(() => slots().filter((slot) => !slot.available));
  const [reviewing, setReview] = createSignal<boolean>((previous) => missing().length > 0 && !!previous);
  const visible = () => (reviewing() ? missing() : slots());
  const [picked, setPicked] = createSignal<Slot>();
  const moving = () => !!picked();
  const switching = () => collectionsStore.playlists().length > 1;
  const add = () => addSongs(props.playlist);
  const play = () => props.play(props.playlist);
  const options = async () => {
    const extra = missing().length
      ? [
          {
            id: "review",
            label: t(reviewing() ? "playlists.showAll" : "playlists.review"),
            hint: String(missing().length),
            icon: IconWarning,
          },
        ]
      : [];
    if ((await props.options(props.playlist, extra)) === "review") toggleReview();
  };

  const replace = async (slot: Slot) => {
    const id = props.playlist.id;
    const replacement = await findReplacement(slot.ref);
    if (!replacement) return;
    const current = collectionsStore.playlist(id);
    const entry = libraryStore.resolve(replacement);
    if (!sameSlot(current, slot) || !entry || !libraryStore.playable(entry)) {
      notify({ intent: "error", message: t("playlists.changed") });
    } else if (!collectionsStore.replace(id, slot.index, replacement)) {
      notify({ intent: "error", message: t("playlists.duplicate") });
    } else {
      notify({ intent: "success", message: t("playlists.replaced", { number: slot.index + 1 }) });
    }
  };
  const remove = async (slot: Slot) => {
    const title = slot.entry?.title ?? slot.ref.title;
    const action = await choose({
      title: t("playlists.removeTitle", { title }),
      description: t("playlists.removeDetails", { name: props.playlist.name }),
      items: [
        { id: "keep", label: t("playlists.keepSong") },
        { id: "remove", label: t("playlists.remove"), icon: IconDelete },
      ],
    });
    if (action === "remove" && sameSlot(props.playlist, slot)) {
      collectionsStore.removeAt(props.playlist.id, slot.index);
      notify({ intent: "success", message: t("playlists.removed") });
    }
  };
  const inspect = async (slot: Slot) => {
    const { ref, entry } = slot;
    const action = await choose({
      title: entry?.title ?? ref.title,
      description: [
        entry?.artist ?? ref.artist,
        !slot.available &&
          (ref.source === "usdb" ? (usdbNotice() ?? t("playlists.unavailable")) : t("playlists.missingLocal")),
      ]
        .filter(Boolean)
        .join("\n"),
      items: [
        ...(!slot.available
          ? [{ id: "replace", label: t("playlists.find") }]
          : [{ id: "enqueue", label: t("playlists.queueSong"), icon: IconQueue }]),
        ...(!slot.available && entry && (entry.local || !usdbNotice())
          ? [{ id: "retry", label: t("common.routeError.tryAgain") }]
          : []),
        ...(canMove()
          ? [{ id: "move", label: t("queue.move"), icon: IconMove, hint: `${slot.index + 1} / ${slots().length}` }]
          : []),
        { id: "remove", label: t("playlists.remove"), icon: IconDelete },
      ],
    });
    if (!action || !sameSlot(props.playlist, slot)) return;
    if (action === "replace") void replace(slot);
    if (action === "retry" && entry) {
      await libraryStore.retry(entry).catch(() => notify({ message: t("playlists.unavailable"), intent: "error" }));
    }
    if (action === "enqueue") {
      const added = queueStore.add(entry?.ref ?? ref);
      notify({ intent: added ? "success" : "info", message: t(added ? "playlists.queued" : "library.alreadyQueued") });
    }
    if (action === "move") startMove(slot);
    if (action === "remove") void remove(slot);
  };

  const toggleReview = () => {
    setReview(!reviewing());
    list.set(0);
  };
  // Preview the order in memory. B and a cancelled mouse drag never write to the saved list.
  const cancel = () => {
    drag.stop();
    const slot = picked();
    if (slot) list.set(slot.index);
    setPicked(undefined);
  };
  const back = () => {
    if (moving()) cancel();
    else if (reviewing()) toggleReview();
    else props.select();
  };
  const canMove = () => !reviewing() && slots().length > 1;
  function startMove(slot: Slot) {
    if (!canMove()) return;
    destination.set(slot.index);
    setPicked(slot);
    playSound("select");
  }
  function drop(index: number) {
    const slot = picked();
    if (!slot) return;
    setPicked(undefined);
    drag.stop();
    if (!sameSlot(props.playlist, slot)) {
      notify({ intent: "error", message: t("playlists.changed") });
      return;
    }
    collectionsStore.move(props.playlist.id, slot.index, index);
    list.set(index);
    playSound("confirm");
  }
  // One focus: the songs. Left/Right and LB/RB switch playlists, everything else is a button or a menu.
  const list = createListNavigation({
    get enabled() {
      return !moving();
    },
    get count() {
      return visible().length;
    },
    actions: (position) => {
      const previous = switching() ? () => props.step(-1) : null;
      const next = switching() ? () => props.step(1) : null;
      const slot = visible()[position];
      return {
        back,
        // Backspace, like Up next. The pad's X adds songs here, so the pad removes through the song's options.
        clear: slot
          ? (event) => {
              if (event.origin !== "gamepad") void remove(slot);
            }
          : null,
        menu: options,
        search: add,
        filter: ready().length ? play : null,
        left: previous,
        right: next,
        "filter-left": previous,
        "filter-right": next,
      };
    },
    onActivate: (index) => {
      const slot = visible()[index];
      if (slot) void inspect(slot);
      else add();
    },
  });
  const destination = createListNavigation({
    get enabled() {
      return moving();
    },
    get count() {
      return visible().length;
    },
    wrap: false,
    actions: { back },
    onActivate: drop,
  });
  // The editor is keyed by playlist, so its id never changes.
  const id = untrack(() => props.playlist.id);
  // Read before the effect below records this visit's first position. The editor opens with all songs, where a
  // row is its playlist index, so the saved index (not the row of a review list) restores the same song.
  const restore = lastSong.get(id);
  onSettled(() => {
    if (restore && restore < untrack(visible).length) list.set(restore);
  });
  createEffect(
    () => visible()[list.position()]?.index,
    (index) => {
      if (index !== undefined) lastSong.set(id, index);
    },
  );
  const drag = createPlaylistDrag({
    count: () => visible().length,
    position: destination.position,
    set: destination.set,
    drop,
    cancel,
  });
  const selected = () => (moving() ? destination.position() : list.position());
  const hover = (index: number) => {
    if (!moving()) list.set(index);
  };
  const display = createMemo(() => {
    const slot = picked();
    return slot ? reordered(visible(), slot.index, destination.position()) : visible();
  });
  const current = () => visible()[selected()];
  const enter = () =>
    cn("transition-[opacity,translate] duration-300 ease-out starting:opacity-0", {
      "starting:translate-x-[4cqw]": props.slide > 0,
      "starting:-translate-x-[4cqw]": props.slide < 0,
    });

  return (
    <Layout
      mode="sing"
      header={
        <div class="relative flex items-center justify-between">
          <TitleBar title={t("playlists.title")} onBack={back} />
          <Show when={switching()}>
            <div
              class={cn("absolute left-1/2 flex -translate-x-1/2 items-center gap-4 transition-opacity", {
                "opacity-40": moving(),
              })}
            >
              <ChipButton
                label={t("playlists.previous")}
                leadingHint={<KeyGlyph keyboard={IconLeft} gamepad={IconLB} />}
                onClick={() => props.step(-1)}
              />
              <Pips />
              <ChipButton
                label={t("playlists.next")}
                hint={<KeyGlyph keyboard={IconRight} gamepad={IconRB} />}
                onClick={() => props.step(1)}
              />
            </div>
          </Show>
          {/* Everything stays in place while moving, only dimmed, so nothing around the list shifts. */}
          <div class={cn("transition-opacity", { "opacity-40": moving() })} inert={moving()}>
            <ChipButton icon={IconMore} onClick={options} hint={<KeyGlyph keyboard={IconTab} gamepad={IconStart} />}>
              {t("playlists.options")}
            </ChipButton>
          </div>
        </div>
      }
      footer={
        <div class="flex items-center justify-between">
          <KeyHints
            hints={["back", "navigate", "confirm"]}
            backLabel={moving() ? t("playlists.cancelMove") : undefined}
            confirmLabel={moving() ? t("queue.drop") : current() ? t("playlists.songOptions") : t("playlists.addSongs")}
          />
          <Show when={slots().length}>
            <div class={cn("flex items-center gap-3", { invisible: moving() })} inert={moving()}>
              <Show when={current() && keyMode() !== "gamepad"}>
                <ChipButton icon={IconDelete} onClick={() => remove(current()!)} hint={<IconBackspace />}>
                  {t("playlists.remove")}
                </ChipButton>
              </Show>
              <ChipButton icon={IconPlus} onClick={add} hint={<KeyGlyph keyboard={IconF3} gamepad={IconX} />}>
                {t("playlists.addSongs")}
              </ChipButton>
              <Show when={ready().length}>
                <ChipButton icon={IconPlay} onClick={play} hint={<KeyGlyph keyboard={IconF4} gamepad={IconY} />}>
                  {t("playlists.play")}
                </ChipButton>
              </Show>
            </div>
          </Show>
        </div>
      }
    >
      <div class="grid min-h-0 grow grid-cols-[34cqw_minmax(0,1fr)] gap-[5cqw]">
        <div class={cn("flex min-w-0 flex-col items-center justify-center text-center", enter())}>
          <PlaylistDeck songs={props.playlist.songs} class="w-[28cqw]" />
          <h2 class="mt-6 line-clamp-2 text-[3.4cqw] leading-tight font-black wrap-anywhere">{props.playlist.name}</h2>
          <p class="mt-2 text-xl font-bold text-white/75">{slotSummary(slots())}</p>
        </div>
        <div class={cn("flex min-h-0 flex-col gap-3", enter())}>
          <Show when={missing().length}>
            <div class="flex shrink-0 items-center gap-3 rounded-xl bg-black/20 px-5 py-3 font-bold text-yellow-300">
              <IconWarning class="text-2xl" />
              <span class="grow">{t("playlists.skipped", { count: missing().length })}</span>
              <span class={cn({ invisible: moving() })} inert={moving()}>
                <ChipButton onClick={toggleReview}>
                  {t(reviewing() ? "playlists.showAll" : "playlists.review")}
                </ChipButton>
              </span>
            </div>
          </Show>
          <Show
            when={slots().length}
            fallback={
              <div class="m-auto flex w-96 flex-col gap-5 text-center">
                <p class="text-2xl font-bold text-white/70">{t("playlists.startAdding")}</p>
                <Button gradient="gradient-sing" selected onClick={add}>
                  <IconPlus />
                  {t("playlists.addSongs")}
                </Button>
              </div>
            }
          >
            <div class="flex shrink-0 items-center justify-between gap-4 px-1 text-lg font-bold text-white/70">
              <Show when={picked()} fallback={<span>{t("playlists.songs")}</span>}>
                {(slot) => (
                  <span class="flex min-w-0 items-center gap-2 text-white">
                    <IconMove class="shrink-0 text-green-300" />
                    <span class="truncate">{slot().entry?.title ?? slot().ref.title}</span>
                    <span class="shrink-0 tabular-nums">
                      · {t("playlists.moving", { from: slot().index + 1, to: destination.position() + 1 })}
                    </span>
                  </span>
                )}
              </Show>
              <span class="tabular-nums">
                {selected() + 1} / {visible().length}
              </span>
            </div>
            <div
              class="flex min-h-0 grow flex-col"
              onPointerMove={(event) => {
                const scroller = event.currentTarget.querySelector<HTMLElement>("[data-playlist-scroll]");
                if (moving() && !drag.dragging() && scroller && (event.movementX || event.movementY))
                  drag.aim(scroller, event.clientY);
              }}
            >
              <Rows
                items={display()}
                selected={selected()}
                hover={hover}
                itemKey={(slot) => keyOf(slot.ref)}
                animate={moving()}
              >
                {(slot, index) => (
                  <div class="group flex size-full min-w-0 items-center gap-2">
                    {/* The number turns into a grip on hover: drag it to move the song. */}
                    <span
                      class={cn(
                        "grid w-9 shrink-0 place-items-center self-stretch text-lg font-bold text-white/75 tabular-nums",
                        { "cursor-grab touch-none": canMove() && !moving(), "cursor-grabbing": drag.dragging() },
                      )}
                      onPointerDown={(event) => {
                        if (!moving() && canMove() && drag.grab(event)) startMove(slot());
                      }}
                    >
                      <Show
                        when={moving() && selected() === index()}
                        fallback={
                          <Show when={canMove() && !moving()} fallback={reviewing() ? slot().index + 1 : index() + 1}>
                            <span class="group-hover:hidden">{index() + 1}</span>
                            <IconGrip class="hidden text-2xl group-hover:block" />
                          </Show>
                        }
                      >
                        <IconMove />
                      </Show>
                    </span>
                    <button
                      type="button"
                      class={cn("flex h-full min-w-0 grow cursor-pointer items-center gap-3", {
                        "scale-[1.015]": moving() && selected() === index() && effectsEnabled(),
                        "transition-transform duration-150": effectsEnabled(),
                      })}
                      onClick={() => {
                        if (moving()) return drop(index());
                        hover(index());
                        void inspect(slot());
                      }}
                    >
                      <SongLabel song={slot().ref} entry={slot().entry} />
                    </button>
                    <span class={cn("flex shrink-0 items-center gap-2", { invisible: moving() })} inert={moving()}>
                      <Show when={!slot().available}>
                        <button
                          type="button"
                          class="flex shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-black/30 px-3 py-2 font-bold text-yellow-300 hover:bg-black/50"
                          onClick={() => replace(slot())}
                        >
                          <IconWarning />
                          {t("playlists.find")}
                        </button>
                      </Show>
                      <button
                        type="button"
                        aria-label={t("playlists.songOptions")}
                        class={cn(
                          "grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg text-2xl group-hover:opacity-100 hover:bg-black/20",
                          { "opacity-0": selected() !== index() },
                        )}
                        onClick={() => inspect(slot())}
                      >
                        <IconMore />
                      </button>
                    </span>
                  </div>
                )}
              </Rows>
            </div>
          </Show>
        </div>
      </div>
    </Layout>
  );

  function Pips() {
    const lists = () => collectionsStore.playlists();
    const index = () => lists().findIndex((list) => list.id === props.playlist.id);
    return (
      <Show
        when={lists().length <= 9}
        fallback={
          <span class="text-lg font-bold tabular-nums">
            {index() + 1} / {lists().length}
          </span>
        }
      >
        <span class="flex items-center gap-2">
          <For each={lists()}>
            {(_, i) => (
              <span
                class={cn("rounded-full transition-all", i() === index() ? "size-3 bg-white" : "size-2 bg-white/40")}
              />
            )}
          </For>
        </span>
      </Show>
    );
  }
}
