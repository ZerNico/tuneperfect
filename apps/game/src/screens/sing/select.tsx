import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack } from "solid-js";
import IconPhone from "~icons/ph/device-mobile-fill";
import IconPlus from "~icons/ph/plus-bold";
import IconOffline from "~icons/ph/wifi-slash-bold";

import TagChip from "~/components/fx/tag-chip";
import JoinPanel from "~/components/join-panel";
import KeyHints from "~/components/key-hints";
import Layout from "~/components/layout";
import Menu, { select, type MenuItem } from "~/components/menu";
import TitleBar from "~/components/title-bar";
import Avatar from "~/components/ui/avatar";
import { createLoop } from "~/hooks/loop";
import { useNavigation } from "~/hooks/navigation";
import { useQueueActions } from "~/hooks/queue-actions";
import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";
import { phoneMics } from "~/lib/phone-mic";
import { canSingOnPhone, singerSpots, type Spot, spotSelection } from "~/lib/phone-mic/spots";
import { popup } from "~/lib/popup";
import { lobbyQueryOptions } from "~/lib/queries";
import { singerId } from "~/lib/queue/lineup";
import { coverTransition } from "~/lib/round-transition";
import { playSound } from "~/lib/sound";
import { notify } from "~/lib/toast";
import type { GuestUser, User } from "~/lib/types";
import { type Song, voiceCount } from "~/lib/ultrastar/song";
import { getColorVar } from "~/lib/utils/color";
import { getVoiceName, isDuet } from "~/lib/utils/song";
import { isGuestUser, isLocalUser } from "~/lib/utils/user";
import { libraryStore } from "~/stores/library";
import { lobbyStore } from "~/stores/lobby";
import { localStore } from "~/stores/local";
import { queueStore } from "~/stores/queue-state";
import { medleyRound, type PlayerSelection, type RoundLength, useRoundActions } from "~/stores/round";
import { selectionStore } from "~/stores/selection";

const LENGTH_OPTIONS: RoundLength[] = ["full", "medium", "short"];

const getLengthLabel = (length: RoundLength) => {
  switch (length) {
    case "full":
      return t("sing.length.full");
    case "medium":
      return t("sing.length.medium");
    case "short":
      return t("sing.length.short");
  }
};

interface Selection {
  player: User;
  voice: number;
}

const [slotSelections, setSlotSelections] = createSignal<(Selection | undefined)[]>([]);
const [singleLength, setSingleLength] = createSignal<RoundLength>("full");
const [medleyLength, setMedleyLength] = createSignal<RoundLength>("short");

