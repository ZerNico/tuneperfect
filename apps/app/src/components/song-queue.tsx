import type { JSX } from "@solidjs/web";
import type { QueueSong, QueueState } from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createSignal, For, Show, useContext } from "solid-js";
import IconDown from "~icons/ph/arrow-down-bold";
import IconUp from "~icons/ph/arrow-up-bold";
import IconCaret from "~icons/ph/caret-down-bold";
import IconCheck from "~icons/ph/check-bold";
import IconListPlus from "~icons/ph/list-plus-bold";
import IconMusicNotes from "~icons/ph/music-notes-fill";
import IconRemove from "~icons/ph/x-bold";

import SongCover, { SongCoverPlaceholder } from "~/components/song-cover";
import Button from "~/components/ui/button";
import DropdownMenu from "~/components/ui/dropdown-menu";
import EmptyState from "~/components/ui/empty-state";
import IconButton from "~/components/ui/icon-button";
import SectionHeading from "~/components/ui/section-heading";
import { t } from "~/lib/i18n";
import { QueueContext } from "~/lib/queue";

export function RequestButton(props: { songId: string; title: string }) {
  const { state, act } = useContext(QueueContext);
  // The song playing now can be requested again for later, like on the TV.
  // A long queue's rows are cut: newer games list every waiting song in `waiting`, older ones send only the rows.
  const queued = () => {
    const current = state();
    if (!current) return false;
    return current.waiting
      ? current.waiting.includes(props.songId)
      : current.upcoming.some((item) => item.songId === props.songId);
  };
  const pending = () => state()?.requests.find((item) => item.songId === props.songId);
  return (
    <Show when={state() && state()?.requestMode !== "disabled"}>
      <Show when={!queued()} fallback={<span class="px-2 text-sm text-white/60">{t("queue.queued")}</span>}>
        <Show
          when={pending()}
          fallback={
            <IconButton
              label={t(state()?.requestMode === "open" ? "queue.addSong" : "queue.requestSong", {
                title: props.title,
              })}
              onClick={() => void act({ type: "request", songId: props.songId })}
            >
              <IconListPlus />
            </IconButton>
          }
        >
          <span class="px-2 text-sm font-bold text-white/75">{t("queue.sent")}</span>
        </Show>
      </Show>
    </Show>
  );
}

/** A song row's second line: the artist, and the year when there is one ("ABBA · 1976"). */
export function byline(artist: string, year?: number | null) {
  return year ? `${artist} · ${year}` : artist;
}

