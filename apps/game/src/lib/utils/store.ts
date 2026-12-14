import { createEffect, createRoot, createSignal, createStore, deep, reconcile, snapshot } from "solid-js";
import * as v from "valibot";

import { native } from "~/lib/native/client";

export interface PersistentStoreOptions<T> {
  filename: string;
  schema: v.GenericSchema<unknown, T>;
  defaults: T;
}

/**
 * - `idle`: not loaded yet, edits are kept in memory only.
 * - `ready`: loaded, every change is saved.
 * - `readonly`: the file couldn't be read (or a broken one couldn't be backed up), so it is never overwritten.
 */
export type PersistenceStatus = "idle" | "ready" | "readonly";

export type StoredData<T> =
  | { kind: "missing" }
  | { kind: "valid"; value: T }
  | { kind: "invalid"; issues: v.BaseIssue<unknown>[] };

/** Validates (and migrates) a store file's contents. `null` (or an empty object) is a store that was never saved. */
export function parseStoredData<T>(schema: v.GenericSchema<unknown, T>, data: Record<string, unknown> | null) {
  if (!data || Object.keys(data).length === 0) return { kind: "missing" } as StoredData<T>;
  const result = v.safeParse(schema, data);
  return (
    result.success ? { kind: "valid", value: result.output } : { kind: "invalid", issues: result.issues }
  ) as StoredData<T>;
}

export function backupFilename(filename: string, date = new Date()): string {
  const timestamp = date.toISOString().replace(/[:.]/g, "-");
  const dot = filename.lastIndexOf(".");
  const [name, extension] = dot > 0 ? [filename.slice(0, dot), filename.slice(dot)] : [filename, ""];
  return `${name}_backup_${timestamp}${extension}`;
}

type Update<V> = V | ((prev: V) => V);

/** The old path-based setter, kept for callers outside the stores. Prefer the stores' domain methods or `setState`. */
export interface PathUpdater<T> {
  <K1 extends keyof T>(k1: K1, value: Update<T[K1]>): void;
  <K1 extends keyof T, K2 extends keyof T[K1]>(k1: K1, k2: K2, value: Update<T[K1][K2]>): void;
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

const plain = <V>(value: V): V => (typeof value === "object" && value !== null ? snapshot(value) : value);

export function createPersistentStore<T extends object>(options: PersistentStoreOptions<T>) {
  const { filename, schema, defaults } = options;

  // Stores write into the object they wrap, so they get their own copy of the defaults.
  const [state, setState] = createStore<T>(structuredClone(defaults) as never);
  const [status, setStatus] = createSignal<PersistenceStatus>("idle");

  const update = ((...args: unknown[]) => {
    const value = args.pop();
    const keys = args as PropertyKey[];
    setState((draft) => {
      let target = draft as Record<PropertyKey, unknown>;
      for (const key of keys.slice(0, -1)) target = target[key] as Record<PropertyKey, unknown>;
      const last = keys.at(-1) as PropertyKey;
      const next = typeof value === "function" ? value(plain(target[last])) : value;
      const current = target[last];
      // Merged into what's there (positionally: settings lists have no ids), so a new object for a group of
      // settings only wakes the readers of the values that actually changed.
      if (isObject(next) && isObject(current) && Array.isArray(next) === Array.isArray(current)) {
        reconcile(next, null)(current);
      } else {
        target[last] = next;
      }
    });
  }) as PathUpdater<T>;

  /** Replaces the whole state. */
  const replace = (value: T) => setState(reconcile(structuredClone(value), null));

  async function load(): Promise<void> {
    let data: Record<string, unknown> | null;
    try {
      data = await native.store.read({ file: filename });
    } catch (error) {
      // Not the same as a missing file: keep the defaults in memory, but never overwrite what's there.
      console.error(`Couldn't read ${filename}, changes won't be saved:`, error);
      setStatus("readonly");
      return;
    }

    const stored = parseStoredData(schema, data);
    if (stored.kind === "invalid" && data) {
      console.warn(`${filename} is invalid, starting with defaults:`, stored.issues);
      try {
        const backup = backupFilename(filename);
        // Awaited to disk: only then may the defaults replace the original.
        await native.store.writeNow({ file: backup, data });
        console.warn(`Backed up ${filename} to ${backup}`);
      } catch (error) {
        console.error(`Couldn't back up ${filename}, changes won't be saved:`, error);
        setStatus("readonly");
        return;
      }
    }

    setState(reconcile(stored.kind === "valid" ? stored.value : structuredClone(defaults), null));
    setStatus("ready");
  }

  let loading: Promise<void> | undefined;
  /** Loads the file once; later calls share the first load. */
  const initialize = () => (loading ??= load());

  createRoot(() => {
    createEffect(
      () => (status() === "ready" ? deep(state) : undefined),
      (data) => {
        if (!data) return;
        native.store
          .write({ file: filename, data: data as Record<string, unknown> })
          .catch((error: unknown) => console.error(`Couldn't save ${filename}:`, error));
      },
    );
  });

  return {
    /** The reactive state. */
    state,
    /** Draft setter: `setState((draft) => { draft.x = 1 })`. */
    setState,
    update,
    replace,
    initialize,
    initialized: () => status() !== "idle",
    status,
  };
}
