import { afterEach, describe, expect, it, type Mock, mock, spyOn } from "bun:test";

import { call } from "@orpc/server";

import { authedContext, expectORPCError, makeUser } from "../../test/helpers";
import { db } from "../lib/db";
import { redis } from "../lib/redis";
import { publicUserColumns } from "../user/models";
import { userRouter } from "../user/router";
import { userService } from "../user/service";
import { adminRouter, telemetryRouter } from "./router";
import { telemetryService } from "./service";

const context = () => ({ headers: new Headers({ "x-forwarded-for": "203.0.113.7" }), resHeaders: new Headers() });

const report = {
  code: "round.start" as const,
  name: "TypeError",
  message: "",
  frames: [{ name: "start", file: "src/lib/round.ts", line: 1 }],
  version: "0.8.0",
  system: "windows-x64" as const,
};

afterEach(() => {
  mock.restore();
  (redis.evalSha as unknown as Mock<() => Promise<unknown>>).mockImplementation(async () => [1, 1000]);
});

describe("reportError", () => {
  it("counts an error of a released game without a login", async () => {
    spyOn(telemetryService, "isReleased").mockResolvedValue(true);
    const record = spyOn(telemetryService, "recordError").mockResolvedValue(true);
    await call(telemetryRouter.reportError, report, { context: context() });
    expect(record).toHaveBeenCalledWith({ ...report, source: "game" });
  });

  it("says so when it can't take an error, for whoever sent it by hand", async () => {
    const released = spyOn(telemetryService, "isReleased").mockResolvedValue(false);
    const record = spyOn(telemetryService, "recordError").mockResolvedValue(false);
    await expectORPCError(call(telemetryRouter.reportError, report, { context: context() }), "BAD_REQUEST");
    expect(record).not.toHaveBeenCalled();

    released.mockResolvedValue(true);
    await expectORPCError(call(telemetryRouter.reportError, report, { context: context() }), "RATE_LIMIT_EXCEEDED");
  });

  it("refuses unknown codes, systems and oversized reports", async () => {
    for (const wrong of [
      { code: "made.up" },
      { system: "toaster" },
      { message: "x".repeat(301) },
      { frames: Array.from({ length: 21 }, () => report.frames[0]) },
    ]) {
      await expectORPCError(
        call(telemetryRouter.reportError, { ...report, ...wrong } as typeof report, { context: context() }),
        "BAD_REQUEST",
      );
    }
  });

  it("takes nothing over the limit, and nothing without Redis", async () => {
    spyOn(telemetryService, "isReleased").mockResolvedValue(true);
    const record = spyOn(telemetryService, "recordError").mockResolvedValue(true);
    const counter = redis.evalSha as unknown as Mock<() => Promise<unknown>>;

    counter.mockImplementationOnce(async () => [1, 1000]).mockImplementationOnce(async () => [41, 1000]);
    await expectORPCError(call(telemetryRouter.reportError, report, { context: context() }), "RATE_LIMIT_EXCEEDED");

    counter.mockImplementation(async () => {
      throw new Error("Redis is gone");
    });
    await expectORPCError(call(telemetryRouter.reportError, report, { context: context() }), "RATE_LIMIT_EXCEEDED");
    expect(record).not.toHaveBeenCalled();
  });
});

describe("reportAppError", () => {
  const appReport = {
    code: "microphone.start" as const,
    name: "TypeError",
    message: "",
    frames: [{ name: "start", file: "unknown", line: 1, column: 2 }],
    system: "ios" as const,
  };

  it("counts an error of the phone app for the deployed version", async () => {
    const record = spyOn(telemetryService, "recordError").mockResolvedValue(true);
    await call(telemetryRouter.reportAppError, appReport, { context: context() });
    expect(record).toHaveBeenCalledWith({
      ...appReport,
      frames: [{ name: "start", file: "unknown", line: 1 }],
      source: "app",
      version: "0.0.0-test",
    });
  });

  it("refuses what the app doesn't send", async () => {
    for (const wrong of [{ code: "round.start" }, { system: "windows-x64" }, { name: "" }]) {
      await expectORPCError(
        call(telemetryRouter.reportAppError, { ...appReport, ...wrong } as never, { context: context() }),
        "BAD_REQUEST",
      );
    }
  });
});

