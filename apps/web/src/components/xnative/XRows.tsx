import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { Link, useNavigate } from "@tanstack/react-router";
import type { EngineModule, EngineUser } from "@xtend/contracts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso";

import { isElectron } from "../../env";
import { engineAtom } from "../../state/engine";
import { xOverAtom, xScrollMore, xSignedOut, xUrlAtom } from "../../state/x";
import { xPageBarAtom } from "../../state/xSettings";
import { Empty } from "../ui/layout";
import { useForgetPlace, useKeepPlace } from "./keepPlace";
import { useXScrollParent } from "./XColumn";
import { FollowButton, SubscribeButton } from "./FollowButton";
import { Affiliate, Avatar, Verified } from "./XPostView";

/** How often a list may ask X for its next page; X's own scrolling pace, not faster. */
const MORE_EVERY_MS = 1500;

/**
 * How far above a list's end it asks X for the next page: X takes a second or two to answer, so
 * asking at the last row leaves the reader stuck at the bottom while it does.
 */
const MORE_AHEAD_PX = 4000;

/** How long a screen waits for X's first answer before it says so and offers x.com itself. */
const QUIET_MS = 10_000;

/**
 * Asks X's own page for a list's next page: on Virtuoso's `endReached` (the returned function), as
 * always, and earlier, once per list (`key`) and length while X works on it, when the reader scrolls
 * `scroller` down within MORE_AHEAD_PX of the end. At X's pace; leaving the list drops a pending ask.
 */
