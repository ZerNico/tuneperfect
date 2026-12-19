import { createMemo, createRenderEffect, createSignal, For, onSettled, Show } from "solid-js";

import { cn } from "~/lib/cn";
import { effectsEnabled } from "~/lib/fx";
import { useGame } from "~/lib/game/game-context";
import { noteRow, sungNoteRow } from "~/lib/game/note-rows";
import { type ProcessedBeat, usePlayer } from "~/lib/game/player-context";
import { addProcessedBeat, type ProcessedNoteGroup } from "~/lib/game/processed-notes";
import { beatToMsWithoutGap } from "~/lib/ultrastar/bpm";
import type { Note } from "~/lib/ultrastar/note";
import type { Phrase } from "~/lib/ultrastar/phrase";

import NoteBar from "./note-bar";
import { createNoteParticles } from "./note-particles";
import SungFill from "./sung-fill";

export default function Pitch() {
  const game = useGame();
  const player = usePlayer();
  const isCompact = () => game.playerCount() > 2;
  const rowCount = () => (isCompact() ? 12 : 16);

  const averageNote = createMemo(() => {
    const phrase = player.phrase();
    if (!phrase) {
      return 0;
    }

    const totalNotes = phrase.notes.reduce((sum, note) => sum + note.midiNote, 0);
    return Math.round(totalNotes / phrase.notes.length);
  });

  const columnCount = createMemo(() => {
    const notes = player.phrase()?.notes;
    if (!notes || notes.length === 0) {
      return 0;
    }

    if (notes.length === 1 && notes[0]) {
      return notes[0].length;
    }

    const firstNote = notes[0]!;
    const lastNote = notes.at(-1)!;

    return lastNote.startBeat + lastNote.length - firstNote.startBeat;
  });

  const getNoteRow = (midiNote: number) => noteRow(midiNote, averageNote(), rowCount());
  const getProcessedBeatRow = (beat: ProcessedBeat) =>
    sungNoteRow(beat.midiNote, beat.note.midiNote, averageNote(), rowCount());

  const notes = createMemo(() => {
    const phrase = player.phrase();

    if (!phrase) {
      return [];
    }

    const startBeat = phrase.notes[0]?.startBeat;
    if (startBeat === undefined) {
      return [];
    }

    return phrase.notes
      .filter((note) => note.type !== "Freestyle")
      .map((note) => {
        return {
          note,
          row: getNoteRow(note.midiNote),
          column: note.startBeat - startBeat + 1,
        };
      });
  });

  // Beats are only ever scored in order, so the groups are built incrementally from the scoring's
  // watermark: finished groups keep their objects (their ProcessedNote gets no new props) and only
  // the last one changes.
  let grouped: { phrase: Phrase; groups: ProcessedNoteGroup[]; nextBeat: number } | undefined;

  const groupedProcessedBeats = createMemo(() => {
    const phrase = player.phrase();
    const scoredBeat = player.scoredBeat();
    const firstNote = phrase?.notes[0];
    const lastNote = phrase?.notes.at(-1);
    if (!phrase || !firstNote || !lastNote) {
      grouped = undefined;
      return [];
    }

    const startBeat = firstNote.startBeat;
    const endBeat = lastNote.startBeat + lastNote.length;

    if (grouped?.phrase !== phrase) {
      grouped = { phrase, groups: [], nextBeat: startBeat };
    }
    if (scoredBeat === null) return grouped.groups;

    // Only the beats scored since the last run.
    let groups = grouped.groups;
    const upTo = Math.min(scoredBeat, endBeat - 1);
    for (let i = grouped.nextBeat; i <= upTo; i++) {
      const beat = player.processedBeat(i);
      if (!beat) continue;

      if (groups === grouped.groups) {
        groups = groups.slice();
      }
      addProcessedBeat(groups, i, beat, startBeat, getProcessedBeatRow);
    }
    grouped.nextBeat = Math.max(grouped.nextBeat, upTo + 1);

    grouped.groups = groups;
    return groups;
  });

  return (
    <div class={cn("grid grow", { "px-48 py-[1cqh]": isCompact(), "px-48 py-[2cqh]": !isCompact() })}>
      <div
        style={{
          "grid-template-rows": `repeat(${rowCount()},1fr)`,
          "grid-template-columns": `repeat(${columnCount()},1fr)`,
        }}
        class="col-start-1 row-start-1 grid h-full w-full"
      >
        <For each={notes()}>{(note) => <PitchNote note={note.note} row={note.row} column={note.column} />}</For>
      </div>
      <div
        style={{
          "grid-template-rows": `repeat(${rowCount()},1fr)`,
          "grid-template-columns": `repeat(${columnCount()},1fr)`,
        }}
        class="col-start-1 row-start-1 grid h-full w-full"
      >
        <For each={groupedProcessedBeats()} keyed={(item) => item.column}>
          {(groupedBeat) => (
            <ProcessedNote
              beat={groupedBeat().beat}
              note={groupedBeat().note}
              length={groupedBeat().length}
              row={groupedBeat().row}
              column={groupedBeat().column}
              delayedBeat={player.delayedBeat()}
              micColor={player.micColor(500)}
              rawMidiNotes={groupedBeat().rawMidiNotes}
              sungMidiNote={groupedBeat().midiNote}
            />
          )}
        </For>
      </div>
      <Show when={effectsEnabled()}>
        <PitchParticles group={groupedProcessedBeats().at(-1)} columns={columnCount()} rows={rowCount()} />
      </Show>
    </div>
  );
}