export default function PlayerSelectionScreen() {
  const roundActions = useRoundActions();

  const navigate = useNavigate();

  const songs = selectionStore.songs;
  const queue = useQueueActions();
  const queueId = selectionStore.queueItemId;
  const songList = selectionStore.returnTo;
  const returnToList = (replace = false) => {
    const target = songList();
    if (typeof target === "object") void navigate({ ...target, replace });
    else void navigate({ to: target, replace });
  };
  const queued = createMemo(() => {
    const item = queueId() && queueStore.next();
    return item && item.id === queueId() ? item : undefined;
  });
  const lineup = createMemo(() => {
    const item = queued();
    return item && queueStore.lineupFor(item, songs()[0]);
  });
  // Another controller may change the head while the TV is picking singers.
  createEffect(
    () => !!queueId() && !queued() && queueStore.state().current?.id !== queueId(),
    (stale) => {
      if (!stale) return;
      notify({ message: t("queue.changed"), intent: "info" });
      returnToList(true);
    },
  );

  // No staged songs (e.g. refresh/deep-link): go back.
  createEffect(
    () => songs().length === 0,
    (empty) => {
      if (empty) void navigate({ to: "/sing", replace: true });
    },
  );

  const isMedley = createMemo(() => selectionStore.mode() === "medley");
  onSettled(() => {
    const id = queueId();
    // Back restores the list. A started medley has already left the upcoming queue.
    if (id && isMedley()) return () => queueMicrotask(() => queueStore.cancelMedley(id));
  });

  const selectedLength = () => (isMedley() ? medleyLength() : singleLength());
  const setSelectedLength = (length: RoundLength) => {
    if (isMedley()) {
      setMedleyLength(length);
    } else {
      setSingleLength(length);
    }
  };

  const spots = createMemo(() => singerSpots());

  // The remembered selections, checked against the song and spots whenever they change (idempotent: valid ones
  // stay as they are).
  createEffect(
    () => {
      const song = songs().length === 1 ? songs()[0] : null;
      return {
        phoneSpots: spots().map((spot) => spot.kind === "phone"),
        // At least voice 0: a song without voices (which shouldn't get here) must not move a remembered one below it.
        maxVoice: song ? Math.max(0, voiceCount(song) - 1) : 0,
        // Remembered across visits; a local player deleted since then can't sing (or keep scores).
        localIds: new Set(localStore.players().map((player) => player.id)),
      };
    },
    ({ phoneSpots, maxVoice, localIds }) => {
      setSlotSelections((prev) =>
        phoneSpots.map((phone, i) => {
          const existing = prev[i];
          if (!existing) return undefined;
          if (isLocalUser(existing.player) && !localIds.has(existing.player.id)) return undefined;
          // The spot became a phone's (a wired microphone was removed): only lobby members have one.
          if (phone && !canSingOnPhone(existing.player)) return undefined;

          const validVoice = Math.max(0, Math.min(existing.voice, maxVoice));
          return validVoice === existing.voice ? existing : { ...existing, voice: validVoice };
        }),
      );
    },
  );

  // A queue has its own live draft shared with phones. An unrelated song retains the TV's remembered picks.
  // Starting moves the song out of the queue: keep showing its singers during the transition.
  const queueSelections = createMemo<(Selection | undefined)[]>((previous) =>
    queued() ? (lineup()?.singers ?? []) : (previous ?? []),
  );
  const selections = () => (queueId() ? queueSelections() : slotSelections());
  const getSlotSelection = (index: number) => selections()[index] ?? null;

  const playerSlotLoop = createLoop(() => spots().length);

  const setSlotSelection = (index: number, selection: Selection | null) => {
    if (queueId()) {
      const item = queued();
      if (!item || !queueStore.assign(item, index, selection))
        notify({ message: t("queue.changed"), intent: "warning" });
      return;
    }
    setSlotSelections((prev) => {
      const next = [...prev];

      if (selection) {
        if (!isGuestUser(selection.player)) {
          for (let i = 0; i < next.length; i++) {
            const existingSelection = next[i];
            if (i !== index && existingSelection && existingSelection.player.id === selection.player.id) {
              next[i] = undefined;
            }
          }
        }
        next[index] = selection;
      } else {
        next[index] = undefined;
      }

      return next;
    });
  };

  const onBack = () => {
    playSound("confirm");
    returnToList();
  };

  const hasAnyPlayer = createMemo(() => selections().some((selection) => selection !== undefined));
  // Singers already filled in (the song's own or the last round's): start on Start, one press away.
  const startsReady = untrack(hasAnyPlayer);

  const startGame = async () => {
    if (!hasAnyPlayer()) {
      notify({
        message: t("select.playerRequired"),
        intent: "error",
      });
      return;
    }

    const item = queued();
    const players: PlayerSelection[] = [];
    for (const [index, selection] of selections().entries()) {
      const spot = spots()[index];
      const player = selection && spot && spotSelection(spot, selection.player, selection.voice);
      if (player) players.push(player);
    }

    const offline = () => players.filter((player) => player.phone && !phoneMics.isConnected(player.phone.userId));
    if (offline().length) {
      const confirmed = await popup.show<boolean>({
        render: (resolve) => <OfflinePhones offline={offline()} onClose={resolve} />,
      });
      if (!confirmed) return;
    }

    // The singers stay picked for the next song, whether it comes from the queue or the song list.
    // Only singers picked from phones for one queued song, and left as they were, aren't kept.
    const chosen = selections();
    if (queueId()) {
      if (!item || item !== queued() || !queue.play(item, songs())) {
        notify({ message: t("queue.changed"), intent: "warning" });
        return;
      }
      if (!item.phoneLineup) setSlotSelections([...chosen]);
      return;
    }
    queueStore.remember(
      chosen.map((selection, i) => {
        const spot = spots()[i];
        return selection && spot ? { id: singerId(selection.player), kind: spot.kind } : undefined;
      }),
    );

    const length = selectedLength();

    if (isMedley()) {
      roundActions.startRound({ songs: medleyRound(songs(), players, length), returnTo: songList() });
    } else {
      const song = songs()[0];
      if (!song) return;
      roundActions.startRound({ songs: [{ song, players, mode: "single", length }], returnTo: songList() });
    }
  };

  return (
    <Layout
      intent="secondary"
      decoration={false}
      header={<TitleBar title={t("select.title")} onBack={onBack} />}
      footer={<KeyHints hints={["back", "navigate", "confirm"]} />}
      background={
        <Show when={!isMedley() && libraryStore.coverUrl(songs()[0])}>
          {(cover) => (
            <div class="h-full w-full bg-black">
              {/* Blurred once as an image, not re-blurred every frame by a backdrop filter on top. */}
              <img class="h-full w-full scale-110 object-cover opacity-50 blur-2xl" src={cover()} alt="" />
            </div>
          )}
        </Show>
      }
    >
      <div class="flex h-full flex-col items-center justify-center gap-4">
        <Show
          when={!isMedley() && songs()[0]}
          fallback={
            <Show when={isMedley()}>
              <SongHero
                title={t("sing.medley.title")}
                subtitle={
                  songs().length === 1
                    ? t("sing.songCount.one", { count: 1 })
                    : t("sing.songCount.other", { count: songs().length })
                }
                covers={songs().map((song) => song.coverUrl ?? "")}
              />
            </Show>
          }
        >
          {(song) => (
            <SongHero title={song().title} subtitle={song().artist} covers={[libraryStore.coverUrl(song()) ?? ""]}>
              <Show when={isDuet(song())}>
                <div class="flex items-center gap-2 text-sm">
                  <TagChip label={getVoiceName(song(), 0)} />
                  <span class="font-black opacity-60">VS</span>
                  <TagChip label={getVoiceName(song(), 1)} />
                </div>
              </Show>
            </SongHero>
          )}
        </Show>

        <Menu
          class="h-auto w-full grow-0"
          gradient="gradient-sing"
          layer={0}
          onBack={onBack}
          initialIndex={startsReady ? (queueId() ? 1 : 2) : undefined}
          items={[
            {
              type: "custom",
              interactive: true,
              render: (ctx) => (
                <PlayerSlotsRow
                  selected={ctx.selected()}
                  song={!isMedley() ? songs()[0] : null}
                  playerSlotLoop={playerSlotLoop}
                  spots={spots()}
                  getSlotSelection={getSlotSelection}
                  setSlotSelection={setSlotSelection}
                />
              ),
            },
            ...(queueId()
              ? []
              : [
                  select({
                    label: t("sing.length.label"),
                    value: () => selectedLength(),
                    options: LENGTH_OPTIONS,
                    onChange: (value) => setSelectedLength(value as RoundLength),
                    renderValue: (value) => <span>{value !== null ? getLengthLabel(value as RoundLength) : ""}</span>,
                  }),
                ]),
            {
              type: "button",
              label: t("select.start"),
              action: startGame,
            },
          ]}
        />
      </div>
    </Layout>
  );
}

