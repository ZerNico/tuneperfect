import { createHash } from "node:crypto";

import { COUNTS, type ErrorDescription, formatFrame, type GameCounts, type ReportFrame } from "@tuneperfect/telemetry";
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import semver from "semver";

import { env } from "../config/env";
import { db, type DB } from "../lib/db";
import { dailyCounts, downloadTotals, errorDailyCounts, errorGroups, releases, users } from "../lib/db/schema";
import type { DownloadTotal } from "./downloads";
import type { ErrorStatus } from "./models";

export interface ErrorReport extends ErrorDescription {
  source: "game" | "app" | "api";
  code: string;
  version: string;
  system: string;
  /** Counted before, this only adds its message. */
  again?: boolean;
}

/** Per source, so made-up game reports can't keep errors of the API out. */
export const MAX_NEW_GROUPS_PER_DAY = 100;
export const KEEP_DAYS = 90;
const CHART_DAYS = 14;
const LIST_LIMIT = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Only the API counts these, so it isn't in the list games may send. */
const DOWNLOADS = "downloads";
const TREND_OF: Record<string, string> = {
  "game.start": "starts",
  "songs.local": "songs",
  "songs.online": "songs",
  [DOWNLOADS]: "downloads",
};

const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const addDays = (day: string, days: number) => isoDay(new Date(Date.parse(day) + days * DAY_MS));
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** This API's version, the way games write theirs. */
export const apiVersion = semver.clean(env.VERSION) ?? env.VERSION;