function PitchParticles(props: { group?: ProcessedNoteGroup; columns: number; rows: number }) {
  let area!: HTMLDivElement;
  const [size, setSize] = createSignal({ width: 0, height: 0 });
  onSettled(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(area);
    return () => observer.disconnect();
  });
  const game = useGame();
  const player = usePlayer();
  const particles = createNoteParticles();
  let firstBeat = 0;
  let run: number | undefined;
  createRenderEffect(
    () => ({
      now: game.ms(),
      beat: player.delayedBeat(),
      scored: player.scoredBeat(),
      song: game.song(),
      group: props.group,
      row: size().height / props.rows,
      column: size().width / props.columns,
    }),
    ({ now, beat, scored, song, group, row, column }) => {
      if (
        song &&
        group &&
        row &&
        column &&
        group.midiNote === group.note.midiNote &&
        scored === group.beat + group.length - 1
      ) {
        if (group.beat !== run) {
          run = group.beat;
          firstBeat = beat;
        }
        const x = (group.column - 1) * column;
        const y = (group.row - 0.5) * row;
        const width = group.length * column;
        const height = 2 * row;
        const progress = Math.min(1, Math.max(0, (beat - firstBeat) / group.length));
        particles.trail(now, group.note, x + row * 0.3 + progress * Math.max(0, width - row), y, height);
        // The last scored beat is still being drawn. Let the fill land before lifting off it.
        const beatMs = beatToMsWithoutGap(song, 1);
        particles.finish(now + Math.min(beatMs, 120), { x, y, width, height }, group, group.length * beatMs);
      }
      particles.draw(now);
    },
  );
  return (
    <div ref={area} class="pointer-events-none relative col-start-1 row-start-1">
      {particles.layer}
    </div>
  );
}

interface PitchNoteProps {
  note: Note;
  row: number;
  column: number;
}

function PitchNote(props: PitchNoteProps) {
  return (
    <div
      class="relative"
      style={{
        "grid-row": props.row,
        "grid-column": `${props.column} / span ${props.note.length}`,
      }}
    >
      <div class="relative h-2/1 w-full -translate-y-1/4 transform">
        <NoteBar note={props.note} />
      </div>
    </div>
  );
}

interface ProcessedNoteProps {
  note: Note;
  beat: number;
  length: number;
  row: number;
  column: number;
  delayedBeat: number;
  micColor: string;
  rawMidiNotes: number[];
  sungMidiNote: number;
}

function ProcessedNote(props: ProcessedNoteProps) {
  return (
    <div
      class="relative min-w-0"
      style={{
        "grid-row": props.row,
        "grid-column": `${props.column} / span ${props.length}`,
      }}
    >
      <div class="absolute h-2/1 w-full -translate-y-1/4 transform">
        <SungFill
          note={props.note}
          length={props.length}
          delayedBeat={props.delayedBeat}
          micColor={props.micColor}
          rawMidiNotes={props.rawMidiNotes}
          sungMidiNote={props.sungMidiNote}
        />
      </div>
    </div>
  );
}
