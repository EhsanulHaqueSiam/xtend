import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import type { EngineModule, EnginePost } from "@xtend/contracts";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type StateSnapshot, Virtuoso, type VirtuosoHandle } from "react-virtuoso";

import {
  type AnySurface,
  at,
  engineAtom,
  postOn,
  showWaiting,
  updateEngine,
} from "../../state/engine";
import { loadNewPosts } from "../../state/x";
import { PostRail } from "./PostRail";
import { useXScrollParent, XColumn } from "./XColumn";
import { Avatar, postUrl, XPostView } from "./XPostView";
import { useMore, WhoToFollow, XEmpty } from "./XRows";

const isPost = (item: EnginePost | EngineModule | undefined): item is EnginePost =>
  item !== undefined && "postId" in item;

/** Where each list was left (scroll and measured heights), so Back lands on the same post. */
const places = new Map<AnySurface, StateSnapshot>();

const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/** Keys that press a post's own button, found by its label so the key and the click are one path. */
const KEY_BUTTONS: Readonly<Record<string, string>> = {
  l: "Like",
  t: "Repost",
  b: "Bookmark on X",
  s: "Save to Library",
};

/**
 * The first post of the self-thread `index` ends, when it ends one: the last post of a
 * conversation X grouped on the list, all by one author. A reply under someone else's post is
 * a conversation too, but no thread of theirs.
 */
const threadStart = (
  items: ReadonlyArray<EnginePost | EngineModule>,
  index: number,
): EnginePost | undefined => {
  const last = items[index];
  if (!isPost(last) || last.conversation === null) return undefined;
  const { id, index: at, size } = last.conversation;
  if (size < 2 || at !== size - 1) return undefined;
  const module = items.slice(index - at, index + 1);
  const same = module.every(
    (p) => isPost(p) && p.conversation?.id === id && p.author.userId === last.author.userId,
  );
  return same && isPost(module[0]) ? module[0] : undefined;
};

/** X's row under a self-thread on a list: the author's face on the thread's line, and the link. */
function ShowThread({
  start,
  onOpen,
}: {
  readonly start: EnginePost;
  readonly onOpen: (p: EnginePost) => void;
}) {
  return (
    <button
      type="button"
      data-x="show-thread"
      className="group grid w-full cursor-pointer grid-cols-[40px_minmax(0,1fr)] items-center gap-x-3 border-b border-border px-4 pb-3 text-left text-[15px] leading-5 text-[#1d9bf0] transition-colors duration-150 hover:bg-white/[0.03]"
      onClick={() => onOpen(start)}
    >
      <span className="flex justify-center">
        <Avatar url={start.avatarUrl} size={32} />
      </span>
      <span className="group-hover:underline">Show this thread</span>
    </button>
  );
}

/** Opens a post in Xtend's own post screen. */
export const useOpenPost = () => {
  const navigate = useNavigate();
  return (p: EnginePost) =>
    void navigate({ to: "/post/$id", params: { id: p.postId }, search: { h: p.author.handle } });
};

/** X's blue "Show N posts", with the faces of who is waiting. */
function NewPostsPill({
  waiting,
  onShow,
}: {
  readonly waiting: ReadonlyArray<EnginePost>;
  readonly onShow: () => void;
}) {
  if (waiting.length === 0) return null;
  return (
    <button
      type="button"
      className="flex h-9 cursor-pointer items-center gap-2 rounded-full bg-[#1d9bf0] px-3.5 text-[14px] font-bold text-white shadow-[0_4px_16px_rgb(29_155_240/0.3)] transition-transform duration-150 active:scale-[0.97]"
      onClick={onShow}
    >
      <span className="flex">
        {waiting.slice(0, 3).map((p, i) => (
          <span key={p.postId} className={i === 0 ? "" : "-ml-1.5"}>
            <span className="block rounded-full ring-2 ring-[#1d9bf0]">
              <Avatar url={p.avatarUrl} size={20} />
            </span>
          </span>
        ))}
      </span>
      Show {waiting.length} {waiting.length === 1 ? "post" : "posts"}
    </button>
  );
}

/** The virtualized list itself; it scrolls with the column's page, not on its own. */
function PostList({
  surface,
  keepPlace,
  items,
  quoted,
  selected,
  setSelected,
  list,
  onOpen,
}: {
  readonly surface: AnySurface;
  readonly keepPlace: boolean;
  readonly items: ReadonlyArray<EnginePost | EngineModule>;
  readonly quoted: (id: string | null) => EnginePost | undefined;
  readonly selected: number;
  readonly setSelected: (i: number) => void;
  readonly list: RefObject<VirtuosoHandle | null>;
  readonly onOpen: (p: EnginePost) => void;
}) {
  const scroller = useXScrollParent();
  const more = useMore(scroller, surface, items.length);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- saves where the list was left as it unmounts, before its handle detaches, even mid-scroll.
  useLayoutEffect(
    () => () => {
      if (keepPlace) list.current?.getState((state) => places.set(surface, state));
    },
    [keepPlace, list, surface],
  );
  if (scroller === null) return null;
  return (
    <Virtuoso
      ref={list}
      customScrollParent={scroller}
      data={items}
      {...(keepPlace && places.has(surface) ? { restoreStateFrom: places.get(surface)! } : {})}
      computeItemKey={(_, item) => (isPost(item) ? item.postId : item.id)}
      increaseViewportBy={800}
      endReached={more}
      itemContent={(index, item) => {
        if (!isPost(item)) return <WhoToFollow module={item} />;
        const below = items[index + 1];
        const start = threadStart(items, index);
        return (
          <>
            <XPostView
              post={item}
              // X joins a conversation it groups on a timeline (a self-thread, a reply under its
              // post) with a line from each avatar down to the next, and a self-thread on to
              // its Show this thread.
              threaded={
                start !== undefined ||
                (item.conversation !== null &&
                  isPost(below) &&
                  below.conversation?.id === item.conversation.id)
              }
              quoted={quoted(item.quotedId)}
              selected={index === selected}
              onOpen={onOpen}
              onHover={() => setSelected(index)}
            />
            {start === undefined ? null : <ShowThread start={start} onOpen={onOpen} />}
          </>
        );
      }}
    />
  );
}

