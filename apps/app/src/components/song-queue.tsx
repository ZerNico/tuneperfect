import type { JSX } from "@solidjs/web";
import type { QueueSong, QueueState } from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createSignal, For, Show, useContext } from "solid-js";
import IconDown from "~icons/ph/arrow-down-bold";
import IconUp from "~icons/ph/arrow-up-bold";
import IconCaret from "~icons/ph/caret-down-bold";
import IconCheck from "~icons/ph/check-bold";
import IconPlus from "~icons/ph/plus-bold";
import IconRemove from "~icons/ph/x-bold";

import SongCover, { SongCoverPlaceholder } from "~/components/song-cover";
import Button from "~/components/ui/button";
import DropdownMenu from "~/components/ui/dropdown-menu";
import { t } from "~/lib/i18n";
import { QueueContext } from "~/lib/queue";

export function RequestButton(props: { songId: string; title: string }) {
  const { state, act } = useContext(QueueContext);
  // The song playing now can be requested again for later, like on the TV.
  const queued = () => state()?.upcoming.some((item) => item.songId === props.songId);
  const pending = () => state()?.requests.find((item) => item.songId === props.songId);
  return (
    <Show when={state() && state()?.requestMode !== "disabled"}>
      <Show when={!queued()} fallback={<span class="px-2 text-sm text-white/60">{t("queue.queued")}</span>}>
        <Show
          when={pending()}
          fallback={
            <button
              type="button"
              class="grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl bg-white/10 text-lg"
              aria-label={t(state()?.requestMode === "open" ? "queue.addSong" : "queue.requestSong", {
                title: props.title,
              })}
              onClick={() => void act({ type: "request", songId: props.songId })}
            >
              <IconPlus />
            </button>
          }
        >
          <span class="px-2 text-sm font-bold text-white/75">{t("queue.sent")}</span>
        </Show>
      </Show>
    </Show>
  );
}

export function Label(props: { song: QueueSong; detail?: string }) {
  const queue = useContext(QueueContext);
  return (
    <>
      <Show
        when={!props.song.songId.startsWith("usdb:") && !props.song.songId.startsWith("medley:")}
        fallback={<SongCoverPlaceholder class="size-11 rounded-lg" />}
      >
        <SongCover hash={props.song.songId} client={queue.client()} class="size-11 rounded-lg" />
      </Show>
      <div class="min-w-0 grow leading-tight">
        <p class="truncate font-bold">{props.song.title}</p>
        <p class="truncate text-sm text-white/60">{props.song.artist}</p>
        <Show when={props.detail}>
          <p class="truncate text-sm text-white/75">{props.detail}</p>
        </Show>
      </div>
    </>
  );
}

/** The online search never sends the whole catalog to the phone. */
export function OnlineRequests(props: { query: string; actions?: (song: QueueSong) => JSX.Element }) {
  const queue = useContext(QueueContext);
  const [results, setResults] = createSignal<QueueSong[]>();
  createEffect(
    () => ({ game: queue.client(), query: props.query.slice(0, 120) }),
    ({ game, query }) => {
      setResults(undefined);
      const controller = new AbortController();
      const { signal } = controller;
      const timer = setTimeout(() => {
        void game.queue.search({ query }, { signal }).then(
          (rows) => {
            if (!signal.aborted) setResults(rows);
          },
          () => {
            if (!signal.aborted) setResults([]);
          },
        );
      }, 250);
      return () => {
        clearTimeout(timer);
        controller.abort();
      };
    },
  );
  return (
    <div class="flex flex-col gap-1">
      <For
        each={results()}
        fallback={<p class="py-6 text-center text-white/60">{results() ? t("songs.noResults") : "…"}</p>}
      >
        {(song) => (
          <div class="flex items-center gap-3 rounded-xl bg-white/6 p-2">
            <Label song={song} detail={song.songId.replace("usdb:", "USDB #")} />
            <RequestButton songId={song.songId} title={song.title} />
            {props.actions?.(song)}
          </div>
        )}
      </For>
    </div>
  );
}

