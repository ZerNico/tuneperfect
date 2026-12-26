const OUTCOME = ["worked", "failed"] as const;

/**
 * Everything the game counts, with the values it may have. The API keeps one number per day, event, value and version.
 * Released games send these: add new ones, never remove or rename one.
 */
export const COUNTS = {
  /** `with-error`: the first error of a start, so one player with a hundred errors counts once. */
  "game.start": ["all", "with-error"],
  "songs.local": OUTCOME,
  "songs.online": OUTCOME,
  /** Background videos of local songs. The song goes on without a broken one. */
  "videos.play": OUTCOME,
  "microphones.open": OUTCOME,
  /** Wired microphones that stayed connected for a whole song. */
  "microphones.stay": OUTCOME,
  "phones.connect": OUTCOME,
  "phones.microphone": ["worked", "failed", "denied"],
  /** Phones that kept sending for a whole song. */
  "phones.stay": OUTCOME,
  "scores.upload": OUTCOME,
  "updates.install": OUTCOME,
} as const;

type Counts = typeof COUNTS;
export type CountEvent = keyof Counts;
/** `[event, value]`, only combinations that exist. */
export type CountKey = { [Event in CountEvent]: [event: Event, value: Counts[Event][number]] }[CountEvent];

export const isCount = (event: string, value: string): boolean =>
  Object.hasOwn(COUNTS, event) && (COUNTS[event as CountEvent] as readonly string[]).includes(value);

/** What a game sends to the API's `telemetry.count`. */
export interface GameCounts {
  version: string;
  counts: { event: string; value: string; count: number }[];
}

/** Per event and request. A game sends about once per song, so more than this isn't a game. */
export const MAX_COUNT = 50;
export const MAX_COUNTS = 60;
