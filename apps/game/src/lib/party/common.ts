import { t } from "~/lib/i18n";
import { canSingOnPhone, duelSpots, singerSpots, spotSelection } from "~/lib/phone-mic/spots";
import { notify } from "~/lib/toast";
import type { User } from "~/lib/types";
import { isLocalSong, type LocalSong } from "~/lib/ultrastar/song";
import { getRoundTotalScores } from "~/lib/utils/score";
import { lobbyStore } from "~/stores/lobby";
import { type PlayerSelection, roundStore } from "~/stores/round";
import { songsStore } from "~/stores/songs";

/** Party modes, keyed like their `party.*` translations. */
export type PartyMode = "versus" | "ticTacToe";
/** The side determines colour and jokers, not the physical microphone. */
export type DuelSlot = 0 | 1;

/** Songs party modes play: a single voice, so both players sing the same part. */
export function partySongs(): LocalSong[] {
  return songsStore.songs().filter((song) => song.voiceCount === 1);
}

/** Everyone who can join a party game: the lobby's online users and the local players added to it. */
export function partyUsers(lobbyUsers: User[] | undefined): User[] {
  return [...(lobbyUsers ?? []), ...lobbyStore.localPlayersInLobby()];
}

/** Checks what every party mode needs to start (players, two player spots, songs); tells the user what's missing. */
export function validatePartyStart(users: User[], mode: PartyMode): boolean {
  const error =
    users.length < 2
      ? t(`party.${mode}.notEnoughPlayers`)
      : singerSpots().length < 2
        ? t(`party.${mode}.microphoneRequired`)
        : partySongs().length === 0
          ? t(`party.${mode}.noSongs`)
          : null;

  if (error) {
    notify({ message: error, intent: "error" });
    return false;
  }
  if (mode === "versus") {
    // Every pair meets, so test the pair requiring the most wired microphones.
    const [a, b] = users.toSorted((a, b) => Number(canSingOnPhone(a)) - Number(canSingOnPhone(b)));
    return !!a && !!b && !!buildDuelPlayers(a, b, mode);
  }
  return true;
}

/** The colour of a duel side: its player spot's colour, or sky/red when there's no such spot. */
export function slotColor(slot: DuelSlot): string {
  return singerSpots()[slot]?.color ?? (slot === 0 ? "sky" : "red");
}

/** Keep the two sides in order even when only one singer can use a phone. */
export function buildDuelPlayers(a: User, b: User, mode: PartyMode): PlayerSelection[] | null {
  const spots = singerSpots();
  if (spots.length < 2) {
    notify({ message: t(`party.${mode}.microphoneRequired`), intent: "error" });
    return null;
  }
  const pair = duelSpots(spots, a, b);
  if (!pair) {
    const stuck = [a, b].filter((user) => !canSingOnPhone(user)).map((user) => user.username ?? "?");
    notify({
      message:
        stuck.length > 1
          ? t("party.needMicrophones", { names: stuck.join(", ") })
          : t("party.needsMicrophone", { name: stuck[0] ?? "?" }),
      intent: "error",
    });
    return null;
  }
  const first = spotSelection(pair[0], a, 0, spots[0]?.color);
  const second = spotSelection(pair[1], b, 0, spots[1]?.color);
  return first && second ? [first, second] : null;
}

type RoundResult = ReturnType<typeof roundStore.results>[number];

export type DuelResult =
  /** The song couldn't be played (or the result is unusable): no winner, the song should be replaced. */
  | { kind: "failed"; song: LocalSong | null }
  | { kind: "scored"; song: LocalSong; players: [User, User]; scores: [number, number] };

/** Reads a duel's round result: both players' total scores, or `failed` when the round produced none. */
export function readDuelResult(result: RoundResult): DuelResult {
  const song = result.song.song;
  if (!isLocalSong(song)) return { kind: "failed", song: null };

  const voice = song.voices[0];
  const [a, b] = result.song.players;
  // A failed round (see `failRound`) records no scores.
  if (!voice || !a || !b || result.scores.length !== 2) return { kind: "failed", song };

  const [scoreA = 0, scoreB = 0] = getRoundTotalScores(result.scores, voice);
  return { kind: "scored", song, players: [a.player, b.player], scores: [scoreA, scoreB] };
}

/**
 * The result of the last duel that returned to `returnTo`, or null when there is none. Clears the round, so a
 * result is only ever processed once (loaders run again, e.g. when coming back from the settings).
 */
export function takeDuelResult(returnTo: "/party/versus" | "/party/tic-tac-toe"): DuelResult | null {
  if (roundStore.settings()?.returnTo !== returnTo) return null;

  // The reset only shows after the flush: a second call before it must not see the same results again.
  const results = roundStore.results();
  if (results === takenResults) return null;
  takenResults = results;

  const result = results.at(-1);
  roundStore.reset();
  return result ? readDuelResult(result) : null;
}

let takenResults: unknown;
