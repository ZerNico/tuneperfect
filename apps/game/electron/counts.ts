import { type CountKey, type GameCounts, MAX_COUNT, MAX_COUNTS } from "@tuneperfect/telemetry";

import { isRefusal } from "./error-reports";

/** Everything a song counts when it ends goes out in one request. */
const COLLECT_MS = 10_000;

export interface CountsOptions {
  version: string;
  /** Whether the player shares usage; `undefined` as long as they weren't asked. */
  sharing: () => Promise<boolean | undefined>;
  send: (counts: GameCounts) => Promise<unknown>;
}

/** Adds up what happened and sends the numbers now and then, only for players who agreed. Nothing waits for it. */
export function createCounts({ version, sharing, send }: CountsOptions) {
  let waiting = new Map<string, GameCounts["counts"][number]>();
  let timer: NodeJS.Timeout | undefined;
  let sending: Promise<void> | undefined;

  const put = (event: string, value: string, count: number) => {
    const key = `${event} ${value}`;
    waiting.set(key, { event, value, count: Math.min(MAX_COUNT, count + (waiting.get(key)?.count ?? 0)) });
  };

  const deliver = async () => {
    const share = await sharing();
    if (share === undefined || waiting.size === 0) return;
    const batch = [...waiting.values()].slice(0, MAX_COUNTS);
    waiting = new Map();
    if (!share) return;
    try {
      await send({ version, counts: batch });
    } catch (error) {
      // Offline: they go with the next ones.
      if (!isRefusal(error)) for (const { event, value, count } of batch) put(event, value, count);
    }
  };

  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    return (sending ??= deliver()
      .catch(() => {})
      .finally(() => {
        sending = undefined;
      }));
  };

  return {
    flush,
    count(...[event, value]: CountKey) {
      put(event, value, 1);
      timer ??= setTimeout(() => void flush(), COLLECT_MS);
    },
  };
}

export type Counts = ReturnType<typeof createCounts>;