function OfflinePhones(props: { offline: PlayerSelection[]; onClose: (start: boolean) => void }) {
  const back = () => props.onClose(false);
  return (
    <Layout
      intent="popup"
      header={<TitleBar title={t("select.title")} onBack={back} />}
      footer={<KeyHints hints={["back", "navigate", "confirm"]} />}
    >
      <Menu
        layer={1}
        onBack={back}
        gradient="gradient-sing"
        items={[
          {
            type: "custom",
            interactive: false,
            render: () => (
              <Show when={props.offline.length}>
                <div class="flex flex-col items-center gap-3 pb-6 text-center">
                  <IconOffline class="text-4xl text-yellow-300" />
                  <span class="max-w-full truncate text-3xl font-black">
                    {t("select.phoneOffline")}: {props.offline.map((p) => p.player.username).join(", ")}
                  </span>
                  <p class="text-xl text-white/80">{t("select.phonesOffline")}</p>
                </div>
              </Show>
            ),
          },
          { type: "button", label: t("select.choosePlayers"), action: back },
          {
            type: "button",
            label: props.offline.length ? t("select.startAnyway") : t("select.start"),
            action: () => props.onClose(true),
          },
        ]}
      />
    </Layout>
  );
}

interface SongHeroProps {
  title: string;
  subtitle: string;
  /** One cover, or several fanned out for a medley. */
  covers: string[];
  children?: JSX.Element;
}

