import { createMemo, createSignal, onCleanup } from "solid-js";

/** Highlight the tap until the game moves its cursor. An unrelated panel update must not reset it. */
export function createCursor(fromGame: () => number, act: (index: number) => Promise<boolean>) {
  const gameCursor = createMemo(fromGame);
  const [cursor, setCursor] = createSignal(gameCursor);
  let request = 0;
  onCleanup(() => request++);

  const tap = async (index: number) => {
    const id = ++request;
    setCursor(index);
    if (!(await act(index)) && request === id) setCursor(gameCursor());
  };
  return [cursor, tap] as const;
}
