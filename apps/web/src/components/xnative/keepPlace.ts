import { type RefObject, useEffect, useLayoutEffect } from "react";
import type { StateSnapshot, VirtuosoHandle } from "react-virtuoso";

/** Where each list was left (scroll and measured heights), by surface, so Back lands on the same row. */
const places = new Map<string, StateSnapshot>();

/**
 * Saves where `list` was left as the calling component unmounts, and returns the props that restore
 * it on the next mount for `key`. Call it in a component keyed by `key` that holds the Virtuoso: a
 * parent's cleanup runs before the list's handle detaches, a sibling's does not.
 */
export function useKeepPlace(
  list: RefObject<VirtuosoHandle | null>,
  scroller: HTMLElement | null,
  key: string,
  keep = true,
): { restoreStateFrom?: StateSnapshot } {
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- saves the list's position before its DOM and handle detach.
  useLayoutEffect(
    () => () => {
      if (!keep || scroller === null) return;
      list.current?.getState((state) => {
        const viewport = scroller.querySelector("[data-viewport-type]");
        // The DOM can scroll before Virtuoso receives its scroll event. The snapshot wants the
        // offset within the list, which starts below the column's header.
        const scrollTop =
          viewport === null || scroller.scrollTop === 0
            ? 0
            : scroller.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
        places.set(key, { ...state, scrollTop });
      });
    },
    [keep, list, scroller, key],
  );
  const saved = keep ? places.get(key) : undefined;
  return saved === undefined ? {} : { restoreStateFrom: saved };
}

/** Forgets a list's place once it empties, so a list refreshed from X starts at X's top. */
export function useForgetPlace(key: string, empty: boolean) {
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- drops the saved place when the list empties.
  useEffect(() => {
    if (empty) places.delete(key);
  }, [empty, key]);
}
