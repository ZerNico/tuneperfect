import * as fc from "fast-check";
import { flush } from "solid-js";
import { expect, it } from "vitest";

import type { SongRef } from "~/lib/library/types";

import { createQueueSession } from "./session";

const local = (id: number): SongRef => ({
  source: "local",
  hash: String(id),
  txtPath: `/${id}.txt`,
  title: String(id),
  artist: "Test",
});
const online = (songId: number): SongRef => ({ source: "usdb", songId, title: String(songId), artist: "Test" });

it("deduplicates adds and preserves the exact occurrence order through batched moves", () => {
  const songs = fc.array(fc.nat(12), { minLength: 1, maxLength: 32 });
  const moves = fc.array(fc.tuple(fc.nat(12), fc.nat(12)), { minLength: 1, maxLength: 30 });
  return fc.assert(
    fc.property(songs, moves, (ids, moves) => {
      const queue = createQueueSession(() => true);
      queue.addMany(ids.map(local));
      flush();
      const expected = [...queue.state().upcoming];
      expect(expected.map((row) => row.ref)).toEqual([...new Set(ids)].map(local));
      for (const [a, b] of moves) {
        const from = a % expected.length;
        const to = b % expected.length;
        const row = expected[from]!;
        expect(queue.moveTo(row.id, to)).toBe(from !== to);
        expected.splice(from, 1);
        expected.splice(to, 0, row);
      }
      flush();
      expect(queue.state().upcoming).toEqual(expected);
    }),
  );
});

it("restores a cancelled medley around unavailable and online songs without losing phone additions", () => {
  const kinds = fc.array(fc.constantFrom("local", "online", "missing"), { maxLength: 24 });
  return fc.assert(
    fc.property(kinds, fc.boolean(), (kinds, started) => {
      const queue = createQueueSession((ref) => ref.title !== "missing");
      const mixed = kinds.map((kind, i) =>
        kind === "online" ? online(i) : kind === "missing" ? { ...local(i), title: "missing" } : local(i),
      );
      queue.addMany([local(100), ...mixed, local(101)]);
      flush();
      const before = queue.state().upcoming;
      const staged = queue.stageMedley(queue.medleySongs())!;
      expect(staged.medley).toHaveLength(2 + kinds.filter((kind) => kind === "local").length);
      if (started) queue.play(staged.id, []);
      expect(queue.request("phone", "Guest", online(200), "open")).toBe(true);
      if (started) queue.leave(staged.id, true);
      else queue.cancelMedley(staged.id);
      flush();
      const restored = queue.state().upcoming;
      expect(restored.slice(0, -1)).toEqual(before);
      expect(restored.at(-1)?.ref).toEqual(online(200));
      expect(queue.state().current).toBeUndefined();
    }),
  );
});
