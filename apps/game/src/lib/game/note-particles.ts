import { isGolden, type Note } from "~/lib/ultrastar/note";

import type { ProcessedNoteGroup } from "./processed-notes";

/** A scored run in lane coordinates. In the scrolling view these travel with the track. */
export interface FillBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Fleck {
  born: number;
  life: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  size: number;
  gold: boolean;
  star: boolean;
  ember: boolean;
}

/** A miss, including a silent beat, splits the run. A later recovery mustn't earn a clean finish. */
export function cleanHold(group: ProcessedNoteGroup) {
  return (
    group.beat === group.note.startBeat && group.length === group.note.length && group.midiNote === group.note.midiNote
  );
}

/** One emitter per player. Each fleck leaves the head once and keeps its own position and velocity. */
export function createNoteEmitter(emit: (fleck: Fleck) => void) {
  let run: number | undefined;
  let nextAt = 0;
  let released: number | undefined;

  function finish(now: number, box: FillBox, group: ProcessedNoteGroup, duration: number) {
    if (!cleanHold(group) || released === group.beat || box.width <= 0 || box.height <= 0) return;
    released = group.beat;
    const gold = isGolden(group.note);
    // Same little lift on both kinds of note. A few of the gold flecks open into stars.
    const count = Math.min(41, Math.max(4, Math.round((box.width / box.height) * 2)));
    const stars = gold ? Math.min(6, Math.max(1, Math.round(duration / 600)), Math.floor(count / 2)) : 0;
    let starSide = Math.random() < 0.5 ? 1 : -1;
    for (let i = 0; i < count; i++) {
      const share = (i + Math.random()) / count;
      const star = Math.round(((i + 1) * stars) / count) !== Math.round((i * stars) / count);
      if (star) starSide *= -1;
      const side = star ? starSide : i % 2 ? 1 : -1;
      emit({
        born: now + (1 - share) * 145 + Math.random() * 55,
        life: (star ? 530 : 380) + Math.random() * 260,
        x: box.x + share * box.width,
        y: box.y + side * box.height * 0.3,
        dx: (Math.random() - 0.5) * box.height * 0.7,
        dy: side * box.height * (0.4 + Math.random() * 0.65),
        size: box.height * (star ? 0.32 + Math.random() * 0.18 : 0.045 + Math.random() * 0.045),
        gold,
        star,
        ember: false,
      });
    }
  }

  function trail(now: number, note: Note, x: number, y: number, height: number) {
    const gold = isGolden(note);
    if (run !== note.startBeat) {
      run = note.startBeat;
      nextAt = now + (gold ? 85 : 460);
    }
    if (now < nextAt) return;
    const interval = gold ? 18 : 41;
    // Never replay a backlog after silence or a seek.
    nextAt = Math.max(nextAt, now - interval);
    while (nextAt <= now) {
      const side = Math.random() < 0.5 ? -1 : 1;
      emit({
        born: nextAt,
        life: gold ? 280 + Math.random() * 460 : 180 + Math.random() * 255,
        x,
        y: y + side * height * 0.3,
        dx: height * (gold ? (Math.random() - 0.58) * 2.7 : -0.4 - Math.random() * 0.95),
        dy: height * side * (0.45 + Math.random() * (gold ? 0.95 : 0.55)),
        size: height * (0.045 + Math.random() * (gold ? 0.065 : 0.04)),
        gold,
        star: false,
        ember: gold,
      });
      nextAt += interval;
    }
  }

  return { trail, finish };
}
