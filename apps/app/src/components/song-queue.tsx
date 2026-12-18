import type { JSX } from "@solidjs/web";
import type { QueueEntry, QueueSong, QueueState } from "@tuneperfect/webrtc/contracts/game";
import { createEffect, createSignal, For, Show, useContext } from "solid-js";
import IconReset from "~icons/ph/arrow-counter-clockwise-bold";
import IconDown from "~icons/ph/arrow-down-bold";
import IconUp from "~icons/ph/arrow-up-bold";
import IconCaret from "~icons/ph/caret-down-bold";
import IconCheck from "~icons/ph/check-bold";
import IconListPlus from "~icons/ph/list-plus-bold";
import IconMicrophone from "~icons/ph/microphone-stage-fill";
import IconMusicNotes from "~icons/ph/music-notes-fill";
import IconRemove from "~icons/ph/x-bold";

import SongCover, { SongCoverPlaceholder } from "~/components/song-cover";
import Button from "~/components/ui/button";
import Dialog from "~/components/ui/dialog";
import DropdownMenu from "~/components/ui/dropdown-menu";
import EmptyState from "~/components/ui/empty-state";
import IconButton from "~/components/ui/icon-button";
import RowPlaceholders from "~/components/ui/row-placeholders";
import SectionHeading from "~/components/ui/section-heading";
import { useGameClient } from "~/contexts/game-client";
import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";
import { QueueContext } from "~/lib/queue";

export function RequestButton(props: { songId: string; title: string }) {
  const { state, act, singers } = useContext(QueueContext);
  const [asking, setAsking] = createSignal(false);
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
  const mode = () => state()?.requestMode ?? "disabled";
  return (
    <Show when={mode() !== "disabled"}>
      <Show when={!queued()} fallback={<span class="px-2 text-sm text-white/60">{t("queue.queued")}</span>}>
        <Show
          when={pending()}
          fallback={
            <IconButton
              label={t(mode() === "open" ? "queue.addSong" : "queue.requestSong", {
                title: props.title,
              })}
              onClick={() =>
                // Older games would drop the singers: they queue at once, like with no mics set up.
                singers() && state()?.spots.length
                  ? setAsking(true)
                  : void act({ type: "request", songId: props.songId })
              }
            >
              <IconListPlus />
            </IconButton>
          }
        >
          <span class="px-2 text-sm font-bold text-white/75">{t("queue.sent")}</span>
        </Show>
      </Show>
      <Show when={asking()}>
        <WhoSingsSheet
          title={props.title}
          onSubmit={(choice) => act({ type: "request", songId: props.songId, ...choice })}
          onClose={() => setAsking(false)}
        />
      </Show>
    </Show>
  );
}

/** One singer per spot, by player id. Null keeps the spot's usual singer. */
export type SingerPicks = ({ player: string } | null)[];

/**
 * Who sings a song this phone adds to the queue. Full control picks a singer for each spot ("Automatic" keeps the
 * usual one), everyone else can sign up to sing it. For games listing `QUEUE_SINGERS_FEATURE`.
 */
