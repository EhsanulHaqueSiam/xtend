import { useSyncExternalStore } from "react";

import { xAge } from "./format";

// One interval for every relative time on screen, running only while one is mounted.
let minute = 0;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  timer ??= setInterval(() => {
    minute += 1;
    for (const tick of listeners) tick();
  }, 60_000);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    clearInterval(timer);
    timer = undefined;
  };
};

/**
 * Re-renders the caller once a minute, for text that reads the clock (an age, views an hour). Call
 * it in the smallest component that shows such text, so a list around it does not redraw.
 */
export const useMinute = () => useSyncExternalStore(subscribe, () => minute);

/** A post's age as X writes it ("4m"), moving on each minute on its own. */
export function XAge({ iso }: { readonly iso: string }) {
  useMinute();
  return xAge(iso);
}
