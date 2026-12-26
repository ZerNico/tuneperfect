/** Kept while the player hasn't answered yet or there's no connection. */
const MAX_WAITING = 50;

export interface ReportQueueOptions<Report> {
  /** Whether the player shares errors; `undefined` as long as they weren't asked. */
  sharing: () => boolean | undefined | Promise<boolean | undefined>;
  send: (report: Report) => Promise<unknown>;
}

/** The API answered, and said no. */
export const isRefusal = (error: unknown) => {
  const status = (error as { status?: unknown } | null | undefined)?.status;
  return typeof status === "number" && status >= 400 && status < 500;
};

/** Sends reports one after the other, only for players who agreed. It never throws. */
export function createReportQueue<Report>({ sharing, send }: ReportQueueOptions<Report>) {
  let waiting: Report[] = [];
  let sending: Promise<void> | undefined;

  const deliver = async () => {
    while (waiting.length > 0) {
      const share = await sharing();
      if (share === undefined) return;
      if (!share) {
        waiting = [];
        return;
      }
      const next = waiting[0]!;
      try {
        await send(next);
      } catch (error) {
        // Refused, it would be again. Without an answer (offline) it waits for the next error.
        if (!isRefusal(error)) return;
      }
      waiting = waiting.filter((report) => report !== next);
    }
  };

  /** Sends what's waiting, e.g. once the player has answered. */
  const flush = () =>
    (sending ??= deliver()
      .catch(() => {})
      .finally(() => {
        sending = undefined;
      }));

  return {
    flush,
    add(report: Report) {
      if (waiting.length < MAX_WAITING) waiting.push(report);
      return flush();
    },
  };
}