/**
 * A native X list in X's own column: the surface's posts in X's order, virtualized. Reaching the
 * end asks X's own page for more; newer posts wait behind a pill. The rail shows the post under
 * the pointer or the keyboard. J/K move, Enter opens, L like, T repost, B bookmark, S save,
 * O opens on x.com, "." loads newer posts as on X.
 */
export function Timeline({
  surface,
  header,
  top,
  empty,
  keepPlace = false,
  onReopen,
  onRefresh = onReopen,
}: {
  readonly surface: AnySurface;
  readonly header: ReactNode;
  /** Back returns to the same post; for lists that persist in the store, not ones reloaded on open. */
  readonly keepPlace?: boolean;
  /** Sits above the list inside the column, as Home's composer does. */
  readonly top?: ReactNode;
  /** The wait for X's first posts; null when X answered with something else (a Subs prompt). */
  readonly empty: ReactNode;
  readonly onReopen: () => void;
  /** A full load of the list's x.com page, for ⌘R and F5; `onReopen` when that already is one. */
  readonly onRefresh?: () => void;
}) {
  const engine = useAtomValue(engineAtom);
  const setEngine = useAtomSet(engineAtom);
  const open = useOpenPost();
  const list = useRef<VirtuosoHandle>(null);
  const [selected, setSelected] = useState(0);
  // Each post as this list shows it (its own "reposted" line and thread place), and X's modules.
  const items = at(engine.lists, surface).flatMap(
    (id) => postOn(engine, surface, id) ?? engine.modules.get(id) ?? [],
  );
  const waiting = at(engine.waiting, surface).flatMap((id) => postOn(engine, surface, id) ?? []);
  const shown = items[Math.min(selected, items.length - 1)];
  const current = isPost(shown) ? shown : undefined;
  const quoted = (id: string | null) => (id === null ? undefined : engine.posts.get(id));
  const [, setMinute] = useState(0);
  // Ages ("4m") move on while the list sits open; one re-render a minute is enough.
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- minute interval so post ages re-render.
  useEffect(() => {
    const timer = setInterval(() => setMinute((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, []);

  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- window keyboard listener for j/k/l/b and friends on the list.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isEditable(event.target)) return;
      // Keys in a menu or a dialog, and Enter on a focused button or link, belong to them, not to
      // the list's post under focus.
      if (
        event.target instanceof Element &&
        (event.target.closest('[role="menu"], [role="dialog"]') ||
          (event.key === "Enter" && event.target.closest("button, a")))
      )
        return;
      if (event.key === ".") {
        event.preventDefault();
        return loadNewPosts();
      }
      const step = event.key === "j" ? 1 : event.key === "k" ? -1 : 0;
      const label = KEY_BUTTONS[event.key];
      if (step !== 0) {
        // J and K go post to post, past X's modules.
        const next =
          step > 0
            ? items.findIndex((item, i) => i > selected && isPost(item))
            : items.findLastIndex((item, i) => i < selected && isPost(item));
        if (next === -1) return event.preventDefault();
        setSelected(next);
        list.current?.scrollIntoView({ index: next, behavior: "auto" });
      } else if (current === undefined) return;
      else if (event.key === "Enter" || event.key === "r") open(current);
      else if (event.key === "o") window.desktopBridge?.openExternal(postUrl(current));
      else if (label !== undefined)
        document
          .querySelector<HTMLButtonElement>(
            `[data-post="${current.postId}"] button[aria-label="${label}"]`,
          )
          ?.click();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, open, items, selected]);

  const emptied = items.length === 0;
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- forgets the place the list saved as it emptied, so a refreshed list starts at X's top.
  useEffect(() => {
    if (emptied) places.delete(surface);
  }, [emptied, surface]);
  const showNew = () => {
    setEngine(updateEngine((s) => showWaiting(s, surface)));
    setSelected(0);
    list.current?.scrollToIndex({ index: 0 });
  };
  return (
    <XColumn
      header={header}
      refresh={{
        surfaces: [surface],
        load: () => {
          setSelected(0);
          onRefresh();
        },
        showNew: () => {
          if (waiting.length === 0) return false;
          showNew();
          return true;
        },
      }}
      float={<NewPostsPill waiting={waiting} onShow={showNew} />}
      rail={<PostRail post={current} seen={engine.posts.values()} onReply={open} />}
    >
      {top}
      {items.length === 0 ? (
        empty === null ? null : (
          <XEmpty key={surface} empty={empty} onReopen={onReopen} />
        )
      ) : (
        <PostList
          // One list per surface: a tab or query opened again restores its own place on mount.
          key={surface}
          surface={surface}
          keepPlace={keepPlace}
          items={items}
          quoted={quoted}
          selected={selected}
          setSelected={setSelected}
          list={list}
          onOpen={open}
        />
      )}
    </XColumn>
  );
}