describe("count", () => {
  const counts = { version: "0.8.0", counts: [{ event: "songs.local", value: "worked", count: 1 }] };

  it("counts for released games", async () => {
    const released = spyOn(telemetryService, "isReleased").mockResolvedValue(true);
    const add = spyOn(telemetryService, "addCounts").mockResolvedValue();
    await call(telemetryRouter.count, counts, { context: context() });
    expect(add).toHaveBeenCalledWith(counts);

    released.mockResolvedValue(false);
    await call(telemetryRouter.count, counts, { context: context() });
    expect(add).toHaveBeenCalledTimes(1);
  });

  it("refuses what no game counts", async () => {
    for (const wrong of [
      { event: "made.up", value: "worked", count: 1 },
      { event: "songs.local", value: "Waterloo", count: 1 },
      { event: "toString", value: "worked", count: 1 },
      { event: "songs.local", value: "worked", count: 51 },
      { event: "songs.local", value: "worked", count: 0 },
      { event: "songs.local", value: "worked", count: 1.5 },
    ]) {
      await expectORPCError(
        call(telemetryRouter.count, { ...counts, counts: [wrong] }, { context: context() }),
        "BAD_REQUEST",
      );
    }
    await expectORPCError(
      call(telemetryRouter.count, { ...counts, counts: [] }, { context: context() }),
      "BAD_REQUEST",
    );
  });

  it("counts nothing over the limit", async () => {
    spyOn(telemetryService, "isReleased").mockResolvedValue(true);
    const add = spyOn(telemetryService, "addCounts").mockResolvedValue();
    (redis.evalSha as unknown as Mock<() => Promise<unknown>>)
      .mockImplementationOnce(async () => [1, 1000])
      .mockImplementationOnce(async () => [1001, 1000]);
    await expectORPCError(call(telemetryRouter.count, counts, { context: context() }), "RATE_LIMIT_EXCEEDED");
    expect(add).not.toHaveBeenCalled();
  });
});

describe("admin", () => {
  const findUser = db.query.users.findFirst as unknown as Mock<() => Promise<unknown>>;

  it("shows errors to admins", async () => {
    findUser.mockResolvedValueOnce({ role: "admin" });
    spyOn(telemetryService, "listErrors").mockResolvedValue([]);
    expect(await call(adminRouter.errors, undefined, { context: await authedContext(makeUser()) })).toEqual([]);
  });

  it("doesn't exist for anyone else", async () => {
    const id = crypto.randomUUID();
    const calls = [
      (context: Awaited<ReturnType<typeof authedContext>>) => call(adminRouter.errors, undefined, { context }),
      (context: Awaited<ReturnType<typeof authedContext>>) =>
        call(adminRouter.overview, { from: "2026-12-20", to: "2026-12-26" }, { context }),
      (context: Awaited<ReturnType<typeof authedContext>>) => call(adminRouter.errorDays, { id }, { context }),
      (context: Awaited<ReturnType<typeof authedContext>>) =>
        call(adminRouter.setErrorStatus, { id, status: "fixed" }, { context }),
    ];
    for (const request of calls) {
      findUser.mockResolvedValueOnce({ role: "user" });
      await expectORPCError(request(await authedContext(makeUser({ role: "admin" }))), "NOT_FOUND");
      await expectORPCError(request({ headers: new Headers() } as never), "UNAUTHORIZED");
    }
  });

  it("can't be reached through the profile, and others don't see it", async () => {
    const user = makeUser();
    const update = spyOn(userService, "updateUser").mockResolvedValue({ ...user, password: null });
    spyOn(userService, "getUserByUsername").mockResolvedValue(undefined);
    await call(userRouter.updateMe, { username: "newname", role: "admin" } as never, {
      context: await authedContext(user),
    });
    expect(update).toHaveBeenCalledWith(user.id, { username: "newname" });
    expect(publicUserColumns).not.toHaveProperty("role");
  });
});
