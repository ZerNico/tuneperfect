import { getRouteApi, useNavigate } from "@tanstack/solid-router";
import { playlistSource } from "@tuneperfect/webrtc/contracts/game";
import { createMemo, createSignal, Show, untrack } from "solid-js";
import IconCards from "~icons/ph/cards-fill";
import IconExport from "~icons/ph/export-fill";
import IconCopy from "~icons/ph/files-fill";
import IconQueue from "~icons/ph/list-plus-bold";
import IconMedley from "~icons/ph/music-notes-fill";
import IconEdit from "~icons/ph/pencil-simple-fill";
import IconPlay from "~icons/ph/play-fill";
import IconList from "~icons/ph/playlist-fill";
import IconPlus from "~icons/ph/plus-bold";
import IconShuffle from "~icons/ph/shuffle-fill";
import IconSpinner from "~icons/ph/spinner-gap-bold";
import IconDelete from "~icons/ph/trash-fill";

import KeyHints from "~/components/key-hints";
import { type Choice, choose } from "~/components/playlists/dialog";
import { PlaylistEditor } from "~/components/playlists/editor";
import { PlaylistOverview } from "~/components/playlists/overview";
import { namePlaylist, songCount } from "~/components/playlists/picker";
import { exportPlaylist, importPlaylist } from "~/components/playlists/share";
import { useNavigation } from "~/hooks/navigation";
import { useQueueActions } from "~/hooks/queue-actions";
import { t } from "~/lib/i18n";
import type { Playlist, SongPool } from "~/lib/library/types";
import { playlistQueueRefs, queuePlaylist } from "~/lib/queue/playlist";
import { useRemoteQueueStart } from "~/lib/queue/remote-start";
import { playSound } from "~/lib/sound";
import { notify } from "~/lib/toast";
import { toShuffled } from "~/lib/utils/array";
import { collectionsStore } from "~/stores/collections";
import { queueStore } from "~/stores/queue-state";

const route = getRouteApi("/sing/playlists");

// Keep the last playlist focused when returning to the overview.
let lastPlaylist: string | undefined;

