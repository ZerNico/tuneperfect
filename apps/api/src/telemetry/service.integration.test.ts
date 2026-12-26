import { beforeEach, expect, it } from "bun:test";

import { eq } from "drizzle-orm";

import { describePostgres } from "../../test/postgres";
import { dailyCounts, downloadTotals, errorDailyCounts, errorGroups, releases, users } from "../lib/db/schema";
import type { ErrorStatus } from "./models";
import { type ErrorReport, MAX_NEW_GROUPS_PER_DAY, TelemetryService } from "./service";

describePostgres("errors in PostgreSQL", (db) => {
  const service = new TelemetryService(db);
  const now = new Date("2026-12-26T12:00:00Z");
  const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);

  const report = (overrides: Partial<ErrorReport> = {}): ErrorReport => ({
    source: "game",
    code: "round.start",
    name: "TypeError",
    message: "",
    frames: [{ name: "start", file: "src/screens/game/index.tsx", line: 111 }],
    version: "0.8.0",
    system: "windows-x64",
    ...overrides,
  });

  const listed = async (status: ErrorStatus) => (await service.listErrors()).filter((error) => error.status === status);

  beforeEach(async () => {
    await db.delete(errorGroups);
    await db.delete(releases);
    await db.delete(dailyCounts);
    await db.delete(downloadTotals);
  });

  it("keeps one row for an error however often it happens", async () => {
    await Promise.all(Array.from({ length: 20 }, () => service.recordError(report(), now)));
    await service.recordError(report({ system: "linux-x64", version: "0.8.1", message: "x is not defined" }), now);

    const errors = await listed("open");
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      count: 21,
      versions: ["0.8.1", "0.8.0"],
      systems: ["linux-x64", "windows-x64"],
      message: "x is not defined",
      stack: "at start (src/screens/game/index.tsx:111)",
    });
    expect(await db.select().from(errorDailyCounts)).toHaveLength(2);
  });

  it("knows the same error in another version by its function, not its line", async () => {
    await service.recordError(report(), now);
    await service.recordError(
      report({ frames: [{ name: "start", file: "src/screens/game/index.tsx", line: 5 }] }),
      now,
    );
    await service.recordError(
      report({ frames: [{ name: "stop", file: "src/screens/game/index.tsx", line: 111 }] }),
      now,
    );
    await service.recordError(report({ frames: [{ name: "a", file: "assets/index-DYLbSxFv.js", line: 1 }] }), now);
    await service.recordError(report({ frames: [{ name: "a", file: "assets/index-Ab_-SxFv.js", line: 1 }] }), now);
    expect(await listed("open")).toHaveLength(3);
  });

  it("only opens a fixed error again for a later version", async () => {
    await service.recordError(report(), now);
    const [error] = await listed("open");
    await service.markAnnounced([error!.id], now);
    await service.setErrorStatus(error!.id, "fixed");
    await db.update(errorGroups).set({ fixedAfter: "0.9.0" }).where(eq(errorGroups.id, error!.id));

    await service.recordError(report({ version: "0.8.0" }), now);
    await service.recordError(report({ version: "0.9.0" }), now);
    expect(await listed("open")).toEqual([]);
    expect(await service.unannouncedErrors()).toEqual([]);

    await service.recordError(report({ version: "0.10.0" }), now);
    expect(await listed("open")).toMatchObject([{ returnedAt: now, count: 4 }]);
    expect(await service.unannouncedErrors()).toHaveLength(1);
  });

  it("adds the message of a report sent by hand without counting it again", async () => {
    await service.recordError(report(), now);
    await service.recordError(report({ message: "Can't open song.txt", again: true }), now);
    expect(await listed("open")).toMatchObject([{ count: 1, message: "Can't open song.txt" }]);
  });

  it("leaves an ignored error ignored", async () => {
    await service.recordError(report(), now);
    const [error] = await listed("open");
    await service.setErrorStatus(error!.id, "ignored");
    await service.recordError(report({ version: "9.0.0" }), now);
    expect(await listed("ignored")).toMatchObject([{ count: 2 }]);
  });

  it("stops new kinds of game errors for the day, but not known ones or the API's", async () => {
    for (let index = 0; index < MAX_NEW_GROUPS_PER_DAY; index++) {
      await service.recordError(report({ name: `Error${index}` }), now);
    }
    await service.recordError(report({ name: "OneTooMany" }), now);
    await service.recordError(report({ name: "Error0" }), now);
    await service.recordError(report({ source: "api", code: "user.getMe", system: "server" }), now);

    const errors = await listed("open");
    expect(errors).toHaveLength(MAX_NEW_GROUPS_PER_DAY + 1);
    expect(errors.find((error) => error.name === "Error0")?.count).toBe(2);
    expect(errors.some((error) => error.name === "OneTooMany")).toBe(false);

    await service.recordError(report({ name: "OneTooMany" }), daysAgo(-1));
    expect(await listed("open")).toHaveLength(MAX_NEW_GROUPS_PER_DAY + 2);
  });

  it("lists every one of the last 14 days", async () => {
    await service.recordError(report(), daysAgo(13));
    await service.recordError(report(), daysAgo(14));
    await service.recordError(report(), now);
    const [error] = await listed("open");
    const days = await service.errorDays(error!.id, now);
    expect(days).toHaveLength(14);
    expect(days[0]).toEqual({ day: "2026-12-13", count: 1 });
    expect(days[13]).toEqual({ day: "2026-12-26", count: 1 });
    expect(days.slice(1, 13).every(({ count }) => count === 0)).toBe(true);
  });

  it("deletes what wasn't seen for 90 days", async () => {
    await service.recordError(report({ name: "Gone" }), daysAgo(91));
    await service.recordError(report({ name: "Still" }), daysAgo(91));
    await service.recordError(report({ name: "Still" }), daysAgo(1));
    expect(await service.deleteOldErrors(now)).toBe(1);
    expect(await listed("open")).toMatchObject([{ name: "Still", count: 1 }]);
  });

  it("adds up counts from many games at once in one row", async () => {
    const counts = [
      { event: "songs.local", value: "worked", count: 2 },
      { event: "songs.local", value: "failed", count: 1 },
      { event: "songs.local", value: "worked", count: 1 },
    ];
    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        service.addCounts({ version: "0.8.0", counts: index % 2 ? counts : counts.toReversed() }, now),
      ),
    );
    expect(await db.select().from(dailyCounts)).toHaveLength(2);
    const { reliability } = await service.overview("2026-12-20", "2026-12-26", now);
    expect(reliability.find((row) => row.event === "songs.local")).toMatchObject({ worked: 60, failed: 20 });
  });

  it("compares a period with the one before", async () => {
    const add = (days: number, value: string, count: number, version = "0.8.0") =>
      service.addCounts({ version, counts: [{ event: "phones.connect", value, count }] }, daysAgo(days));
    await add(0, "worked", 1);
    await add(6, "failed", 2);
    await add(7, "worked", 4);
    await add(13, "failed", 8, "0.7.0");
    await add(14, "worked", 16);
    await add(-1, "worked", 32);

    const { reliability } = await service.overview("2026-12-20", "2026-12-26", now);
    expect(reliability.find((row) => row.event === "phones.connect")).toEqual({
      event: "phones.connect",
      worked: 1,
      failed: 2,
      before: { worked: 4, failed: 8 },
    });
    expect(reliability.some((row) => row.event === "game.start")).toBe(false);
  });

  it("lists every day of both periods, weekday by weekday", async () => {
    const start = (days: number, count: number) =>
      service.addCounts({ version: "0.8.0", counts: [{ event: "game.start", value: "all", count }] }, daysAgo(days));
    await start(0, 1);
    await start(2, 3);
    // Three days, so the days before are a week earlier.
    await start(7, 10);
    await start(3, 50);
    await service.addCounts(
      {
        version: "0.8.0",
        counts: [
          { event: "songs.local", value: "worked", count: 4 },
          { event: "songs.online", value: "worked", count: 5 },
          { event: "songs.online", value: "failed", count: 7 },
          { event: "round.difficulty", value: "hard", count: 2 },
        ],
      },
      now,
    );
    const { trends, usage } = await service.overview("2026-12-24", "2026-12-26", now);
    expect(trends.starts).toEqual({ now: [3, 0, 1], before: [0, 0, 10] });
    expect(trends.songs.now).toEqual([0, 0, 9]);
    expect(usage["round.difficulty"]).toEqual({ easy: 0, medium: 0, hard: 2 });
    expect(usage).not.toHaveProperty(["songs.local"]);
  });

  it("only counts downloads that are new", async () => {
    const downloads = async () => (await service.overview("2026-12-26", "2026-12-26", now)).trends.downloads.now;
    await service.addDownloads([{ version: "0.7.0", system: "windows", total: 500 }], now);
    expect(await downloads()).toEqual([0]);
    await service.addDownloads(
      [
        { version: "0.7.0", system: "windows", total: 503 },
        { version: "0.8.0", system: "linux", total: 2 },
      ],
      now,
    );
    expect(await downloads()).toEqual([5]);
    await service.addDownloads([{ version: "0.7.0", system: "windows", total: 503 }], now);
    expect(await downloads()).toEqual([5]);
  });

  it("counts starts per version, the newest first", async () => {
    const start = (version: string, value: string, count: number) =>
      service.addCounts({ version, counts: [{ event: "game.start", value, count }] }, now);
    await start("0.9.0", "all", 40);
    await start("0.10.0", "all", 20);
    await start("0.10.0", "with-error", 3);
    expect((await service.overview("2026-11-29", "2026-12-26", now)).versions).toEqual([
      { version: "0.10.0", starts: 20, withError: 3 },
      { version: "0.9.0", starts: 40, withError: 0 },
    ]);
  });

  it("counts new and returned errors of the last week", async () => {
    await service.recordError(report({ name: "New" }), now);
    await service.recordError(report({ name: "Old" }), daysAgo(20));
    await service.recordError(report({ name: "Back" }), daysAgo(20));
    await db
      .update(errorGroups)
      .set({ returnedAt: daysAgo(1) })
      .where(eq(errorGroups.name, "Back"));
    expect((await service.overview("2026-11-29", "2026-12-26", now)).errors).toEqual({ new: 1, returned: 1 });
  });

  it("only takes versions that were released", async () => {
    await service.addRelease("0.8.0");
    await service.addRelease("0.8.0");
    expect(await service.isReleased("0.8.0")).toBe(true);
    expect(await service.isReleased("9.9.9")).toBe(false);
  });

  it("only emails verified admins", async () => {
    const mail = () => `${crypto.randomUUID()}@example.invalid`;
    const [admin, unverified, player] = [mail(), mail(), mail()];
    await db.insert(users).values([
      { email: admin, emailVerified: true, role: "admin" },
      { email: unverified, role: "admin" },
      { email: player, emailVerified: true },
    ]);
    const emails = await service.adminEmails();
    expect(emails).toContain(admin);
    expect(emails).not.toContain(unverified);
    expect(emails).not.toContain(player);
  });
});