/** The first function of ours. Without the line, and the bundle's hash, a new release would make every error a new one. */
function place(frames: readonly ReportFrame[]): string {
  const own = frames.find((frame) => /^(src|electron|dist|dist-electron|assets)\//.test(frame.file));
  return own ? `${own.name} ${own.file.replace(/-[\w-]{8}(\.\w+)$/, "$1")}` : "";
}

export const fingerprint = (report: Pick<ErrorReport, "source" | "code" | "name" | "frames">) =>
  createHash("sha256")
    .update(JSON.stringify([report.source, report.code, report.name, place(report.frames)]))
    .digest("hex");

export class TelemetryService {
  constructor(private readonly db: DB) {}

  async addRelease(version: string) {
    await this.db.insert(releases).values({ version }).onConflictDoNothing();
  }

  async isReleased(version: string) {
    return !!(await this.db.query.releases.findFirst({ where: { version }, columns: { version: true } }));
  }

  async addCounts({ version, counts }: GameCounts, now = new Date()) {
    const sums = new Map<string, typeof dailyCounts.$inferInsert>();
    for (const { event, value, count } of counts) {
      const key = `${event} ${value}`;
      sums.set(key, { day: isoDay(now), event, value, version, count: count + (sums.get(key)?.count ?? 0) });
    }
    // Always in the same order, so two requests can't wait for each other's rows.
    const rows = [...sums].toSorted(([a], [b]) => (a < b ? -1 : 1)).map(([, row]) => row);
    await this.db
      .insert(dailyCounts)
      .values(rows)
      .onConflictDoUpdate({
        target: [dailyCounts.day, dailyCounts.event, dailyCounts.value, dailyCounts.version],
        set: { count: sql`${dailyCounts.count} + excluded.count` },
      });
  }

  /** The days from `from` to `to`, next to the same weekdays before them. */
  async overview(from: string, to: string, now = new Date()) {
    const days = daysBetween(from, to) + 1;
    // Whole weeks back: a weekend is only comparable to a weekend.
    const back = Math.ceil(days / 7) * 7;
    const total = sql<number>`sum(${dailyCounts.count})::int`;
    const inRange = (start: string, end: string) => and(gte(dailyCounts.day, start), lte(dailyCounts.day, end));
    const totals = (start: string, end: string) =>
      this.db
        .select({ event: dailyCounts.event, value: dailyCounts.value, count: total })
        .from(dailyCounts)
        .where(inRange(start, end))
        .groupBy(dailyCounts.event, dailyCounts.value);
    const [beforeFrom, beforeTo] = [addDays(from, -back), addDays(to, -back)];

    const [current, before, trend, starts, released, [errors]] = await Promise.all([
      totals(from, to),
      totals(beforeFrom, beforeTo),
      this.db
        .select({ day: dailyCounts.day, event: dailyCounts.event, count: total })
        .from(dailyCounts)
        .where(
          and(
            or(inRange(from, to), inRange(beforeFrom, beforeTo)),
            or(
              and(eq(dailyCounts.event, "game.start"), eq(dailyCounts.value, "all")),
              and(inArray(dailyCounts.event, ["songs.local", "songs.online"]), eq(dailyCounts.value, "worked")),
              eq(dailyCounts.event, DOWNLOADS),
            ),
          ),
        )
        .groupBy(dailyCounts.day, dailyCounts.event),
      this.db
        .select({ version: dailyCounts.version, value: dailyCounts.value, count: total })
        .from(dailyCounts)
        .where(and(eq(dailyCounts.event, "game.start"), inRange(from, to)))
        .groupBy(dailyCounts.version, dailyCounts.value),
      this.db
        .select({ version: releases.version, createdAt: releases.createdAt })
        .from(releases)
        .orderBy(releases.createdAt),
      this.db
        .select({
          new: sql<number>`(count(*) FILTER (WHERE ${errorGroups.returnedAt} IS NULL))::int`,
          returned: sql<number>`(count(*) FILTER (WHERE ${isNotNull(errorGroups.returnedAt)}))::int`,
        })
        .from(errorGroups)
        .where(
          and(
            eq(errorGroups.status, "open"),
            gte(
              sql`coalesce(${errorGroups.returnedAt}, ${errorGroups.createdAt})`,
              new Date(now.getTime() - 7 * DAY_MS),
            ),
          ),
        ),
    ]);

    const countOf = (rows: typeof current, event: string, value: string) =>
      rows.find((row) => row.event === event && row.value === value)?.count ?? 0;
    const outcomes = (rows: typeof current, event: string) => ({
      worked: countOf(rows, event, "worked"),
      failed: countOf(rows, event, "failed"),
    });
    const startsOf = (version: string, value: string) =>
      starts.find((row) => row.version === version && row.value === value)?.count ?? 0;

    const perDay = new Map<string, number>();
    for (const row of trend) {
      const key = `${row.day} ${TREND_OF[row.event]}`;
      perDay.set(key, (perDay.get(key) ?? 0) + row.count);
    }
    const daily = (metric: string, start: string) =>
      Array.from({ length: days }, (_, index) => perDay.get(`${addDays(start, index)} ${metric}`) ?? 0);
    const trendOf = (metric: string) => ({ now: daily(metric, from), before: daily(metric, beforeFrom) });

    return {
      errors: { new: errors?.new ?? 0, returned: errors?.returned ?? 0 },
      trends: { starts: trendOf("starts"), songs: trendOf("songs"), downloads: trendOf("downloads") },
      releases: released
        .map(({ version, createdAt }) => ({ version, day: isoDay(createdAt) }))
        .filter(({ day }) => day >= from && day <= to),
      reliability: Object.entries(COUNTS)
        .filter(([, values]) => (values as readonly string[]).includes("worked"))
        .map(([event]) => ({ event, ...outcomes(current, event), before: outcomes(before, event) })),
      versions: [...new Set(starts.map((row) => row.version))]
        .toSorted((a, b) => compareVersions(b, a))
        .map((version) => ({
          version,
          starts: startsOf(version, "all"),
          withError: startsOf(version, "with-error"),
        })),
      /** The rest: how often each value of an event was counted. */
      usage: Object.fromEntries(
        Object.entries(COUNTS)
          .filter(([event]) => event.startsWith("round.") || event.startsWith("game."))
          .map(([event, values]) => [
            event,
            Object.fromEntries(values.map((value) => [value, countOf(current, event, value)])),
          ]),
      ),
    };
  }

  /** Counts the downloads since the last time, from GitHub's totals per version and system. */
  async addDownloads(totals: DownloadTotal[], now = new Date()) {
    if (totals.length === 0) return;
    await this.db.transaction(async (tx) => {
      const known = await tx.select().from(downloadTotals);
      const last = new Map(known.map((row) => [`${row.version} ${row.system}`, row.total]));
      const added = totals.flatMap(({ version, system, total }) => {
        // The very first time, everything GitHub knows is from before.
        const previous = known.length === 0 ? total : (last.get(`${version} ${system}`) ?? 0);
        return total > previous
          ? [{ day: isoDay(now), event: DOWNLOADS, value: system, version, count: total - previous }]
          : [];
      });
      await tx
        .insert(downloadTotals)
        .values(totals)
        .onConflictDoUpdate({
          target: [downloadTotals.version, downloadTotals.system],
          set: { total: sql`excluded.total` },
        });
      if (added.length === 0) return;
      await tx
        .insert(dailyCounts)
        .values(added)
        .onConflictDoUpdate({
          target: [dailyCounts.day, dailyCounts.event, dailyCounts.value, dailyCounts.version],
          set: { count: sql`${dailyCounts.count} + excluded.count` },
        });
    });
  }

  /** Counts an error, and opens it again when it was fixed in an earlier version. False when there's no room today. */
  async recordError(report: ErrorReport, now = new Date()): Promise<boolean> {
    const key = fingerprint(report);
    const seen = {
      lastSeenAt: now,
      message: sql`CASE WHEN ${errorGroups.message} = '' THEN ${report.message} ELSE ${errorGroups.message} END`,
    };

    return await this.db.transaction(async (tx) => {
      let [group] = await tx.update(errorGroups).set(seen).where(eq(errorGroups.fingerprint, key)).returning();
      if (!group) {
        const [today] = await tx
          .select({ groups: count() })
          .from(errorGroups)
          .where(and(eq(errorGroups.source, report.source), gte(errorGroups.createdAt, new Date(isoDay(now)))));
        if ((today?.groups ?? 0) >= MAX_NEW_GROUPS_PER_DAY) return false;

        [group] = await tx
          .insert(errorGroups)
          .values({
            fingerprint: key,
            source: report.source,
            code: report.code,
            name: report.name,
            message: report.message,
            stack: report.frames.map(formatFrame).join("\n"),
            lastSeenAt: now,
            createdAt: now,
          })
          // Another request was first.
          .onConflictDoUpdate({ target: errorGroups.fingerprint, set: seen })
          .returning();
      }
      if (!group) return false;
      if (report.again) return true;

      await tx
        .insert(errorDailyCounts)
        .values({ groupId: group.id, day: isoDay(now), version: report.version, system: report.system, count: 1 })
        .onConflictDoUpdate({
          target: [errorDailyCounts.groupId, errorDailyCounts.day, errorDailyCounts.version, errorDailyCounts.system],
          set: { count: sql`${errorDailyCounts.count} + 1` },
        });

      if (group.status === "fixed" && isLater(report.version, group.fixedAfter)) {
        await tx
          .update(errorGroups)
          .set({ status: "open", returnedAt: now, notifiedAt: null })
          .where(eq(errorGroups.id, group.id));
      }
      return true;
    });
  }

  /** The latest ones of every status: few enough to filter in the browser. */
  async listErrors() {
    const groups = await this.db.select().from(errorGroups).orderBy(desc(errorGroups.lastSeenAt)).limit(LIST_LIMIT);
    if (groups.length === 0) return [];

    const totals = await this.db
      .select({
        groupId: errorDailyCounts.groupId,
        count: sql<number>`sum(${errorDailyCounts.count})::int`,
        versions: sql<string[]>`json_agg(DISTINCT ${errorDailyCounts.version})`,
        systems: sql<string[]>`json_agg(DISTINCT ${errorDailyCounts.system})`,
      })
      .from(errorDailyCounts)
      .where(
        inArray(
          errorDailyCounts.groupId,
          groups.map((group) => group.id),
        ),
      )
      .groupBy(errorDailyCounts.groupId);
    const byGroup = new Map(totals.map((total) => [total.groupId, total]));

    return groups.map((group) => {
      const total = byGroup.get(group.id);
      return {
        id: group.id,
        source: group.source,
        code: group.code,
        name: group.name,
        message: group.message,
        stack: group.stack,
        status: group.status,
        fixedAfter: group.fixedAfter,
        firstSeenAt: group.createdAt,
        lastSeenAt: group.lastSeenAt,
        returnedAt: group.returnedAt,
        count: total?.count ?? 0,
        versions: (total?.versions ?? []).toSorted((a, b) => compareVersions(b, a)),
        systems: (total?.systems ?? []).toSorted(),
      };
    });
  }

  /** How often an error happened on each of the last days, the ones without it included. */
  async errorDays(id: string, now = new Date()) {
    const days = Array.from({ length: CHART_DAYS }, (_, index) =>
      isoDay(new Date(now.getTime() - (CHART_DAYS - 1 - index) * DAY_MS)),
    );
    const rows = await this.db
      .select({ day: errorDailyCounts.day, count: sql<number>`sum(${errorDailyCounts.count})::int` })
      .from(errorDailyCounts)
      .where(and(eq(errorDailyCounts.groupId, id), gte(errorDailyCounts.day, days[0]!)))
      .groupBy(errorDailyCounts.day);
    const byDay = new Map(rows.map((row) => [row.day, row.count]));
    return days.map((day) => ({ day, count: byDay.get(day) ?? 0 }));
  }

  async setErrorStatus(id: string, status: ErrorStatus) {
    const [group] = await this.db
      .update(errorGroups)
      .set({ status, fixedAfter: status === "fixed" ? apiVersion : null })
      .where(eq(errorGroups.id, id))
      .returning({ id: errorGroups.id });
    return !!group;
  }

  /** Open errors nobody was told about yet, the oldest first. */
  async unannouncedErrors() {
    return await this.db
      .select()
      .from(errorGroups)
      .where(and(eq(errorGroups.status, "open"), isNull(errorGroups.notifiedAt)))
      .orderBy(errorGroups.createdAt);
  }

  async markAnnounced(ids: string[], now = new Date()) {
    await this.db.update(errorGroups).set({ notifiedAt: now }).where(inArray(errorGroups.id, ids));
  }

  async adminEmails() {
    const admins = await this.db
      .select({ email: users.email })
      .from(users)
      .where(and(eq(users.role, "admin"), eq(users.emailVerified, true)));
    return admins.map((admin) => admin.email);
  }

  async deleteOldErrors(now = new Date()) {
    const oldest = new Date(now.getTime() - KEEP_DAYS * DAY_MS);
    await this.db.delete(errorDailyCounts).where(lt(errorDailyCounts.day, isoDay(oldest)));
    const deleted = await this.db
      .delete(errorGroups)
      .where(lt(errorGroups.lastSeenAt, oldest))
      .returning({ id: errorGroups.id });
    return deleted.length;
  }
}

function compareVersions(a: string, b: string) {
  return semver.valid(a) && semver.valid(b) ? semver.compare(a, b) : a.localeCompare(b);
}

function isLater(version: string, than: string | null) {
  return than !== null && compareVersions(version, than) > 0;
}

export const telemetryService = new TelemetryService(db);
