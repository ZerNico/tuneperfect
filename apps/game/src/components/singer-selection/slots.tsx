import type { JSX } from "@solidjs/web";
import { createSignal, For, Show } from "solid-js";
import IconPhone from "~icons/ph/device-mobile-fill";
import IconPlus from "~icons/ph/plus-bold";
import IconOffline from "~icons/ph/wifi-slash-bold";

import TagChip from "~/components/fx/tag-chip";
import Avatar from "~/components/ui/avatar";
import type { createLoop } from "~/hooks/loop";
import { useNavigation } from "~/hooks/navigation";
import { cn } from "~/lib/cn";
import { t } from "~/lib/i18n";
import { phoneMics } from "~/lib/phone-mic";
import type { Spot } from "~/lib/phone-mic/spots";
import { popup } from "~/lib/popup";
import type { Singer } from "~/lib/queue/lineup";
import type { User } from "~/lib/types";
import type { Song } from "~/lib/ultrastar/song";
import { getColorVar } from "~/lib/utils/color";
import { getVoiceName, isDuet } from "~/lib/utils/song";

import { SelectPlayerPopup } from "./player-picker";

interface PlayerSlotsRowProps {
  selected: boolean;
  song: Song | null | undefined;
  playerSlotLoop: ReturnType<typeof createLoop>;
  spots: Spot[];
  getSlotSelection: (index: number) => Singer | null;
  setSlotSelection: (index: number, selection: Singer | null) => void;
}

export function PlayerSlotsRow(props: PlayerSlotsRowProps) {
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
  selection: Singer | null;
  onSelect: (selection: Singer | null) => void;
  selected?: boolean;
  onMouseEnter?: () => void;
}

/** A player spot's card: confirming picks who sings in it, on the wired microphone or their phone. */
function SpotCard(props: SpotCardProps) {
  const phone = () => props.spot.kind === "phone";
  const offline = () => phone() && !!props.selection && !phoneMics.isConnected(props.selection.player.id);

  const openSelectPlayerPopup = async () => {
    const result = await popup.show<Singer | null>({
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