export function WhoSingsSheet(props: {
  title: string;
  /** Sends the song with the choice: `singers` only when someone was picked, `sing` only when on. */
  onSubmit: (choice: { singers?: SingerPicks; sing?: boolean }) => Promise<unknown>;
  onClose: () => void;
}) {
  const { state } = useContext(QueueContext);
  const [picks, setPicks] = createSignal<string[]>([]);
  const [sing, setSing] = createSignal(false);
  // Until the game answers: a second tap would send the song again and read as a failure.
  const [busy, setBusy] = createSignal(false);
  const full = () => !!state()?.full;
  // A named player sings at one spot only, as on the TV. Any number of guests can.
  const pick = (index: number, id: string) =>
    setPicks((previous) => {
      const next = previous.map((other) => (id && id !== "guest" && other === id ? "" : other));
      next[index] = id;
      return next;
    });
  const submit = async () => {
    if (busy()) return;
    setBusy(true);
    const singers = (state()?.spots ?? []).map((_, index) => {
      const player = picks()[index];
      return player ? { player } : null;
    });
    try {
      await props.onSubmit(full() ? (singers.some(Boolean) ? { singers } : {}) : sing() ? { sing: true } : {});
    } finally {
      setBusy(false);
    }
    props.onClose();
  };
  return (
    <Dialog title={t("queue.whoSings")} onClose={props.onClose}>
      <Dialog.Description class="-mt-3 truncate">{props.title}</Dialog.Description>
      <Show
        when={full()}
        fallback={
          <button
            type="button"
            aria-pressed={sing() ? "true" : "false"}
            class={cn(
              "flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-[12px] px-3 py-2 text-start transition-colors",
              sing() ? "bg-white/14 ring-2 ring-white/60 ring-inset" : "bg-white/6 hover:bg-white/10",
            )}
            onClick={() => setSing((value) => !value)}
          >
            <IconMicrophone class={cn("shrink-0 text-xl", sing() ? "text-green-300" : "text-white/60")} />
            <span class="flex min-w-0 grow flex-col">
              <span class="font-bold">{t("queue.singAlong")}</span>
              <span class="text-sm text-white/60">{t("queue.singAlongHint")}</span>
            </span>
            <Show when={sing()}>
              <IconCheck class="shrink-0 text-green-300" />
            </Show>
          </button>
        }
      >
        <div class="flex flex-col gap-3">
          <For keyed={false} each={state()?.spots ?? []}>
            {(spot, index) => {
              const label = () => t(spot().phone ? "queue.phone" : "queue.mic", { number: index + 1 });
              return (
                <div class="flex flex-col gap-1">
                  <span class="text-sm font-bold text-white/70">{label()}</span>
                  <QueueChoice
                    label={label()}
                    value={picks()[index] ?? ""}
                    options={[
                      { id: "", name: t("queue.auto") },
                      ...(state()?.players ?? []).filter((user) => !spot().phone || user.phone),
                    ]}
                    onSelect={(id) => pick(index, id)}
                  />
                </div>
              );
            }}
          </For>
        </div>
      </Show>
      <Button intent="gradient" class="mt-2" disabled={busy()} onClick={submit}>
        {t(full() || state()?.requestMode === "open" ? "queue.addToQueue" : "queue.sendRequest")}
      </Button>
    </Dialog>
  );
}

/** A song row's second line: the artist, and the year when there is one ("ABBA · 1976"). */
export function byline(artist: string, year?: number | null) {
  return year ? `${artist} · ${year}` : artist;
}

export function Label(props: {
  song: QueueSong & { year?: number | null };
  detail?: string;
  /** A third line, e.g. who sings. */
  extra?: JSX.Element;
}) {
  const client = useGameClient();
  return (
    <>
      {/* USDB songs bring their cover's address. Local ones ask the game, medleys have none. */}
      <Show
        when={
          props.song.coverUrl || !(props.song.songId.startsWith("usdb:") || props.song.songId.startsWith("medley:"))
        }
        fallback={<SongCoverPlaceholder class="size-12 rounded-[8px]" />}
      >
        <SongCover hash={props.song.songId} url={props.song.coverUrl} client={client()} class="size-12 rounded-[8px]" />
      </Show>
      <div class="min-w-0 grow leading-tight">
        <p class="truncate text-[16px] font-bold">{props.song.title}</p>
        <p class="truncate text-sm text-white/55">{byline(props.song.artist, props.song.year)}</p>
        <Show when={props.detail}>
          <p class="truncate text-sm text-white/75">{props.detail}</p>
        </Show>
        <Show when={props.extra}>
          <div class="truncate text-sm text-white/75">{props.extra}</div>
        </Show>
      </div>
    </>
  );
}

