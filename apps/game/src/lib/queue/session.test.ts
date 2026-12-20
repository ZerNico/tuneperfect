import { flush } from "solid-js";
import { describe, expect, it } from "vitest";

import { songIdOf, type SongRef } from "~/lib/library/types";
import { apiUser, guest, localUser, selection } from "~/test/players";

import { assignSinger, type Lineup, resolveLineup } from "./lineup";
import { createQueueSession } from "./session";

const track = (songId: number): SongRef => ({ source: "usdb", songId, title: String(songId), artist: "Artist" });
const queue = () => createQueueSession((ref) => ref.title !== "0");
const lineup: Lineup = [{ id: "local:1", kind: "wired", voice: 1 }];

const localTrack = (title: string): SongRef => ({
  source: "local",
  title,
  artist: "Artist",
  txtPath: `/${title}`,
  hash: title,
});

describe("medley rounds", () => {
  const a = localTrack("A"),
    b = localTrack("B"),
    c = localTrack("C");
  it("plays the queue in order and restores the original occurrences on Back", () => {
    const session = queue();
    session.addMany([track(1), a, c, track(3), b]);
    session.request("guest", "Guest", track(2), "approval");
    flush();
    const before = session.state();
    const staged = session.stageMedley(session.medleySongs())!;
    expect(staged.medley.map(({ song }) => song.ref)).toEqual([a, c, b]);
    expect(session.move(staged.id, 1)).toBe(false);
    session.request("other", "Other", track(4), "open");
    flush();
    expect(session.next()?.id).toBe(staged.id);
    expect(session.cancelMedley(staged.id)).toBe(true);
    expect(session.cancelMedley(staged.id)).toBe(false);
    flush();
    expect(session.state().upcoming.slice(0, -1)).toEqual(before.upcoming);
    expect(session.state().upcoming.at(-1)?.ref).toEqual(track(4));
    expect(session.state().requests).toBe(before.requests);
  });

  it("keeps the first occurrence if two reserved songs become the same library song", () => {
    let edited = false;
    const session = createQueueSession(
      () => true,
      (ref) => (edited && ref.title === "B" ? "A" : ref.title),
    );
    session.addMany([a, b, track(1), c, track(2)]);
    flush();
    const before = session.state().upcoming;
    const staged = session.stageMedley(session.medleySongs())!;
    edited = true;
    session.request("sam", "Sam", b, "open");
    session.cancelMedley(staged.id);
    flush();
    expect(session.state().upcoming.map((row) => row.id)).toEqual(
      before.filter((row) => row.ref?.title !== "B").map((row) => row.id),
    );
    expect(session.next()?.requester).toBe("Sam");
  });

  it.each(["cancel", "fail"])("keeps each medley song once after %s with overlapping requests", (outcome) => {
    const session = queue();
    session.addMany([a, track(1), b]);
    flush();
    const before = session.state().upcoming;
    const staged = session.stageMedley(session.medleySongs())!;
    if (outcome === "fail") session.play(staged.id, lineup);
    session.request("sam", "Sam", b, "open", lineup);
    session.request("pat", "Pat", a, "open");
    session.add(c);
    flush();
    const duplicate = session.state().upcoming.find((row) => row.requester === "Sam")!;
    session.moveTo(duplicate.id, outcome === "fail" ? 0 : 1);
    if (outcome === "fail") session.leave(staged.id, true);
    else session.cancelMedley(staged.id);
    flush();
    const restored = session.state().upcoming;
    expect(restored.slice(0, 3).map((row) => row.id)).toEqual(before.map((row) => row.id));
    expect(restored.map((row) => row.requester)).toEqual(["Pat", undefined, "Sam", undefined]);
    expect(restored[2]?.lineup).toBeUndefined();
    expect(restored[3]?.ref).toEqual(c);
    expect(session.remove(duplicate.id)).toBe(false);
  });

  it("rejects stale changes and protects requested and assigned full songs even before a flush", () => {
    const session = queue();
    session.addMany([a, b]);
    session.request("guest", "Guest", c, "open");
    flush();
    const before = session.medleySongs();
    expect(before.map((row) => row.ref)).toEqual([a, b]);
    session.changeLineup(before[0]!.id, () => lineup);
    expect(session.stageMedley(before)).toBeUndefined();
    session.addMany([track(2), localTrack("0")]);
    flush();
    expect(session.medleySongs().map((row) => row.ref)).toEqual([b]);
    expect(session.stageMedley(session.medleySongs())).toBeUndefined();
    expect(session.count()).toBe(5);
    expect(session.next()?.lineup).toEqual(lineup);
  });
  it("restores a failed start without swallowing phone requests or rearranging the list", () => {
    const session = queue();
    session.addMany([a, track(1), b]);
    flush();
    const original = session.state().upcoming;
    const { id } = session.stageMedley(session.medleySongs())!;
    expect(session.play(id, lineup)).toBe(true);
    expect(session.cancelMedley(id)).toBe(false);
    session.request("p", "P", c, "open");
    session.leave(id, true);
    flush();
    expect(session.state().upcoming.slice(0, 3)).toEqual(original);
    expect(session.count()).toBe(4);
  });
});

