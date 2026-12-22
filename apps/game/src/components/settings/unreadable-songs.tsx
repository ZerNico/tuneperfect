import { createMemo, Errored, For, Loading, Show } from "solid-js";
import IconWarning from "~icons/ph/warning-fill";

import Panel from "~/components/ui/panel";
import { t } from "~/lib/i18n";
import { native } from "~/lib/native/client";
import { songsStore } from "~/stores/songs";

/** Songs listed by name. The log has them all. */
const MAX_LISTED = 6;

/** The songs in a folder that couldn't be read, asked for again whenever the library changes. */
function createUnreadableSongs(path: () => string) {
  return createMemo(async () => {
    songsStore.localSongs.get(path());
    return native.songs.unreadable({ path: path() });
  });
}

/** How many songs a folder has, and how many couldn't be read. */
export function FolderSongCount(props: { path: string }) {
  const unreadable = createUnreadableSongs(() => props.path);

  return (
    <Show when={songsStore.localSongs.get(props.path)}>
      {(songs) => (
        <>
          {songs().length} {t("sing.songs")}
          <Errored fallback={null}>
            <Loading fallback={null}>
              <Show when={unreadable().length}>
                {(count) => (
                  <span class="text-yellow-300">
                    {" · "}
                    {t("settings.sections.songs.unreadableCount", { count: count() })}
                  </span>
                )}
              </Show>
            </Loading>
          </Errored>
        </>
      )}
    </Show>
  );
}

/** Which songs of a folder are missing from the library, and why. Nothing when all could be read. */
export function UnreadableSongList(props: { path: string }) {
  const unreadable = createUnreadableSongs(() => props.path);
  /** The song's folder and file name: many files are just called `song.txt`. */
  const shortName = (file: string) => file.split(/[\\/]/).slice(-2).join(" / ");

  return (
    <Errored fallback={null}>
      <Loading fallback={null}>
        <Show when={unreadable().length}>
          {(count) => (
            <Panel class="mt-6 flex flex-col gap-3 p-6" surface="rounded-[0.8cqw] bg-white/6">
              <div class="flex items-center gap-3 text-xl font-bold">
                <IconWarning class="shrink-0 text-yellow-300" />
                {t("settings.sections.songs.unreadable", { count: count() })}
              </div>
              <ul class="flex flex-col gap-2">
                <For each={unreadable().slice(0, MAX_LISTED)}>
                  {(song) => (
                    <li class="min-w-0">
                      <div class="truncate font-semibold">{shortName(song.path)}</div>
                      <div class="truncate text-sm text-white/70">{song.reason}</div>
                    </li>
                  )}
                </For>
              </ul>
              <Show when={count() > MAX_LISTED}>
                <div class="text-sm font-semibold text-white/70">
                  {t("settings.sections.songs.unreadableMore", { count: count() - MAX_LISTED })}
                </div>
              </Show>
            </Panel>
          )}
        </Show>
      </Loading>
    </Errored>
  );
}