export function SongQueue(props: { state: QueueState }) {
  const { act } = useContext(QueueContext);
  const next = () => props.state.upcoming.find((song) => song.id === props.state.nextId);
  return (
    <div class="flex flex-col gap-3 pb-5">
      <Show when={props.state.current}>
        {(song) => (
          <div class="flex items-center gap-3">
            <Label song={song()} detail={t("queue.current")} />
          </div>
        )}
      </Show>
      <Show when={next()}>
        {(song) => (
          <section class="flex flex-col gap-3 rounded-2xl bg-white/9 p-4">
            <h2 class="text-sm font-bold text-white/70">{t("queue.upNext")}</h2>
            <div class="flex items-center gap-3">
              <Label song={song()} detail={song().requester} />
            </div>
            <Show when={song().id} keyed>
              {(id) => <Singers id={id} state={props.state} />}
            </Show>
          </section>
        )}
      </Show>
      <h2 class="pt-2 text-lg font-black">
        {t("queue.title")} · {props.state.count}
      </h2>
      <For
        each={props.state.upcoming}
        keyed={(item) => item.id}
        fallback={<p class="text-white/60">{t("queue.empty")}</p>}
      >
        {(item, index) => (
          <div class="flex items-center gap-2 rounded-xl bg-white/6 p-2">
            <Label song={item()} detail={item().available ? item().requester : t("queue.missing")} />
            <Show when={props.state.full}>
              <div class="flex shrink-0">
                <button
                  type="button"
                  class="grid size-10 cursor-pointer place-items-center disabled:opacity-30"
                  disabled={!index()}
                  aria-label={t("queue.up")}
                  onClick={() => void act({ type: "move", id: item().id, by: -1 })}
                >
                  <IconUp />
                </button>
                <button
                  type="button"
                  class="grid size-10 cursor-pointer place-items-center disabled:opacity-30"
                  disabled={index() + 1 >= props.state.count}
                  aria-label={t("queue.down")}
                  onClick={() => void act({ type: "move", id: item().id, by: 1 })}
                >
                  <IconDown />
                </button>
                <button
                  type="button"
                  class="grid size-10 cursor-pointer place-items-center"
                  aria-label={t("queue.remove")}
                  onClick={() => void act({ type: "remove", id: item().id })}
                >
                  <IconRemove />
                </button>
              </div>
            </Show>
          </div>
        )}
      </For>
      <Show when={props.state.count > props.state.upcoming.length}>
        <p class="text-sm text-white/60">{t("queue.more")}</p>
      </Show>
      <Show when={props.state.requests.length}>
        <h2 class="pt-2 text-lg font-black">
          {t("queue.requests")} · {props.state.requests.length}
        </h2>
        <For each={props.state.requests} keyed={(item) => item.id}>
          {(item) => (
            <div class="flex flex-col gap-2 rounded-xl bg-white/6 p-3">
              <div class="flex items-center gap-3">
                <Label song={item()} detail={item().requester} />
              </div>
              <div class="flex gap-2">
                <Show
                  when={props.state.full}
                  fallback={
                    <Button class="h-10 grow text-sm" onClick={() => act({ type: "withdraw", id: item().id })}>
                      {t("queue.withdraw")}
                    </Button>
                  }
                >
                  <Button
                    class="h-10 grow px-3 text-sm"
                    onClick={() => act({ type: "review", id: item().id, accept: false })}
                  >
                    {t("queue.decline")}
                  </Button>
                  <Button
                    class="h-10 grow px-3 text-sm"
                    intent="gradient"
                    disabled={!item().available}
                    onClick={() => act({ type: "review", id: item().id, accept: true })}
                  >
                    {t("queue.accept")}
                  </Button>
                </Show>
              </div>
            </div>
          )}
        </For>
      </Show>
    </div>
  );
}

