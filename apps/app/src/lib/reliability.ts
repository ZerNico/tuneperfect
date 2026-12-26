export interface Outcomes {
  worked: number;
  failed: number;
}

export interface Reliability extends Outcomes {
  event: string;
  before: Outcomes;
}

/** Below this, one failure more or less changes the rate too much to say anything. */
export const MIN_TRIES = 30;
const GOOD = 0.9;
/** Getting worse by this much is worth a look even when most still works. */
const DROP = 0.05;

/** The share that worked, or `null` with too few tries. */
export function rate({ worked, failed }: Outcomes): number | null {
  const tries = worked + failed;
  return tries >= MIN_TRIES ? worked / tries : null;
}

/** The worst first, and what has too few tries last. */
export function sortReliability(rows: readonly Reliability[]): Reliability[] {
  return rows.toSorted((a, b) => (rate(a) ?? 2) - (rate(b) ?? 2) || b.failed - a.failed);
}

/** What works too rarely, or clearly less often than in the period before. */
export function attention(rows: readonly Reliability[]): Reliability[] {
  return sortReliability(rows).filter((row) => {
    const now = rate(row);
    if (now === null) return false;
    const before = rate(row.before);
    return now < GOOD || (before !== null && before - now >= DROP);
  });
}
