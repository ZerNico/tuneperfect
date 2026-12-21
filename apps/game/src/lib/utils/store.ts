import { createEffect, createRoot, createSignal, createStore, deep, type NoFn, reconcile } from "solid-js";

import { readStoreFile, saveStoreFile, type StoreFile } from "./store-file";

type PersistenceStatus = "idle" | "ready" | "readonly";

export function createPersistentStore<T extends Record<string, unknown>>(file: StoreFile<NoFn<T>>) {
  const [state, setState] = createStore<T>(structuredClone(file.defaults));
  const [status, setStatus] = createSignal<PersistenceStatus>("idle");

  async function load() {
    const data = await readStoreFile(file);
    if (data === null) {
      setStatus("readonly");
      return;
    }
    // Match positionally: settings lists don't necessarily have IDs.
    setState(reconcile(data, null));
    setStatus("ready");
  }

  let loading: Promise<void> | undefined;
  const initialize = () => (loading ??= load());

  createRoot(() => {
    createEffect(
      () => {
        // Track the nested sections before reconciliation. Only the disk write waits for readiness.
        const data = deep(state);
        return status() === "ready" ? data : undefined;
      },
      (data) => {
        if (data) void saveStoreFile(file.filename, data);
      },
    );
  });

  return { state, setState, initialize, status };
}
