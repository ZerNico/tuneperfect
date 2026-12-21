import { createRoot, createSignal, flush } from "solid-js";
import { expect, it } from "vitest";

import { createCursor } from "./cursor";

it("keeps taps through unrelated snapshots and ignores a late refusal of an earlier tap", async () => {
  const [panel, update] = createSignal({ cursor: 1 });
  const pending = Array.from({ length: 3 }, () => Promise.withResolvers<boolean>());
  let request = 0;
  const { cursor, tap, dispose } = createRoot((dispose) => {
    const [cursor, tap] = createCursor(
      () => panel().cursor,
      () => pending[request++]!.promise,
    );
    return { cursor, tap, dispose };
  });
  try {
    flush();
    const first = tap(3);
    const again = tap(3);
    flush();
    update({ cursor: 1 });
    flush();
    pending[0]!.resolve(false);
    await first;
    flush();
    expect(cursor()).toBe(3);
    pending[1]!.resolve(true);
    await again;
    update({ cursor: 2 });
    flush();
    expect(cursor()).toBe(2);
    const last = tap(4);
    flush();
    expect(cursor()).toBe(4);
    pending[2]!.resolve(false);
    await last;
    flush();
    expect(cursor()).toBe(2);
  } finally {
    dispose();
  }
});
