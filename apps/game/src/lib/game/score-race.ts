import type { RoundSongResult } from "~/stores/round";

import { songPoints } from "./round-totals";

/** A shared timeline of scoring beats. Collapse rests (including skipped intros), not a solo
 * where just one voice scores. A medley's next song starts from the previous song's exact totals. */
export function scoreRace(results: readonly RoundSongResult[], totals: readonly number[]) {
  const slots = results[0]?.song.players.flatMap((player, slot) => (player ? [slot] : [])) ?? [];
  const frames = [slots.map(() => 0)];
  for (const result of results) {
    const base = frames.at(-1)!;
    const lanes = slots.map((slot) => {
      const history = result.history?.[slot] ?? [];
      return { history, points: songPoints(result, slot), raw: history.at(-1)?.raw ?? 0, next: 0 };
    });
    // Merge the already ordered histories. Simultaneous hits must never show a temporary lead.
    while (true) {
      let beat = Infinity;
      for (const lane of lanes) beat = Math.min(beat, lane.history[lane.next]?.beat ?? Infinity);
      if (beat === Infinity) break;
      const previous = frames.at(-1)!;
      frames.push(
        lanes.map((lane, i) => {
          const hit = lane.history[lane.next];
          if (hit?.beat !== beat) return previous[i]!;
          lane.next++;
          return base[i]! + lane.points * (hit.raw / lane.raw);
        }),
      );
    }
    if (lanes.some((lane) => lane.points && !lane.history.length)) {
      frames.push(lanes.map((lane, i) => base[i]! + lane.points));
    }
  }

  // Overlap each beat's gain with its neighbours. Even phrase bonuses accelerate and settle
  // gradually. The same weights for every singer keep ties together, with no trailing timer.
  const beats = frames.length - 1;
  const spread = Math.max(2, beats * 0.14);
  const [first = 0, second] = totals.toSorted((a, b) => b - a);
  const close = second !== undefined && first > 0 && second >= first * 0.97;
  return {
    slots,
    duration: first === 0 ? 0 : close ? 4000 : 2950,
    // A close finish spends more time on the last few scoring beats, without a fake stop or overtake.
    progress: (fraction: number) => (close ? 1 - (1 - fraction) ** 1.35 : fraction),
    scoreAt(index: number, progress: number) {
      const total = totals[index] ?? 0;
      if (progress >= 1) return total;
      if (progress <= 0 || !total || !beats) return 0;

      // Beat i starts at i and finishes at i + spread. Fit the last one inside the replay.
      const position = progress * (beats - 1 + spread);
      const settled = Math.max(0, Math.floor(position - spread) + 1);
      let score = frames[settled]![index]!;
      for (let i = settled; i < beats && i < position; i++) {
        const t = (position - i) / spread;
        const gain = frames[i + 1]![index]! - frames[i]![index]!;
        score += gain * t * t * (3 - 2 * t);
      }
      return Math.min(total, score);
    },
  };
}