function Singers(props: { state: QueueState; id: string }) {
  const { act } = useContext(QueueContext);
  const me = () => props.state.spots.find((spot) => spot.singer?.self)?.singer;
  const volunteer = (sing: boolean, voice = 0) => act({ type: "volunteer", id: props.id, sing, voice });
  return (
    <div class="flex flex-col gap-2">
      <For keyed={false} each={props.state.spots}>
        {(spot, index) => {
          const singer = () => spot().singer;
          const label = () => t(spot().phone ? "queue.phone" : "queue.mic", { number: index + 1 });
          const assign = (player: string | null, voice: number) =>
            act({ type: "assign", id: props.id, spot: index, player, voice });
          return (
            <Show
              when={props.state.full}
              fallback={
                <Show when={singer()}>
                  {(who) => (
                    <p class="truncate text-sm font-bold">
                      {who().name}
                      <Show when={props.state.voices[who().voice]}>{(voice) => <> · {voice()}</>}</Show>{" "}
                      {who().offline && t("queue.offline")}
                    </p>
                  )}
                </Show>
              }
            >
              <div class="flex flex-col gap-1">
                <span class="text-xs font-bold text-white/65">
                  {label()} {singer()?.offline && t("queue.offline")}
                </span>
                <div class="flex gap-2">
                  <QueueChoice
                    label={label()}
                    value={singer()?.id ?? ""}
                    options={[
                      { id: "", name: t("queue.free") },
                      ...props.state.players.filter((user) => !spot().phone || user.phone),
                    ]}
                    onSelect={(id) => void assign(id || null, singer()?.voice ?? 0)}
                  />
                  <Show when={props.state.voices.length > 1 && singer()}>
                    {(who) => (
                      <QueueChoice
                        label={t("queue.voice")}
                        value={String(who().voice)}
                        options={props.state.voices.map((name, i) => ({ id: String(i), name }))}
                        onSelect={(value) => void assign(who().id ?? null, Number(value))}
                      />
                    )}
                  </Show>
                </div>
              </div>
            </Show>
          );
        }}
      </For>
      <Show when={!props.state.full && (me() || props.state.spots.some((spot) => !spot.singer))}>
        <Show
          when={props.state.voices.length > 1}
          fallback={
            <Show when={!me()}>
              <Button class="h-11" intent="gradient" onClick={() => volunteer(true)}>
                {t("queue.sing")}
              </Button>
            </Show>
          }
        >
          <p class="text-sm font-bold">{t("queue.voice")}</p>
          <For each={props.state.voices}>
            {(voice, i) => (
              <Button
                class="h-11 px-2 text-sm"
                intent={me()?.voice === i() ? "gradient" : "primary"}
                onClick={() => volunteer(true, i())}
              >
                {voice}
              </Button>
            )}
          </For>
        </Show>
        <Show when={me()}>
          <Button class="h-11" onClick={() => volunteer(false)}>
            {t("queue.sitOut")}
          </Button>
        </Show>
      </Show>
    </div>
  );
}

/** The companion's menu opens as a bottom sheet on touch screens. */
function QueueChoice(props: {
  label: string;
  value: string;
  options: { id: string; name: string }[];
  onSelect: (value: string) => void;
}) {
  const selected = () => props.options.find((item) => item.id === props.value)?.name;
  return (
    <div class="min-w-0 flex-1">
      <DropdownMenu
        trigger={
          <DropdownMenu.Trigger
            aria-label={`${props.label}: ${selected() ?? ""}`}
            class="flex h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-[12px] bg-white/10 px-3 text-sm font-bold"
          >
            <span class="truncate">{selected()}</span>
            <IconCaret class="shrink-0 text-white/60" />
          </DropdownMenu.Trigger>
        }
      >
        <For each={props.options} keyed={(item) => item.id}>
          {(item) => (
            <DropdownMenu.Item onSelect={() => props.onSelect(item().id)}>
              <span class="min-w-0 grow truncate">{item().name}</span>
              <Show when={item().id === props.value}>
                <IconCheck class="shrink-0" />
              </Show>
            </DropdownMenu.Item>
          )}
        </For>
      </DropdownMenu>
    </div>
  );
}