describe("full-round sessions", () => {
  it("keeps each waiting song once but lets the playing song be queued again", () => {
    const session = queue();
    expect(session.add(track(1))).toBeDefined();
    expect(session.add(track(1))).toBeUndefined();
    session.addMany([track(2), track(1), track(2), track(3)]);
    flush();
    expect(session.state().upcoming.map((row) => row.ref)).toEqual([track(1), track(2), track(3)]);
    expect(session.queued(track(2))).toBe(true);
    const first = session.next()!;
    session.play(first.id, lineup);
    flush();
    expect(session.queued(track(1))).toBe(false);
    expect(session.add(track(1))).toBeDefined();
  });

  it("tells songs apart by the id it's given, so an edited local song (new hash) still waits once", () => {
    const saved = localTrack("A");
    const edited = { ...saved, hash: "edited" };
    // Like the store: the library's current hash for a path.
    const session = createQueueSession(
      () => true,
      (ref) => (ref.source === "local" && ref.txtPath === "/A" ? edited.hash : songIdOf(ref)),
    );
    session.begin("Set", [saved, edited], "/sing");
    expect(session.add(edited)).toBeUndefined();
    expect(session.addMany([saved])).toBe(0);
    flush();
    expect(session.queued(edited)).toBe(true);
    expect(session.state().upcoming.map((row) => row.ref)).toEqual([saved]);
  });

  it("merges direct credits on retry without replacing the original singer or freeing a guest slot", () => {
    const session = queue();
    session.add(track(0)); // unavailable, so the first playable song is at index one
    session.request("sam", "Sam", track(1), "open");
    session.add(track(2));
    flush();
    const first = session.next()!;
    for (const [id, name] of [
      ["pat", "Pat"],
      ["sam", "Sam"],
    ] as const) {
      expect(session.play(first.id, lineup)).toBe(true);
      session.request(id, name, track(1), "open", [{ id: `user:${id}`, kind: "phone" }]);
      session.leave(first.id, true);
      flush();
      expect(session.state().upcoming.map((row) => row.ref)).toEqual([track(0), track(1), track(2)]);
      expect(session.next()).toMatchObject({ id: first.id, lineup, requester: "Sam, Pat" });
    }
    for (const id of ["sam", "pat"]) {
      for (let i = 0; i < 4; i++) expect(session.request(id, id, localTrack(`${id}${i}`), "open")).toBe(true);
      expect(session.request(id, id, track(99), "open")).toBe(false);
    }
  });

  it("uses the current library identity when merging an approved request with a failed song", () => {
    const session = createQueueSession(
      () => true,
      (ref) => (ref.source === "local" ? ref.txtPath : songIdOf(ref)),
    );
    const saved = localTrack("A");
    const edited = { ...saved, hash: "edited" };
    const id = session.add(saved)!;
    session.play(id, lineup);
    session.request("one", "One", edited, "approval");
    session.request("two", "Two", edited, "approval");
    flush();
    session.review(session.state().requests[0]!.id, true);
    session.leave(id, true);
    flush();
    expect(session.state().upcoming).toHaveLength(1);
    expect(session.next()).toMatchObject({ id, ref: saved, lineup, requester: "One, Two" });
  });

  it("puts the previous queue back when a new session's start is cancelled", () => {
    const session = queue();
    session.addMany([track(1), track(2)]);
    flush();
    const before = session.state();
    session.begin("Set", [track(3), track(4)], { to: "/sing/playlists", search: { id: "set" } });
    session.request("guest", "Guest", track(5), "approval");
    flush();
    const requests = session.state().requests;
    expect(session.cancelBegin()).toBe(true);
    expect(session.cancelBegin()).toBe(false);
    flush();
    expect(session.state().upcoming).toBe(before.upcoming);
    expect(session.state().name).toBeUndefined();
    expect(session.state().returnTo).toBe("/sing");
    expect(session.state().requests).toBe(requests);
  });

  it("keeps a new session that changed before its start was cancelled", () => {
    const session = queue();
    session.add(track(1));
    session.begin("Set", [track(3)], "/sing");
    // A phone adds a song while the first one loads.
    session.request("phone", "Phone", track(4), "open");
    expect(session.cancelBegin()).toBe(false);
    flush();
    expect(session.state().name).toBe("Set");
    expect(session.state().upcoming.map((row) => row.ref)).toEqual([track(3), track(4)]);
  });

  it("starts fresh when the host empties an idle playlist queue, retaining requests and singers", () => {
    const session = queue();
    const first = session.begin("Set", [track(1), track(2)], { to: "/sing/playlists", search: { id: "set" } })!;
    session.play(first.id, lineup);
    session.leave(first.id);
    session.request("guest", "Guest", track(4), "approval");
    flush();
    const pending = session.state().requests;
    session.remove(session.next()!.id);
    session.add(track(3));
    flush();
    expect(session.state().name).toBeUndefined();
    expect(session.state().returnTo).toBe("/sing");
    expect(session.state().carry).toEqual(lineup.map((slot) => slot && { id: slot.id, kind: slot.kind }));
    expect(session.state().requests).toBe(pending);
    expect(session.next()?.ref).toEqual(track(3));
  });

  it("retains the active playlist while a song is still playing and can restore it on failure", () => {
    const session = queue();
    const first = session.begin("Set", [track(1), track(2)], "/sing")!;
    session.play(first.id, lineup);
    flush();
    session.remove(session.next()!.id);
    flush();
    expect(session.state().current?.id).toBe(first.id);
    session.leave(first.id, true);
    flush();
    expect(session.state().name).toBe("Set");
    expect(session.next()?.id).toBe(first.id);
  });
  it("starts a playlist with each song once and keeps unavailable songs editable without changing it", () => {
    const saved = [track(0), track(1), track(2), track(1)];
    const session = queue();
    const origin = { to: "/sing/playlists", search: { id: "live", from: "settings" } } as const;
    const first = session.begin("Set", saved, origin)!;
    flush();
    // A song waits only once, like when adding it.
    expect(session.state().upcoming.map((row) => row.ref)).toEqual([track(0), track(1), track(2)]);
    const last = session.state().upcoming.at(-1)!;
    expect(first.id).not.toBe(last.id);
    expect(session.play(last.id, lineup)).toBe(false);
    expect(session.play(first.id, lineup)).toBe(true);
    expect(session.play(first.id, lineup)).toBe(false);
    session.move(last.id, -1);
    flush();
    expect(session.next()?.id).toBe(last.id);
    expect(session.state().carry).toEqual([{ id: "local:1", kind: "wired" }]);
    session.remove(last.id);
    flush();
    session.replace(session.state().upcoming[0]!.id, track(3));
    flush();
    expect(session.state().upcoming.map((row) => row.ref)).toEqual([track(3)]);
    expect(saved).toEqual([track(0), track(1), track(2), track(1)]);
    expect(session.state().returnTo).toEqual(origin);
  });

  it("restores a failed round once, and ignores obsolete completion or singer actions", () => {
    const session = queue();
    const first = session.begin("Set", [track(1), track(2)], "/sing")!;
    session.play(first.id, lineup);
    session.leave(first.id, true);
    session.leave(first.id, true);
    flush();
    expect(session.next()?.lineup).toEqual(lineup);
    expect(session.count()).toBe(2);
    session.play(first.id, lineup);
    flush();
    const second = session.next()!;
    expect(session.changeLineup(first.id, () => [])).toBe(false);
    session.play(second.id, lineup);
    session.leave(first.id, true);
    flush();
    expect(session.state().current?.id).toBe(second.id);
    expect(session.count()).toBe(0);
    session.leave(second.id);
    flush();
    expect(session.state().current).toBeUndefined();
    // The singers stay picked for whatever is sung next.
    expect(session.state().carry).toEqual(lineup.map((slot) => slot && { id: slot.id, kind: slot.kind }));
  });

  it("remembers singers picked outside the queue, but not phone-picked ones left unchanged", () => {
    const session = queue();
    session.remember([{ id: "local:1", kind: "wired" }]);
    flush();
    expect(session.state().carry).toEqual([{ id: "local:1", kind: "wired" }]);
    const first = session.begin("Set", [track(1), track(2)], "/sing")!;
    expect(session.changeLineup(first.id, () => [{ id: "user:2", kind: "phone" }], "phone")).toBe(true);
    session.play(first.id, [{ id: "user:2", kind: "phone" }]);
    flush();
    expect(session.state().carry).toEqual([{ id: "local:1", kind: "wired" }]);
    const second = session.next()!;
    session.changeLineup(second.id, () => [{ id: "user:3", kind: "phone" }], "phone");
    session.changeLineup(second.id, () => [{ id: "user:4", kind: "phone" }]);
    session.play(second.id, [{ id: "user:4", kind: "phone" }]);
    flush();
    expect(session.state().carry).toEqual([{ id: "user:4", kind: "phone" }]);
  });

  it("never advances a session from an unrelated single or medley selection", async () => {
    const { selectionStore } = await import("~/stores/selection");
    selectionStore.set([], "single", "queued-round");
    flush();
    expect(selectionStore.queueItemId()).toBe("queued-round");
    selectionStore.set([]);
    flush();
    expect(selectionStore.queueItemId()).toBeUndefined();
    selectionStore.set([], "single", "queued-round");
    selectionStore.set([], "medley");
    flush();
    expect(selectionStore.queueItemId()).toBeUndefined();
  });

  it("appends phone songs once, even before a flush, and bounds outstanding guest additions", () => {
    const session = queue();
    session.add(track(8));
    for (let i = 1; i <= 5; i++) expect(session.request("a", "A", track(i), "open")).toBe(true);
    expect(session.request("b", "B", track(1), "open")).toBe(false);
    expect(session.request("b", "B", track(8), "approval")).toBe(false);
    expect(session.request("a", "A", track(6), "open")).toBe(false);
    flush();
    expect(session.requestCount()).toBe(0);
    expect(session.state().upcoming.map((row) => row.ref)).toEqual([8, 1, 2, 3, 4, 5].map(track));
    session.remove(session.state().upcoming[1]!.id);
    expect(session.request("a", "A", track(6), "open")).toBe(true);
  });

  it("accepts in queue order and leaves unrelated pending songs alone on a direct add", () => {
    const session = queue();
    for (const n of [1, 2, 3]) session.request("a", "A", track(n), "approval");
    flush();
    const [one, two] = session.state().requests;
    expect(session.request("host", "Host", track(1), "control")).toBe(true);
    expect(session.review(one!.id, true)).toBe(false);
    expect(session.review(two!.id, true)).toBe(true);
    flush();
    expect(session.state().upcoming.map((row) => row.ref)).toEqual([track(1), track(2)]);
    expect(session.state().requests.map((row) => row.ref)).toEqual([track(3)]);
  });

  it("fulfils a pending request when the TV adds the same song", () => {
    const session = queue();
    session.request("a", "A", track(1), "approval");
    session.request("b", "B", track(2), "approval");
    flush();
    const [one, two] = session.state().requests;
    session.addMany([track(1), track(3)]);
    flush();
    expect(session.state().requests.map((row) => row.id)).toEqual([two!.id]);
    expect(session.state().upcoming.map((row) => [row.ref, row.requester])).toEqual([
      [track(1), "A"],
      [track(3), undefined],
    ]);
    expect(session.review(one!.id, true)).toBe(false);
  });

  it("accepts a request whose song already waits without adding it twice", () => {
    const session = queue();
    session.request("a", "A", track(1), "approval");
    flush();
    const pending = session.state().requests[0]!;
    // A playlist keeps the evening's requests, even for songs it contains.
    session.begin("Set", [track(1)], "/sing");
    flush();
    expect(session.review(pending.id, true)).toBe(true);
    flush();
    expect(session.state().requests).toEqual([]);
    expect(session.state().upcoming.map((row) => row.ref)).toEqual([track(1)]);
  });

  it("refuses a replacement that already waits and lets phones request the playing song", () => {
    const session = queue();
    session.addMany([track(1), track(2)]);
    flush();
    const [one, two] = session.state().upcoming;
    expect(session.replace(one!.id, track(2))).toBe(false);
    expect(session.replace(two!.id, track(2))).toBe(true);
    session.play(one!.id, lineup);
    flush();
    expect(session.request("a", "A", track(1), "open")).toBe(true);
    expect(session.request("b", "B", track(1), "open")).toBe(false);
    flush();
    expect(session.state().upcoming.map((row) => row.ref)).toEqual([track(2), track(1)]);
  });

  it("drops a picked occurrence at a new position without losing concurrent additions", () => {
    const session = queue();
    const first = session.begin("Set", [track(1), track(4), track(2)], "/sing")!;
    session.add(track(3));
    expect(session.moveTo(first.id, 2)).toBe(true);
    expect(session.moveTo("stale", 0)).toBe(false);
    expect(session.moveTo(first.id, 4)).toBe(false);
    flush();
    expect(session.state().upcoming[2]?.id).toBe(first.id);
    expect(session.state().upcoming.map((row) => row.ref)).toEqual([4, 2, 1, 3].map(track));
  });

  it("limits pending requests, verifies withdrawals and accepts a request once only", () => {
    const session = queue();
    session.add(track(6));
    for (let i = 1; i <= 5; i++) expect(session.request("a", "A", track(i), "approval")).toBe(true);
    expect(session.request("a", "A", track(7), "approval")).toBe(false);
    expect(session.request("b", "B", track(1), "approval")).toBe(true);
    expect(session.request("b", "B", track(1), "approval")).toBe(false);
    flush();
    const id = session.state().requests[0]!.id;
    expect(session.count()).toBe(1);
    expect(session.state().requests[0]?.requester).toBe("A, B");
    expect(session.review(id, false, "b")).toBe(true);
    expect(session.review(id, false, "b")).toBe(false);
    expect(session.review(id, true, "a")).toBe(false);
    expect(session.review(id, true)).toBe(true);
    expect(session.review(id, true)).toBe(false);
    flush();
    expect(session.next()?.ref).toEqual(track(6));
    expect(session.state().upcoming.at(-1)).toMatchObject({ ref: track(1), requester: "A" });
    expect(session.requestCount()).toBe(4);
  });
});

