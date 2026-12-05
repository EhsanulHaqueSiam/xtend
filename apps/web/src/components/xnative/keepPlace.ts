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
  key: string,
  keep = true,
): { restoreStateFrom?: StateSnapshot } {
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- saves where the list was left as it unmounts, before its handle detaches, even mid-scroll.
  useLayoutEffect(
    () => () => {
      if (keep) list.current?.getState((state) => places.set(key, state));
    },
    [keep, list, key],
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
