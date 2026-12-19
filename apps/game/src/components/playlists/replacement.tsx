import { createSignal, onSettled, Show } from "solid-js";
import IconSpinner from "~icons/ph/spinner-gap-bold";

import Plate from "~/components/ui/plate";
import { createListNavigation } from "~/hooks/list-navigation";
import { topLayer } from "~/hooks/navigation";
import { t } from "~/lib/i18n";
import type { LibraryEntry, SongRef } from "~/lib/library/types";
import { popup } from "~/lib/popup";
import { libraryStore } from "~/stores/library";

import { Dialog } from "./dialog";
import { SongLabel } from "./rows";
import { SongSearch } from "./search";

/** Never writes to a playlist or queue. The caller owns the target slot and checks it after awaiting. */
export async function findReplacement(ref: SongRef): Promise<SongRef | undefined> {
  const layer = topLayer() + 1;
  const original = { ...ref };
  const result = await popup.show<SongRef>({
    render: (resolve) => (
      <SongSearch
        original={original}
        layer={layer}
        back={() => resolve(null)}
        select={async (entry) => {
          const replacement = await popup.show<SongRef>({
            backdrop: "panel",
            render: (done) => <CheckVersion original={original} entry={entry} layer={layer + 1} resolve={done} />,
          });
          if (replacement) resolve(replacement);
        }}
      />
    ),
  });
  return result ?? undefined;
}

function CheckVersion(props: {
  original: SongRef;
  entry: LibraryEntry;
  layer: number;
  resolve: (ref: SongRef | null) => void;
}) {
  const [state, setState] = createSignal<"checking" | "ready" | "failed">("checking");
  const back = () => props.resolve(null);
  onSettled(() => {
    let cancelled = false;
    // load checks the returned chart ID, voices and playback source. No prefetch while searching.
    void libraryStore.load(props.entry).then(
      () => {
        if (!cancelled) setState("ready");
      },
      () => {
        if (!cancelled) setState("failed");
      },
    );
    return () => {
      cancelled = true;
    };
  });
  const valid = () => {
    const current = libraryStore.resolve(props.entry.ref);
    return (
      state() === "ready" &&
      current &&
      libraryStore.playable(current) &&
      current.online?.usdbMtime === props.entry.online?.usdbMtime
    );
  };
  const confirm = () => {
    if (valid()) props.resolve(props.entry.ref);
  };
  const buttons = createListNavigation({
    get count() {
      return valid() ? 2 : 1;
    },
    get layer() {
      return props.layer;
    },
    keys: ["left", "right"],
    actions: { back },
    onActivate: (index) => (index === 1 ? confirm() : back()),
  });
  return (
    <Dialog title={t("playlists.replaceTitle")} back={back}>
      <p class="truncate text-xl text-white/75">
        {props.original.title} · {props.original.artist}
      </p>
      <div class="flex h-19 items-center gap-3 rounded-xl bg-white/10 px-4">
        <SongLabel song={props.entry.ref} entry={props.entry} />
      </div>
      <div class="flex items-center gap-3 text-xl font-bold">
        <Show
          when={state() === "checking"}
          fallback={valid() ? t("playlists.onlyHere") : t("playlists.invalidVersion")}
        >
          <IconSpinner class="animate-spin" />
          {t("playlists.checking")}
        </Show>
      </div>
      <div class="flex gap-3">
        <Plate
          as="button"
          class="h-14 grow"
          size="sm"
          gradient="gradient-sing"
          contentClass="grid place-items-center text-xl font-bold"
          selected={buttons.isSelected(0)}
          onClick={back}
          onMouseEnter={() => buttons.set(0)}
        >
          {t("common.keyHints.back")}
        </Plate>
        <Show when={valid()}>
          <Plate
            as="button"
            class="h-14 grow"
            size="sm"
            gradient="gradient-sing"
            contentClass="grid place-items-center text-xl font-bold"
            selected={buttons.isSelected(1)}
            onClick={confirm}
            onMouseEnter={() => buttons.set(1)}
          >
            {t("playlists.replace")}
          </Plate>
        </Show>
      </div>
    </Dialog>
  );
}