export function Label(props: { song: QueueSong & { year?: number | null }; detail?: string }) {
  const queue = useContext(QueueContext);
  return (
    <>
      {/* USDB songs bring their cover's address. Local ones ask the game, medleys have none. */}
      <Show
        when={
          props.song.coverUrl || !(props.song.songId.startsWith("usdb:") || props.song.songId.startsWith("medley:"))
        }
        fallback={<SongCoverPlaceholder class="size-12 rounded-[8px]" />}
      >
        <SongCover
          hash={props.song.songId}
          url={props.song.coverUrl}
          client={queue.client()}
          class="size-12 rounded-[8px]"
        />
      </Show>
      <div class="min-w-0 grow leading-tight">
        <p class="truncate text-[16px] font-bold">{props.song.title}</p>
        <p class="truncate text-sm text-white/55">{byline(props.song.artist, props.song.year)}</p>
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
        fallback={
          <Show
            when={results()}
            fallback={
              <For each={[0, 1, 2, 3]}>{() => <div class="h-16 animate-pulse rounded-[12px] bg-white/6" />}</For>
            }
          >
            <EmptyState icon={<IconMusicNotes />} title={t("songs.noResults")} />
          </Show>
        }
      >
        {(song) => (
          <div class="flex min-h-16 items-center gap-3 rounded-[12px] bg-white/6 p-2">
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
    <div class="flex flex-col gap-6 pb-5">
      <Show when={props.state.current || next()}>
        <div class="flex flex-col gap-3">
          <Show when={props.state.current}>
            {(song) => (
              <div class="flex items-center gap-3">
                <Label song={song()} detail={t("queue.current")} />
              </div>
            )}
          </Show>
          <Show when={next()}>
            {(song) => (
              <section class="flex flex-col gap-3 rounded-[16px] bg-white/9 p-4">
                <SectionHeading>{t("queue.upNext")}</SectionHeading>
                <div class="flex items-center gap-3">
                  <Label song={song()} detail={song().requester} />
                </div>
                <Show when={song().id} keyed>
                  {(id) => <Singers id={id} state={props.state} />}
                </Show>
              </section>
            )}
          </Show>
        </div>
      </Show>
      <section class="flex flex-col gap-2">
        <SectionHeading count={props.state.count}>{t("queue.title")}</SectionHeading>
        <div class="flex flex-col gap-1">
          <For
            each={props.state.upcoming}
            keyed={(item) => item.id}
            fallback={<EmptyState compact title={t("queue.empty")} />}
          >
            {(item, index) => (
              <div class="flex min-h-16 items-center gap-3 rounded-[12px] bg-white/6 p-2">
                <Label song={item()} detail={item().available ? item().requester : t("queue.missing")} />
                <Show when={props.state.full}>
                  <div class="flex shrink-0">
                    <IconButton
                      intent="ghost"
                      label={t("queue.up")}
                      disabled={!index()}
                      onClick={() => void act({ type: "move", id: item().id, by: -1 })}
                    >
                      <IconUp />
                    </IconButton>
                    <IconButton
                      intent="ghost"
                      label={t("queue.down")}
                      disabled={index() + 1 >= props.state.count}
                      onClick={() => void act({ type: "move", id: item().id, by: 1 })}
                    >
                      <IconDown />
                    </IconButton>
                    <IconButton
                      intent="ghost"
                      label={t("queue.remove")}
                      onClick={() => void act({ type: "remove", id: item().id })}
                    >
                      <IconRemove />
                    </IconButton>
                  </div>
                </Show>
              </div>
            )}
          </For>
        </div>
        <Show when={props.state.count > props.state.upcoming.length}>
          <p class="pt-1 text-sm text-white/60">{t("queue.more")}</p>
        </Show>
      </section>
      <Show when={props.state.requests.length}>
        <section class="flex flex-col gap-2">
          <SectionHeading count={props.state.requests.length}>{t("queue.requests")}</SectionHeading>
          <div class="flex flex-col gap-1">
            <For each={props.state.requests} keyed={(item) => item.id}>
              {(item) => (
                <div class="flex flex-col gap-2 rounded-[12px] bg-white/6 p-2">
                  <div class="flex items-center gap-3">
                    <Label song={item()} detail={item().requester} />
                  </div>
                  <div class="flex gap-2">
                    <Show
                      when={props.state.full}
                      fallback={
                        <Button size="compact" class="grow" onClick={() => act({ type: "withdraw", id: item().id })}>
                          {t("queue.withdraw")}
                        </Button>
                      }
                    >
                      <Button
                        size="compact"
                        class="grow px-3"
                        onClick={() => act({ type: "review", id: item().id, accept: false })}
                      >
                        {t("queue.decline")}
                      </Button>
                      <Button
                        size="compact"
                        class="grow px-3"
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
          </div>
        </section>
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
                <span class="text-sm font-bold text-white/70">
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
              <Button size="compact" intent="gradient" onClick={() => volunteer(true)}>
                {t("queue.sing")}
              </Button>
            </Show>
          }
        >
          <p class="text-sm font-bold text-white/70">{t("queue.voice")}</p>
          <For each={props.state.voices}>
            {(voice, i) => (
              <Button
                size="compact"
                class="px-2"
                intent={me()?.voice === i() ? "gradient" : "primary"}
                onClick={() => volunteer(true, i())}
              >
                {voice}
              </Button>
            )}
          </For>
        </Show>
        <Show when={me()}>
          <Button size="compact" onClick={() => volunteer(false)}>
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