export function useMore(
  scroller: HTMLElement | null,
  key: string,
  length: number,
  load: (signal: AbortSignal) => Promise<unknown> = xScrollMore,
  /** One ask at a time: none until X has answered the last with its page (a Community's queues). */
  single = false,
) {
  const id = `${key}\n${length}`;
  const limited = useAtomValue(engineAtom).rateLimitedUntil;
  const asked = useRef("");
  // The list as it was when the ask in flight went out; a page from X since ends it.
  const loading = useRef<string | null>(null);
  // Ends an ask still waiting on X once the list goes, so its lock never outlives it.
  const live = useRef(new AbortController());
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- ends the list's ask in X's page when the list unmounts.
  useEffect(() => {
    const mine = new AbortController();
    live.current = mine;
    return () => mine.abort();
  }, []);
  const run = useRef(0);
  const last = useRef(0);
  const trailing = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ask = (atEnd = false) => {
    if (scroller === null || (single && loading.current === id)) return;
    // X answers nothing but 429 until its limit lifts: asking sooner only extends it.
    if (limited !== null && Date.parse(limited) > Date.now()) return;
    if (
      !atEnd &&
      (asked.current === id ||
        scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > MORE_AHEAD_PX)
    )
      return;
    const wait = last.current + MORE_EVERY_MS - Date.now();
    if (wait > 0) {
      trailing.current ??= setTimeout(() => {
        trailing.current = null;
        latest.current(atEnd);
      }, wait);
      return;
    }
    asked.current = id;
    const mine = ++run.current;
    last.current = Date.now();
    // An early ask made before X's page settled fetches nothing; once X's page is done with it,
    // the reader's next scroll may ask again, unless a later ask took over (and owns the guard).
    loading.current = id;
    void load(live.current.signal).finally(() => {
      if (loading.current === id) loading.current = null;
      if (run.current === mine) asked.current = "";
    });
  };
  const latest = useRef(ask);
  const shown = useRef(key);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- the scroll listener and a pending ask use the list on screen now; a pending ask made on another list is dropped.
  useEffect(() => {
    latest.current = ask;
    if (shown.current !== key) {
      clearTimeout(trailing.current ?? undefined);
      trailing.current = null;
    }
    shown.current = key;
  });
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- drops a pending ask on unmount.
  useEffect(() => () => clearTimeout(trailing.current ?? undefined), []);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- listens to the reader's own scroll on the X column.
  useEffect(() => {
    if (scroller === null) return;
    // Only moving down asks: a tab switch or Back resetting the column to its top is not the
    // reader heading for the end.
    let top = scroller.scrollTop;
    const onScroll = () => {
      const down = scroller.scrollTop > top;
      top = scroller.scrollTop;
      if (down) latest.current();
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, [scroller]);
  // Reaching the end asks without a scroll only while the column has nothing to scroll (a short
  // list filling the screen); past that, only the reader's own scroll asks X for more. An end held
  // back asks once the column grows past its list (a larger window), when no scroll could.
  const held = useRef(false);
  const scrolls = () => scroller !== null && scroller.scrollHeight > scroller.clientHeight + 1;
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- watches the X column's size for an end held back while it scrolled.
  useEffect(() => {
    if (scroller === null) return;
    const seen = new ResizeObserver(() => {
      if (!held.current || scrolls()) return;
      held.current = false;
      latest.current(true);
    });
    seen.observe(scroller);
    return () => seen.disconnect();
    // eslint-disable-next-line react/exhaustive-effect-dependencies -- `scrolls` reads only `scroller`.
  }, [scroller]);
  // Virtuoso reports the end, and sizes the column, from estimated heights until it has measured
  // the rows: judged by those, a long list looks short as it opens. The next frame has the rows
  // themselves, so the end counts only if the last one is really on screen.
  const pastScreen = () => {
    const last = [...(scroller?.querySelectorAll("[data-index]") ?? [])].at(-1);
    return (
      last !== undefined &&
      last.getBoundingClientRect().bottom > scroller!.getBoundingClientRect().bottom + 1
    );
  };
  return () => {
    const { signal } = live.current;
    requestAnimationFrame(() => {
      if (signal.aborted || shown.current !== key) return;
      held.current = scrolls() || pastScreen();
      if (!held.current) latest.current(true);
    });
  };
}

const PILL = "h-8 cursor-pointer rounded-full px-3.5 text-[13px] font-bold";
const PILL_PRIMARY = `${PILL} bg-foreground text-background`;
const PILL_OUTLINE = `${PILL} border border-white/[0.18] hover:bg-white/[0.06]`;

/**
 * X's own sign-in page (where X sent the session view) over the main area with Xtend's bar, while
 * `shown`. Sign-in stays X's page: Xtend draws none of it and types nothing into it.
 */
function useXSignIn(shown: boolean, onBack: () => void) {
  const setOver = useAtomSet(xOverAtom);
  const setBar = useAtomSet(xPageBarAtom);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- shows X's sign-in page (the session view) over the main area while X keeps the session there.
  useEffect(() => {
    if (!shown) return;
    let gone = false;
    // After AppShell's reset for a new screen, which runs after this effect.
    queueMicrotask(() => {
      if (gone) return;
      setOver(true);
      setBar({ title: "Sign in to X", back: onBack });
    });
    return () => {
      gone = true;
      setOver(false);
      setBar(null);
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `onBack` only ends the showing; a new one for the same showing changes nothing.
  }, [shown, setOver, setBar]);
}

/**
 * An X screen with nothing yet: its loading line, then, if X stays quiet, that it has not sent
 * this, with a way to ask again or see x.com itself. When X sent the session to sign in, X's
 * sign-in page shows instead. Mount it keyed by the surface, so a new surface starts a fresh wait.
 */
export function XEmpty({
  empty,
  onReopen,
}: {
  readonly empty: ReactNode;
  readonly onReopen: () => void;
}) {
  const navigate = useNavigate();
  const xUrl = useAtomValue(xUrlAtom);
  const signedOut = isElectron && xSignedOut(xUrl);
  // The user went Back from X's sign-in page to this screen.
  const [left, setLeft] = useState(false);
  useXSignIn(signedOut && !left, () => setLeft(true));
  const [quiet, setQuiet] = useState(false);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- timer that offers Load again once the engine stays quiet.
  useEffect(() => {
    const timer = setTimeout(() => setQuiet(true), QUIET_MS);
    return () => clearTimeout(timer);
  }, []);
  if (signedOut)
    return (
      <Empty
        action={
          <button type="button" className={PILL_PRIMARY} onClick={() => setLeft(false)}>
            Sign in
          </button>
        }
      >
        Signed out of X.
      </Empty>
    );
  return (
    <Empty
      action={
        quiet && isElectron ? (
          <span className="flex gap-2">
            <button type="button" className={PILL_PRIMARY} onClick={onReopen}>
              Load again
            </button>
            <button
              type="button"
              className={PILL_OUTLINE}
              onClick={() => void navigate({ to: "/x" })}
            >
              Show x.com here
            </button>
          </span>
        ) : undefined
      }
    >
      {!quiet
        ? empty
        : isElectron
          ? "X has not sent this yet."
          : "A browser has no X engine. In dev, replay a fixture: add ?engine=<name> to the URL."}
    </Empty>
  );
}

/**
 * Any X list that is not posts (notifications, people, trends, Lists), virtualized against the
 * column's scroll. Reaching the end scrolls X's own page so X fetches the next one. Back to it lands
 * where it was left.
 */
export function XRows<A>({
  waitKey,
  items,
  rowKey,
  row,
  empty,
  onReopen,
  paged = true,
  more: load,
}: {
  /** What the list shows (its surface): a new one starts a fresh wait for X. */
  readonly waitKey: string;
  readonly items: ReadonlyArray<A>;
  readonly rowKey: (item: A) => string;
  readonly row: (item: A, index: number) => ReactNode;
  readonly empty: ReactNode;
  /** Asks X for the page again, when it stayed quiet. */
  readonly onReopen: () => void;
  /** X pages this list on scroll; false for lists X sends whole. */
  readonly paged?: boolean;
  /**
   * How X is asked for the next page (a Community's queues): such a list pages only as the reader
   * scrolls down near its end, one ask at a time, never as it draws or grows; `signal` ends it.
   */
  readonly more?: (signal: AbortSignal) => Promise<unknown>;
}) {
  const scroller = useXScrollParent();
  const more = useMore(paged ? scroller : null, waitKey, items.length, load, load !== undefined);
  useForgetPlace(waitKey, items.length === 0);
  if (items.length === 0) return <XEmpty key={waitKey} empty={empty} onReopen={onReopen} />;
  if (scroller === null) return null;
  return (
    <RowList
      // One list per surface: a tab opened again restores its own place on mount.
      key={waitKey}
      waitKey={waitKey}
      scroller={scroller}
      items={items}
      rowKey={rowKey}
      row={row}
      endReached={paged && load === undefined ? more : undefined}
    />
  );
}

function RowList<A>({
  waitKey,
  scroller,
  items,
  rowKey,
  row,
  endReached,
}: {
  readonly waitKey: string;
  readonly scroller: HTMLElement;
  readonly items: ReadonlyArray<A>;
  readonly rowKey: (item: A) => string;
  readonly row: (item: A, index: number) => ReactNode;
  readonly endReached: (() => void) | undefined;
}) {
  const list = useRef<VirtuosoHandle>(null);
  const place = useKeepPlace(list, scroller, waitKey);
  return (
    <Virtuoso
      ref={list}
      customScrollParent={scroller}
      data={items}
      {...place}
      computeItemKey={(_, item) => rowKey(item)}
      increaseViewportBy={800}
      {...(endReached === undefined ? {} : { endReached })}
      itemContent={(index, item) => row(item, index)}
    />
  );
}

/**
 * A person as X lists them: face, name, handle, "Follows you", bio, and X's button for them,
 * Follow or (on X's creators list) Subscribe. A click elsewhere on the row opens the profile.
 */
export function UserRow({
  user,
  action = "follow",
}: {
  readonly user: EngineUser;
  readonly action?: "follow" | "subscribe";
}) {
  const navigate = useNavigate();
  const open = () => void navigate({ to: "/u/$handle", params: { handle: user.handle } });
  return (
    <div
      data-x="user"
      className="grid w-full cursor-pointer grid-cols-[40px_minmax(0,1fr)] gap-x-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-white/[0.03]"
      onClick={open}
    >
      <button type="button" aria-label={`@${user.handle}`} className="cursor-pointer self-start">
        <Avatar url={user.avatarUrl} size={40} square={user.avatarShape === "Square"} />
      </button>
      <span className="min-w-0 text-[15px] leading-5">
        <span className="flex items-center gap-3">
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1">
              <b className="truncate font-bold">{user.name}</b>
              {user.verified ? <Verified type={user.verifiedType} /> : null}
              <Affiliate user={user} />
            </span>
            <span className="flex items-center gap-1.5 text-[#71767b]">
              <span className="truncate">@{user.handle}</span>
              {user.followsYou ? (
                <span className="shrink-0 rounded bg-white/[0.08] px-1 text-[12px]">
                  Follows you
                </span>
              ) : null}
            </span>
          </span>
          {action === "subscribe" ? (
            <SubscribeButton user={user} />
          ) : (
            <FollowButton user={user} size="sm" />
          )}
        </span>
        {user.bio === "" ? null : <span className="mt-1 line-clamp-2 block">{user.bio}</span>}
      </span>
    </div>
  );
}

/**
 * X's Who to follow among a timeline's posts: its header, the first three people X suggests with
 * Follow, and Show more, which opens X's Follow page.
 */
export function WhoToFollow({ module }: { readonly module: EngineModule }) {
  const users = useAtomValue(engineAtom).users;
  return (
    <section aria-label={module.title} data-x="module" className="border-b border-border">
      <h2 className="px-4 pt-3 pb-1 text-[20px] leading-6 font-extrabold">{module.title}</h2>
      {module.userIds.slice(0, 3).flatMap((id) => {
        const user = users.get(id);
        return user === undefined ? [] : [<UserRow key={id} user={user} />];
      })}
      <Link
        to="/follow"
        search={{ tab: "who" }}
        className="block px-4 py-4 text-[15px] text-[#1d9bf0] transition-colors duration-150 hover:bg-white/[0.03]"
      >
        Show more
      </Link>
    </section>
  );
}