function SongHero(props: SongHeroProps) {
  const covers = createMemo(() => props.covers.filter(Boolean).slice(0, 3).toReversed());
  return (
    <div class="flex max-w-280 items-center justify-center gap-10 px-12">
      <Show when={covers().length > 0}>
        <div class="relative h-[17cqh] shrink-0" style={{ width: `calc(17cqh + ${(covers().length - 1) * 3}cqh)` }}>
          <For each={covers()}>
            {(cover, index) => (
              <img
                class="song-art absolute top-0 aspect-square h-full rounded-[1.4cqw] object-cover"
                style={{
                  "--art": props.covers.length === 1 ? coverTransition(cover) : "none",
                  left: `${(covers().length - 1 - index()) * 3}cqh`,
                  transform: covers().length > 1 ? `rotate(${-4 + index() * 4}deg)` : undefined,
                }}
                src={cover}
                alt=""
              />
            )}
          </For>
        </div>
      </Show>
      <div class={cn("flex min-w-0 flex-col gap-3", { "items-center text-center": !covers().length })}>
        <span class="text-xl font-bold text-white/80">{props.subtitle}</span>
        <span
          class={cn("line-clamp-2 pb-[0.1em] text-5xl leading-tight font-black tracking-tight", {
            "song-heading": props.covers.length === 1,
          })}
        >
          {props.title}
        </span>
        {props.children}
      </div>
    </div>
  );
}

interface PlayerSlotsRowProps {
  selected: boolean;
  song: Song | null | undefined;
  playerSlotLoop: ReturnType<typeof createLoop>;
  spots: Spot[];
  getSlotSelection: (index: number) => Selection | null;
  setSlotSelection: (index: number, selection: Selection | null) => void;
}

function PlayerSlotsRow(props: PlayerSlotsRowProps) {
  useNavigation(() => ({
    layer: 0,
    enabled: props.selected,
    actions: {
      left: () => props.playerSlotLoop.decrement(),
      right: () => props.playerSlotLoop.increment(),
    },
  }));

  return (
    <div class="flex items-center justify-center gap-6 py-4">
      <For each={props.spots}>
        {(spot, index) => (
          <SpotCard
            number={index() + 1}
            spot={spot}
            song={props.song}
            selection={props.getSlotSelection(index())}
            onSelect={(selection) => props.setSlotSelection(index(), selection)}
            selected={props.selected && props.playerSlotLoop.position() === index()}
            onMouseEnter={() => props.playerSlotLoop.set(index())}
          />
        )}
      </For>
    </div>
  );
}

interface SlotCardProps {
  label: string;
  /** Before the label, e.g. a phone; a white dot by default. */
  icon?: JSX.Element;
  color: string;
  player: User | null;
  /** Sings this song: a filled card. Without, it's dashed (no player, or sitting out). */
  filled: boolean;
  offline?: boolean;
  /** Under the name, e.g. the voice. */
  details?: JSX.Element;
  /** Shown instead of "Add Player" while there's no player. */
  emptyLabel?: string;
  selected?: boolean;
  onActivate: () => void;
  onMouseEnter?: () => void;
}

