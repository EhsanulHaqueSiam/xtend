import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Check, ChevronDown } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";

import { HomeComposer } from "../components/xnative/HomeComposer";
import { Timeline } from "../components/xnative/Timeline";
import { XTabs } from "../components/xnative/XColumn";
import { Menu, MenuItem } from "../components/ui/menu";
import {
  type AnySurface,
  at,
  engineAtom,
  FOLLOWING_SORTS,
  type FollowingSort,
  updateEngine,
} from "../state/engine";
import { loadNewPosts, xGo, xNavigate, xPickFollowingSort, xPickHomeTab, xShows } from "../state/x";

// Away this long, Home asks X again on return. Bluesky checks after 30 s; X's own web does not.
const STALE_MS = 10 * 60_000;

const FEEDS = [
  { id: "forYou", label: "For you" },
  { id: "following", label: "Following" },
] as const;

/**
 * X's Home, drawn by Xtend: the engine sits on x.com/home on the chosen tab and feeds the list.
 * After For you and Following come the tabs the user pinned on X (topics, Lists, Communities),
 * as X names them; the engine picks each by its label.
 */
function HomeScreen() {
  const { feed } = Route.useSearch();
  const navigate = useNavigate();
  const engine = useAtomValue(engineAtom);
  const tabs = [...FEEDS, ...engine.homeTabs];
  const tab = tabs.find((t) => t.id === feed) ?? FEEDS[1];
  // Following shows the sort X shows now; each sort is its own list.
  const surface = (
    tab.id === "following" && engine.followingSort === "Popular" ? "following:popular" : tab.id
  ) as AnySurface;
  // Already on Home with this feed received, X only switches tabs. On Home without it, X loads Home
  // again: what X fetched before this screen was listening never reached it (a full reload, so
  // only then). From elsewhere, X's router brings Home back.
  const received = useRef(false);
  const has = at(engine.lists, surface).length > 0;
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- keeps whether X's posts arrived for open() to read without re-running it.
  useEffect(() => {
    received.current = has;
  }, [has]);
  const open = useCallback(
    (signal?: AbortSignal) =>
      void xPickHomeTab(
        tab.label,
        xShows("/home") && received.current
          ? undefined
          : (xShows("/home") ? xNavigate : xGo)("https://x.com/home", signal),
        signal,
      ),
    [tab.label],
  );
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- moves the engine (the session view) to this screen's X page while it is open.
  useEffect(() => {
    // A feed left before X's Home loaded never picks its tab after the newer one.
    const left = new AbortController();
    open(left.signal);
    return () => left.abort();
  }, [open]);
  // ⌘R: X's Home in full, as reloading x.com does, then this tab again.
  const reload = useCallback(
    () => void xPickHomeTab(tab.label, xNavigate("https://x.com/home")),
    [tab.label],
  );
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- listens for the window losing and regaining focus while Home shows.
  useEffect(() => {
    // Back after a long while, X loads Home again under the open list, so its newer posts wait
    // behind the pill and the place stays: nothing jumps under the reader.
    let left = 0;
    const leave = () => void (left ||= Date.now());
    const back = () => {
      if (left !== 0 && Date.now() - left >= STALE_MS) reload();
      left = 0;
    };
    window.addEventListener("blur", leave);
    window.addEventListener("focus", back);
    return () => {
      window.removeEventListener("blur", leave);
      window.removeEventListener("focus", back);
    };
  }, [reload]);
  return (
    <Timeline
      surface={surface}
      header={
        <XTabs
          label="Feed"
          tabs={tabs}
          value={tab.id}
          // The open tab clicked again loads it fresh, as on X.
          onChange={(next) =>
            next === tab.id
              ? loadNewPosts()
              : void navigate({ to: "/home", search: { feed: next } })
          }
          menu={
            tab.id === "following" && engine.followingSort !== null ? (
              <SortFollowing value={engine.followingSort} />
            ) : undefined
          }
        />
      }
      top={<HomeComposer />}
      keepPlace
      empty="Loading your timeline from X."
      onReopen={() => open()}
      onRefresh={reload}
    />
  );
}

/** X's arrow beside the open Following tab: sorts it through X's own menu, X fetching that order. */
function SortFollowing({ value }: { readonly value: FollowingSort }) {
  const setEngine = useAtomSet(engineAtom);
  // X may show a sort it fetched before from its own cache: its taking the press says it shows now.
  const pick = (sort: FollowingSort) =>
    void xPickFollowingSort(sort).then(
      (took) => took && setEngine(updateEngine((s) => ({ ...s, followingSort: sort }))),
    );
  return (
    <Menu
      label="Sort Following"
      trigger={
        <button
          type="button"
          aria-label="Sort Following"
          className="flex cursor-pointer items-center rounded-full text-foreground hover:bg-white/[0.06]"
        >
          <ChevronDown className="size-4" />
        </button>
      }
    >
      {FOLLOWING_SORTS.map((sort) => (
        <MenuItem
          key={sort}
          onClick={() => {
            if (sort !== value) pick(sort);
          }}
        >
          {sort}
          {sort === value ? <Check className="ml-auto size-4 text-foreground" /> : null}
        </MenuItem>
      ))}
    </Menu>
  );
}

export const Route = createFileRoute("/home")({
  // For you, Following, or a pinned tab's surface id (tag:…, list:…, community:…).
  validateSearch: (s: Record<string, unknown>): { feed: string } => ({
    feed: typeof s.feed === "string" && s.feed !== "" ? s.feed : "following",
  }),
  component: HomeScreen,
});