export default function PlaylistsScreen() {
  const search = route.useSearch();
  const navigate = useNavigate();
  const queue = useQueueActions();
  useRemoteQueueStart({ loading: queue.loading, next: queue.next, medley: queue.playMedley });
  const current = createMemo(() => collectionsStore.playlist(search().id ?? ""));
  // Which way the last playlist switch went, for the slide.
  const [slide, setSlide] = createSignal(0);
  const select = (id?: string, direction = 0) => {
    lastPlaylist = id ?? search().id ?? lastPlaylist;
    setSlide(direction);
    void navigate({ to: "/sing/playlists", search: { id, from: search().from }, replace: true });
  };
  const back = () => void navigate({ to: search().from === "settings" ? "/settings" : "/sing" });
  const step = (direction: -1 | 1) => {
    const lists = collectionsStore.playlists();
    const index = lists.findIndex((list) => list.id === search().id);
    const next = lists[(index + direction + lists.length) % lists.length];
    if (!next || next.id === search().id) return;
    select(next.id, direction);
    playSound("select");
  };
  const create = async () => {
    const id = await namePlaylist();
    if (id) select(id);
  };
  const importFile = async () => {
    const id = await importPlaylist();
    if (id) select(id);
  };

  async function play(playlist: Playlist) {
    const ready = playlistQueueRefs(playlist);
    if (!ready.length) return notify({ intent: "info", message: t("playlists.nothingPlayable") });
    const local = ready.filter((ref) => ref.source === "local").length;
    const action = await choose({
      title: t("playlists.playTitle", { name: playlist.name }),
      items: [
        { id: "sing", label: t("playlists.singPlaylist"), icon: IconPlay, hint: songCount(ready.length) },
        {
          id: "medley",
          label: t("queue.playMedley"),
          icon: IconMedley,
          hint: t("playlists.localSongs", { count: local }),
        },
        { id: "shuffle", label: t("playlists.shuffle"), icon: IconShuffle },
      ],
    });
    // A phone may have changed the playlist while the dialog was open. Play what it holds now.
    const now = collectionsStore.playlist(playlist.id);
    if (!action || !now) return;
    const songs = playlistQueueRefs(now);
    const medley = songs.filter((ref) => ref.source === "local").length;
    // A round started here comes back to the screen it started from.
    lastPlaylist = playlist.id;
    const origin = { to: "/sing/playlists" as const, search: { id: search().id, from: search().from } };
    if ((action === "sing" || action === "shuffle") && songs.length) {
      void queue.start(now.name, action === "shuffle" ? toShuffled(songs) : songs, origin);
    }
    if (action === "medley") {
      if (medley >= 2) void queue.playlistMedley(now.songs, origin);
      else notify({ intent: "info", message: t("playlists.medleyLocal") });
    }
  }

  /** The whole playlist's actions. Returns `extra` choices for the caller to handle. */
  async function options(playlist: Playlist, extra: Choice[] = []) {
    const editing = !!search().id;
    const action = await choose({
      title: playlist.name,
      items: [
        ...(editing ? [{ id: "new", label: t("playlists.new"), icon: IconPlus }] : []),
        { id: "rename", label: t("playlists.rename"), icon: IconEdit },
        { id: "copy", label: t("playlists.copy"), icon: IconCopy },
        ...(playlist.songs.length
          ? [
              {
                id: "enqueue",
                label: t("playlists.queueAll"),
                icon: IconQueue,
                hint: songCount(playlistQueueRefs(playlist).length),
              },
              { id: "browse", label: t("playlists.browse"), icon: IconCards },
              { id: "export", label: t("playlists.export"), icon: IconExport, hint: ".upl · .m3u8" },
            ]
          : []),
        { id: "queue", label: t("playlists.viewQueue"), hint: String(queueStore.count()), icon: IconList },
        ...extra,
        { id: "delete", label: t("playlists.delete"), icon: IconDelete },
      ],
    });
    if (action === "new") void create();
    // A phone may have changed (or deleted) the playlist while the dialog was open. Act on what it holds now.
    const now = collectionsStore.playlist(playlist.id);
    if (action === "rename" && now) void namePlaylist({ rename: now });
    if (action === "copy" && now) {
      const id = await namePlaylist({ initial: now.songs });
      if (id) select(id);
    }
    if (action === "enqueue") {
      const queued = queuePlaylist(playlist.id);
      if (queued)
        notify(
          !queued.playable
            ? { intent: "info", message: t("playlists.nothingPlayable") }
            : queued.added
              ? { intent: "success", message: t("playlists.queuedCount", { count: queued.added }) }
              : { intent: "info", message: t("playlists.allQueued") },
        );
    }
    if (action === "browse" && now) {
      collectionsStore.setPool(playlistSource(playlist.id) as SongPool);
      void navigate({ to: "/sing" });
    }
    if (action === "queue") queue.open();
    if (action === "export" && now) void exportPlaylist(now);
    if (action === "delete") {
      const result = await choose({
        title: t("playlists.deleteTitle"),
        description: t("playlists.deleteDetails", { name: playlist.name }),
        items: [
          { id: "cancel", label: t("common.keyHints.back") },
          { id: "delete", label: t("playlists.delete"), icon: IconDelete },
        ],
      });
      if (result === "delete") {
        collectionsStore.remove(playlist.id);
        if (editing) select();
      }
    }
    return extra.some((choice) => choice.id === action) ? (action ?? undefined) : undefined;
  }

  // Checking a playlist's first song can take a moment. Back stops it and leaves the screen it was started from.
  const leave = () => {
    if (!search().id) return back();
    // The editor and the overview are one route: the load wouldn't notice the screen changed.
    queue.cancel();
    select();
  };
  useNavigation(() => ({ layer: 1, enabled: queue.loading(), actions: { back: leave } }));
  return (
    <>
      <Show
        when={current()?.id}
        keyed
        fallback={
          <PlaylistOverview
            initialId={lastPlaylist}
            open={(id) => select(id)}
            back={back}
            create={create}
            importFile={importFile}
            play={play}
            options={(playlist) => void options(playlist)}
          />
        }
      >
        {(id) => (
          <PlaylistEditor
            playlist={collectionsStore.playlist(id)!}
            slide={untrack(slide)}
            select={select}
            step={step}
            play={play}
            options={options}
          />
        )}
      </Show>
      <Show when={queue.loading()}>
        <div class="fixed inset-0 z-10 flex items-center justify-center bg-black/55 backdrop-blur-md">
          <button
            type="button"
            class="flex cursor-pointer items-center gap-4 rounded-2xl glass px-8 py-5 text-2xl font-bold"
            onClick={leave}
          >
            <IconSpinner class="animate-spin" />
            {t("library.checking")}
            <KeyHints hints={["back"]} />
          </button>
        </div>
      </Show>
    </>
  );
}