/** One card in the row of singers: a wired microphone or a phone. */
function SlotCard(props: SlotCardProps) {
  const [pressed, setPressed] = createSignal(false);

  useNavigation(() => ({
    enabled: props.selected,
    actions: {
      confirm: {
        down: () => setPressed(true),
        up: () => {
          setPressed(false);
          props.onActivate();
        },
        cancel: () => setPressed(false),
      },
    },
  }));

  const color = (shade: 300 | 400 | 500 | 700 | 800) => getColorVar(props.color, shade);

  return (
    <button
      type="button"
      onClick={() => props.onActivate()}
      onMouseEnter={() => props.onMouseEnter?.()}
      class={cn(
        "relative flex h-[27cqh] w-48 cursor-pointer flex-col items-center overflow-hidden rounded-[1.4cqw] p-5 transition-[translate,scale,opacity,filter,outline-color] duration-200 ease-out",
        {
          "-translate-y-2 outline-[0.22cqw] outline-white": props.selected && !pressed(),
          "scale-95 outline-[0.22cqw] outline-white": props.selected && pressed(),
          "focus-glow": props.selected && props.filled,
          "opacity-70 saturate-75": !props.selected && !props.offline,
          "border-[0.2cqw] border-dashed": !props.filled,
        },
      )}
      style={{
        background: props.offline
          ? `linear-gradient(180deg, color-mix(in oklch, ${color(700)} 45%, #131525), #171929)`
          : props.filled
            ? `linear-gradient(180deg, ${color(400)}, ${color(700)})`
            : `linear-gradient(180deg, color-mix(in oklch, ${color(500)} 25%, transparent), color-mix(in oklch, ${color(800)} 35%, transparent))`,
        "border-color": props.filled ? undefined : color(400),
        "--mode-glow": color(500),
      }}
    >
      <TagChip
        class="relative self-start text-sm"
        label={props.label}
        accent={props.icon ?? <span class="block h-2 w-2 rounded-full bg-white" />}
        accentColor={color(500)}
      />
      <div class="relative flex grow items-center justify-center">
        <Show
          when={props.player}
          fallback={
            <div
              class="flex h-20 w-20 items-center justify-center rounded-full text-3xl"
              style={{ "background-color": `color-mix(in oklch, ${color(400)} 30%, transparent)`, color: color(400) }}
            >
              <IconPlus />
            </div>
          }
        >
          {(player) => (
            <Avatar
              user={player()}
              class={cn("h-20 w-20 text-3xl", { "opacity-40": props.offline })}
              fallbackClass="bg-white/20"
            />
          )}
        </Show>
      </div>
      <div class="relative flex w-full flex-col items-center gap-1">
        <Show
          when={props.player}
          fallback={<span class="text-sm font-bold opacity-80">{props.emptyLabel ?? t("select.addPlayer")}</span>}
        >
          {(player) => (
            <>
              <span class="max-w-full truncate text-2xl font-bold">{player().username}</span>
              {props.details}
            </>
          )}
        </Show>
      </div>
    </button>
  );
}

interface SpotCardProps {
  number: number;
  spot: Spot;
  song: Song | null | undefined;
  selection: Selection | null;
  onSelect: (selection: Selection | null) => void;
  selected?: boolean;
  onMouseEnter?: () => void;
}

/** A player spot's card: confirming picks who sings in it, on the wired microphone or their phone. */
function SpotCard(props: SpotCardProps) {
  const phone = () => props.spot.kind === "phone";
  const offline = () => phone() && !!props.selection && !phoneMics.isConnected(props.selection.player.id);

  const openSelectPlayerPopup = async () => {
    const result = await popup.show<Selection | null>({
      render: (resolve) => (
        <SelectPlayerPopup
          selection={props.selection}
          phone={phone()}
          onClose={() => resolve(props.selection)}
          onSelect={(selection) => resolve(selection)}
          onRemove={() => resolve(null)}
          song={props.song ?? null}
        />
      ),
    });

    props.onSelect(result);
  };

  return (
    <SlotCard
      label={
        phone() ? t("select.phoneLabel", { number: props.number }) : t("select.micLabel", { number: props.number })
      }
      icon={phone() ? <IconPhone class="text-[1.2em]" /> : undefined}
      offline={offline()}
      color={props.spot.color}
      player={props.selection?.player ?? null}
      filled={!!props.selection}
      details={
        <div class="flex flex-wrap justify-center gap-1">
          <Show when={isDuet(props.song) && props.selection}>
            {(selection) => <TagChip class="text-xs" label={getVoiceName(props.song ?? null, selection().voice)} />}
          </Show>
          <Show when={offline()}>
            <span class="flex w-full items-center justify-center gap-1 text-base font-black text-yellow-300">
              <IconOffline class="shrink-0 text-lg" />
              {t("select.phoneOffline")}
            </span>
          </Show>
        </div>
      }
      selected={props.selected}
      onActivate={() => void openSelectPlayerPopup()}
      onMouseEnter={props.onMouseEnter}
    />
  );
}

