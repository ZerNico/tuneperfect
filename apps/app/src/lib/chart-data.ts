const DAY_MS = 24 * 60 * 60 * 1000;

const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);

/** The last `days` days, today included. The API counts in UTC days. */
export function lastDays(days: number, now = Date.now()) {
  return { from: isoDay(now - (days - 1) * DAY_MS), to: isoDay(now) };
}

export interface Point {
  date: Date;
  now: number;
  before: number;
}

/** From here on, one point is a week: weekends would only be noise. */
const WEEKLY_FROM = 100;
export const isWeekly = (days: number) => days >= WEEKLY_FROM;

/** One point per day or week. A week that isn't over yet is left out, it would look like a drop. */
export function toPoints(from: string, { now, before }: { now: number[]; before: number[] }): Point[] {
  const size = isWeekly(now.length) ? 7 : 1;
  const sum = (values: number[], index: number) =>
    values.slice(index * size, (index + 1) * size).reduce((total, value) => total + value, 0);
  return Array.from({ length: Math.floor(now.length / size) }, (_, index) => ({
    date: new Date(Date.parse(from) + index * size * DAY_MS),
    now: sum(now, index),
    before: sum(before, index),
  }));
}

/** A round step with at most four lines, and the top one. */
export function scaleFor(highest: number) {
  let step = 1;
  for (let factor = 1; ; factor *= 10) {
    const fits = [1, 2, 5].find((base) => highest / (base * factor) <= 4);
    if (fits) {
      step = fits * factor;
      break;
    }
  }
  return { step, top: Math.max(step, Math.ceil(highest / step) * step) };
}

/** At most `count` evenly spaced points for the labels below, the first one included. */
export function labelled(points: readonly Point[], count: number): Date[] {
  const every = Math.max(1, Math.ceil(points.length / count));
  return points.filter((_, index) => index % every === 0).map((point) => point.date);
}

/** The change in percent, or `null` when there's nothing to compare with. */
export function change(now: number, before: number): number | null {
  return before === 0 ? null : Math.round((now / before - 1) * 100);
}
