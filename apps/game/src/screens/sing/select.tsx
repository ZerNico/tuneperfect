import { Key } from "@solid-primitives/keyed";
import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { createEffect, createMemo, createSignal, For, type JSX, Match, on, Show, Switch } from "solid-js";
import IconPhone from "~icons/ph/device-mobile-fill";
import IconPlus from "~icons/ph/plus-bold";

import TagChip from "~/components/fx/tag-chip";
import KeyHints from "~/components/key-hints";
import Layout from "~/components/layout";
import Menu, { select, type MenuItem } from "~/components/menu";
import QRCodeView from "~/components/qr-code";
import TitleBar from "~/components/title-bar";
import Avatar from "~/components/ui/avatar";
import { createLoop } from "~/hooks/loop";
import { useNavigation } from "~/hooks/navigation";
import { t } from "~/lib/i18n";
import { phoneMics } from "~/lib/phone-mic";
import { popup } from "~/lib/popup";
import { lobbyQueryOptions } from "~/lib/queries";
import { playSound } from "~/lib/sound";
import { notify } from "~/lib/toast";
import type { GuestUser, User } from "~/lib/types";
import { isUsdbSong, type Song, voiceCount } from "~/lib/ultrastar/song";
import { getColorVar } from "~/lib/utils/color";
import { getVoiceName, isDuet } from "~/lib/utils/song";
import { isGuestUser, isLocalUser } from "~/lib/utils/user";
import { lobbyStore } from "~/stores/lobby";
import { localStore } from "~/stores/local";
import { medleyStore } from "~/stores/medley";
import { type PlayerSelection, type RoundLength, useRoundActions } from "~/stores/round";
import { selectionStore } from "~/stores/selection";
import { MAX_MICROPHONES, type Microphone, settingsStore } from "~/stores/settings";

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
/** Phone singers' voices (duets), by user; remembered like the wired slots. */
const [phoneVoices, setPhoneVoices] = createSignal<ReadonlyMap<string, number>>(new Map());
/** Phones that sit this song out. */
const [sittingOut, setSittingOut] = createSignal<ReadonlySet<string>>(new Set());

/** A phone that's a microphone, as a slot after the wired ones. */
interface PhoneSlot {
  userId: string;
  player: User;
  color: string;
  voice: number;
  /** It sings this song: not sitting out, and its player isn't on a wired microphone. */
  sings: boolean;
}

/** A phone singer's stand-in for a wired microphone: its colour, and no delay (the phone corrects its frames). */
const phoneMicrophone = (name: string, color: string): Microphone => ({
  name,
  color,
  channel: 0,
  delay: 0,
  gain: 1,
  threshold: 1,
});
const [singleLength, setSingleLength] = createSignal<RoundLength>("full");
const [medleyLength, setMedleyLength] = createSignal<RoundLength>("short");

