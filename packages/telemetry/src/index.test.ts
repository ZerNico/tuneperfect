import { describe, expect, it } from "bun:test";

import { describeBundled, describeError, describeForPlayer, parseStack } from ".";

const withStack = (message: string, frames: string[], name = "TypeError") => ({
  name,
  message,
  stack: [`${name}: ${message}`, ...frames.map((frame) => `    ${frame}`)].join("\n"),
});

describe("parseStack", () => {
  it("reads V8 frames", () => {
    expect(
      parseStack(
        "Error: x\n    at Object.start (app://tuneperfect/assets/game-Dg.js:12:34)\n    at app://tuneperfect/assets/a.js:1:2",
      ),
    ).toEqual([
      { name: "Object.start", file: "app://tuneperfect/assets/game-Dg.js", line: 12, column: 34 },
      { name: "", file: "app://tuneperfect/assets/a.js", line: 1, column: 2 },
    ]);
  });

  it("reads Safari frames", () => {
    expect(parseStack("start@https://app.example/assets/a.js:12:34\n@https://app.example/assets/a.js:1:2")).toEqual([
      { name: "start", file: "https://app.example/assets/a.js", line: 12, column: 34 },
      { name: "", file: "https://app.example/assets/a.js", line: 1, column: 2 },
    ]);
  });

  it("copes with a message of several lines and with nothing", () => {
    expect(parseStack("Error: one\ntwo\nthree")).toEqual([]);
    expect(parseStack("")).toEqual([]);
  });
});

describe("what's sent without asking", () => {
  it("keeps the messages JavaScript writes itself", () => {
    for (const message of [
      "Cannot read properties of null",
      "song.voices.map is not a function",
      "round is not defined",
      "Cannot access 'queue' before initialization",
      "undefined is not an object (evaluating 'a.b')",
      "Maximum call stack size exceeded",
      "fetch failed",
    ]) {
      expect(describeError(new TypeError(message)).message).toBe(message);
    }
  });

  it("leaves out the key that was missing, it can be anything", () => {
    for (const key of ["GuestSinger", "192.168.1.1", "Anna's mic", "a\nb"]) {
      let caught: unknown;
      try {
        expect((undefined as unknown as Record<string, unknown>)[key]).toBe(0);
      } catch (error) {
        caught = error;
      }
      expect(JSON.stringify(describeError(caught))).not.toContain(key.slice(0, 5));
      const written = new TypeError(`Cannot read properties of undefined (reading '${key}')`);
      expect(describeError(written).message).toBe("Cannot read properties of undefined");
    }
  });

  it("keeps nothing of the folder the game is in", () => {
    const { frames } = describeError(
      withStack("x", [
        "at a (/home/anna/src/karaoke-anna/resources/app/dist-electron/main.cjs:1:2)",
        "at b (C:\\assets\\Anna\\Tune Perfect\\dist-electron\\main.cjs:1:2)",
        "at c (/usr/src/app/src/user/service.ts:1:2)",
        "at d (../../src/components/assets/icon.tsx:1:2)",
      ]),
    );
    expect(frames.map((frame) => frame.file)).toEqual([
      "dist-electron/main.cjs",
      "dist-electron/main.cjs",
      "src/user/service.ts",
      "src/components/assets/icon.tsx",
    ]);
  });

  it("drops everything else", () => {
    for (const message of [
      "ENOENT: no such file or directory, open '/Users/anna/Songs/ABBA - Waterloo/song.txt'",
      "Failed to read C:\\Users\\anna\\Songs\\song.txt",
      "Microphone 'Anna’s AirPods' is gone",
      "Failed query: insert into users values ($1) params: anna@example.com",
      "[WebRTC] error for user 00000000-0000-4000-8000-000000000001",
      `Unexpected token 'W', "Waterloo" is not valid JSON`,
      "connect ECONNREFUSED 192.168.178.20:3002",
      "Waterloo is not a song",
      "round is not defined\nAnna",
      "Anna Waterloo is not defined",
    ]) {
      expect(describeError(new TypeError(message)).message).toBe("");
    }
  });

  it("keeps our files and drops the folders they're in", () => {
    const { frames } = describeError(
      withStack("x", [
        "at start (/Users/anna/Games/Tune Perfect.app/Contents/Resources/app/dist-electron/main.cjs:5:6)",
        "at Object.read (C:\\Users\\anna\\Tune Perfect\\resources\\app\\src\\lib\\store.ts:7:8)",
        "at async load (/Users/anna/tuneperfect/apps/game/src/lib/native/client.ts:9:1)",
        "at call (/Users/anna/tuneperfect/node_modules/.bun/@orpc+client@1/node_modules/@orpc/client/dist/index.mjs:3:4)",
        "at node:internal/process/task_queues:95:5",
        "at eval (/Users/anna/Songs/ABBA - Waterloo.js:1:1)",
      ]),
    );
    expect(frames).toEqual([
      { name: "start", file: "dist-electron/main.cjs", line: 5 },
      { name: "Object.read", file: "src/lib/store.ts", line: 7 },
      { name: "load", file: "src/lib/native/client.ts", line: 9 },
      { name: "call", file: "@orpc/client", line: 3 },
      { name: "anonymous", file: "node:internal/process/task_queues", line: 95 },
      { name: "eval", file: "unknown", line: 1 },
    ]);
  });

  it("never sends a made-up name or function", () => {
    const { name, frames } = describeError(withStack("x", ["at Anna's song (a.js:1:1)"], "Anna’s error /Users/anna"));
    expect(name).toBe("Error");
    expect(frames).toEqual([{ name: "anonymous", file: "unknown", line: 1 }]);
  });

  it("uses the resolved frame", () => {
    const { frames } = describeError(withStack("x", ["at a (app://tuneperfect/assets/a.js:1:2)"]), (frame) => ({
      ...frame,
      file: "../../src/lib/round.ts",
      line: 40,
    }));
    expect(frames).toEqual([{ name: "a", file: "src/lib/round.ts", line: 40 }]);
  });

  it("takes anything that can be thrown", () => {
    for (const thrown of ["Waterloo", null, undefined, 5, {}, { stack: 5, name: {} }]) {
      expect(describeError(thrown)).toEqual({ name: "Error", message: "", frames: [] });
    }
  });
});

describe("a minified bundle", () => {
  it("keeps the column to find the original later", () => {
    const { frames } = describeBundled(withStack("x", ["at a (https://app.example/assets/index-Dg3.js:1:4711)"]));
    expect(frames).toEqual([{ name: "a", file: "assets/index-Dg3.js", line: 1, column: 4711 }]);
    expect(describeBundled("Waterloo")).toEqual({ name: "Error", message: "", frames: [] });
  });
});

describe("what the player reads before sending", () => {
  it("keeps the message but not the folders", () => {
    expect(describeForPlayer(new Error("Can't open '/Users/anna/Songs/ABBA/song.txt'")).message).toBe(
      "Can't open '…/song.txt'",
    );
    expect(describeForPlayer(new Error("Can't open C:\\Users\\anna\\Songs\\song.txt")).message).toBe(
      "Can't open …/song.txt",
    );
    expect(describeForPlayer("Something broke").message).toBe("Something broke");
  });
});
