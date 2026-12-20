import { useNavigate } from "@tanstack/solid-router";
import { createSignal, onCleanup } from "solid-js";

import { confirmMedley, confirmNewSession, showQueue } from "~/components/queue/manager";
import { t } from "~/lib/i18n";
import type { SongRef } from "~/lib/library/types";
import { hasPhoneSlots, singerSpots } from "~/lib/phone-mic/spots";
import { seatedLineup } from "~/lib/queue/lineup";
import type { QueueItem, QueueOrigin } from "~/lib/queue/session";
import { notify } from "~/lib/toast";
import type { Song } from "~/lib/ultrastar/song";
import { libraryStore } from "~/stores/library";
import { queueStore } from "~/stores/queue-state";
import { medleyRound, roundStore, useRoundActions } from "~/stores/round";
import { selectionStore } from "~/stores/selection";

export function checkSpots() {
  if (singerSpots().length) return true;
  notify({ message: t(hasPhoneSlots() ? "home.phonesNeedLobby" : "home.microphoneRequired"), intent: "error" });
  return false;
}

export function useQueueActions() {
  const navigate = useNavigate();
  const { startRound, returnRound } = useRoundActions();
  const [loading, setLoading] = createSignal(false);
  let busy = false;
  let disposed = false;
  // Bumped by `cancel`: a load that finishes after it doesn't go on to singer selection.
  let attempt = 0;
  // A new session's first song is loading: cancelling it also puts the previous queue back.
  let starting = false;
  // The latest start: an older one finishing late never touches the queue a newer start made.
  let starts = 0;
  onCleanup(() => {
    disposed = true;
  });

  function leave() {
    const id = roundStore.settings()?.queueItemId;
    if (id) queueStore.leave(id);
  }
  function finish() {
    // Back also cancels a pending Next song load, before the route has finished leaving.
    disposed = true;
    leave();
    returnRound();
  }
  /** Starts the round the TV confirmed in singer selection. Vacated spots are forgotten. */
  function play(item: QueueItem, songs: Song[]) {
    const song = songs[0];
    if (!song || songs.length !== (item.medley?.length ?? 1)) return false;
    const { lineup, singers, players } = queueStore.lineupFor(item, song);
    if (!players.length || queueStore.nextNow() !== item) return false;
    if (!queueStore.play(item.id, seatedLineup(lineup, singers))) return false;
    try {
      startRound({
        songs: item.medley ? medleyRound(songs, players, "short") : [{ song, players, mode: "single", length: "full" }],
        returnTo: queueStore.state().returnTo,
        queueItemId: item.id,
      });
      return true;
    } catch {
      queueStore.leave(item.id, true);
      if (item.ref) libraryStore.markFailed(item.ref);
      notify({ message: t("game.songFailed"), intent: "error" });
      return false;
    }
  }
  /** "cancelled" when Back (or leaving the screen) stopped the load. */
  async function prepare(item: QueueItem) {
    if (busy || disposed || !checkSpots()) return;
    busy = true;
    setLoading(true);
    const run = ++attempt;
    const cancelled = () => disposed || run !== attempt;
    try {
      const songs = await queueStore.load(item);
      if (cancelled() || queueStore.next()?.id !== item.id) {
        if (item.medley) queueStore.cancelMedley(item.id);
        return cancelled() ? "cancelled" : undefined;
      }
      const current = queueStore.next()!;
      leave();
      selectionStore.set(songs, current.medley ? "medley" : "single", current.id, queueStore.state().returnTo);
      await navigate({ to: "/sing/select" });
    } catch {
      if (item.medley) queueStore.cancelMedley(item.id);
      if (cancelled()) return "cancelled";
      if (item.ref) libraryStore.markFailed(item.ref);
      notify({ message: t("game.songFailed"), intent: "error" });
    } finally {
      if (run === attempt) {
        busy = false;
        if (!disposed) setLoading(false);
      }
    }
  }
  /** Back while a song loads on a screen that stays open (e.g. a playlist's editor back to the overview). */
  function cancel() {
    attempt++;
    // Play works again right away: the stopped load finishes on its own.
    busy = false;
    setLoading(false);
    if (starting) queueStore.cancelBegin();
  }
  /** Always through singer selection, prefilled with the song's own singers or the last ones. */
  function next() {
    const item = queueStore.next();
    if (item) return prepare(item);
  }
  async function start(name: string, refs: SongRef[], returnTo: QueueOrigin) {
    if (!checkSpots() || busy) return;
    if (!refs.some(queueStore.available)) {
      notify({ message: t("queue.unavailable"), intent: "error" });
      return;
    }
    if (queueStore.count() && !(await confirmNewSession())) return;
    if (disposed || busy || !checkSpots()) return;
    const item = queueStore.begin(name, refs, returnTo);
    if (!item) return;
    // Back during the first song's load (or leaving the screen) puts the queue back as it was.
    const run = ++starts;
    starting = true;
    const result = await prepare(item);
    if (run !== starts) return;
    starting = false;
    if (result === "cancelled") queueStore.cancelBegin();
  }
  async function playMedley() {
    if (busy || disposed) return;
    const songs = queueStore.medleySongs();
    if (songs.length < 2) return notify({ intent: "info", message: t("queue.localOnly") });
    const skipped = queueStore.count() - songs.length;
    if (skipped && !(await confirmMedley(songs.length, skipped))) return;
    if (disposed || busy || !checkSpots()) return;
    const staged = queueStore.stageMedley(songs);
    if (!staged) return notify({ intent: "warning", message: t("queue.changed") });
    await prepare(staged);
  }
  // Playlists are saved lists, not the live queue. Play a snapshot without replacing it.
  async function playlistMedley(refs: SongRef[], origin: QueueOrigin) {
    const songs = refs.flatMap((ref) => {
      const entry = libraryStore.resolve(ref);
      return entry?.local && libraryStore.playable(entry) ? [entry.local] : [];
    });
    if (songs.length < 2 || busy || disposed) return;
    if (refs.length !== songs.length && !(await confirmMedley(songs.length, refs.length - songs.length, true))) return;
    // A queue song may have started loading while the dialog was open.
    if (disposed || busy || !checkSpots()) return;
    selectionStore.set(songs, "medley", undefined, origin);
    void navigate({ to: "/sing/select" });
  }
  /** `afterRound`: opened from the score screen, where the next song is one press away. */
  function open(afterRound = false) {
    if (busy) return;
    void showQueue(afterRound).then((choice) => {
      if (disposed) return;
      if (choice === "play") void next();
      if (choice === "medley") void playMedley();
    });
  }
  return { start, open, playlistMedley, playMedley, next, play, finish, cancel, loading };
}
