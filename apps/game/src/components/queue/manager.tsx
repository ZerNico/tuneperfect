import { createMemo, createSignal, onFlush, onSettled, Show, untrack } from "solid-js";
import IconMove from "~icons/ph/arrows-down-up-bold";
import IconBackspace from "~icons/ph/backspace-fill";
import IconRemove from "~icons/ph/x-bold";
import IconDownKey from "~icons/sing/down-arrow-key";
import IconEnter from "~icons/sing/enter-key";
import IconEsc from "~icons/sing/esc-key";
import IconA from "~icons/sing/gamepad-a";
import IconB from "~icons/sing/gamepad-b";
import IconDpad from "~icons/sing/gamepad-dpad";
import IconX from "~icons/sing/gamepad-x";
import IconY from "~icons/sing/gamepad-y";
import IconRight from "~icons/sing/right-arrow-key";

import Layout from "~/components/layout";
import { choose } from "~/components/playlists/dialog";
import { songCount } from "~/components/playlists/picker";
import { findReplacement } from "~/components/playlists/replacement";
import { Rows } from "~/components/playlists/rows";
import TitleBar from "~/components/title-bar";
import ChipButton from "~/components/ui/chip-button";
import KeyGlyph from "~/components/ui/key-glyph";
import Plate from "~/components/ui/plate";
import { createListNavigation } from "~/hooks/list-navigation";
import { topLayer } from "~/hooks/navigation";
import { t } from "~/lib/i18n";
import { popup } from "~/lib/popup";
import type { QueueItem } from "~/lib/queue/session";
import { playSound } from "~/lib/sound";
import { notify } from "~/lib/toast";
import { reordered } from "~/lib/utils/array";
import { libraryStore } from "~/stores/library";
import { queueStore } from "~/stores/queue-state";

import { RoundLabel } from "./round-label";

export async function confirmNewSession() {
  return (
    (await choose({
      title: t("queue.replaceSession"),
      description: t("queue.sessionOnly"),
      items: [
        { id: "no", label: t("common.no") },
        { id: "yes", label: t("common.yes") },
      ],
    })) === "yes"
  );
}

export async function confirmMedley(count: number, skipped: number, playlist = false) {
  return (
    (await choose({
      title: t("queue.medley", { count }),
      description: t(playlist ? "queue.excluded" : "queue.kept", { count: skipped }),
      items: [
        { id: "play", label: t("queue.playMedley") },
        { id: "cancel", label: t("common.keyHints.back") },
      ],
    })) === "play"
  );
}

type Choice = "play" | "medley";
export function showQueue(playing: boolean) {
  const layer = topLayer() + 1;
  return popup.show<Choice>({
    backdrop: "panel",
    render: (resolve) => <Manager layer={layer} playing={playing} close={resolve} />,
  });
}