export default function PlayerSelectionScreen() {
  const lobbyQuery = useQuery(() => lobbyQueryOptions());
  const roundActions = useRoundActions();

  const navigate = useNavigate();

  const songs = createMemo(() => selectionStore.songs());

  // No staged songs (e.g. refresh/deep-link) — go back.
  createEffect(() => {
    if (songs().length === 0) {
      navigate({ to: "/sing", replace: true });
    }
  });

  const isMedley = createMemo(() => selectionStore.mode() === "medley");

  const selectedLength = () => (isMedley() ? medleyLength() : singleLength());
  const setSelectedLength = (length: RoundLength) => {
    if (isMedley()) {
      setMedleyLength(length);
    } else {
      setSingleLength(length);
    }
  };

  const initializeSlotSelections = () => {
    const micCount = settingsStore.microphones().length;
    const song = songs().length === 1 ? songs()[0] : null;
    const maxVoice = song ? voiceCount(song) - 1 : 0;

    // Remembered across visits; a local player deleted since then can't sing (or keep scores).
    const localIds = new Set(localStore.players().map((player) => player.id));

    setSlotSelections((prev) => {
      const next: (Selection | undefined)[] = Array.from({ length: micCount }, (_, i) => {
        const existing = prev[i];
        if (!existing) return undefined;
        if (isLocalUser(existing.player) && !localIds.has(existing.player.id)) return undefined;

        const validVoice = Math.min(existing.voice, maxVoice);
        return { ...existing, voice: validVoice };
      });

      return next;
    });
  };

  createEffect(
    on([songs, () => settingsStore.microphones().length], () => {
      initializeSlotSelections();
    }),
  );

  const getSlotSelection = (index: number) => slotSelections()[index] ?? null;

  const phoneSlots = createMemo((): PhoneSlot[] => {
    const users = lobbyQuery.data?.users ?? [];
    const onWired = new Set(slotSelections().flatMap((selection) => (selection ? [selection.player.id] : [])));
    const song = songs().length === 1 ? songs()[0] : null;
    const voices = song ? voiceCount(song) : 1;
    return phoneMics.active().map((userId, index) => {
      const player: User = users.find((user) => user.id === userId) ?? { id: userId, username: null, image: null };
      // A duet's next singer takes the other voice, unless they picked one.
      const fallbackVoice = (settingsStore.microphones().length + index) % Math.max(1, voices);
      return {
        userId,
        player,
        color: phoneMics.color(userId) ?? "sky",
        voice: Math.min(phoneVoices().get(userId) ?? fallbackVoice, Math.max(0, voices - 1)),
        sings: !sittingOut().has(userId) && !onWired.has(userId),
      };
    });
  });

  const setPhoneSlot = (userId: string, change: { voice?: number; sings?: boolean }) => {
    if (change.voice !== undefined) {
      const voice = change.voice;
      setPhoneVoices((prev) => new Map(prev).set(userId, voice));
    }
    if (change.sings !== undefined) {
      const sings = change.sings;
      setSittingOut((prev) => {
        const next = new Set(prev);
        if (sings) next.delete(userId);
        else next.add(userId);
        return next;
      });
      // Singing with the phone takes the player off a wired microphone.
      if (sings) {
        setSlotSelections((prev) => prev.map((selection) => (selection?.player.id === userId ? undefined : selection)));
      }
    }
  };

  const playerSlotLoop = createLoop(() => settingsStore.microphones().length + phoneSlots().length);

  const setSlotSelection = (index: number, selection: Selection | null) => {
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

  // USDB songs were picked in the online browser, so the round and the back button go there.
  const songList = () => (songs().some(isUsdbSong) ? "/sing/online" : "/sing");

  const onBack = () => {
    playSound("confirm");
    navigate({ to: songList() });
  };

  const hasAnyPlayer = createMemo(
    () => slotSelections().some((selection) => selection !== undefined) || phoneSlots().some((slot) => slot.sings),
  );

  const startGame = () => {
    if (!hasAnyPlayer()) {
      notify({
        message: t("select.playerRequired"),
        intent: "error",
      });
      return;
    }

    const players: PlayerSelection[] = [];
    for (const [index, selection] of slotSelections().entries()) {
      const microphone = settingsStore.microphones()[index];
      if (selection && microphone) {
        players.push({ player: selection.player, voice: selection.voice, microphone });
      }
    }
    for (const slot of phoneSlots()) {
      if (!slot.sings) continue;
      players.push({
        player: slot.player,
        voice: slot.voice,
        microphone: phoneMicrophone(slot.player.username ?? "", slot.color),
        phone: { userId: slot.userId },
      });
    }

    const length = selectedLength();

    if (isMedley()) {
      const queuedSongs = songs().map((song) => {
        const voices = voiceCount(song);
        const medleyPlayers = players.map((p, i) => ({
          ...p,
          voice: i % voices,
        }));
        return { song, players: medleyPlayers, mode: "medley" as const, length };
      });
      roundActions.startRound({ songs: queuedSongs, returnTo: songList() });
      medleyStore.clear();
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
        <Show when={!isMedley() && songs()[0]} fallback={<div />}>
          {(song) => (
            <div class="h-full w-full bg-black">
              {/* Blurred once as an image, not re-blurred every frame by a backdrop filter on top. */}
              <img
                class="h-full w-full scale-110 object-cover opacity-50 blur-2xl"
                src={song().coverUrl ?? ""}
                alt={song().title}
              />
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
            <SongHero title={song().title} subtitle={song().artist} covers={[song().coverUrl ?? ""]}>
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
          items={[
            {
              type: "custom",
              interactive: true,
              render: (ctx) => (
                <PlayerSlotsRow
                  selected={ctx.selected()}
                  song={!isMedley() ? songs()[0] : null}
                  playerSlotLoop={playerSlotLoop}
                  getSlotSelection={getSlotSelection}
                  setSlotSelection={setSlotSelection}
                  phoneSlots={phoneSlots()}
                  setPhoneSlot={setPhoneSlot}
                />
              ),
            },
            select({
              label: t("sing.length.label"),
              value: () => selectedLength(),
              options: LENGTH_OPTIONS,
              onChange: (value) => setSelectedLength(value as RoundLength),
              renderValue: (value) => <span>{value !== null ? getLengthLabel(value as RoundLength) : ""}</span>,
            }),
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

interface SongHeroProps {
  title: string;
  subtitle: string;
  /** One cover, or several fanned out for a medley. */
  covers: string[];
  children?: JSX.Element;
}

function SongHero(props: SongHeroProps) {
  return (
    <div class="flex max-w-280 items-center justify-center gap-10 px-12">
      <div
        class="relative h-[17cqh] shrink-0"
        style={{ width: `calc(17cqh + ${Math.min(props.covers.length - 1, 2) * 3}cqh)` }}
      >
        <For each={props.covers.slice(0, 3).toReversed()}>
          {(cover, index) => (
            <img
              class="absolute top-0 aspect-square h-full rounded-[1.4cqw] object-cover"
              style={{
                left: `${(Math.min(props.covers.length, 3) - 1 - index()) * 3}cqh`,
                transform: `rotate(${-4 + index() * 4}deg)`,
              }}
              src={cover}
              alt=""
            />
          )}
        </For>
      </div>
      <div class="flex min-w-0 flex-col gap-3">
        <span class="text-xl font-bold text-white/80">{props.subtitle}</span>
        <span class="line-clamp-2 pb-[0.1em] text-5xl leading-tight font-black tracking-tight">{props.title}</span>
        {props.children}
      </div>
    </div>
  );
}

interface PlayerSlotsRowProps {
  selected: boolean;
  song: Song | null | undefined;
  playerSlotLoop: ReturnType<typeof createLoop>;
  getSlotSelection: (index: number) => Selection | null;
  setSlotSelection: (index: number, selection: Selection | null) => void;
  phoneSlots: PhoneSlot[];
  setPhoneSlot: (userId: string, change: { voice?: number; sings?: boolean }) => void;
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
      <For each={settingsStore.microphones()}>
        {(microphone, index) => (
          <WiredSlot
            number={index() + 1}
            microphone={microphone}
            song={props.song}
            selection={props.getSlotSelection(index())}
            onSelect={(selection) => props.setSlotSelection(index(), selection)}
            selected={props.selected && props.playerSlotLoop.position() === index()}
            onMouseEnter={() => props.playerSlotLoop.set(index())}
          />
        )}
      </For>
      <Key each={props.phoneSlots} by={(slot) => slot.userId}>
        {(slot, index) => {
          const position = () => settingsStore.microphones().length + index();
          return (
            <PhoneSlotCard
              slot={slot()}
              song={props.song}
              onChange={(change) => props.setPhoneSlot(slot().userId, change)}
              selected={props.selected && props.playerSlotLoop.position() === position()}
              onMouseEnter={() => props.playerSlotLoop.set(position())}
            />
          );
        }}
      </Key>
      <Show
        when={
          phoneMics.enabled() &&
          lobbyStore.lobby() &&
          settingsStore.microphones().length + props.phoneSlots.length < MAX_MICROPHONES
        }
      >
        <PhoneJoinCard />
      </Show>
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
  /** Under the name, e.g. the voice. */
  details?: JSX.Element;
  /** Shown instead of "Add Player" while there's no player. */
  emptyLabel?: string;
  /** A ring around the avatar growing with this level (0–1), for a microphone that's live here. */
  level?: number;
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
      },
    },
  }));

  const color = (shade: 300 | 400 | 500 | 700 | 800) => getColorVar(props.color, shade);

  return (
    <button
      type="button"
      onClick={() => props.onActivate()}
      onMouseEnter={() => props.onMouseEnter?.()}
      class="relative flex h-[27cqh] w-48 cursor-pointer flex-col items-center overflow-hidden rounded-[1.4cqw] p-5 transition-[translate,scale,opacity,filter,outline-color] duration-200 ease-out"
      classList={{
        "-translate-y-2 outline-[0.22cqw] outline-white": props.selected && !pressed(),
        "scale-95 outline-[0.22cqw] outline-white": props.selected && pressed(),
        "focus-glow": props.selected && props.filled,
        "opacity-70 saturate-75": !props.selected,
        "border-[0.2cqw] border-dashed": !props.filled,
      }}
      style={{
        background: props.filled
          ? `linear-gradient(180deg, ${color(400)}, ${color(700)})`
          : `linear-gradient(180deg, color-mix(in oklch, ${color(500)} 25%, transparent), color-mix(in oklch, ${color(800)} 35%, transparent))`,
        "border-color": props.filled ? undefined : color(400),
        "--mode-glow": color(500),
      }}
    >
      <TagChip
        class="relative self-start text-xs"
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
            <div class="relative">
              <Show when={props.level !== undefined}>
                {/* How loud the microphone hears its singer: a quick check that it works before the song. */}
                <span
                  class="pointer-events-none absolute -inset-[0.5cqh] rounded-full border-[0.35cqh] transition-transform duration-100 ease-out"
                  style={{
                    "border-color": props.filled ? "white" : color(300),
                    transform: `scale(${1 + Math.min(1, (props.level ?? 0) * 2.5) * 0.22})`,
                    opacity: (props.level ?? 0) > 0.01 ? 0.9 : 0.35,
                  }}
                  aria-hidden="true"
                />
              </Show>
              <Avatar
                user={player()}
                class="h-20 w-20 text-3xl"
                classList={{ "opacity-60": !props.filled }}
                fallbackClass="bg-white/20"
              />
            </div>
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

/**
 * How to sing with a phone, after the singers while there's room: not a slot to select, the phone
 * shows up as one once it's on.
 */
function PhoneJoinCard() {
  const appUrl = import.meta.env.VITE_APP_URL as string;

  return (
    <div class="flex h-[27cqh] w-48 flex-col items-center gap-3 rounded-[1.4cqw] border-[0.2cqw] border-dashed border-white/30 bg-white/5 p-5 opacity-80">
      <TagChip class="self-start text-xs" label={t("select.phoneLabel")} accent={<IconPhone class="text-[1.1em]" />} />
      <Show when={lobbyStore.lobby()}>
        {(lobby) => <QRCodeView value={`${appUrl}/join/${lobby().lobby.id}`} class="aspect-square min-h-0 grow" />}
      </Show>
      <span class="text-center text-sm leading-tight font-bold opacity-80">{t("select.phoneJoin")}</span>
    </div>
  );
}

interface WiredSlotProps {
  number: number;
  microphone: Microphone;
  song: Song | null | undefined;
  selection: Selection | null;
  onSelect: (selection: Selection | null) => void;
  selected?: boolean;
  onMouseEnter?: () => void;
}

/** A wired microphone's card: confirming picks who sings on it. */
function WiredSlot(props: WiredSlotProps) {
  const openSelectPlayerPopup = async () => {
    const result = await popup.show<Selection | null>({
      render: (resolve) => (
        <SelectPlayerPopup
          selection={props.selection}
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
      label={t("select.micLabel", { number: props.number })}
      color={props.microphone.color}
      player={props.selection?.player ?? null}
      filled={!!props.selection}
      details={
        <Show when={isDuet(props.song) && props.selection}>
          {(selection) => <TagChip class="text-xs" label={getVoiceName(props.song ?? null, selection().voice)} />}
        </Show>
      }
      selected={props.selected}
      onActivate={() => void openSelectPlayerPopup()}
      onMouseEnter={props.onMouseEnter}
    />
  );
}

interface PhoneSlotCardProps {
  slot: PhoneSlot;
  song: Song | null | undefined;
  onChange: (change: { voice?: number; sings?: boolean }) => void;
  selected?: boolean;
  onMouseEnter?: () => void;
}

/**
 * A phone that's a microphone. Its player is the phone's, so confirming only picks the voice
 * (duets) or lets them sit this song out.
 */
function PhoneSlotCard(props: PhoneSlotCardProps) {
  const openPopup = async () => {
    const result = await popup.show<{ voice: number; sings: boolean } | null>({
      render: (resolve) => (
        <PhoneSlotPopup
          slot={props.slot}
          song={props.song ?? null}
          onDone={(change) => resolve(change)}
          onClose={() => resolve(null)}
        />
      ),
    });
    if (result) props.onChange(result);
  };

  return (
    <SlotCard
      label={t("select.phoneLabel")}
      icon={<IconPhone class="text-[1.1em]" />}
      color={props.slot.color}
      player={props.slot.player}
      filled={props.slot.sings}
      level={phoneMics.level(props.slot.userId)}
      details={
        <Switch>
          <Match when={phoneMics.paused(props.slot.userId)}>
            <TagChip class="text-xs" label={t("select.phonePaused")} />
          </Match>
          <Match when={!props.slot.sings}>
            <TagChip class="text-xs" label={t("select.sitsOut")} />
          </Match>
          <Match when={isDuet(props.song)}>
            <TagChip class="text-xs" label={getVoiceName(props.song ?? null, props.slot.voice)} />
          </Match>
        </Switch>
      }
      selected={props.selected}
      onActivate={() => void openPopup()}
      onMouseEnter={props.onMouseEnter}
    />
  );
}

interface PhoneSlotPopupProps {
  slot: PhoneSlot;
  song: Song | null;
  onDone: (change: { voice: number; sings: boolean }) => void;
  onClose: () => void;
}

function PhoneSlotPopup(props: PhoneSlotPopupProps) {
  // oxlint-disable-next-line solid/reactivity -- the popup starts from the slot as it was when opened
  const [voice, setVoice] = createSignal(props.slot.voice);

  const items = createMemo((): MenuItem[] => {
    const items: MenuItem[] = [];
    if (isDuet(props.song)) {
      items.push(
        select({
          label: t("sing.voice"),
          value: () => voice(),
          onChange: (next: number) => setVoice(next),
          options: props.song ? Array.from({ length: voiceCount(props.song) }, (_, index) => index) : [],
          renderValue: (next: number | null) => <span>{next !== null ? getVoiceName(props.song, next) : "?"}</span>,
        }),
      );
    }
    items.push({
      type: "button",
      label: props.slot.sings ? t("select.sitOut") : t("select.singAlong"),
      action: () => props.onDone({ voice: voice(), sings: !props.slot.sings }),
    });
    return items;
  });

  const done = () => props.onDone({ voice: voice(), sings: props.slot.sings });

  return (
    <Layout
      intent="popup"
      header={<TitleBar title={props.slot.player.username ?? t("select.phoneLabel")} onBack={done} />}
      footer={<KeyHints hints={["back", "navigate", "confirm"]} />}
    >
      <Menu items={items()} onBack={done} gradient="gradient-sing" layer={1} />
    </Layout>
  );
}

interface SelectPlayerPopupProps {
  selection: Selection | null;
  onClose: () => void;
  onSelect: (selection: Selection) => void;
  onRemove: () => void;
  song: Song | null;
}

function SelectPlayerPopup(props: SelectPlayerPopupProps) {
  const [selectedVoice, setSelectedVoice] = createSignal(0);

  createEffect(() => {
    setSelectedVoice(props.selection?.voice ?? 0);
  });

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
    return [guestUser, ...lobbyStore.localPlayersInLobby(), ...(lobbyQuery.data?.users || [])];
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
          </div>
        ),
        action: () => handlePlayerSelect(player),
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