interface SelectPlayerPopupProps {
  selection: Selection | null;
  /** A phone spot: only lobby members, who sing on their phone. */
  phone: boolean;
  onClose: () => void;
  onSelect: (selection: Selection) => void;
  onRemove: () => void;
  song: Song | null;
}

function SelectPlayerPopup(props: SelectPlayerPopupProps) {
  // Starts at the current selection's voice.
  const [selectedVoice, setSelectedVoice] = createSignal(() => props.selection?.voice ?? 0);

  const lobbyQuery = useQuery(() => lobbyQueryOptions());

  const handlePlayerSelect = (player: User) => {
    props.onSelect({ player, voice: selectedVoice() });
  };

  const handleBack = () => {
    if (props.selection) {
      props.onSelect({ ...props.selection, voice: selectedVoice() });
    } else {
      props.onClose();
    }
  };

  const users = createMemo(() => {
    const guestUser: GuestUser = {
      id: "guest",
      username: t("common.players.guest"),
      type: "guest",
    };
    // Not waiting for the lobby: its players join the list once it's there (a pending read would suspend).
    const lobbyUsers = lobbyQuery.isPending || lobbyQuery.isLoadingError ? [] : (lobbyQuery.data?.users ?? []);
    if (props.phone) return lobbyUsers;
    return [guestUser, ...lobbyStore.localPlayersInLobby(), ...lobbyUsers];
  });

  const playerMenuItems = createMemo((): MenuItem[] => {
    const items: MenuItem[] = [];

    if (isDuet(props.song)) {
      items.push(
        select({
          label: t("sing.voice"),
          value: () => selectedVoice(),
          onChange: (voice: number) => setSelectedVoice(voice),
          options: props.song ? Array.from({ length: voiceCount(props.song) }, (_, index) => index) : [],
          renderValue: (voice: number | null) => <span>{voice !== null ? getVoiceName(props.song, voice) : "?"}</span>,
        }),
      );
    }

    for (const player of users()) {
      items.push({
        type: "button",
        label: (
          <div class="flex items-center gap-4">
            <Avatar user={player} />
            {player.username}
            <Show when={props.phone && !phoneMics.isConnected(player.id)}>
              <span class="text-sm font-normal opacity-60">{t("select.phoneOffline")}</span>
            </Show>
          </div>
        ),
        action: () => handlePlayerSelect(player),
      });
    }

    if (props.phone && users().length === 0) {
      items.push({
        type: "custom",
        interactive: false,
        render: () => (
          <div class="flex flex-col items-center gap-4 py-3">
            <Show when={lobbyStore.lobby()} fallback={<p>{t("home.phonesNeedLobby")}</p>}>
              {(lobby) => (
                <>
                  <JoinPanel code={lobby().lobby.id} vertical class="w-[14cqw]" />
                  <p class="text-xl font-bold">{t("select.noPhonePlayers")}</p>
                </>
              )}
            </Show>
          </div>
        ),
      });
    }

    // Add remove button if there's a current selection
    if (props.selection) {
      items.push({
        type: "button",
        label: t("settings.remove"),
        action: () => props.onRemove(),
      });
    }

    return items;
  });

  return (
    <Layout
      intent="popup"
      header={<TitleBar title={t("select.selectPlayer")} onBack={handleBack} />}
      footer={<KeyHints hints={["back", "navigate", "confirm"]} />}
    >
      <Menu items={playerMenuItems()} onBack={handleBack} gradient="gradient-sing" layer={1} />
    </Layout>
  );
}
