import { DEFAULT_PHONE_DELAY_MS, phoneDelaySchema } from "@tuneperfect/webrtc/contracts/game";
import { createSignal } from "solid-js";
import * as v from "valibot";

const STORAGE_KEY = "phone-mic-delay-ms";

function readDelay() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null) return v.parse(phoneDelaySchema, JSON.parse(saved));
  } catch {
    // Storage can be blocked or hold an invalid value from an older app.
  }
  return DEFAULT_PHONE_DELAY_MS;
}

export function createPhoneTiming() {
  const [delay, setDelay] = createSignal(readDelay());
  const change = (ms: number) => {
    if (!v.is(phoneDelaySchema, ms)) return;
    setDelay(ms);
    try {
      localStorage.setItem(STORAGE_KEY, String(ms));
    } catch {
      // The in-memory adjustment still works for the rest of this visit.
    }
  };
  return { delay, change };
}

export const phoneTiming = createPhoneTiming();
