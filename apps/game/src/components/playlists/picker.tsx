import { PLAYLIST_NAME_MAX_LENGTH } from "@tuneperfect/webrtc/contracts/game";
import { createSignal, Show } from "solid-js";
import IconCheck from "~icons/ph/check-circle-fill";
import IconList from "~icons/ph/playlist-fill";
import IconPlus from "~icons/ph/plus-bold";

import Plate from "~/components/ui/plate";
import { topLayer, useNavigation } from "~/hooks/navigation";
import { t } from "~/lib/i18n";
import { pickChange, playlistSlots, type Slot } from "~/lib/library/slots";
import type { Playlist, SongRef } from "~/lib/library/types";
import { popup } from "~/lib/popup";
import { notify } from "~/lib/toast";
import { collectionsStore, keyOf } from "~/stores/collections";
import { libraryStore } from "~/stores/library";

import { choose, Dialog, TextField } from "./dialog";

export const songCount = (count: number) => t(count === 1 ? "sing.songCount.one" : "sing.songCount.other", { count });

interface NameOptions {
  rename?: Playlist;
  initial?: SongRef[];
}

export function namePlaylist(options: NameOptions = {}) {
  const layer = topLayer() + 1;
  return popup.show<string>({
    backdrop: "panel",
    render: (resolve) => <NameDialog {...options} layer={layer} resolve={resolve} />,
  });
}

function NameDialog(props: NameOptions & { layer: number; resolve: (id: string | null) => void }) {
  const [name, setName] = createSignal(() => props.rename?.name ?? "");
  const [invalid, setInvalid] = createSignal<"playlists.emptyName" | "playlists.invalidName">();
  const [editing, setEditing] = createSignal(true);
  const back = () => props.resolve(null);
  const submit = () => {
    const value = name().trim();
    const id = props.rename
      ? collectionsStore.rename(props.rename.id, value) && props.rename.id
      : collectionsStore.create(value, props.initial);
    if (id) props.resolve(id);
    else {
      setInvalid(value ? "playlists.invalidName" : "playlists.emptyName");
      setEditing(true);
    }
  };
  useNavigation(() => ({
    layer: props.layer,
    actions: {
      back,
      up: () => setEditing(true),
      down: () => setEditing(false),
      confirm: { up: submit },
    },
  }));
  return (
    <Dialog title={t(props.rename ? "playlists.rename" : "playlists.new")} back={back}>
      <TextField
        active={editing()}
        layer={props.layer}
        value={name()}
        label={t("playlists.name")}
        maxLength={PLAYLIST_NAME_MAX_LENGTH}
        onEdit={() => setEditing(true)}
        onDone={() => setEditing(false)}
        onChange={(value) => {
          setName(value);
          setInvalid(undefined);
        }}
      />
      <Show when={invalid()}>{(message) => <p class="font-bold text-yellow-300">{t(message())}</p>}</Show>
      <Plate
        as="button"
        size="sm"
        gradient="gradient-sing"
        class="h-14"
        selected={!editing()}
        contentClass="flex items-center justify-center text-xl font-bold"
        onClick={submit}
      >
        {t(
          props.rename ? "playlists.save" : props.initial?.length === 1 ? "playlists.createAndAdd" : "playlists.create",
        )}
      </Plate>
    </Dialog>
  );
}

const position = (playlist: Playlist, key: string) => playlist.songs.findIndex((song) => keyOf(song) === key);

/** A single decision from the browser. Multi-selection lives in the playlist editor, not in this dialog. */
export function pickPlaylist(ref: SongRef) {
  void pick({ ...ref });
}

async function pick(ref: SongRef) {
  const key = keyOf(ref);
  // What each row offered: a phone may change the playlist while the dialog is open.
  const members = new Set(
    collectionsStore
      .playlists()
      .filter((playlist) => position(playlist, key) >= 0)
      .map((playlist) => playlist.id),
  );
  const id = await choose({
    title: t("playlists.saveSong"),
    description: `${ref.title} · ${ref.artist}`,
    items: [
      ...collectionsStore.playlists().map((playlist) => {
        const member = members.has(playlist.id);
        return {
          id: playlist.id,
          label: playlist.name,
          icon: member ? IconCheck : IconPlus,
          hint: member ? t("common.remove") : t("playlists.add"),
        };
      }),
      { id: "new", label: t("playlists.new"), icon: IconList },
    ],
  });
  if (!id) return;
  if (id === "new") {
    if (await namePlaylist({ initial: [ref] })) notify({ intent: "success", message: t("playlists.added") });
    return;
  }
  const playlist = collectionsStore.playlist(id);
  if (!playlist) return;
  const index = position(playlist, key);
  const change = pickChange(members.has(id), index);
  if (change === "remove") collectionsStore.removeAt(id, index);
  if (change === "add") collectionsStore.add(id, [ref]);
  // Nothing to say when a phone already did what the row offered.
  if (change) notify({ intent: "success", message: t(change === "remove" ? "playlists.removed" : "playlists.added") });
}

/** "6 songs · 5 local · 1 USDB", or how many can play when some can't. */
export function slotSummary(slots: Slot[]) {
  const count = songCount(slots.length);
  const playable = slots.filter((slot) => slot.available).length;
  if (playable < slots.length) return `${count} · ${t("playlists.playable", { count: playable })}`;
  const local = slots.filter((slot) => slot.ref.source === "local").length;
  return [
    count,
    local && t("playlists.localSongs", { count: local }),
    slots.length - local && `${slots.length - local} USDB`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export const playlistSummary = (playlist: Playlist) => slotSummary(playlistSlots(playlist, libraryStore));