/** The online search never sends the whole catalog to the phone. */
export function OnlineRequests(props: { query: string; actions?: (song: QueueSong) => JSX.Element }) {
  const client = useGameClient();
  const [results, setResults] = createSignal<QueueSong[]>();
  createEffect(
    () => ({ game: client(), query: props.query.slice(0, 120) }),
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
          <Show when={results()} fallback={<RowPlaceholders count={4} />}>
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

/** "Sung by Nina, Max" for a row with singers picked for it. */
const sungBy = (row: QueueEntry) => {
  const names = row.custom ? row.singers?.flatMap((singer) => (singer ? [singer.name] : [])) : undefined;
  return names?.length ? t("queue.sungBy", { names: names.join(", ") }) : undefined;
};

const requestedBy = (row: QueueEntry) => (row.requester ? t("queue.requestedBy", { name: row.requester }) : undefined);

export function SongQueue(props: { state: QueueState }) {
  const { act } = useContext(QueueContext);
  const next = () => props.state.upcoming.find((song) => song.id === props.state.nextId);
  // The row whose singers are open. Full control changes any row's on games that describe them.
  const [open, setOpen] = createSignal<string>();
  // The next song's singers are edited in its card above. Without spots there's nothing to pick.
  const editable = (row: QueueEntry) =>
    props.state.full && row.singers !== undefined && row.id !== props.state.nextId && props.state.spots.length > 0;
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
                  <Label song={song()} detail={requestedBy(song())} />
                </div>
                <Singers row={song()} state={props.state} />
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
            {(item, index) => {
              const expanded = () => editable(item()) && open() === item().id;
              const label = () => (
                <Label
                  song={item()}
                  detail={item().available ? requestedBy(item()) : t("queue.missing")}
                  extra={
                    editable(item()) ? (
                      // The tap target's hint: who sings, or that they can be chosen.
                      <span class="flex items-center gap-1">
                        <span class="truncate">{sungBy(item()) ?? t("queue.chooseSingers")}</span>
                        <IconCaret class={cn("shrink-0 text-xs transition-transform", expanded() && "rotate-180")} />
                      </span>
                    ) : (
                      sungBy(item())
                    )
                  }
                />
              );
              return (
                <div class={cn("flex flex-col rounded-[12px]", expanded() ? "bg-white/9" : "bg-white/6")}>
                  <div class="flex min-h-16 items-center gap-3 p-2">
                    <Show when={editable(item())} fallback={label()}>
                      <button
                        type="button"
                        aria-expanded={expanded() ? "true" : "false"}
                        class="flex min-w-0 grow cursor-pointer items-center gap-3 rounded-[8px] text-start focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                        onClick={() => setOpen(expanded() ? undefined : item().id)}
                      >
                        {label()}
                        <span class="sr-only">{t("queue.singersFor", { title: item().title })}</span>
                      </button>
                    </Show>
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
                  <Show when={expanded()}>
                    <div class="px-3 pt-1 pb-3">
                      <Singers row={item()} state={props.state} />
                    </div>
                  </Show>
                </div>
              );
            }}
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

/**
 * A queued row's singers by spot: full control picks them, everyone else sees them and can sign up for the next song.
 * The next song's come with the state itself (older games describe only that one), other rows' with the row.
 */
function Singers(props: { state: QueueState; row: QueueEntry }) {
  const { act } = useContext(QueueContext);
  const id = () => props.row.id;
  const next = () => props.row.id === props.state.nextId || !props.row.singers;
  const spots = () =>
    next()
      ? props.state.spots
      : props.state.spots.map((spot, index) => {
          const singer = props.row.singers?.[index];
          return {
            phone: spot.phone,
            singer: singer && { ...singer, voice: singer.voice ?? 0, self: false, offline: false },
          };
        });
  const voices = (): string[] => (next() ? props.state.voices : (props.row.voices ?? []));
  const me = () => spots().find((spot) => spot.singer?.self)?.singer;
  const volunteer = (sing: boolean, voice = 0) => act({ type: "volunteer", id: id(), sing, voice });
  return (
    <div class="flex flex-col gap-2">
      <For keyed={false} each={spots()}>
        {(spot, index) => {
          const singer = () => spot().singer;
          const label = () => t(spot().phone ? "queue.phone" : "queue.mic", { number: index + 1 });
          const assign = (player: string | null, voice: number) =>
            act({ type: "assign", id: id(), spot: index, player, voice });
          return (
            <Show
              when={props.state.full}
              fallback={
                <Show when={singer()}>
                  {(who) => (
                    <p class="truncate text-sm font-bold">
                      {who().name}
                      <Show when={voices()[who().voice]}>{(voice) => <> · {voice()}</>}</Show>{" "}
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
                  <Show when={voices().length > 1 && singer()}>
                    {(who) => (
                      <QueueChoice
                        label={t("queue.voice")}
                        value={String(who().voice)}
                        options={voices().map((name, i) => ({ id: String(i), name }))}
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
      <Show when={props.state.full && props.row.custom}>
        <Button size="compact" intent="ghost" class="self-start px-3" onClick={() => act({ type: "reset", id: id() })}>
          <IconReset />
          {t("queue.reset")}
        </Button>
      </Show>
      <Show when={!props.state.full && next() && (me() || spots().some((spot) => !spot.singer))}>
        <Show
          when={voices().length > 1}
          fallback={
            <Show when={!me()}>
              <Button size="compact" intent="gradient" onClick={() => volunteer(true)}>
                {t("queue.sing")}
              </Button>
            </Show>
          }
        >
          <p class="text-sm font-bold text-white/70">{t("queue.voice")}</p>
          <For each={voices()}>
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

/** Picks a spot's singer or voice. */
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