describe("singer drafts", () => {
  const wired = selection(guest).microphone;
  const phone = { kind: "phone", color: "red" } as const;
  const local = localUser("1");
  const online = apiUser("1");
  const users = [local, online, guest];

  it("does not assign local scores to an online namesake, an absent member, or a new microphone kind", () => {
    expect(resolveLineup(lineup, [wired], [online], 2)).toEqual([undefined]);
    expect(resolveLineup(lineup, [phone], users, 2)).toEqual([undefined]);
    expect(resolveLineup(lineup, [wired], users, 1)).toEqual([undefined]);
    expect(resolveLineup(lineup, [wired], users, 2)[0]?.player).toBe(local);
    expect(resolveLineup([{ id: "local:1", kind: "phone" }], [phone], users, 2)).toEqual([undefined]);
    expect(resolveLineup([{ id: "user:1", kind: "phone" }], [phone], [guest], 2)).toEqual([undefined]);
  });

  it("splits the two remaining singers across a duet when the third singer has left", () => {
    const draft: Lineup = [
      { id: "local:1", kind: "wired" },
      { id: "guest", kind: "wired" },
      { id: "user:1", kind: "phone" },
    ];
    const parts = resolveLineup(draft, [wired, wired, phone], [local, guest], 2);
    expect(parts.map((singer) => singer?.voice)).toEqual([0, 1, undefined]);
  });

  it("defaults duet parts by active position, respects explicit parts and moves each named player once", () => {
    const spots = [wired, wired, phone];
    const carry: Lineup = [{ id: "local:1", kind: "wired" }, undefined, { id: "user:1", kind: "phone" }];
    const initial = resolveLineup(carry, spots, users, 2);
    expect(initial.map((singer) => singer?.voice)).toEqual([0, undefined, 1]);
    const moved = assignSinger(carry, 1, wired, { player: online, voice: 0 });
    expect(resolveLineup(moved, spots, users, 2).map((singer) => singer?.voice)).toEqual([0, 0, undefined]);
    expect(resolveLineup(carry, spots, users, 1).map((singer) => singer?.voice)).toEqual([0, undefined, 0]);
  });
});
