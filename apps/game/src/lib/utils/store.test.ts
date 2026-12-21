import { flush } from "solid-js";
import * as v from "valibot";
import { beforeEach, describe, expect, it, vi } from "vitest";

const files = new Map<string, Record<string, unknown>>();
const unreadable = new Set<string>();
const writes: { file: string; data: Record<string, unknown> }[] = [];
let failBackups = false;

vi.mock("~/lib/native/client", () => ({
  native: {
    store: {
      read: async ({ file }: { file: string }) => {
        if (unreadable.has(file)) throw new Error("EACCES");
        return files.get(file) ?? null;
      },
      write: async ({ file, data }: { file: string; data: Record<string, unknown> }) => {
        writes.push({ file, data: structuredClone(data) });
        files.set(file, data);
      },
      writeNow: async ({ file, data }: { file: string; data: Record<string, unknown> }) => {
        if (failBackups) throw new Error("ENOSPC");
        writes.push({ file, data: structuredClone(data) });
        files.set(file, data);
      },
    },
  },
}));

const { createPersistentStore } = await import("./store");

const schema = v.union([
  v.object({ version: v.literal("2"), list: v.array(v.number()), nested: v.object({ name: v.string() }) }),
  v.pipe(
    v.object({ version: v.literal("1"), list: v.array(v.number()) }),
    v.transform((old) => ({ version: "2" as const, list: old.list, nested: { name: "migrated" } })),
  ),
]);
const defaults = { version: "2" as const, list: [] as number[], nested: { name: "default" } };

let counter = 0;
const create = (data?: Record<string, unknown>) => {
  const filename = `test-${counter++}.json`;
  if (data) files.set(filename, data);
  return { filename, store: createPersistentStore({ filename, schema, defaults }) };
};

/** Lets the load and the persistence effect run. */
const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
    flush();
  }
};

const writesTo = (file: string) => writes.filter((write) => write.file === file).map((write) => write.data);

beforeEach(() => {
  writes.length = 0;
  failBackups = false;
});

describe("persistent store", () => {
  it.each([undefined, {}])("initializes a missing or empty file with defaults without a backup (%j)", async (data) => {
    const { filename, store } = create(data);
    await store.initialize();
    await settle();
    expect(store.status()).toBe("ready");
    expect(writes).toEqual([{ file: filename, data: defaults }]);
  });

  it("loads, migrates and saves every change", async () => {
    const { filename, store } = create({ version: "1", list: [1] });
    await store.initialize();
    await settle();
    expect(store.state.nested.name).toBe("migrated");
    expect(writesTo(filename)).toEqual([{ version: "2", list: [1], nested: { name: "migrated" } }]);

    store.setState((draft) => {
      draft.list.push(2);
      draft.nested.name = "edited";
    });
    await settle();
    expect(writesTo(filename).at(-1)).toEqual({ version: "2", list: [1, 2], nested: { name: "edited" } });
  });

  it("persists both draft edits from the same tick in a single write", async () => {
    const { filename, store } = create();
    await store.initialize();
    await settle();
    writes.length = 0;
    for (const n of [1, 2])
      store.setState((draft) => {
        draft.list.push(n);
      });
    await settle();
    expect(writesTo(filename)).toEqual([{ ...defaults, list: [1, 2] }]);
  });

  it("hydrates sections in place and removes obsolete fields on replacement", async () => {
    const filename = `sections-${counter++}.json`;
    const schema = v.object({
      volume: v.object({ master: v.number(), music: v.number() }),
      device: v.optional(v.string()),
    });
    const store = createPersistentStore({
      filename,
      schema,
      defaults: { volume: { master: 1, music: 1 }, device: "mic" },
    });
    const volume = store.state.volume;
    files.set(filename, { volume: { master: 0.8, music: 1 } });
    await store.initialize();
    await settle();
    expect(store.state.volume).toBe(volume);
    expect(volume.master).toBe(0.8);
    expect(store.state).not.toHaveProperty("device");
    expect(writesTo(filename)).toEqual([{ volume: { master: 0.8, music: 1 } }]);
  });

  it("shares one load between callers", async () => {
    const { store } = create();
    expect(store.initialize()).toBe(store.initialize());
  });

  it("backs up an invalid file before starting with the defaults", async () => {
    const { filename, store } = create({ version: "3", list: "nope" });
    await store.initialize();
    await settle();
    expect(writes).toEqual([
      { file: expect.stringContaining(filename.replace(".json", "_backup_")), data: { version: "3", list: "nope" } },
      { file: filename, data: defaults },
    ]);
    expect(store.state.nested.name).toBe("default");
    expect(store.status()).toBe("ready");
  });

  it("keeps an invalid file when its backup fails", async () => {
    const { filename, store } = create({ version: "3", list: "nope" });
    failBackups = true;
    await store.initialize();
    store.setState((draft) => {
      draft.list.push(1);
    });
    await settle();
    expect(store.status()).toBe("readonly");
    expect(writesTo(filename)).toEqual([]);
  });

  it("never overwrites a file it couldn't read", async () => {
    const { filename, store } = create();
    unreadable.add(filename);
    await store.initialize();
    store.setState((draft) => {
      draft.list.push(1);
    });
    await settle();
    expect(store.status()).toBe("readonly");
    expect(writesTo(filename)).toEqual([]);
  });

  it("doesn't save before it has loaded", async () => {
    const { filename, store } = create();
    store.setState((draft) => {
      draft.list.push(1);
    });
    await settle();
    expect(writesTo(filename)).toEqual([]);
  });
});
