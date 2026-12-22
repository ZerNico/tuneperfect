import { useNavigate } from "@tanstack/solid-router";
import { createEffect, createMemo, createSignal, onSettled, Show, untrack } from "solid-js";

import TagChip from "~/components/fx/tag-chip";
import KeyHints from "~/components/key-hints";
import Layout from "~/components/layout";
import Menu, { select } from "~/components/menu";
import { OfflinePhones } from "~/components/singer-selection/offline-phones";
import { PlayerSlotsRow } from "~/components/singer-selection/slots";
import { SongHero } from "~/components/singer-selection/song-hero";
import TitleBar from "~/components/title-bar";
import { createLoop } from "~/hooks/loop";
import { useQueueActions } from "~/hooks/queue-actions";
import { t } from "~/lib/i18n";
import { phoneMics } from "~/lib/phone-mic";
import { canSingOnPhone, singerSpots, spotSelection } from "~/lib/phone-mic/spots";
import { popup } from "~/lib/popup";
import { type Singer, singerId } from "~/lib/queue/lineup";
import { playSound } from "~/lib/sound";
import { notify } from "~/lib/toast";
import { voiceCount } from "~/lib/ultrastar/song";
import { getVoiceName, isDuet } from "~/lib/utils/song";
import { isGuestUser, isLocalUser } from "~/lib/utils/user";
import { libraryStore } from "~/stores/library";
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

const [slotSelections, setSlotSelections] = createSignal<(Singer | undefined)[]>([]);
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
  const queueSelections = createMemo<(Singer | undefined)[]>((previous) =>
    queued() ? (lineup()?.singers ?? []) : (previous ?? []),
  );
  const selections = () => (queueId() ? queueSelections() : slotSelections());
  const getSlotSelection = (index: number) => selections()[index] ?? null;

  const playerSlotLoop = createLoop(() => spots().length);

  const setSlotSelection = (index: number, selection: Singer | null) => {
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

  let selectItem: ((index: number) => void) | undefined;
  /** After picking a singer: on to the next free spot, or to Start once every spot has one. */
  const pickSinger = (index: number, selection: Singer | null) => {
    const picked = selection && selection !== getSlotSelection(index);
    setSlotSelection(index, selection);
    if (!picked) return;
    const count = spots().length;
    const free = Array.from({ length: count - 1 }, (_, step) => (index + step + 1) % count).find((spot) => {
      const singer = getSlotSelection(spot)?.player;
      // Someone who had another spot just left it.
      return !singer || (singer.id === selection.player.id && !isGuestUser(singer));
    });
    if (free !== undefined) playerSlotLoop.set(free);
    else selectItem?.(queueId() ? 1 : 2);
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
          selectRef={(select) => (selectItem = select)}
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
                  setSlotSelection={pickSinger}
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