function Manager(props: { layer: number; playing: boolean; close: (action?: Choice) => void }) {
  const upcoming = createMemo(() => queueStore.state().upcoming);
  const requests = createMemo(() => queueStore.state().requests);
  const [picked, setPicked] = createSignal<string>();
  const from = createMemo(() => (picked() ? upcoming().findIndex((item) => item.id === picked()) : -1));
  const moving = () => from() >= 0;
  // Without a playable song the first focus target is a repair or a pending request.
  const rowOffset = createMemo(() => (queueStore.next() ? 1 : 0));
  const back = () => {
    if (moving()) {
      list.set(from() + rowOffset());
      setPicked(undefined);
    } else props.close();
  };
  const play = () => props.close("play");
  // Always reachable. Without enough local songs it explains why instead of starting.
  const medley = () => {
    if (queueStore.medleySongs().length >= 2) props.close("medley");
    else notify({ intent: "info", message: t("queue.localOnly") });
  };
  // Only offered before a round. The score screen's queue has just Next song.
  const [medleyButton, setMedleyButton] = createSignal(false);
  function playNext(item: QueueItem) {
    if (queueStore.moveTo(item.id, 0)) {
      list.set(1);
      playSound("confirm");
    }
  }
  // Start is the first focus stop. Go right for a medley or down to manage songs.
  const list = createListNavigation({
    get layer() {
      return props.layer;
    },
    get enabled() {
      return !moving();
    },
    get count() {
      return rowOffset() + upcoming().length + requests().length;
    },
    actions: (position) => {
      const index = position - rowOffset();
      const item = upcoming()[index];
      const canPlayNext = index > 0 && item && queueStore.playable(item);
      return {
        back,
        "open-queue": back,
        clear: index >= 0 && index < upcoming().length + requests().length ? () => remove(index) : null,
        left: index < 0 && medleyButton() ? () => setMedleyButton(false) : null,
        // Y moves a song to the front on gamepad: a deliberate press, unlike a stray Right on the stick.
        // The arrow key (and a phone's Right) keeps doing it.
        filter: canPlayNext ? () => playNext(item) : null,
        right:
          index < 0 && !props.playing && !medleyButton()
            ? () => setMedleyButton(true)
            : canPlayNext
              ? (event) => {
                  if (event.origin !== "gamepad") playNext(item);
                }
              : null,
      };
    },
    onActivate: (position) => {
      const index = position - rowOffset();
      if (index >= 0) activate(index);
      else if (medleyButton()) medley();
      else play();
    },
  });
  const destination = createListNavigation({
    get layer() {
      return props.layer;
    },
    get enabled() {
      return moving();
    },
    get count() {
      return upcoming().length;
    },
    wrap: false,
    actions: { back },
    onActivate: drop,
  });
  const selected = () => (moving() ? destination.position() : list.position() - rowOffset());
  const rows = createMemo(() => {
    const order = moving() ? reordered(upcoming(), from(), destination.position()) : upcoming();
    return requests().length ? [...order, ...requests()] : order;
  });
  const focused = () => rows()[selected()];
  const isRequest = () => selected() >= upcoming().length;
  const section = createMemo(() =>
    requests().length
      ? {
          index: upcoming().length,
          label: `${t("queue.requests")} · ${requests().length}`,
        }
      : undefined,
  );

  onSettled(() => {
    // Open on requests when coming from the results shortcut. New arrivals don't take focus.
    const start = untrack(() => (requests().length && props.playing ? upcoming().length + rowOffset() : 0));
    list.set(start);
  });

  function hover(index: number) {
    if (moving()) destination.set(index);
    else list.set(index + rowOffset());
  }
  function drop(index: number) {
    const id = picked();
    if (!id || index >= upcoming().length) return;
    setPicked(undefined);
    // Refused while a medley is first: the song stays where it was.
    if (!queueStore.moveTo(id, index)) return;
    list.set(index + rowOffset());
    playSound("confirm");
  }
  function remove(index: number) {
    const entry = rows()[index];
    if (!entry || moving()) return;
    if (index >= upcoming().length) queueStore.review(entry.id, false);
    else queueStore.remove(entry.id);
    playSound("confirm");
  }
  function activate(index: number) {
    if (moving()) return drop(index);
    const entry = rows()[index];
    if (!entry) return;
    if (index >= upcoming().length) {
      if (!queueStore.review(entry.id, true)) {
        notify({ message: t("queue.missing"), intent: "error" });
        return;
      }
      // The first approval can also introduce the playback controls. Wait for the new row count.
      onFlush(() => {
        const next = requests().length ? Math.min(index + 1, rows().length - 1) : upcoming().length - 1;
        list.set(next + rowOffset());
      });
    } else if (!queueStore.playable(entry)) {
      void repair(entry);
      return;
    } else if (upcoming().length > 1) {
      destination.set(index);
      setPicked(entry.id);
    } else if (queueStore.next()) {
      play();
      return;
    }
    playSound("confirm");
  }
  async function repair(item: QueueItem) {
    if (!item.ref) return;
    const choice = await choose({
      title: t("queue.missing"),
      description: `${item.ref.title} · ${item.ref.artist}`,
      items: [
        ...(libraryStore.resolve(item.ref) ? [{ id: "retry", label: t("common.routeError.tryAgain") }] : []),
        { id: "replace", label: t("queue.replace") },
        { id: "remove", label: t("common.remove") },
      ],
    });
    if (choice === "remove") queueStore.remove(item.id);
    if (choice === "retry") {
      const entry = libraryStore.resolve(item.ref);
      if (entry)
        await libraryStore.retry(entry).catch(() => notify({ message: t("game.songFailed"), intent: "error" }));
    }
    if (choice === "replace") {
      const ref = await findReplacement(item.ref);
      if (ref && !queueStore.replace(item.id, ref)) notify({ intent: "info", message: t("library.alreadyQueued") });
    }
  }
  function StartButton(button: { label: string; medley: boolean; onClick: () => void }) {
    const selected = () => list.position() === 0 && medleyButton() === button.medley && !moving();
    return (
      <Plate
        as="button"
        size="sm"
        class="h-14 min-w-0 flex-1"
        gradient="gradient-sing"
        contentClass="flex items-center justify-center gap-3 px-4 text-xl font-black"
        selected={selected()}
        disabled={moving()}
        onHoverMove={() => {
          if (!moving()) {
            list.set(0);
            setMedleyButton(button.medley);
          }
        }}
        onClick={() => button.onClick()}
      >
        {button.label}
        <Show when={selected()}>
          <KeyGlyph keyboard={IconEnter} gamepad={IconA} />
        </Show>
      </Plate>
    );
  }
  const primary = () => {
    if (moving()) return t("queue.drop");
    if (isRequest()) return t("queue.accept");
    const item = focused();
    if (item && !queueStore.playable(item)) return t("playlists.songOptions");
    return upcoming().length > 1 ? t("queue.move") : t(props.playing ? "queue.next" : "queue.play");
  };
  return (
    <Layout intent="popup">
      <div class="flex min-h-0 grow items-center justify-center">
        <section data-popup-panel class="flex max-h-[73cqh] w-[59cqw] flex-col gap-4 rounded-3xl glass p-7">
          <div class="flex shrink-0 items-center gap-4">
            <TitleBar title={t("queue.upNext")} onBack={back} />
            <Show when={upcoming().length}>
              <span class="min-w-0 truncate text-lg font-bold text-white/70">
                <Show when={queueStore.state().name}>{(name) => <>{name()} · </>}</Show>
                {songCount(upcoming().length)}
              </span>
            </Show>
          </div>
          <Show when={rowOffset()}>
            <div class="flex shrink-0 gap-4">
              <StartButton label={t(props.playing ? "queue.next" : "queue.play")} medley={false} onClick={play} />
              <Show when={!props.playing}>
                <StartButton label={t("queue.playMedley")} medley onClick={medley} />
              </Show>
            </div>
          </Show>
          <Show
            when={rows().length}
            fallback={<p class="my-5 text-center text-xl text-white/60">{t("queue.empty")}</p>}
          >
            <Rows
              items={rows()}
              selected={selected()}
              hover={hover}
              section={section()}
              itemKey={(item) => item.id}
              animate
            >
              {(item, index) => (
                <div class="group flex size-full min-w-0 items-center gap-2">
                  <button
                    type="button"
                    class="flex size-full min-w-0 cursor-pointer items-center gap-4 text-lg font-bold"
                    disabled={moving() && index() >= upcoming().length}
                    onClick={() => activate(index())}
                  >
                    <span class="min-w-7 text-white/75 tabular-nums">
                      <Show
                        when={moving() && index() === selected()}
                        fallback={index() < upcoming().length ? index() + 1 : null}
                      >
                        <IconMove />
                      </Show>
                    </span>
                    <RoundLabel item={item()} />
                    <span class="max-w-[13cqw] truncate">{item().requester}</span>
                    <Show when={!queueStore.playable(item())}>
                      <span class="text-yellow-200">{t("queue.missing")}</span>
                    </Show>
                  </button>
                  <Show when={!moving()}>
                    <button
                      type="button"
                      class="invisible grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg text-xl group-hover:visible hover:bg-black/20"
                      aria-label={t(index() >= upcoming().length ? "queue.decline" : "common.remove")}
                      onClick={() => remove(index())}
                    >
                      <IconRemove />
                    </button>
                  </Show>
                </div>
              )}
            </Rows>
            <div class="flex h-[2.6cqw] shrink-0 items-center gap-3">
              <Show when={focused()}>
                <ChipButton
                  leadingHint={<KeyGlyph keyboard={IconEnter} gamepad={IconA} />}
                  onClick={() => activate(selected())}
                >
                  {primary()}
                </ChipButton>
                <Show when={!moving()}>
                  <ChipButton
                    leadingHint={<KeyGlyph keyboard={IconBackspace} gamepad={IconX} />}
                    onClick={() => remove(selected())}
                  >
                    {t(isRequest() ? "queue.decline" : "common.remove")}
                  </ChipButton>
                </Show>
              </Show>
              <Show when={!moving() && !isRequest() && selected() > 0 && focused() && queueStore.playable(focused()!)}>
                <ChipButton
                  leadingHint={<KeyGlyph keyboard={IconRight} gamepad={IconY} />}
                  onClick={() => playNext(focused()!)}
                >
                  {t("queue.playNext")}
                </ChipButton>
              </Show>
              <Show when={moving()}>
                <ChipButton leadingHint={<KeyGlyph keyboard={IconEsc} gamepad={IconB} />} onClick={back}>
                  {t("playlists.cancelMove")}
                </ChipButton>
              </Show>
              <Show when={!focused()}>
                <span class="flex items-center gap-2 text-lg font-bold text-white/75">
                  <KeyGlyph keyboard={IconDownKey} gamepad={IconDpad} />
                  {t(upcoming().length ? "queue.manageHint" : "queue.requests")}
                </span>
              </Show>
            </div>
          </Show>
        </section>
      </div>
    </Layout>
  );
}
