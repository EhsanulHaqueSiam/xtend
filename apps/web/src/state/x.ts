import {
  type EngineBatch,
  type EngineGameTeam,
  type EngineRadarQuery,
  isXSkinToggle,
  X_SKIN_DEFAULTS,
  type XSkinToggle,
} from "@xtend/contracts";
import * as Atom from "effect/reactivity/Atom";

import { isElectron } from "../env";
import type { FollowingSort, LatestSort } from "./engine";

/**
 * The x.com webview: one element for the life of the window, so the user's
 * session, scroll and media never reload when Xtend moves it between the main
 * area and the side panel. Screens drive it through these functions; the
 * atoms mirror what it shows.
 */

/** The `<webview>` methods Xtend uses: Electron's WebviewTag, narrowed. */
export interface XWebview extends HTMLElement {
  loadURL(url: string): Promise<void>;
  goBack(): void;
  goForward(): void;
  reload(): void;
  getURL(): string;
  executeJavaScript(code: string): Promise<unknown>;
  findInPage(text: string, options?: { forward?: boolean; findNext?: boolean }): number;
  stopFindInPage(action: "clearSelection" | "keepSelection" | "activateSelection"): void;
}

const X_HOSTS = new Set(["x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.x.com"]);
const isXUrl = (url: string) => {
  try {
    return X_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
};

let element: XWebview | null = null;
let ready = false;
/** Pages asked for before the guest could load them, oldest first; an aborted `signal` drops one. */
let asks: Array<{ url: string; done: () => void; signal: AbortSignal | undefined }> = [];

/** Called by XPane: the element exists, and later, its guest can take commands. */
export const registerXWebview = (el: XWebview | null) => {
  element = el;
  ready = false;
};
/** Called on each full load of X's page: a script still waiting on the page before never settles. */
const onPageLoad = new Set<() => void>();
export const markXReady = () => {
  ready = true;
  for (const loadedAnew of onPageLoad) loadedAnew();
  const waiting = asks;
  asks = [];
  if (waiting.length === 0 || element === null) return;
  const done = () => waiting.forEach((ask) => ask.done());
  // The newest ask of a screen still open wins; a left screen's page never loads.
  const url = waiting.findLast((ask) => ask.signal?.aborted !== true)?.url;
  // The guest's first page is often the one asked for; loading it again costs X a second boot.
  if (url === undefined || element.getURL() === url) done();
  else
    void element
      .loadURL(url)
      .catch(() => {})
      .then(done);
};

/** Whether xGo moves X's page at `url` through X's router, not a full load. */
const routable = (url: string) => {
  try {
    const here = new URL(url);
    return X_HOSTS.has(here.hostname) && !here.pathname.startsWith("/i/flow/");
  } catch {
    return false;
  }
};

/** True while X's page plays a Space, which a full load of the page would end. */
let keepPage = false;
/** Set while X's dock is up (`watchSpaceDock`), so engine moves keep X's page and its audio. */
export const xKeepPage = (keep: boolean) => {
  keepPage = keep;
};
/** Whether X's page plays a Space now, so a refresh goes through X's router and keeps the lists. */
export const xKeepsPage = () => keepPage;

/** Engine moves screens made, so a screen being left can tell whether the next one moved it. */
let moves = 0;

/**
 * Loads an x.com URL; other hosts are ignored. Resolves once the page has loaded, so an engine
 * step (picking Home's tab) can follow it. Before the guest is ready the last call whose `signal`
 * has not aborted wins and every caller waits for that load: resolving early would run the step
 * against no page at all.
 */
export const xNavigate = (url: string, signal?: AbortSignal): Promise<void> => {
  if (!isXUrl(url)) return Promise.resolve();
  // X leaves the Space it plays when its page unloads; its router keeps its dock and the audio.
  // The page X already shows refreshes through X's own nav link for it, as a click there does.
  if (keepPage && element !== null && ready && routable(element.getURL())) {
    const target = new URL(url);
    const here = new URL(element.getURL());
    const path = target.pathname;
    // Another query is another page (a search), for X's router; only the same page refreshes.
    if (here.pathname + here.search === path + target.search)
      return xRun(
        `document.querySelector(${JSON.stringify(`a[data-testid^="AppTabBar_"][href="${path}"]`)})?.click(), true`,
      ).then(() => {});
    return xGo(url).then(
      () => {},
      () => {},
    );
  }
  moves++;
  if (element !== null && ready) return element.loadURL(url).catch(() => {});
  return new Promise((done) => void asks.push({ url, done, signal }));
};

/** `work`, or null once `signal` aborts or X's page loads anew under it, when it never settles. */
const heldOn = <A>(work: Promise<A>, signal: AbortSignal) =>
  new Promise<A | null>((settle) => {
    const done = (value: A | null) => {
      onPageLoad.delete(abandon);
      signal.removeEventListener("abort", abandon);
      settle(value);
    };
    const abandon = () => done(null);
    onPageLoad.add(abandon);
    signal.addEventListener("abort", abandon);
    if (signal.aborted) abandon();
    void work.then(done);
  });

/**
 * Moves the engine to an x.com page through X's own router, like a link clicked in X: no full
 * reload, and a page X still holds shows without a fetch, so screens read its keyed surface. Loads
 * the URL instead before the first load or off a signed-in x.com page. True when it moved; with
 * `signal`, false once it aborts or X's page loads anew before the move lands.
 */
export const xGo = (url: string, signal?: AbortSignal): Promise<boolean> =>
  signal === undefined
    ? go(url)
    : // Before the guest is ready the move is a queued load, settled once X's first page loads.
      !ready
      ? go(url, signal).then((moved) => moved && !signal.aborted)
      : heldOn(go(url), signal).then((moved) => moved ?? false);

/** The x.com page the engine shows now; null while there is no engine (a browser). */
export const xHere = () => (element !== null && ready ? element.getURL() : null);

const go = (url: string, signal?: AbortSignal): Promise<boolean> => {
  if (!isXUrl(url)) return Promise.resolve(false);
  const load = () => xNavigate(url, signal).then(() => true);
  if (element === null || !ready) return load();
  const el = element;
  let here: URL;
  try {
    here = new URL(el.getURL());
  } catch {
    return load();
  }
  if (!X_HOSTS.has(here.hostname) || here.pathname.startsWith("/i/flow/")) return load();
  const target = new URL(url);
  const path = target.pathname + target.search;
  if (here.pathname + here.search === path) return Promise.resolve(false);
  moves++;
  return el
    .executeJavaScript(
      `history.pushState(null, "", ${JSON.stringify(path)}); dispatchEvent(new PopStateEvent("popstate", { state: null })); true`,
    )
    .then(() => true, load);
};

/**
 * Takes the engine off X's page at `path` (a live game X keeps polling) once the screen that
 * showed it is gone, back to X's Home: only when the next screen moved the engine nowhere (a
 * tool, Settings) and X's page is not in view (`inView`). Called as that screen unmounts.
 */
export const xLeave = (path: string, inView: () => boolean) => {
  const asked = moves;
  // After the next screen's mount effects, which move the engine as they run.
  queueMicrotask(() => {
    if (moves === asked && !inView() && xShows(path)) void xGo("https://x.com/home");
  });
};

/** How many times screens moved the engine: a screen going compares it after the next one mounts. */
export const xMoves = () => moves;

/** Whether the webview already shows this x.com path, so a screen can skip reloading it. */
export const xShows = (path: string) => {
  try {
    return ready && element !== null && new URL(element.getURL()).pathname === path;
  } catch {
    return false;
  }
};
/**
 * Engine steps for Xtend's own X screens, run in X's page on the user's intent: X's own app does
 * the fetching, and the capture hands its responses to the screens. Nothing here sends anything.
 */
export const xRun = (code: string): Promise<unknown> => {
  if (!ready || element === null) return Promise.resolve(null);
  // Electron throws, not rejects, when the guest is not attached (yet, or any more).
  try {
    return element.executeJavaScript(code).catch(() => null);
  } catch {
    return Promise.resolve(null);
  }
};

/**
 * Near a native list's end, X scrolls its own page to fetch the next, a screen back between tries,
 * until X's last post or person changes (page height is no signal); X loading anew or `signal` ends
 * it. Then X's page goes back where it was: parked at its end, X fetches page after page by itself
 * as its cells resize (Space cards as X polls them), and restores that end on Back.
 */
export const xScrollMore = (signal: AbortSignal = new AbortController().signal) =>
  xRunHeld(
    `(async () => {
    const path = location.pathname + location.search;
    const here = () => location.pathname + location.search === path;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    // One scroll for more per page at a time: a newer one stops the one before it and waits for it
    // to put X's page back, so where it finds X's page is never another's end.
    const run = (window.__xtendScroll = (window.__xtendScroll ?? 0) + 1);
    const latest = () => window.__xtendScroll === run;
    const runs = window.__xtendScrollRuns ??= {};
    // Pages the engine left mid-way, and where each was: X keeps such a page at its end and
    // restores that on Back, so it goes back once X shows it again.
    const homes = window.__xtendScrollHomes ??= {};
    if (!window.__xtendScrollWatch) {
      window.__xtendScrollWatch = true;
      // shortcut: X restores a page's scroll a moment after its popstate; 500 ms outlasts that on
      // the pages seen so far, move to X's own scroll-restored signal if one is found.
      addEventListener("popstate", () => {
        const page = location.pathname + location.search;
        const home = homes[page];
        if (home === undefined) return;
        setTimeout(() => {
          if (location.pathname + location.search !== page || homes[page] !== home || runs[page]) return;
          delete homes[page];
          window.scrollTo({ top: home, behavior: "instant" });
        }, 500);
      });
      // The user's own scrolling of X's page (the side panel) is theirs to keep.
      const keys = new Set(["PageDown", "PageUp", "ArrowDown", "ArrowUp", "Home", "End", " "]);
      const own = (event) => {
        if (event.isTrusted && (event.type !== "keydown" || keys.has(event.key)))
          delete homes[location.pathname + location.search];
      };
      for (const type of ["wheel", "touchmove", "keydown"])
        addEventListener(type, own, { capture: true, passive: true });
    }
    const before = runs[path];
    let done;
    const mine = (runs[path] = new Promise((r) => (done = r)));
    await before;
    // A trend lookup owns the scroll while it runs: wait it out, up to its own limit.
    const free = async () => {
      for (let i = 0; i < 80 && here() && latest() && window.__xtendTrendLookups; i++) await wait(100);
      return here() && latest() && !window.__xtendTrendLookups;
    };
    const step = async (ms) => (await wait(ms), await free());
    // People lists and Community search results have no posts: without their rows this never
    // sees X's next page land and keeps scrolling, so X fetches page after page.
    const last = () => [...document.querySelectorAll('article a[href*="/status/"] time, [data-testid="UserCell"] a[href^="/"], [data-testid="cellInnerDiv"]:not(:has(article)) a[href^="/i/communities/"]')].at(-1)?.closest("a")?.getAttribute("href");
    try {
      if (!(await free())) return false;
      // Back on a page left mid-way before X's restore was due: that restore goes first.
      if (homes[path] !== undefined) window.scrollTo({ top: homes[path], behavior: "instant" });
      delete homes[path];
      const from = scrollY;
      const stop = async () => {
        if (!here()) homes[path] = from;
        else if (!latest()) {
          // Stopped by a newer scroll, which captures only once X's page is back: a trend lookup
          // holding the scroll is waited out first, and X's page goes back only if still here.
          for (let i = 0; i < 80 && here() && window.__xtendTrendLookups; i++) await wait(100);
          if (here() && !window.__xtendTrendLookups) window.scrollTo({ top: from, behavior: "instant" });
        }
        return false;
      };
      window.scrollTo(0, document.documentElement.scrollHeight);
      if (!(await step(300))) return await stop();
      const seen = last();
      for (let attempt = 0; attempt < 4; attempt++) {
        for (let i = 0; i < 15; i++) {
          if (!(await step(250))) return await stop();
          window.scrollTo(0, document.documentElement.scrollHeight);
          if (last() !== seen) {
            window.scrollTo({ top: from, behavior: "instant" });
            return true;
          }
        }
        window.scrollBy(0, -window.innerHeight);
        if (!(await step(300))) return await stop();
      }
      window.scrollTo({ top: from, behavior: "instant" });
      return false;
    } finally {
      if (runs[path] === mine) delete runs[path];
      done();
    }
  })()`,
    signal,
  );

/** Tab picks made, so only the newest one clicks; mirrored in X's page as `__xtendTabPick`. */
let tabPicks = 0;

/**
 * Picks tab `label` once `loaded` settles and X drew it, only on the page it was asked on or under
 * it: a profile's people pages have a Following tab of their own. Only the newest pick clicks; an
 * older one whose load lands last gives up, as does one whose screen was left (`signal`).
 */
export const xPickHomeTab = async (
  label: string,
  loaded?: Promise<unknown>,
  signal?: AbortSignal,
) => {
  const pick = ++tabPicks;
  await loaded;
  if (pick !== tabPicks || signal?.aborted === true) return false;
  return (
    (await xRun(`new Promise((done) => {
    window.__xtendTabPick = ${pick};
    const page = location.pathname;
    let tries = 0;
    const timer = setInterval(() => {
      const mine = window.__xtendTabPick === ${pick};
      const here = location.pathname === page || location.pathname.startsWith(page + "/");
      const tab = here && mine ? [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent.trim() === ${JSON.stringify(label)}) : undefined;
      if (tab !== undefined || !here || !mine || ++tries > 40) {
        clearInterval(timer);
        if (tab !== undefined && tab.getAttribute("aria-selected") !== "true") tab.click();
        done(tab !== undefined);
      }
    }, 150);
  })`)) === true
  );
};

/**
 * Picks X's tab `label` (Top, Latest) on Community `communityId`'s search for `query`, once
 * `loaded` (the engine's move to that page) settles and X has drawn it: only while the engine
 * shows that very search, the screen that asked has not let it go (`signal`), and this pick is the
 * user's latest press, so a pick still waiting on a slow page never presses another page's tab.
 */
export const xPickCommunitySearchTab = async (
  communityId: string,
  query: string,
  label: string,
  loaded: Promise<unknown>,
  signal: AbortSignal,
) => {
  // It goes into a script run in X's page: digits only.
  if (!/^\d{1,25}$/.test(communityId)) return false;
  await loaded;
  if (signal.aborted) return false;
  const run = await nextRun();
  return (
    (await xRun(`(async () => {
    const here = () => location.pathname === ${JSON.stringify(`/i/communities/${communityId}/search`)} &&
      new URLSearchParams(location.search).get("q") === ${JSON.stringify(query)};
    for (let i = 0; i < 40 && ${stillMine(run)}; i++) {
      const tab = here() ? [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent.trim() === ${JSON.stringify(label)}) : undefined;
      if (tab !== undefined) {
        if (tab.getAttribute("aria-selected") !== "true") tab.click();
        return true;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    return false;
  })()`)) === true
  );
};

/**
 * Presses X's tab `label` (Top, Latest, Media) on Community `communityId`'s page, which X switches
 * in place on one URL, or with null only reads the tab X opened on: Latest for a member, Top
 * otherwise, then the one last picked there (bundle.Communities). Only on that page, and only while
 * this is the user's latest press, as `xPickCommunitySearchTab`. The tab X shows after, or null.
 */
export const xPickCommunityTab = async (
  communityId: string,
  label: string | null,
  loaded: Promise<unknown>,
  signal: AbortSignal,
) => {
  // It goes into a script run in X's page: digits only.
  if (!/^\d{1,25}$/.test(communityId)) return null;
  await loaded;
  const page = `/i/communities/${communityId}`;
  // A script X's page cut off by loading anew runs again once it has loaded.
  for (let attempt = 0; attempt < 5 && !signal.aborted; attempt++) {
    const run = await nextRun();
    // This Community's tabs, by their link to its About: the last page's can still show.
    const shown = await xRunHeld(
      `(async () => {
    for (let i = 0; i < 40 && ${stillMine(run)}; i++) {
      const list = location.pathname.replace(/\\/$/, "") === ${JSON.stringify(page)} ? [...document.querySelectorAll('[role="tablist"]')].find((l) => l.querySelector(${JSON.stringify(`a[href="${page}/about"]`)})) : undefined;
      const tab = [...(list?.querySelectorAll('[role="tab"]') ?? [])].find((t) => ${label === null ? `t.getAttribute("aria-selected") === "true"` : `t.textContent.trim() === ${JSON.stringify(label)}`});
      if (tab !== undefined) {
        if (tab.getAttribute("aria-selected") !== "true") tab.click();
        return tab.textContent.trim();
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    return "";
  })()`,
      signal,
    );
    if (typeof shown === "string") return shown === "" || signal.aborted ? null : shown;
    await loadedAnewOr(1_500);
  }
  return null;
};

/** X's calls for one game's page, keyed by the game: an answer means X is drawing that game. */
const GAME_CALLS: ReadonlySet<string> = new Set([
  "NBAGameHydrate",
  "NBALiveGame",
  "SportsGameTopTimeline",
  "SportsGameLatestTimeline",
]);
const GAME_ANSWER_MS = 10_000;

/** Per game, the engine move X last answered it after (see `moves`), and who waits for it. */
const answeredAfter = new Map<string, number>();
const hearing = new Set<() => void>();

/** Notes X's answer for a game's page; EngineSync hands it every batch the engine receives. */
export const xHeard = (batch: EngineBatch) => {
  if (batch.key === null || !GAME_CALLS.has(batch.op)) return;
  answeredAfter.set(batch.key, moves);
  for (const wake of hearing) wake();
};

/** A game's two sides, as Xtend has them from X: each named by its name and abbreviation. */
export type GameTeams = Readonly<
  Record<"away" | "home", Pick<EngineGameTeam, "name" | "abbreviation">>
>;

/**
 * Whether X's score hero names `teams`' away and home sides, waiting for X to draw it: each side
 * by its nickname (a name's last word) or its abbreviation, in any of the forms X writes them.
 */
const heroShows = (teams: GameTeams) => {
  const keys = (t: GameTeams["away"]) =>
    [t.name?.split(/\s+/).at(-1), t.abbreviation].flatMap((k) => (k ? [k.toLowerCase()] : []));
  return xRun(`(async () => {
    const side = (testid, keys) => {
      const words = (document.querySelector('[data-testid="' + testid + '"]')?.textContent ?? "").toLowerCase().split(/[^a-z0-9]+/);
      return keys.some((k) => words.includes(k));
    };
    for (let i = 0; i < ${GAME_ANSWER_MS / 250}; i++) {
      if (side("nflGameScoreHeroAwayTeam", ${JSON.stringify(keys(teams.away))}) && side("nflGameScoreHeroHomeTeam", ${JSON.stringify(keys(teams.home))})) return true;
      await new Promise((r) => setTimeout(r, 250));
    }
    return false;
  })()`).then((shown) => shown === true);
};

/**
 * Whether X shows game `gameId`, waiting for it a while: X has answered for it since the engine's
 * last move, or (a game X serves from its router cache, with no answer) its score hero names the
 * game's `teams`. A finished game X answered once is drawn; another game's page is not.
 */
const gameDrawn = (gameId: string, teams: GameTeams | undefined) =>
  new Promise<boolean>((resolve) => {
    const drawn = () => answeredAfter.get(gameId) === moves;
    if (drawn()) return resolve(true);
    let over = false;
    const done = (shown: boolean) => {
      if (over) return;
      over = true;
      hearing.delete(wake);
      clearTimeout(quiet);
      resolve(shown);
    };
    const wake = () => void (drawn() && done(true));
    const quiet = setTimeout(() => done(false), GAME_ANSWER_MS);
    hearing.add(wake);
    if (teams !== undefined) void heroShows(teams).then((shown) => shown && done(true));
  });

/**
 * Picks X's tab `label` (Top, Latest) on NBA game `gameId`'s page, as `xPickCommunitySearchTab`
 * does, once X shows this game (`gameDrawn`, by the `teams` Xtend knows), never by X's path
 * alone: that names a new game while the last one's tabs still show.
 */
export const xPickGameTab = async (
  gameId: string,
  label: string,
  loaded: Promise<unknown>,
  signal: AbortSignal,
  teams?: GameTeams,
) => {
  // It goes into a script run in X's page: digits only.
  if (!/^\d{1,25}$/.test(gameId)) return false;
  await loaded;
  if (!(await gameDrawn(gameId, teams)) || signal.aborted) return false;
  const run = await nextRun();
  return (
    (await xRun(`(async () => {
    for (let i = 0; i < 40 && ${stillMine(run)}; i++) {
      const tab = location.pathname === "/i/nba/game/${gameId}" ? [...document.querySelectorAll('[role="tab"]')].find((t) => t.textContent.trim() === ${JSON.stringify(label)}) : undefined;
      if (tab !== undefined) {
        if (tab.getAttribute("aria-selected") !== "true") tab.click();
        return true;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    return false;
  })()`)) === true
  );
};

/** X's Inspiration (Creator Studio's top posts by engagement), free without Premium. */
export const INSPIRATION_URL = "https://x.com/i/jf/creators/inspiration/top_posts";

/** Inspiration presses in the order asked, and per filter group the latest one asked. */
let inspirationPresses: Promise<unknown> = Promise.resolve();
type InspirationGroup = "period" | "engagement" | "country" | "language";
const inspirationLatest = new Map<string, object>();
/** X's tab in the sheet under its audience pill, per kind of row. */
const INSPIRATION_TABS = { country: "Country", language: "Language" } as const;

/**
 * Presses X's Inspiration filter `label` once X has drawn it, one press at a time; a later pick in
 * its group drops one still waiting. X's buttons there answer a pointer's whole press, not click().
 * X keeps a country or a language: one group, whose rows are in the sheet under X's audience pill.
 */
export const xPickInspiration = (
  group: InspirationGroup,
  label: string,
  loaded: Promise<unknown>,
  signal: AbortSignal,
) => {
  const mine = {};
  const tab = group === "country" || group === "language" ? INSPIRATION_TABS[group] : null;
  const slot = tab === null ? group : "audience";
  inspirationLatest.set(slot, mine);
  const press = inspirationPresses.then(async () => {
    await loaded;
    if (signal.aborted || inspirationLatest.get(slot) !== mine) return false;
    const run = await nextRun();
    // A full load of X's page under the script leaves it pending for good: leaving the screen or
    // X's next page load ends the wait, as a press not done, so the queue goes on.
    return new Promise<boolean>((settle) => {
      const done = (pressed: boolean) => {
        onPageLoad.delete(abandon);
        signal.removeEventListener("abort", abandon);
        settle(pressed);
      };
      const abandon = () => done(false);
      onPageLoad.add(abandon);
      signal.addEventListener("abort", abandon);
      if (signal.aborted) abandon();
      void xRun(`(async () => {
    const label = ${JSON.stringify(label)}, tab = ${JSON.stringify(tab)};
    const text = (b) => b.textContent.trim();
    const drawn = (b) => b.getBoundingClientRect().height > 0;
    // X writes a row's emoji before its label with no space, and the pill's with one.
    const bare = (b) => text(b).replace(/^(?:\\p{RI}{2}|💬|🌎)/u, "");
    const press = (button) => {
      for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"])
        button.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, pointerType: "mouse" }));
      button.click();
    };
    const steps = tab === null
      ? [(b) => text(b) === label]
      : [
          (b) => drawn(b) && /^(?:\\p{RI}{2}|💬|🌎) \\S+$/u.test(text(b)),
          (b) => drawn(b) && text(b) !== tab && bare(b) === tab,
          (b) => drawn(b) && bare(b) === label,
        ];
    const buttons = () => [...document.querySelectorAll('button[type="button"]')];
    // A sheet a cut-off press left open: the pill would close it.
    if (tab !== null && buttons().some(steps[1])) steps.shift();
    for (const step of steps) {
      let button;
      for (let i = 0; i < 40 && ${stillMine(run)} && button === undefined; i++) {
        if (i > 0) await new Promise((r) => setTimeout(r, 150));
        if (location.pathname === ${JSON.stringify(new URL(INSPIRATION_URL).pathname)})
          button = buttons().find(step);
      }
      if (button === undefined) return false;
      press(button);
    }
    return true;
  })()`).then((pressed) => done(pressed === true));
    });
  });
  inspirationPresses = press.catch(() => false);
  return press;
};

let analyticsPresses: Promise<unknown> = Promise.resolve();
const analyticsLatest = new Map<"range" | "metric" | "window", object>();

/**
 * The heading each of X's analytics pages draws, or the words that stand for it. X's URL changes
 * before its router redraws, so a page is X's own only once one of them is on screen too.
 */
const ANALYTICS_HEADINGS: Readonly<Record<string, ReadonlyArray<string>>> = {
  "/i/account_analytics": ["Account overview"],
  "/i/account_analytics/content": ["Date"],
  "/i/account_analytics/video": ["Video overview"],
  "/i/account_analytics/audience": ["Gender"],
  // X's Live list: its table's first column, or its line when it lists none.
  "/i/account_analytics/live": ["Status", "No broadcasts available for the selected filter"],
};
const analyticsDrawn = (path: string, headings: ReadonlyArray<string>) =>
  `(location.pathname === ${JSON.stringify(path)} && [...document.querySelectorAll("*")].some((e) => e.childElementCount === 0 && ${JSON.stringify(headings)}.includes(e.textContent.trim())))`;

/** Runs `code` in X's page; a full load under it, or `signal`, ends it as null, since it never settles then. */
export const xRunHeld = (code: string, signal: AbortSignal) =>
  new Promise<unknown>((settle) => {
    const done = (value: unknown) => {
      onPageLoad.delete(abandon);
      signal.removeEventListener("abort", abandon);
      settle(value);
    };
    const abandon = () => done(null);
    onPageLoad.add(abandon);
    signal.addEventListener("abort", abandon);
    if (signal.aborted) abandon();
    void xRun(code).then(done);
  });

/**
 * Runs `press(run)`, a script for X's analytics page `path`, once `loaded` settles, while the
 * screen has not let it go (`signal`). Presses run one at a time; a later pick in the same `group`
 * drops one still waiting its turn.
 */
const pressAnalytics = (
  path: string,
  group: "range" | "metric" | "window",
  press: (run: number, drawn: string) => string,
  loaded: Promise<unknown>,
  signal: AbortSignal,
) => {
  const mine = {};
  analyticsLatest.set(group, mine);
  const pressing = analyticsPresses.then(async () => {
    await loaded;
    const heading = ANALYTICS_HEADINGS[path];
    if (signal.aborted || analyticsLatest.get(group) !== mine || heading === undefined)
      return false;
    const run = await nextRun();
    return (await xRunHeld(press(run, analyticsDrawn(path, heading)), signal)) === true;
  });
  analyticsPresses = pressing.catch(() => false);
  return pressing;
};

/**
 * Presses X's range button `label` (7D, 4W, 3M) on X's analytics page `path` once X has drawn that
 * page. Another of X's pages under the same URL gets no press.
 */
export const xPickAnalyticsRange = (
  path: string,
  label: string,
  loaded: Promise<unknown>,
  signal: AbortSignal,
) =>
  pressAnalytics(
    path,
    "range",
    (run, drawn) => `(async () => {
    for (let i = 0; i < 40 && ${stillMine(run)}; i++) {
      const button = ${drawn}
        ? [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)})
        : undefined;
      if (button !== undefined) {
        button.click();
        return true;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    return false;
  })()`,
    loaded,
    signal,
  );

/**
 * Picks `label` in X's metric dropdown on X's analytics page `path` (Audience's, which asks its
 * Active times for that metric): the combobox showing one of `labels`, opened, then its option.
 * Nothing is pressed when X already shows `label`. X's dropdown (Base UI's Select) answers a
 * pointer's whole press.
 */
export const xPickAnalyticsMetric = (
  path: string,
  label: string,
  labels: ReadonlyArray<string>,
  loaded: Promise<unknown>,
  signal: AbortSignal,
) =>
  pressAnalytics(
    path,
    "metric",
    (run, drawn) => `(async () => {
    const press = (el) => {
      for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"])
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerType: "mouse", button: 0 }));
      el.click();
    };
    const wait = () => new Promise((r) => setTimeout(r, 150));
    for (let i = 0; i < 40 && ${stillMine(run)}; i++) {
      const select = ${drawn}
        ? [...document.querySelectorAll('[role="combobox"]')].find((b) => ${JSON.stringify(labels)}.includes(b.textContent.trim()))
        : undefined;
      if (select !== undefined) {
        if (select.textContent.trim() === ${JSON.stringify(label)}) return true;
        press(select);
        for (let j = 0; j < 20 && ${stillMine(run)}; j++) {
          await wait();
          const option = [...document.querySelectorAll('[role="option"]')].find((o) => o.textContent.trim() === ${JSON.stringify(label)});
          if (option !== undefined) {
            press(option);
            return true;
          }
        }
        return false;
      }
      await wait();
    }
    return false;
  })()`,
    loaded,
    signal,
  );

/**
 * Picks `label` (Last hour, Last 24 hours...) in X's Active followers window dropdown on X's
 * account overview, which asks X's tile for that window: its trigger, named for the window it
 * shows, opened, then its radio item. Nothing is pressed when X already shows `label`. X's
 * dropdown (Base UI's Menu) answers a pointer's whole press.
 */
export const xPickActiveWindow = (label: string, loaded: Promise<unknown>, signal: AbortSignal) =>
  pressAnalytics(
    "/i/account_analytics",
    "window",
    (run, drawn) => `(async () => {
    const press = (el) => {
      for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"])
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, isPrimary: true, pointerType: "mouse", button: 0 }));
      el.click();
    };
    const wait = () => new Promise((r) => setTimeout(r, 150));
    for (let i = 0; i < 40 && ${stillMine(run)}; i++) {
      const trigger = ${drawn}
        ? [...document.querySelectorAll("button[aria-label]")].find((b) => b.getAttribute("aria-label").startsWith("Active window: "))
        : undefined;
      if (trigger !== undefined) {
        if (trigger.getAttribute("aria-label") === ${JSON.stringify(`Active window: ${label}`)}) return true;
        press(trigger);
        for (let j = 0; j < 20 && ${stillMine(run)}; j++) {
          await wait();
          const item = [...document.querySelectorAll('[role="menuitemradio"]')].find((o) => o.textContent.trim() === ${JSON.stringify(label)});
          if (item !== undefined) {
            press(item);
            return true;
          }
        }
        return false;
      }
      await wait();
    }
    return false;
  })()`,
    loaded,
    signal,
  );

/**
 * The range X's analytics page `path` shows: the label of its range button in X's primary style
 * (`bg-btn-primary`, X's only mark of the selected range), once X has drawn the page. `expect`:
 * a range just pressed, waited for a moment while X redraws. Null when X shows none. Reads only.
 */
export const xAnalyticsSelected = async (
  path: string,
  labels: ReadonlyArray<string>,
  loaded: Promise<unknown>,
  signal: AbortSignal,
  expect?: string,
): Promise<string | null> => {
  await loaded;
  const heading = ANALYTICS_HEADINGS[path];
  if (heading === undefined) return null;
  // An inconclusive read (X still drawing, or loading anew) is tried again a few times.
  for (let attempt = 0; attempt < 3 && !signal.aborted; attempt++) {
    const read = await readSelected(path, heading, labels, signal, expect);
    if (read !== null) return read;
    await loadedAnewOr(1_000);
  }
  return null;
};

const readSelected = async (
  path: string,
  heading: ReadonlyArray<string>,
  labels: ReadonlyArray<string>,
  signal: AbortSignal,
  expect: string | undefined,
) => {
  const seen = await xRunHeld(
    `(async () => {
    const labels = ${JSON.stringify(labels)};
    let shown = null;
    for (let i = 0; i < 40; i++) {
      if (${analyticsDrawn(path, heading)}) {
        shown = [...document.querySelectorAll("button")].find((b) => labels.includes(b.textContent.trim()) && b.className.includes("bg-btn-primary"))?.textContent.trim() ?? null;
        if (shown !== null && (${JSON.stringify(expect ?? null)} === null || shown === ${JSON.stringify(expect ?? null)} || i >= 13)) return shown;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    return shown;
  })()`,
    signal,
  );
  return typeof seen === "string" && labels.includes(seen) ? seen : null;
};

/** X's page loading anew, or `ms` passing, whichever comes first. */
const loadedAnewOr = (ms: number) =>
  new Promise<void>((resolve) => {
    const done = () => {
      onPageLoad.delete(done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, ms);
    onPageLoad.add(done);
  });

/**
 * What X's analytics page `path` shows the account once X has drawn it: true for X's upsell (its
 * dialog's "Upgrade to continue", or the Premium sign-up X sends to), false for its analytics,
 * null when X shows neither in time. Reads only. A script that could not run (X's page still
 * loading) runs again once X's page has loaded.
 */
export const xAnalyticsUpsell = async (
  path: string,
  loaded: Promise<unknown>,
  signal: AbortSignal,
): Promise<boolean | null> => {
  await loaded;
  const heading = ANALYTICS_HEADINGS[path];
  if (heading === undefined) return null;
  for (let attempt = 0; attempt < 5 && !signal.aborted; attempt++) {
    const seen = await xRunHeld(
      `(async () => {
    for (let i = 0; i < 100; i++) {
      if (location.pathname.startsWith("/i/premium_sign_up")) return true;
      if (document.body.innerText.includes("Upgrade to continue")) return true;
      if (${analyticsDrawn(path, heading)}) return false;
      await new Promise((r) => setTimeout(r, 150));
    }
    return "unseen";
  })()`,
      signal,
    );
    if (typeof seen === "boolean") return seen;
    if (seen === "unseen") return null;
    await loadedAnewOr(1_500);
  }
  return null;
};

/** X's Live analytics page; a broadcast's own page is `/<broadcastId>` under it. */
export const LIVE_ANALYTICS = "/i/account_analytics/live";

/**
 * Asks X's Live page for its next page of the user's broadcasts, as X's own list does when its end
 * comes into view: scrolls the box X lists them in to its end until X adds a row or gives up, then
 * puts the box back, so X asks for no more by itself. X loading anew or `signal` ends it.
 */
export const xMoreBroadcasts = (signal: AbortSignal) =>
  xRunHeld(
    `(async () => {
    const here = () => location.pathname === ${JSON.stringify(LIVE_ANALYTICS)};
    const rows = () => document.querySelectorAll("tbody tr");
    const last = rows()[rows().length - 1];
    if (!here() || last === undefined) return false;
    let box = last.parentElement;
    while (box !== null && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    box ??= document.scrollingElement;
    const before = rows().length;
    const from = box.scrollTop;
    try {
      for (let i = 0; i < 40 && here(); i++) {
        box.scrollTop = box.scrollHeight;
        await new Promise((r) => setTimeout(r, 150));
        if (rows().length > before) return true;
      }
      return false;
    } finally {
      box.scrollTop = from;
    }
  })()`,
    signal,
  );

/**
 * Presses X's range button `label` (48H, 7D, 2W, 4W) on broadcast `broadcastId`'s own page once
 * `loaded` settles and X has drawn its Broadcast Metrics; X then asks for that range's hours.
 */
export const xPickBroadcastRange = async (
  broadcastId: string,
  label: string,
  loaded: Promise<unknown>,
  signal: AbortSignal,
) => {
  await loaded;
  if (signal.aborted) return false;
  const run = await nextRun();
  const drawn = analyticsDrawn(`${LIVE_ANALYTICS}/${broadcastId}`, ["Broadcast Metrics"]);
  const pressed = await xRunHeld(
    `(async () => {
    for (let i = 0; i < 40 && ${stillMine(run)}; i++) {
      const button = ${drawn}
        ? [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)})
        : undefined;
      if (button !== undefined) {
        button.click();
        return true;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    return false;
  })()`,
    signal,
  );
  return pressed === true;
};

/** X's Radar (Premium): the user's saved queries; a query's page is `/<id>`, X's form `/new`. */
export const RADAR_URL = "https://x.com/i/radar";

/**
 * Whether X's Radar page shows X's Premium upsell (its "Subscribe to Premium" link) instead of
 * Radar, once `loaded` settles: X's answer for an account without Premium. False while X shows
 * Radar there, or the engine is elsewhere.
 */
export const xRadarUpsell = async (loaded: Promise<unknown>) => {
  await loaded;
  return (
    (await xRun(`(async () => {
    for (let i = 0; i < 40 && location.pathname === "/i/radar"; i++) {
      if (document.querySelector('main a[href^="/i/premium_sign_up"]')) return true;
      await new Promise((r) => setTimeout(r, 150));
    }
    return false;
  })()`)) === true
  );
};

/** X's Articles page (bundle.TwitterArticles): the user's Drafts and Published, and X's pen. */
export const ARTICLES_URL = "https://x.com/compose/articles";

/**
 * Whether X gives this account its Articles once `loaded` settles: true when X draws its Articles
 * page (its pen, `aria-label="create"`), false when X answers the page with its "Page not found",
 * as it does without Premium (`subscriptions_feature_article_composer`). Null when the engine left
 * the page first. Reads only.
 */
export const xArticlesAccess = async (loaded: Promise<unknown>) => {
  await loaded;
  const seen = await xRun(`(async () => {
    for (let i = 0; i < 60 && location.pathname === "/compose/articles"; i++) {
      if (document.querySelector('[aria-label="create"]')) return true;
      await new Promise((r) => setTimeout(r, 150));
    }
    return location.pathname === "/compose/articles" ? false : null;
  })()`);
  return typeof seen === "boolean" ? seen : null;
};

/**
 * Creates a Radar query for the user's click through X's own form on its new-query page: the field
 * set as typing sets it, then X's own Submit (its arrow), so X sends its own request. Resolves to
 * the query whose page X opens, or null when X showed no form (the account is at X's limit) or
 * opened none.
 */
export const xRadarCreate = async (query: string) => {
  await xGo(`${RADAR_URL}/new`);
  const run = await nextRun();
  const id = await xRun(`(async () => {
    const wait = () => new Promise((r) => setTimeout(r, 150));
    const here = () => location.pathname === "/i/radar/new";
    const fields = () => (here() ? [...document.querySelectorAll("main input")].filter((i) => i.type === "text") : []);
    const submit = () => (here() ? document.querySelector('main button:has(svg[data-icon="icon-arrow-up"])') : null);
    for (let i = 0; i < 40 && fields().length === 0 && ${stillMine(run)}; i++) await wait();
    const input = fields()[0];
    if (fields().length !== 1 || !${stillMine(run)}) return null;
    // React keeps the field's value itself: its native setter and an input event are a keystroke.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(query)});
    input.dispatchEvent(new Event("input", { bubbles: true }));
    for (let i = 0; i < 20 && submit()?.disabled !== false && ${stillMine(run)}; i++) await wait();
    if (submit()?.disabled !== false || !${stillMine(run)}) return null;
    submit().click();
    for (let i = 0; i < 70; i++) {
      const opened = /^\\/i\\/radar\\/(\\d+)$/.exec(location.pathname);
      if (opened) return opened[1];
      await wait();
    }
    return null;
  })()`);
  return typeof id === "string" ? id : null;
};

/**
 * Deletes a Radar query for the user's click: presses X's own Delete on the one row whose query
 * field shows exactly this query or its tags (and its title, if it has one); X's confirm shows over
 * the main area (see `holdOver`) for the user to confirm in X. False for no such row, or several.
 */
export const xRadarDelete = async (
  query: Pick<EngineRadarQuery, "query" | "title">,
  over: (shown: boolean) => void,
) => {
  await xGo(RADAR_URL);
  const run = await nextRun();
  const want = { title: query.title, query: query.query, parts: query.query.split(" OR ") };
  const path = await xRun(`(async () => {
    const wait = () => new Promise((r) => setTimeout(r, 150));
    const want = ${JSON.stringify(want)};
    const buttons = () => (location.pathname === "/i/radar" ? [...document.querySelectorAll('main button:has(svg[data-icon="icon-trashcan"])')] : []);
    // X's row: its first column holds its title (and date), then its query field: the query, or an
    // older query's tags one by one. Only that field is read, so no other text in the row matches.
    const texts = (el) => (el ? [el, ...el.querySelectorAll("*")] : [])
      .filter((e) => e.children.length === 0)
      .map((e) => e.textContent.trim())
      .filter((text) => text !== "");
    const names = (button) => {
      const [head, field] = button.closest(".group")?.firstElementChild?.children ?? [];
      const shown = texts(field);
      const tags = new Set(shown);
      return (want.title === "" || texts(head)[0] === want.title) &&
        ((shown.length === 1 && shown[0] === want.query) ||
          (tags.size === shown.length && tags.size === new Set(want.parts).size && want.parts.every((part) => tags.has(part))));
    };
    for (let i = 0; i < 40 && buttons().length === 0 && ${stillMine(run)}; i++) await wait();
    const named = buttons().filter(names);
    if (named.length !== 1 || !${stillMine(run)}) return null;
    named[0].click();
    for (let i = 0; i < 20; i++) {
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return location.pathname + location.search;
      await wait();
    }
    return null;
  })()`);
  if (typeof path !== "string") return false;
  await holdOver(run, path, over);
  return true;
};

/** Radar presses in the order asked: a range then a tab both reach X's page. */
let radarPresses: Promise<unknown> = Promise.resolve();

/**
 * Presses X's own range (1D, 7D, 30D) or tab (Top, Latest) `label` on Radar query `id`'s page,
 * where the engine shows it, for the user's pick. Reads only: X asks again for that range or tab.
 */
export const xRadarPress = (id: string, label: string) => {
  // It goes into a script run in X's page: digits only.
  if (!/^\d{1,25}$/.test(id)) return Promise.resolve(false);
  const press = radarPresses.then(
    async () =>
      (await xRun(`(async () => {
    for (let i = 0; i < 40 && location.pathname === "/i/radar/${id}"; i++) {
      const button = [...document.querySelectorAll("main button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)});
      if (button !== undefined) {
        button.click();
        return true;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    return false;
  })()`)) === true,
  );
  radarPresses = press.catch(() => false);
  return press;
};

/**
 * Renames Radar query `id` for the user's click through X's own title field on its page: X's
 * "Edit title", the field set as typing sets it, then X's "Save title", which saves as the field
 * loses focus. False when X showed no field (a one-query plan has none).
 */
export const xRadarRename = async (id: string, title: string) => {
  if (!/^\d{1,25}$/.test(id)) return false;
  const run = await nextRun();
  return (
    (await xRun(`(async () => {
    const wait = (ms = 150) => new Promise((r) => setTimeout(r, ms));
    const find = (label) => location.pathname === "/i/radar/${id}" ? document.querySelector('main button[aria-label="' + label + '"]') : null;
    for (let i = 0; i < 40 && !find("Edit title") && !find("Save title") && ${stillMine(run)}; i++) await wait();
    if (!${stillMine(run)}) return false;
    find("Edit title")?.click();
    for (let i = 0; i < 20 && !find("Save title"); i++) await wait();
    const save = find("Save title");
    const input = save?.parentElement?.querySelector("input");
    if (!input || !${stillMine(run)}) return false;
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(title)});
    input.dispatchEvent(new Event("input", { bubbles: true }));
    save.click();
    // An engine page without focus never moves it, so X's field is told it lost it.
    for (let i = 0; i < 5 && input.isConnected; i++) await wait(100);
    if (input.isConnected) input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    return true;
  })()`)) === true
  );
};

/**
 * Turns X's Radar Alerts for query `id` to `on` for the user's click: presses X's own toggle on
 * the query's page (its pressed state is X's), unless X shows it so already. False when X showed
 * no toggle (an account X gives no alerts).
 */
export const xRadarAlerts = async (id: string, on: boolean) => {
  if (!/^\d{1,25}$/.test(id)) return false;
  const run = await nextRun();
  return (
    (await xRun(`(async () => {
    const find = () => location.pathname === "/i/radar/${id}" ? document.querySelector('main button[aria-label="Radar Alerts"][aria-pressed]') : null;
    for (let i = 0; i < 40 && !find() && ${stillMine(run)}; i++) await new Promise((r) => setTimeout(r, 150));
    const toggle = find();
    if (!toggle || !${stillMine(run)}) return false;
    if (toggle.getAttribute("aria-pressed") !== "${on}") toggle.click();
    return true;
  })()`)) === true
  );
};

/**
 * X's own buttons on a post, by test id, for the user's click on Xtend's copy of it: what each
 * turns into once pressed, and the confirm X asks for first.
 */
const BUTTONS = {
  like: { turns: "unlike" },
  unlike: { turns: "like" },
  retweet: { turns: "unretweet", confirm: "retweetConfirm" },
  unretweet: { turns: "retweet", confirm: "unretweetConfirm" },
  bookmark: { turns: "removeBookmark" },
  removeBookmark: { turns: "bookmark" },
} as const satisfies Record<string, { readonly turns: string; readonly confirm?: string }>;
export type XAction = keyof typeof BUTTONS;

/**
 * A script for X's page: presses `testid` in `scope` (an element or null), X's `confirm` if asked,
 * waits for it to turn into `turns`, and gives X's save time to go out. Whether X took it; null when
 * there was no button, the only case where a caller may press elsewhere without undoing a press.
 */
const pressScript = (
  scope: string,
  testid: string,
  turns: string,
  confirm: string | undefined,
  live: string,
) => `
    const scope = ${scope};
    const button = scope?.querySelector('[data-testid="${testid}"]');
    if (!button) return null;
    button.click();
    if (${JSON.stringify(confirm ?? null)} !== null) {
      let confirm = null;
      for (let i = 0; i < 20 && !confirm; i++) {
        await new Promise((r) => setTimeout(r, 100));
        confirm = document.querySelector('[data-testid="${confirm}"]');
      }
      if (!confirm) return false;
      confirm.click();
    }
    // X turns the button at once when it takes the press; one it refuses stays as it was. X may
    // draw it anew, so each look finds the live target again (\`live\`), never a removed one.
    const turned = () => {
      const now = ${live};
      return !!now?.isConnected && !!now.querySelector('[data-testid="${turns}"]');
    };
    for (let i = 0; i < 30 && !turned(); i++) await new Promise((r) => setTimeout(r, 100));
    await new Promise((r) => setTimeout(r, 1000));
    return turned();`;

/**
 * Presses X's own button for the user's click, on the engine page where the post already sits,
 * so the engine never leaves the list it feeds. Whether X took it; null when the post is not on
 * that page and nothing was pressed.
 */
export const xActInPlace = (postId: string, action: XAction): Promise<boolean | null> => {
  // The id goes into a script: digits only.
  if (!/^\d{1,25}$/.test(postId)) return Promise.resolve(null);
  const { turns, confirm }: { readonly turns: string; readonly confirm?: string } = BUTTONS[action];
  return xRun(`(async () => {
    ${findArticle(postId)}
    ${pressScript("article", action, turns, confirm, "own()")}
  })()`).then((done) => (typeof done === "boolean" ? done : null));
};

/**
 * A script step that sets `article` to X's own article for the post on the engine page, or null.
 * A page just loaded draws its posts a moment later, so it waits for X's first post, then looks
 * for this one briefly. The post's own article is the one whose timestamp links to it (to its
 * edit history, once edited); a post quoting it links to it too. `postId` must be digits.
 */
const findArticle = (postId: string) => `
    for (let i = 0; i < 100 && !document.querySelector("article"); i++)
      await new Promise((r) => setTimeout(r, 100));
    const own = () => document.querySelector('article a[href$="/status/${postId}"] time, article a[href$="/status/${postId}/history"] time')?.closest("article") ?? null;
    let article = null;
    for (let i = 0; i < 10 && !article; i++) {
      article = own();
      if (!article) await new Promise((r) => setTimeout(r, 100));
    }`;

/** X's buttons on a post that open a menu: its "..." and its share button (X gives it no test id). */
const MENUS = {
  more: '[data-testid="caret"]',
  share: '[role="group"] button[aria-label="Share post"]',
} as const;
export type XPostMenu = keyof typeof MENUS;

/**
 * Where one of X's menus sits on the engine page: `find` is a script step that sets the variable
 * `root` names to the element holding it (or null), `trigger` selects X's button inside it.
 */
interface MenuAt {
  readonly find: (current: string) => string;
  readonly root: string;
  readonly trigger: string;
  readonly trend?: boolean;
}
const postMenuAt = (postId: string, menu: XPostMenu): MenuAt => ({
  find: () => findArticle(postId),
  root: "article",
  trigger: MENUS[menu],
});

/**
 * X's "..." in a profile's header, once X has drawn it. Only on that person's own page: X draws
 * none on the user's own profile. `handle` must be a handle.
 */
const profileMenuAt = (handle: string): MenuAt => ({
  find: () => `
    let profile = null;
    if (location.pathname.split("/")[1]?.toLowerCase() === ${JSON.stringify(handle.toLowerCase())})
      for (let i = 0; i < 50 && !profile; i++) {
        profile = document.querySelector('[data-testid="userActions"]') ? document : null;
        if (!profile) await new Promise((r) => setTimeout(r, 100));
      }`,
  root: "profile",
  trigger: '[data-testid="userActions"]',
});

/**
 * X's "..." on a trend in X's Explore list, the one whose cell names it. X has no page for a trend's
 * menu, so it is only ever read and pressed on the Explore tab the engine shows.
 */
const trendMenuAt = (name: string): MenuAt => ({
  find: (current) => `
    // X's name line is bold; emoji may be images, and context can name a different trend.
    const trendText = (s) => {
      const copy = s.cloneNode(true);
      for (const img of copy.querySelectorAll("img[alt]")) img.replaceWith(img.alt);
      return copy.textContent.trim();
    };
    const named = (c) => [...c.querySelectorAll("span")].some((s) => Number(getComputedStyle(s).fontWeight) >= 600 && trendText(s) === ${JSON.stringify(name)});
    const cells = () => [...document.querySelectorAll('[data-testid="trend"]')];
    const own = () => cells().find(named) ?? null;
    const trendPath = location.pathname + location.search;
    let trend = trendPath.startsWith("/explore") ? own() : null;
    // Finding and opening its menu holds X's scroll (openMenu releases it): a scroll for more
    // moving X's page meanwhile would virtualize the trend's cell, and its menu, away.
    if (trendPath.startsWith("/explore") && !holdsScroll) {
      window.__xtendTrendLookups = (window.__xtendTrendLookups ?? 0) + 1;
      holdsScroll = true;
    }
    if (!trend && trendPath.startsWith("/explore") && (${current})) {
      // The lookup takes X's page off its end itself: putting it back later would leave the trend.
      delete window.__xtendScrollHomes?.[trendPath];
      window.scrollTo({ top: 0, behavior: "instant" });
      let end = null, stalled = 0;
      for (let i = 0; i < 40 && !trend; i++) {
        await new Promise((r) => setTimeout(r, 150));
        if (!(${current}) || location.pathname + location.search !== trendPath) break;
        const drawn = cells();
        trend = drawn.find(named) ?? null;
        if (trend) break;
        for (const c of drawn) end = Math.max(end ?? 0, window.scrollY + c.getBoundingClientRect().bottom);
        // Wait at the mounted edge for virtualization; never scroll on into For you's posts.
        const before = window.scrollY;
        if (end !== null && before < end - 1)
          window.scrollBy({ top: Math.ceil(Math.min(Math.max(200, window.innerHeight * 0.75), end - before)), behavior: "instant" });
        stalled = before === window.scrollY ? stalled + 1 : 0;
        if (stalled >= 14) break;
      }
    }`,
  root: "trend",
  trigger: '[data-testid="caret"]',
  trend: true,
});

/**
 * A script step that opens X's menu `at` and sets `items` to its rows once drawn; the step after
 * it closes the menu (`closeMenu`) or presses a row.
 */
const openMenu = (at: MenuAt, mine = "true", press = false) => `
    ${at.find(mine)}
    const trigger = ${at.root}?.querySelector(${JSON.stringify(at.trigger)});
    if (!trigger || !(${mine}) || expanded(trigger)) return null;
    const openedBefore = new Set(document.querySelectorAll('[role="menu"]'));
    trigger.click();
    clickedCarets.add(trigger);
    // A later click, including the user reopening this caret, is a different opening.
    trigger.addEventListener("click", () => clickedCarets.delete(trigger), { once: true });
    let opened = ${mine} ? menuFor(trigger, openedBefore) : null;
    const closeMenu = () => closeOwnedMenu(trigger, opened);
    let items = [];
    for (let i = 0; i < 20 && items.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (!(${mine}) || ${press && at.trend ? "(!opened && request !== window.__xtendMenuRequest)" : "false"}) return (closeMenu(), null);
      opened ??= menuFor(trigger, openedBefore);
      if (opened && menuFor(trigger) !== opened) return null;
      items = [...(opened?.querySelectorAll('[role="menuitem"], [role="menuitemradio"]') ?? [])];
    }
    if (holdsScroll) (window.__xtendTrendLookups--, (holdsScroll = false));
    if (!opened) return null;`;

/** What X did when the user pressed one of its menu items. */
export type XMenuOutcome =
  /**
   * X acted at once; `toast` is what X said, `undo` whether X offered to take it back, `gone`
   * whether the menu's subject left X's page.
   */
  | {
      readonly kind: "done";
      readonly toast: string | null;
      readonly undo: boolean;
      readonly gone: boolean;
      /** Only a fresh dismissal acknowledgement from X confirms a trend was dismissed. */
      readonly dismissed?: boolean;
      /** A superseded press still reports X's feedback, but must not change the open screen. */
      readonly current: boolean;
    }
  /** X opened its own dialog or page (Report, Block, Delete, Send via Chat) at `path`'s page. */
  | { readonly kind: "over"; readonly path: string };

/** Serializes menu steps; X's expanded caret proves ownership even after an earlier timeout. */
const xMenuRun = (step: string, start = "") =>
  xRun(`(async () => {
    const request = window.__xtendMenuRequest = (window.__xtendMenuRequest ?? 0) + 1;
    const previousStep = window.__xtendMenuQueue;
    let release;
    const waiting = new Promise((resolve) => { release = resolve; });
    window.__xtendMenuQueue = waiting;
    ${start}
    if (previousStep) await previousStep;
    // Set by a trend menu's find while it holds X's scroll; an early return still lets go.
    let holdsScroll = false;
    try {
      const clickedCarets = window.__xtendMenuCarets ??= new WeakSet();
      // X's reply sort trigger carries no aria-expanded: its menu is the lone one our click opened.
      const statelessMenus = window.__xtendStatelessMenus ??= new WeakMap();
      const expanded = (caret) => caret?.isConnected && (caret.hasAttribute("aria-expanded") ? caret.getAttribute("aria-expanded") === "true" : !!statelessMenus.get(caret)?.isConnected);
      // openedBefore: the menus already open before our click, which a claim never takes.
      const menuFor = (caret, openedBefore = null) => {
        if (openedBefore && clickedCarets.has(caret) && !caret.hasAttribute("aria-expanded") && !expanded(caret)) {
          const menus = document.querySelectorAll('[role="menu"]');
          if (menus.length === 1 && !openedBefore.has(menus[0])) statelessMenus.set(caret, menus[0]);
        }
        if (!clickedCarets.has(caret) || !expanded(caret)) return null;
        if (!caret.hasAttribute("aria-expanded")) return statelessMenus.get(caret);
        const controlled = caret.getAttribute("aria-controls")?.split(" ").map((id) => document.getElementById(id)?.closest('[role="menu"]')).find(Boolean);
        if (controlled) return controlled;
        const menus = document.querySelectorAll('[role="menu"]');
        return menus.length === 1 ? menus[0] : null;
      };
      const closeOwnedMenu = (caret, menu) => {
        if (!clickedCarets.has(caret) || !menu?.isConnected || menuFor(caret) !== menu) return;
        clickedCarets.delete(caret);
        [...(menu.parentElement?.children ?? [])].find((k) => k !== menu && k.getBoundingClientRect().height > 0)?.click();
      };
      // A late dropdown can remain after its request timed out. Only our expanded caret owns it.
      for (const caret of document.querySelectorAll('[aria-expanded="true"], [aria-haspopup="menu"]:not([aria-expanded])'))
        if (clickedCarets.has(caret)) closeOwnedMenu(caret, menuFor(caret));
      ${step}
    } finally {
      if (holdsScroll) window.__xtendTrendLookups--;
      release();
      if (window.__xtendMenuQueue === waiting) delete window.__xtendMenuQueue;
    }
  })()`);

/** X's menu `at`, read on the engine page: its rows' labels, in X's order. */
const xMenuInPlace = (
  at: MenuAt,
  options?: { readonly run?: number; readonly cancelRead?: boolean },
) => {
  // Only in-place trend reads cancel: null from a post/profile read asks onPage to navigate.
  const current = options?.run === undefined ? "true" : stillMine(options.run);
  const mine = options?.cancelRead ? `(window.__xtendMenuRead === read && ${current})` : current;
  return xMenuRun(
    `
    ${openMenu(at, mine)}
    const labels = items.map((i) => i.textContent.trim());
    closeMenu();
    return ${mine} ? labels : null;
  `,
    options?.cancelRead
      ? "const read = window.__xtendMenuRead = (window.__xtendMenuRead ?? 0) + 1;"
      : "",
  ).then((labels) =>
    Array.isArray(labels) && labels.every((l) => typeof l === "string")
      ? (labels as ReadonlyArray<string>)
      : null,
  );
};

/** X's feedback after a menu press or its dialog finishes. */
const menuDone = (at: MenuAt, current = "true", run?: number) => `
    const toast = document.querySelector('[data-testid="toast"]');
    const actions = [...(toast?.querySelectorAll('button, a, [role="button"]') ?? [])];
    const text = actions.reduce((t, a) => t.replace(a.textContent, ""), toast?.textContent ?? "").trim();
    const undo = actions.some((a) => a.textContent.trim() === "Undo");
    ${
      at.trend
        ? `
    const before = window.__xtendTrendFeedback;
    const fresh = before?.run === ${run} && (before.toast !== toast || before.text !== toast?.textContent);
    if (!fresh) return { kind: "done", toast: null, undo: false, gone: false, dismissed: false, current: ${current} };
    const dismissed = undo && /^Thanks(?:[.! ,]|$)/i.test(text);
    `
        : ""
    }
    return { kind: "done", toast: text || null, undo, gone: ${at.trend ? "false, dismissed" : `!${at.root}?.isConnected`}, current: ${current} };`;

/** Presses row `label` of X's menu `at` on the engine page. Null when it is not there. */
const xMenuPressInPlace = (at: MenuAt, label: string, run: number) =>
  xMenuRun(`
    ${openMenu(at, stillMine(run), true)}
    const item = items.find((i) => i.textContent.trim() === ${JSON.stringify(label)});
    if (!item?.isConnected || !${stillMine(run)} || menuFor(trigger) !== opened) return (closeMenu(), null);
    const path = location.pathname + location.search;
    ${at.trend ? `const beforeToast = document.querySelector('[data-testid="toast"]'); window.__xtendTrendFeedback = { run: ${run}, toast: beforeToast, text: beforeToast?.textContent };` : ""}
    item.click();
    if (!expanded(trigger)) clickedCarets.delete(trigger);
    await new Promise((r) => setTimeout(r, 800));
    // A confirm sheet (Block, Mute this conversation, Delete) or a page (Report, post activity).
    if (${stillMine(run)} && (location.pathname + location.search !== path || document.querySelector('[role="dialog"], [role="alertdialog"]')))
      return { kind: "over", path };
    ${menuDone(at, stillMine(run), run)}
  `).then((outcome) => (outcome === null ? null : (outcome as XMenuOutcome)));

/**
 * Runs `step` where X shows what it acts on: in place on the engine page, or on `page` (its own
 * x.com page, and how that page's path ends) reached through X's router; null `page` is in place
 * only. `leave` runs on the step's result before the engine goes Back from a page this opened, so
 * X restores the list it was on. Null when X showed it on neither.
 */
const onPage = async <A>(
  page: { readonly url: string; readonly path: string } | null,
  step: () => Promise<A | null>,
  leave: (result: A) => Promise<unknown> = () => Promise.resolve(),
  live: () => boolean = () => true,
  // Ends the move and the Back when X's page loads anew or the press is over (see `xGo`).
  signal?: AbortSignal,
): Promise<A | null> => {
  // No engine (a browser): no X.
  if (element === null || !ready) return null;
  const here = await step();
  if (here !== null) return (await leave(here), here);
  // The user moved on meanwhile: the engine is theirs, not this press's.
  if (page === null || !live()) return null;
  const moved = await xGo(page.url, signal);
  const there = live() ? await step() : null;
  if (there !== null) await leave(there);
  // Back only from a page this step opened, while the engine is still on it, and while this
  // press is still the user's latest: a screen they opened since owns the engine now.
  if (moved && live()) {
    const back = `location.pathname.toLowerCase().endsWith(${JSON.stringify(page.path.toLowerCase())}) && history.back(), true`;
    await (signal === undefined ? xRun(back) : xRunHeld(back, signal));
  }
  return there;
};

type PostRef = { readonly postId: string; readonly handle: string };
// Both go into scripts run in X's page: digits and a handle only.
const validPost = (post: PostRef) =>
  /^\d{1,25}$/.test(post.postId) && /^[A-Za-z0-9_]{1,15}$/.test(post.handle);
const validHandle = (handle: string) => /^[A-Za-z0-9_]{1,15}$/.test(handle);
const postPage = (post: PostRef) => ({
  url: `https://x.com/${post.handle}/status/${post.postId}`,
  // X may show it under the author's new handle.
  path: `/status/${post.postId}`,
});
const profilePage = (handle: string) => ({ url: `https://x.com/${handle}`, path: `/${handle}` });

/** X's own rows of a post's `menu`, read from X's menu for the user's click on Xtend's copy. */
export const xPostMenu = async (post: PostRef, menu: XPostMenu = "more") =>
  validPost(post)
    ? onPage(postPage(post), () => xMenuInPlace(postMenuAt(post.postId, menu)))
    : null;

/** X's own rows of a profile's "...", read from X's menu for the user's click on Xtend's. */
export const xProfileMenu = async (handle: string) =>
  validHandle(handle)
    ? onPage(profilePage(handle), () => xMenuInPlace(profileMenuAt(handle)))
    : null;

/** True while X's own dialog or page from a menu row is up: the engine shows over the main area. */
export const xOverAtom = Atom.make(false);

let overRun = 0;
/** Ends the latest press's reads in X's page once a newer press (or a screen change) starts. */
let runEnded = new AbortController();
/** Starts a new press: the latest one, in Xtend and in X's page alike. */
const nextRun = async () => {
  const run = ++overRun;
  runEnded.abort();
  runEnded = new AbortController();
  await xRunHeld(
    `window.__xtendMenuRead = (window.__xtendMenuRead ?? 0) + 1, window.__xtendPress = ${run}, true`,
    runEnded.signal,
  );
  return run;
};

/**
 * The user moved to another screen or tab: whatever X's dialog was, the engine is no longer over
 * it, and a press still waiting in X's page (`stillMine`) gives up.
 */
export const xOverEnded = () => void nextRun();

/** A script step in X's page: true while press `run` is still the user's latest. */
const stillMine = (run: number) => `((window.__xtendPress ?? 0) === ${run})`;

/**
 * Presses row `label` of X's menu `at` on `page` for the user's click. When X answers with its own
 * dialog or page, `over` puts the engine over the main area until X is back where it was with no
 * dialog (the user finished or closed it), or the user moved to another screen.
 */
const pressMenu = async (
  page: { readonly url: string; readonly path: string } | null,
  at: MenuAt,
  label: string,
  over: (shown: boolean) => void,
) => {
  // Taken before X answers: a screen change meanwhile means the dialog no longer belongs here.
  const run = await nextRun();
  return onPage(
    page,
    () => xMenuPressInPlace(at, label, run),
    (outcome) => (outcome.kind === "over" ? holdOver(run, outcome.path, over) : Promise.resolve()),
    () => run === overRun,
  );
};

/**
 * Shows the engine over the main area while X's own dialog or page, opened by a press at `path`,
 * is up: until X is back on `path` with no dialog (or `asking`, a check in X's page, no longer
 * holds), or press `run` is no longer the latest, when it resolves to false.
 */
const holdOver = async (
  run: number,
  path: string,
  over: (shown: boolean) => void,
  asking = `location.pathname + location.search !== ${JSON.stringify(path)} || !!document.querySelector('[role="dialog"], [role="alertdialog"]')`,
) => {
  if (run !== overRun) return false;
  over(true);
  for (;;) {
    await new Promise((r) => setTimeout(r, 500));
    if (run !== overRun) return false;
    const open = await xRun(asking);
    if (open !== true) break;
  }
  // The user may have moved on during the read: a newer press owns the overlay then.
  if (run !== overRun) return false;
  over(false);
  return true;
};

/**
 * Runs `press`, a script for X's page, for the user's click: it gets `mine`, a check in X's page
 * that this press is still the user's latest. When it answers "over", X drew its own dialog or page
 * for the user to answer, shown over the main area while `asking` holds. Resolves to its answer, or
 * "cancelled" when the user moved on (another screen, another press) before X was done.
 */
export const xPressOver = async (
  press: (mine: string) => string,
  asking: string,
  over: (shown: boolean) => void,
) => {
  const run = await nextRun();
  const answer = await xRun(press(stillMine(run)));
  if (answer === "over" && !(await holdOver(run, "", over, asking))) return "cancelled";
  return answer;
};

/**
 * Presses X's own Message on `handle`'s profile for the user's click. X's composer or chat shows
 * over the main area until X is back on the profile; sending stays in X.
 */
export const xProfileMessage = (handle: string, over: (shown: boolean) => void) => {
  if (!validHandle(handle)) return Promise.resolve(null);
  // X has drawn the DM button as a composer link and as a plain button: match neither's shape.
  const away = `(location.pathname.split("/")[1] ?? "").toLowerCase() !== ${JSON.stringify(handle.toLowerCase())} || !!document.querySelector('[role="dialog"]')`;
  return xPressOver(
    (mine) => `(async () => {
    const find = () => !(${away}) && document.querySelector('[data-testid="UserProfileHeader_Items"] [data-testid="sendDMFromProfile"]');
    for (let i = 0; i < 40 && ${mine} && !find(); i++) await new Promise((r) => setTimeout(r, 100));
    const button = find();
    if (!${mine}) return "cancelled";
    if (!button) return null;
    button.click();
    for (let i = 0; i < 40 && ${mine}; i++) {
      if (${away}) return "over";
      await new Promise((r) => setTimeout(r, 100));
    }
    return ${mine} ? null : "cancelled";
  })()`,
    away,
    over,
  );
};

/**
 * Presses X's own Subscribe for a creator for the user's click: in place where the engine page
 * draws it (X's Follow page lists creators with it, but only the rows near its scroll), otherwise
 * on their profile. X answers with its own subscribe dialog, shown over the main area (see
 * `holdOver`); paying happens there, in X. False when X showed no dialog.
 */
export const xSubscribe = async (
  user: { readonly userId: string; readonly handle: string },
  over: (shown: boolean) => void,
) => {
  // Both go into scripts run in X's page: digits and a handle only.
  if (!/^\d{1,25}$/.test(user.userId) || !validHandle(user.handle)) return false;
  const run = await nextRun();
  // A list row has the test id; a profile's header labels it "Subscribe to @handle" (any case).
  // Briefly where the engine is, longer on a profile X is still drawing.
  let tries = 10;
  const press = () =>
    xRun(`(async () => {
    const label = ${JSON.stringify(`subscribe to @${user.handle.toLowerCase()}`)};
    const find = () => document.querySelector('[data-testid="${user.userId}-subscribe"]') ??
      [...document.querySelectorAll("button[aria-label]")].find((b) => b.getAttribute("aria-label").toLowerCase() === label);
    for (let i = 0; i < ${tries} && !find(); i++) await new Promise((r) => setTimeout(r, 100));
    const button = find();
    // The user moved on while X drew the page: the click is no longer theirs.
    if (!button || !${stillMine(run)}) return null;
    const path = location.pathname + location.search;
    button.click();
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (location.pathname + location.search !== path || document.querySelector('[role="dialog"]')) return path;
    }
    return null;
  })()`).then((path) => {
      tries = 50;
      return typeof path === "string" ? path : null;
    });
  const live = () => run === overRun;
  return (
    (await onPage(profilePage(user.handle), press, (path) => holdOver(run, path, over), live)) !==
    null
  );
};

/**
 * X's own button of `kind` for Community `communityId` in X's page at `path`: its membership button
 * (Join, Joined, ...) or its Pin, only on its own page, in the header that links into it alone. X's
 * path names the next Community while the last one's header is still drawn. Runs in X's page as
 * its own source, so it uses nothing outside itself.
 */
export function communityButton(
  root: ParentNode,
  path: string,
  communityId: string,
  kind: "join" | "pin",
): HTMLElement | null {
  const segment = path.split("/");
  if (segment[1] !== "i" || segment[2] !== "communities" || segment[3] !== communityId) return null;
  const isKind = (b: Element) =>
    kind === "pin"
      ? /^(Pin Community|Unpin)/.test(b.getAttribute("aria-label") ?? "")
      : /^(Join|Ask to join|Joined|Requested|Pending)$/.test(b.textContent?.trim() ?? "") ||
        /^(Join|Ask to join) /.test(b.getAttribute("aria-label") ?? "");
  const buttons = [...root.querySelectorAll<HTMLElement>('button, [role="button"]')].filter(isKind);
  const mine = buttons.filter((button) => {
    for (let box = button.parentElement; box !== null; box = box.parentElement) {
      const links = [...box.querySelectorAll('a[href*="/i/communities/"]')].map(
        (a) => (a.getAttribute("href") ?? "").split("/i/communities/")[1]?.split(/[/?#]/)[0],
      );
      if (links.length === 0) continue;
      // The header: it names this Community only, and holds no other Community's button.
      return (
        links.every((id) => id === communityId) &&
        buttons.every((b) => b === button || !box.contains(b))
      );
    }
    return false;
  });
  return mine.length === 1 ? mine[0]! : null;
}

/** A script step: the text of X's toast now showing, without its action buttons' words. */
const TOAST_TEXT = `(() => {
    const toast = document.querySelector('[data-testid="toast"]');
    const actions = [...(toast?.querySelectorAll('button, a, [role="button"]') ?? [])];
    return actions.reduce((t, a) => t.replace(a.textContent, ""), toast?.textContent ?? "").trim() || null;
  })()`;

/** What a press on X's membership button does, by the words X draws on it. */
export type MembershipAction = "join" | "ask" | "leave";
const ACTION_WORDS: Readonly<Record<MembershipAction, string>> = {
  join: "Join",
  ask: "Ask to join",
  leave: "Joined",
};

/**
 * Presses X's own `kind` button in a Community's header for the user's click while what it says
 * matches `offers` (else refused with X's words); X's dialog shows over the main area. What X's
 * button and toast say after, even once a later press started; null when X drew none first.
 */
const pressCommunity = async (
  communityId: string,
  kind: "join" | "pin",
  offers: RegExp,
  over: (shown: boolean) => void,
): Promise<{
  readonly refused: boolean;
  readonly label: string;
  readonly toast: string | null;
} | null> => {
  // It goes into scripts run in X's page: digits only.
  if (!/^\d{1,25}$/.test(communityId)) return null;
  const run = await nextRun();
  const path = `/i/communities/${communityId}`;
  const find = `(() => (${communityButton.toString()})(document, location.pathname, ${JSON.stringify(communityId)}, ${JSON.stringify(kind)}))`;
  const says = kind === "pin" ? `?.getAttribute("aria-label")` : `?.textContent.trim()`;
  const live = () => run === overRun;
  let tries = 10;
  const press = () =>
    xRun(`(async () => {
    const find = ${find};
    for (let i = 0; i < ${tries} && !find(); i++) await new Promise((r) => setTimeout(r, 100));
    const button = find();
    if (!button || !${stillMine(run)}) return null;
    const was = button${says};
    if (!${String(offers)}.test(was)) return { refused: was };
    const at = location.pathname + location.search;
    button.click();
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (location.pathname + location.search !== at || document.querySelector('[role="dialog"], [role="alertdialog"]')) return { over: at };
      if (find()${says} !== was) break;
    }
    // X turns its button at once and saves a moment later; leaving before then would cancel it.
    await new Promise((r) => setTimeout(r, 1000));
    return { over: null, toast: ${TOAST_TEXT}, label: find()${says} ?? null };
  })()`).then((done) => {
      tries = 50;
      return typeof done === "object" && done !== null
        ? (done as {
            readonly over?: string | null;
            readonly refused?: string;
            readonly toast?: string | null;
            readonly label?: string | null;
          })
        : null;
    });
  // X's button is only on the Community's page: after X's dialog, its label is read there again,
  // before onPage takes the engine back to where the user had it.
  let label: string | null = null;
  const pressed = await onPage(
    { url: `https://x.com${path}`, path },
    press,
    async (done) => {
      if (typeof done.over !== "string") return;
      await holdOver(run, done.over, over);
      const now = await xRun(`${find}()${says} ?? null`);
      label = typeof now === "string" ? now : null;
    },
    live,
  );
  if (pressed === null) return null;
  if (pressed.refused !== undefined) return { refused: true, label: pressed.refused, toast: null };
  label ??= pressed.label ?? null;
  return label === null ? null : { refused: false, label, toast: pressed.toast ?? null };
};

/** A React fiber in X's page, as far as a row's own link goes. */
interface Fiber {
  readonly memoizedProps?: { readonly link?: { readonly pathname?: unknown } } | null;
  readonly stateNode?: unknown;
  readonly return?: Fiber | null;
}

/**
 * X's own button of `kind` for a List in X's page at `path`. Follow: in the List's own
 * header on its page (no test id or label), the one box that links its Members. Pin: on X's Lists
 * page, in the row X rendered for this List: X draws it anchorless, so the List is the `link` in
 * the cell's React props. Runs in X's page as its own source.
 */
export function listButton(
  root: ParentNode,
  path: string,
  list: { readonly listId: string },
  kind: "follow" | "pin",
): HTMLElement | null {
  const segment = path.split("/");
  if (kind === "pin") {
    const listsPage =
      segment.length <= 4 && segment[1] !== "i" && segment[2] === "lists" && !segment[3];
    if (!listsPage) return null;
    const pins = [...root.querySelectorAll('[data-testid="listCell"]')].flatMap((cell) => {
      // The cell's own component: one up from its element that X gave a link, never past the
      // element holding the cell, whose components are not the cell's.
      const key = Object.keys(cell).find((k) => k.startsWith("__reactFiber$"));
      let fiber: Fiber | null | undefined = key === undefined ? null : Reflect.get(cell, key);
      while (fiber && fiber.memoizedProps?.link === undefined)
        fiber = fiber.return?.stateNode instanceof Element ? null : fiber.return;
      const pin = cell.querySelector<HTMLElement>('[data-testid="list-icon-button"]');
      return fiber?.memoizedProps?.link?.pathname === `/i/lists/${list.listId}` &&
        pin !== null &&
        pin.closest('[data-testid="listCell"]') === cell &&
        /^(Pin|Unpin) List$/.test(pin.getAttribute("aria-label") ?? "")
        ? [pin]
        : [];
    });
    return pins.length === 1 ? pins[0]! : null;
  }
  if (
    segment.length !== 4 ||
    segment[1] !== "i" ||
    segment[2] !== "lists" ||
    segment[3] !== list.listId
  )
    return null;
  // A person's Follow carries X's test id (`<id>-follow`); the List's carries none.
  const buttons = [...root.querySelectorAll<HTMLElement>('button, [role="button"]')].filter(
    (b) =>
      !b.hasAttribute("data-testid") &&
      /^(Follow|Following|Unfollow)$/.test(b.textContent?.trim() ?? ""),
  );
  const mine = buttons.filter((button) => {
    for (let box = button.parentElement; box !== null; box = box.parentElement) {
      if (box.querySelector(`a[href="/i/lists/${list.listId}/members"]`) === null) continue;
      return buttons.every((b) => b === button || !box.contains(b));
    }
    return false;
  });
  return mine.length === 1 ? mine[0]! : null;
}

/**
 * Presses X's own `kind` button for a List for the user's click while what it says matches
 * `offers` (else refused with X's words), on `page`: the List's own page for Follow, the user's
 * Lists page for Pin. What X's button and toast say after, even once a later press started; null
 * when X drew none first.
 */
const pressList = async (
  list: { readonly listId: string },
  kind: "follow" | "pin",
  page: string,
  offers: RegExp,
  over: (shown: boolean) => void,
): Promise<{
  readonly refused: boolean;
  readonly label: string;
  readonly toast: string | null;
} | null> => {
  // The id goes into scripts run in X's page: digits only.
  if (!/^\d{1,25}$/.test(list.listId)) return null;
  const run = await nextRun();
  const find = `(() => (${listButton.toString()})(document, location.pathname, ${JSON.stringify({ listId: list.listId })}, ${JSON.stringify(kind)}))`;
  const says = kind === "pin" ? `?.getAttribute("aria-label")` : `?.textContent.trim()`;
  const live = () => run === overRun;
  let tries = 10;
  const press = () =>
    xRun(`(async () => {
    const find = ${find};
    for (let i = 0; i < ${tries} && !find(); i++) await new Promise((r) => setTimeout(r, 100));
    const button = find();
    if (!button || !${stillMine(run)}) return null;
    const was = button${says};
    if (!${String(offers)}.test(was)) return { refused: was };
    const at = location.pathname + location.search;
    button.click();
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (location.pathname + location.search !== at || document.querySelector('[role="dialog"], [role="alertdialog"]')) return { over: at };
      if (find()${says} !== was) break;
    }
    // X turns its button once X answered; leaving before then could drop X's toast.
    await new Promise((r) => setTimeout(r, 1000));
    return { over: null, toast: ${TOAST_TEXT}, label: find()${says} ?? null };
  })()`).then((done) => {
      tries = 50;
      return typeof done === "object" && done !== null
        ? (done as {
            readonly over?: string | null;
            readonly refused?: string;
            readonly toast?: string | null;
            readonly label?: string | null;
          })
        : null;
    });
  let label: string | null = null;
  const pressed = await onPage(
    { url: `https://x.com${page}`, path: page },
    press,
    async (done) => {
      if (typeof done.over !== "string") return;
      await holdOver(run, done.over, over);
      const now = await xRun(`${find}()${says} ?? null`);
      label = typeof now === "string" ? now : null;
    },
    live,
  );
  if (pressed === null) return null;
  if (pressed.refused !== undefined) return { refused: true, label: pressed.refused, toast: null };
  label ??= pressed.label ?? null;
  return label === null ? null : { refused: false, label, toast: pressed.toast ?? null };
};

/**
 * Follows (`on`) or unfollows a List for the user's click on X's own button in its header, only
 * while X offers that: "Follow", or "Following" (X's "Unfollow" under a pointer). One X has turned
 * since is refused with X's words.
 */
export const xListFollow = (
  list: { readonly listId: string },
  on: boolean,
  over: (shown: boolean) => void,
) =>
  pressList(
    list,
    "follow",
    `/i/lists/${list.listId}`,
    on ? /^Follow$/ : /^(Following|Unfollow)$/,
    over,
  );

/**
 * Pins (`on`) or unpins a List as a Home tab for the user's click on X's own Pin in its row of
 * the user's Lists page (`handle`'s), only while X offers that ("Pin List", "Unpin List"). At
 * X's limit of pinned Timelines X keeps it unpinned and says so in its toast.
 */
export const xListPin = (
  list: { readonly listId: string },
  handle: string,
  on: boolean,
  over: (shown: boolean) => void,
) =>
  validHandle(handle)
    ? pressList(list, "pin", `/${handle}/lists`, on ? /^Pin List$/ : /^Unpin List$/, over)
    : Promise.resolve(null);

/**
 * Opens X's own Create a new List (`listId` null) or Edit List for the user's click, over the main
 * area until X is on a List's page or off X's List routes with no dialog up (in the engine's narrow
 * window each step is a page). Where X settled; false when X showed none; null if the user left.
 */
export const xListDialog = async (
  listId: string | null,
  over: (shown: boolean) => void,
): Promise<string | false | null> => {
  // No engine (a browser): no X. The id goes into a script: digits only.
  if (element === null || !ready || (listId !== null && !/^\d{1,25}$/.test(listId))) return false;
  const run = await nextRun();
  const path = listId === null ? "/i/lists/create" : `/i/lists/${listId}/info`;
  await xGo(`https://x.com${path}`);
  // On its route X draws its form; wherever X takes the user from there, the loop follows.
  const onRoute = (await xRun(`location.pathname === ${JSON.stringify(path)}`)) === true;
  // The user moved on meanwhile: AppShell ended the engine's place over the main area, for good.
  if (run !== overRun) return null;
  if (!onRoute) return false;
  over(true);
  let settled: unknown = null;
  while (typeof settled !== "string") {
    await new Promise((r) => setTimeout(r, 500));
    if (run !== overRun) return null;
    settled = await xRun(
      `/^\\/i\\/lists\\/(?!\\d+$)/.test(location.pathname) || document.querySelector('[role="dialog"], [role="alertdialog"]') ? null : location.pathname`,
    );
  }
  if (run !== overRun) return null;
  over(false);
  return settled;
};

/**
 * Holds the engine over the main area for press `run` while X shows its own dialog, or a page
 * Xtend does not draw (`drawn` tells, by its x.com address). Where X settled (a page Xtend draws,
 * no dialog up) and whether X showed anything else first; null when the user moved on first.
 */
const holdUntilDrawn = async (
  run: number,
  drawn: (href: string) => boolean,
  over: (shown: boolean) => void,
) => {
  // X's page loading anew, or a newer press, ends a read X's page would never answer.
  const read = (code: string) => xRunHeld(code, runEnded.signal);
  over(true);
  // After the user confirms in X's sheet, X writes first and then leaves the page (Leave
  // moderation team, Delete Community): until it does, or 10 s pass, X is not done.
  await read(`(() => {
    window.__xtendConfirmed = null;
    if (!window.__xtendConfirmWatch)
      document.addEventListener("click", (e) => {
        if (e.target instanceof Element && e.target.closest('[data-testid="confirmationSheetConfirm"]')) window.__xtendConfirmed = location.pathname;
      }, true);
    window.__xtendConfirmWatch = true;
    return true;
  })()`);
  let at: unknown = null;
  let away = false;
  for (let looks = 0; typeof at !== "string" || !drawn(at); looks++) {
    away ||= looks > 0;
    await new Promise((r) => setTimeout(r, 500));
    if (run !== overRun) return null;
    at = await read(
      `document.querySelector('[role="dialog"], [role="alertdialog"]') || (window.__xtendConfirmed === location.pathname && ${looks} < 20) ? null : location.href`,
    );
  }
  if (run !== overRun) return null;
  over(false);
  return { at, away };
};

/**
 * Whether X sends the engine from `path` to its Home within 10 s of opening it: X's Redirect for
 * a page its role rules refuse (a Community's Admin tools for anyone but its mods). False once
 * `signal` ends the watch (the screen went).
 */
export const xSentHome = async (path: string, signal: AbortSignal) => {
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 250));
    if (signal.aborted) return false;
    const at = await xRun("location.pathname");
    if (at === "/home" || at === "/") return !signal.aborted;
    if (at !== path) return false;
  }
  return false;
};

/**
 * Opens X's own page `path` for the user's click (a Community setting's edit, an admin tool Xtend
 * does not draw), over the main area until X is on a page Xtend draws (`drawn`). Where X settled;
 * false when X did not show `path` (a role X's page refuses); null when the user moved on.
 */
export const xOverPage = async (
  path: string,
  drawn: (href: string) => boolean,
  over: (shown: boolean) => void,
): Promise<string | false | null> => {
  // No engine (a browser): no X. The path goes into a script: letters, digits, _ and / only.
  if (element === null || !ready || !/^\/[\w/]+$/.test(path)) return false;
  const run = await nextRun();
  await xGo(`https://x.com${path}`);
  const onRoute = (await xRun(`location.pathname === ${JSON.stringify(path)}`)) === true;
  if (run !== overRun) return null;
  if (!onRoute) return false;
  return (await holdUntilDrawn(run, drawn, over))?.at ?? null;
};

/**
 * X's own control in `root` named `label` by its words or label: one only, never a name X draws
 * twice; `within` (a post's or person's link) picks its row, `community` one whose box links into
 * that Community alone, as its Join is matched. Runs in X's page as its own source.
 */
export function xControl(
  root: ParentNode,
  label: string,
  within?: string,
  community?: string,
): HTMLElement | null {
  const CONTROL =
    'a, button, [role="button"], [role="link"], [role="listitem"], [role="checkbox"], label';
  const found = new Set<HTMLElement>();
  // X's checkbox row is a label around its words and its box: the box is what X reads.
  for (const el of root.querySelectorAll<HTMLElement>(CONTROL))
    if (el.textContent?.trim() === label)
      found.add(
        el.tagName === "LABEL"
          ? (el.querySelector<HTMLElement>('input[type="checkbox"]') ?? el)
          : el,
      );
  // X labels an icon button on its icon.
  for (const el of root.querySelectorAll<HTMLElement>("[aria-label]"))
    if (el.getAttribute("aria-label") === label)
      found.add(el.closest<HTMLElement>('a, button, [role="button"], [role="link"]') ?? el);
  // A control inside another that matched is the same one.
  const outer = [...found].filter((el) => ![...found].some((o) => o !== el && o.contains(el)));
  // X's page can still draw the last Community's: its box links into another.
  const ours = (el: Element) => {
    for (let box = el.parentElement; box !== null; box = box.parentElement) {
      const links = [...box.querySelectorAll('a[href*="/i/communities/"]')].map(
        (a) => (a.getAttribute("href") ?? "").split("/i/communities/")[1]?.split(/[/?#]/)[0],
      );
      if (links.length > 0) return links.every((id) => id === community);
    }
    return false;
  };
  const mine = community === undefined ? outer : outer.filter(ours);
  const scoped =
    within === undefined
      ? mine
      : mine.filter((el) => {
          for (let box = el.parentElement; box !== null; box = box.parentElement)
            if (box.querySelector(within) !== null)
              return mine.every((o) => o === el || !box.contains(o));
          return false;
        });
  return scoped.length === 1 ? scoped[0]! : null;
}

/**
 * Presses X's own control `label` (see `xControl`) on X's page `page` for the user's click, over
 * the main area until X is on a page Xtend draws; a disabled one, or a box X shows otherwise than
 * `checked`, is not pressed. Where X settled and whether X took the control off its row since;
 * false when X drew none; null when the user moved on.
 */
const pressControl = async (
  page: string,
  label: string,
  drawn: (href: string) => boolean,
  over: (shown: boolean) => void,
  { checked, within }: { readonly checked?: boolean; readonly within?: string } = {},
): Promise<{ readonly at: string; readonly gone: boolean } | false | null> => {
  if (element === null || !ready || !/^\/[\w/]+$/.test(page)) return false;
  const run = await nextRun();
  const ended = runEnded.signal;
  // On a Community's own page (not its queues, whose rows say whose they are), its control alone.
  const community =
    within === undefined ? /^\/i\/communities\/(\d{1,25})(\/|$)/.exec(page)?.[1] : undefined;
  const find = `(() => (${xControl.toString()})(document, ${JSON.stringify(label)}, ${JSON.stringify(within)}, ${JSON.stringify(community)}))`;
  let tries = 10;
  const press = () =>
    xRunHeld(
      `(async () => {
    const find = ${find};
    // X's page for this very page (this Community's), not one still drawn from the last.
    const here = () => location.pathname.replace(/\\/$/, "").toLowerCase() === ${JSON.stringify(page.toLowerCase())};
    for (let i = 0; i < ${tries} && !(here() && find()); i++) await new Promise((r) => setTimeout(r, 100));
    const control = here() ? find() : null;
    if (!control || !${stillMine(run)} || control.disabled || control.getAttribute("aria-disabled") === "true") return null;
    if (${JSON.stringify(checked ?? null)} !== null && control.checked !== ${JSON.stringify(checked ?? null)}) return null;
    control.click();
    return true;
  })()`,
      ended,
    ).then((done) => {
      tries = 50;
      return done === true ? true : null;
    });
  // Held before onPage takes the engine back from a page it opened: X's dialog is on that page.
  let settled: { readonly at: string; readonly gone: boolean } | null = null;
  const pressed = await onPage(
    { url: `https://x.com${page}`, path: page },
    press,
    async () => {
      const held = await holdUntilDrawn(run, drawn, over);
      if (held === null) return;
      // A write at the press (Keep, Approve) turns X's row once X answered: wait for it, up to
      // 10 s. Back from X's own flow (Hide, Ban), X has drawn the row as it left it.
      const looks = within === undefined || held.away ? 1 : 50;
      const gone = await xRunHeld(
        `(async () => {
        const find = ${find};
        for (let i = 1; i < ${looks} && find(); i++) await new Promise((r) => setTimeout(r, 200));
        return find() === null;
      })()`,
        ended,
      );
      settled = { at: held.at, gone: gone === true };
    },
    () => run === overRun,
    ended,
  );
  if (run !== overRun) return null;
  return pressed === null ? false : settled;
};

/** Presses X's own control `label` on X's page `page` (see `pressControl`): where X settled. */
export const xPressToPage = (
  page: string,
  label: string,
  drawn: (href: string) => boolean,
  over: (shown: boolean) => void,
  checked?: boolean,
) =>
  pressControl(page, label, drawn, over, checked === undefined ? {} : { checked }).then((done) =>
    done === false || done === null ? done : done.at,
  );

/**
 * Presses X's own control `label` in the row of X's page `page` that holds `within` (a post's or
 * a person's link), for the user's click on one of a Community's queues: Approve, Deny, Keep,
 * Hide, Ban. Whether X took it shows as `gone`, X having drawn its decision in the row's place.
 */
export const xPressRow = (
  page: string,
  within: string,
  label: string,
  drawn: (href: string) => boolean,
  over: (shown: boolean) => void,
) => pressControl(page, label, drawn, over, { within });

/**
 * X's checklist card for a new Community, as X draws it atop its posts on the Community's page:
 * its rows in X's order, each done or not. X keeps the card in its own page (no call says), so it
 * is read there; null when X draws none. Runs in X's page as its own source.
 */
export function xChecklist(
  root: ParentNode,
): ReadonlyArray<{ readonly title: string; readonly done: boolean }> | null {
  const dismiss = root.querySelector('[aria-label="Dismiss Checklist"]');
  let card = dismiss?.parentElement ?? null;
  while (card !== null && card.querySelector('[role="list"]') === null) card = card.parentElement;
  if (card === null) return null;
  return [...card.querySelectorAll('[role="listitem"]')].map((row) => ({
    title: row.textContent?.trim() ?? "",
    done: row.querySelector('[aria-label="Completed"]') !== null,
  }));
}

/**
 * Reads X's checklist card on Community `communityId`'s page (see `xChecklist`) once the engine is
 * there and X has drawn it or its posts. Null when X draws no card, or the engine is elsewhere.
 */
export const xCommunityChecklist = async (communityId: string) => {
  if (element === null || !ready || !/^\d{1,25}$/.test(communityId)) return null;
  const rows = await xRun(`(async () => {
    const here = () => location.pathname.replace(/\\/$/, "") === ${JSON.stringify(`/i/communities/${communityId}`)};
    const read = () => (${xChecklist.toString()})(document);
    // The screen moves the engine there as it opens; X draws the card with its posts.
    for (let i = 0; i < 50 && !here(); i++) await new Promise((r) => setTimeout(r, 100));
    for (let i = 0; i < 30 && here() && !read() && !document.querySelector("article"); i++)
      await new Promise((r) => setTimeout(r, 100));
    return here() ? read() : null;
  })()`);
  return Array.isArray(rows) ? (rows as ReturnType<typeof xChecklist>) : null;
};

/** X's own rows of a trend's "...", read from X's menu on the Explore tab the engine shows. */
export const xTrendMenu = async (name: string) => {
  const rows = await onPage(null, () => xMenuInPlace(trendMenuAt(name), { cancelRead: true }));
  return rows?.length ? rows : null;
};

/** Presses X's own row `label` of a trend's "..." for the user's click (see `pressMenu`), in place. */
export const xTrendMenuPress = async (
  name: string,
  label: string,
  over: (shown: boolean) => void,
) => {
  const at = trendMenuAt(name);
  const pressing = pressMenu(null, at, label, over);
  const run = overRun;
  const outcome = await pressing;
  if (outcome?.kind !== "over" || run !== overRun) return outcome;
  return xRun(`(async () => {
    let holdsScroll = false;
    try {
      ${at.find(stillMine(run))}
      ${menuDone(at, stillMine(run), run)}
    } finally {
      if (holdsScroll) window.__xtendTrendLookups--;
    }
  })()`).then((done) => (done === null ? null : (done as XMenuOutcome)));
};

/**
 * Presses X's membership button for the user's click, only when X offers the `action` clicked: one
 * X has turned since is refused with X's words. X's rules or confirm dialog shows over the main
 * area. What X's button says afterwards; null when X drew none or the user left.
 */
export const xCommunityJoin = (
  communityId: string,
  action: MembershipAction,
  over: (shown: boolean) => void,
) => pressCommunity(communityId, "join", new RegExp(`^${ACTION_WORDS[action]}$`), over);

/**
 * Pins (`on`) or unpins a Community as a Home tab for the user's click, on X's own Pin in its
 * header, only while X's offers that: "Pin Community" unpinned, and pinned a label starting with
 * "Unpin" (X has "Unpin" and "Unpin Community from Home screen"). One X has turned since is refused.
 */
export const xCommunityPin = (communityId: string, on: boolean, over: (shown: boolean) => void) =>
  pressCommunity(communityId, "pin", on ? /^Pin Community/ : /^Unpin/, over);

/** Presses X's own row `label` of a post's `menu` for the user's click (see `pressMenu`). */
export const xPostMenuPress = async (
  post: PostRef,
  label: string,
  over: (shown: boolean) => void,
  menu: XPostMenu = "more",
) =>
  validPost(post) ? pressMenu(postPage(post), postMenuAt(post.postId, menu), label, over) : null;

/**
 * Presses X's own "Follow @handle" or "Unfollow @handle" row of a post's "..." for the user's
 * click, then reads X's menu again: whatever X did (acted, asked in its dialog, refused), its row
 * now says whether the user follows. `following` is null when X's menu did not say, or the user
 * moved on before it could be read.
 */
export const xPostFollowPress = async (
  post: PostRef,
  label: string,
  over: (shown: boolean) => void,
) => {
  if (!validPost(post)) return null;
  const pressing = pressMenu(postPage(post), postMenuAt(post.postId, "more"), label, over);
  // pressMenu takes its run before its first await: this is that press.
  const run = overRun;
  const live = () => run === overRun;
  const outcome = await pressing;
  if (outcome === null || !live()) return { outcome, following: null };
  const rows = await onPage(
    postPage(post),
    () => xMenuInPlace(postMenuAt(post.postId, "more"), { run }),
    () => Promise.resolve(),
    live,
  );
  if (!live()) return { outcome, following: null };
  const handle = label.slice(label.indexOf("@"));
  const following = rows?.includes(`Unfollow ${handle}`)
    ? true
    : rows?.includes(`Follow ${handle}`)
      ? false
      : null;
  return { outcome, following };
};

/** Presses X's own row `label` of a profile's "..." for the user's click (see `pressMenu`). */
export const xProfileMenuPress = async (
  handle: string,
  label: string,
  over: (shown: boolean) => void,
) =>
  validHandle(handle) ? pressMenu(profilePage(handle), profileMenuAt(handle), label, over) : null;

/** X's post-notification bell in a profile's header (no test id); its label says what a press does. */
const BELL =
  'button[aria-label="Turn on post notifications"], button[aria-label="Turn off post notifications"]';

/**
 * A script step for `handle`'s profile on X's page: `here()` holds while X shows that profile's
 * header (its path and its @handle; X can move on mid-script), `bell()` is X's bell there. It waits
 * for the header, then briefly for the bell, which X draws only for someone the user follows.
 * `handle` must be a handle.
 */
const profileBell = (handle: string) => `
    const want = ${JSON.stringify(handle.toLowerCase())};
    const here = () =>
      location.pathname.split("/")[1]?.toLowerCase() === want &&
      [...document.querySelectorAll('[data-testid="UserName"] span')].some((s) => s.textContent.trim().toLowerCase() === "@" + want);
    const bell = () => (here() ? document.querySelector(${JSON.stringify(BELL)}) : null);
    for (let i = 0; i < 50 && !here(); i++) await new Promise((r) => setTimeout(r, 100));
    for (let i = 0; i < 15 && here() && !bell(); i++) await new Promise((r) => setTimeout(r, 100));`;

/**
 * X's bell on `handle`'s profile where the engine shows it: true or false for on or off, null when
 * X draws none there, "away" when the engine is not (or no longer) on that profile.
 */
export const xBell = (handle: string): Promise<boolean | null | "away"> =>
  validHandle(handle)
    ? xRun(`(async () => {
    ${profileBell(handle)}
    if (!here()) return "away";
    return bell() ? bell().getAttribute("aria-label").startsWith("Turn off") : "none";
  })()`).then((on) =>
        // A read cut short (a reload, no engine) answers null: that is "away", never "no bell".
        typeof on === "boolean" ? on : on === "none" ? null : "away",
      )
    : Promise.resolve("away");

/**
 * Turns post notifications for `handle` on or off for the user's click, pressing X's own bell on
 * their profile. It presses only while X still shows that profile. True once X's bell says so.
 */
export const xBellPress = async (handle: string, on: boolean) =>
  validHandle(handle) &&
  (await onPage(profilePage(handle), () =>
    xRun(`(async () => {
    ${profileBell(handle)}
    if (!bell()) return null;
    const took = () => bell()?.getAttribute("aria-label").startsWith("Turn off") === ${on};
    if (took()) return true;
    bell().click();
    for (let i = 0; i < 30 && !took(); i++) await new Promise((r) => setTimeout(r, 100));
    // X flips the bell at once and saves a moment later; leaving before then would cancel it.
    await new Promise((r) => setTimeout(r, 1000));
    return took();
  })()`).then((done) => (typeof done === "boolean" ? done : null)),
  )) === true;

// X's own routes for editing the user's profile (bundle.Routes, bundle.UserProfile): its Edit
// profile, and Set up profile, X's flow for a profile with no picture, bio or banner.
const EDITING_PROFILE = `(location.pathname === "/settings/profile" || location.pathname.startsWith("/i/flow/setup_profile"))`;

/**
 * Opens X's own Edit profile (or Set up profile) for the user's click, over the main area until X
 * leaves it, saved or closed. True once it came and went; "imagine" when the user pressed X's Edit
 * with Imagine there and X shows its Imagine (Xtend draws it); false when X showed none; null when
 * the user moved on.
 */
export const xEditProfile = async (
  handle: string,
  over: (shown: boolean) => void,
): Promise<boolean | "imagine" | null> => {
  if (!validHandle(handle)) return false;
  const run = await nextRun();
  // Briefly where the engine is, longer on a profile X is still drawing.
  let tries = 10;
  const press = () =>
    xRun(`(async () => {
    const own = () => location.pathname.split("/")[1]?.toLowerCase() === ${JSON.stringify(handle.toLowerCase())} ? document.querySelector('[data-testid="editProfileButton"]') : null;
    for (let i = 0; i < ${tries} && !own(); i++) await new Promise((r) => setTimeout(r, 100));
    const button = own();
    if (!button || !${stillMine(run)}) return null;
    button.click();
    for (let i = 0; i < 30 && !${EDITING_PROFILE}; i++) await new Promise((r) => setTimeout(r, 100));
    return ${EDITING_PROFILE};
  })()`).then((shown) => {
      tries = 50;
      return typeof shown === "boolean" ? shown : null;
    });
  const live = () => run === overRun;
  let imagine = false;
  const shown = await onPage(
    profilePage(handle),
    press,
    async (opened) => {
      // A late answer after the user moved on never shows the engine again.
      if (!opened || !live()) return;
      over(true);
      for (;;) {
        await new Promise((r) => setTimeout(r, 500));
        // The user moved on: AppShell already ended the engine's place over the main area.
        if (!live()) return;
        const at = await xRun(`${EDITING_PROFILE} || location.pathname`);
        if (at === true) continue;
        imagine = at === "/i/imagine";
        break;
      }
      // Moved on during that read: a newer press owns the overlay.
      if (live()) over(false);
    },
    // X's Imagine keeps Edit profile's way back in X's page: the engine stays on it.
    () => live() && !imagine,
  );
  if (!live()) return null;
  return imagine ? "imagine" : shown === true;
};

/**
 * X's reply sort ("Relevant ⌄") in the post's own article, once X has drawn it. `postId` must be
 * digits; `labels` are X's names for the orders.
 */
const sortMenuAt = (postId: string, labels: ReadonlyArray<string>): MenuAt => ({
  find: () => `
    ${findArticle(postId)}
    let sortAt = null;
    for (let i = 0; i < 50 && article && !sortAt; i++) {
      sortAt = [...article.querySelectorAll('button[aria-haspopup="menu"]')].find((b) => ${JSON.stringify(labels)}.includes(b.textContent.trim()))?.parentElement ?? null;
      if (!sortAt) await new Promise((r) => setTimeout(r, 100));
    }`,
  root: "sortAt",
  trigger: 'button[aria-haspopup="menu"]',
});

/** X's arrow beside Home's open Following tab, once X drew the tab. */
const followingSortAt: MenuAt = {
  find: () => `
    let followingAt = null;
    for (let i = 0; i < 50 && location.pathname === "/home" && !followingAt; i++) {
      followingAt = [...document.querySelectorAll('[role="tab"][aria-selected="true"]')].find((t) => t.textContent.trim() === "Following")?.parentElement ?? null;
      if (!followingAt) await new Promise((r) => setTimeout(r, 100));
    }`,
  root: "followingAt",
  trigger: '[aria-haspopup="menu"]',
};

/**
 * Sorts Home's Following for the user's pick through X's own menu, the arrow beside the open tab;
 * X fetches Following in that order. False when Following is not open on X's Home.
 */
export const xPickFollowingSort = (sort: FollowingSort) => pickSort(followingSortAt, sort);

/** X's Latest tab on a search, open: the tab itself is its sort menu's button. */
const latestSortAt: MenuAt = {
  find: () => `
    let latestAt = null;
    for (let i = 0; i < 50 && location.pathname === "/search" && !latestAt; i++) {
      latestAt = [...document.querySelectorAll('[role="tab"][aria-selected="true"][aria-haspopup="menu"]')].find((t) => t.textContent.trim() === "Latest")?.parentElement ?? null;
      if (!latestAt) await new Promise((r) => setTimeout(r, 100));
    }`,
  root: "latestAt",
  trigger: '[role="tab"][aria-selected="true"][aria-haspopup="menu"]',
};

/** Sorts a search's Latest for the user's pick through X's own menu; false when X's Latest is not open. */
export const xPickLatestSort = (sort: LatestSort) => pickSort(latestSortAt, sort);

const pickSort = (at: MenuAt, sort: string) =>
  xMenuRun(`
    ${openMenu(at)}
    const item = items.find((i) => i.textContent.trim() === ${JSON.stringify(sort)});
    if (!item || menuFor(trigger) !== opened) return (closeMenu(), false);
    item.click();
    return true;
  `).then((done) => done === true);

/**
 * Sorts a thread's replies for the user's pick by pressing X's own row `pick.label` under the post,
 * in place on the engine page; X fetches the thread in that order and puts `pick.param` in its URL
 * (`sort_replies`, none for its default). Pushing that URL instead loses the pick while X's first
 * fetch of the thread is still out. True once X's URL carries the pick.
 */
export const xSortReplies = (
  post: PostRef,
  pick: { readonly label: string; readonly param: string | null },
  labels: ReadonlyArray<string>,
) =>
  validPost(post)
    ? xMenuRun(`
    ${openMenu(sortMenuAt(post.postId, labels))}
    const item = items.find((i) => i.textContent.trim() === ${JSON.stringify(pick.label)});
    if (!item || menuFor(trigger) !== opened) return (closeMenu(), false);
    item.click();
    // X puts the order in its URL a moment later; the route's own move waits for it, or it races X.
    const took = () => new URLSearchParams(location.search).get("sort_replies") === ${JSON.stringify(pick.param)};
    for (let i = 0; i < 20 && !took(); i++) await new Promise((r) => setTimeout(r, 100));
    return took();
  `).then((done) => done === true)
    : Promise.resolve(false);

/**
 * Presses X's own button under a thread's replies (Show more replies, Show probable spam), named by
 * X's `label`, for the user's click, on the post's page the screen keeps the engine on; X fetches
 * that page of replies and the capture adds it to the thread. X's list drops cells far from its
 * scroll, so X's page scrolls down to the button and back. True once pressed.
 */
export const xShowReplies = (postId: string, label: string) =>
  /^\d{1,25}$/.test(postId)
    ? xRun(`(async () => {
    if (!location.pathname.endsWith(${JSON.stringify(`/status/${postId}`)})) return false;
    // X's cell for the cursor: its words, and its button (a prompt's line sits beside a plain "Show").
    const find = () => [...document.querySelectorAll('[data-testid="cellInnerDiv"]')]
      .find((c) => !c.querySelector("article") && c.textContent.includes(${JSON.stringify(label)}))
      ?.querySelector('button, [role="button"]');
    const from = scrollY;
    let button = find();
    for (let i = 0; i < 20 && !button; i++) {
      scrollTo(0, document.documentElement.scrollHeight);
      await new Promise((r) => setTimeout(r, 150));
      button = find();
    }
    button?.click();
    scrollTo({ top: from, behavior: "instant" });
    return !!button;
  })()`).then((pressed) => pressed === true)
    : Promise.resolve(false);

/**
 * Votes `choice` in a post's poll for the user's click, pressing X's own radio where the post sits
 * (X asks for no confirm; a vote cannot be changed). True once X drew its results instead.
 */
export const xVote = async (post: PostRef, choice: string) =>
  validPost(post) &&
  (await onPage(postPage(post), () =>
    xRun(`(async () => {
    ${findArticle(post.postId)}
    const poll = () => article?.querySelector('[data-testid="cardPoll"] [role="radiogroup"]');
    if (!poll()) return null;
    const radio = [...poll().querySelectorAll('[role="radio"]')].find((r) => r.textContent.trim() === ${JSON.stringify(choice)});
    if (!radio) return false;
    radio.click();
    for (let i = 0; i < 30 && poll(); i++) await new Promise((r) => setTimeout(r, 100));
    // X shows its results at once and saves a moment later; leaving before then would cancel it.
    await new Promise((r) => setTimeout(r, 1000));
    return !poll();
  })()`).then((voted) => (typeof voted === "boolean" ? voted : null)),
  )) === true;

/** Presses Undo on X's own toast, while X still shows it. True when it was there. */
export const xToastUndo = () =>
  xRun(
    `(() => { const undo = [...document.querySelectorAll('[data-testid="toast"] button, [data-testid="toast"] [role="button"]')].find((b) => b.textContent.trim() === "Undo"); undo?.click(); return !!undo; })()`,
  ).then((done) => done === true);

/**
 * Opens X's own folder dialog for the user's click on X's route for it: Create (`folder` null) or
 * Edit, whose Delete Folder row `remove` presses so X asks its own confirm; over the main area until
 * X leaves the route. True once it came and went; false when X showed none (X sends an account
 * without folders back to Bookmarks); null when the user moved on.
 */
export const xFolderDialog = async (
  folder: { readonly folderId: string; readonly name: string } | null,
  remove: boolean,
  over: (shown: boolean) => void,
): Promise<boolean | null> => {
  // No engine (a browser): no X. The id goes into a script: digits only.
  if (element === null || !ready || (folder !== null && !/^\d{1,25}$/.test(folder.folderId)))
    return false;
  const run = await nextRun();
  const path =
    folder === null ? "/i/bookmarks/create_folder" : `/i/bookmarks/${folder.folderId}/edit`;
  await xGo(`https://x.com${path}`);
  const shown = await xRun(`(async () => {
    for (let i = 0; i < 50; i++) {
      if (!${stillMine(run)} || location.pathname !== ${JSON.stringify(path)}) return false;
      // A dialog on a wide window; the engine's narrow one gets X's compact layout, a page.
      const scope = document.querySelector('[role="dialog"]') ?? document;
      // X's red row is a plain cell: its words are the only way to tell it. Only in the editor
      // whose name field holds this folder's name (X allows no two alike), never another
      // folder's editor X still draws under this route.
      const mine = [...scope.querySelectorAll("input")].some((f) => f.value === ${JSON.stringify(folder?.name ?? null)});
      const row = ${remove} && mine ? [...scope.querySelectorAll("span, div, button")].find((el) => el.children.length === 0 && el.textContent.trim() === "Delete Folder") : null;
      // X sends an account without folders off the route at once; one it keeps is X's form.
      if (${remove} ? row : i >= 10) {
        row?.click();
        return true;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  })()`);
  if (shown !== true) return false;
  over(true);
  for (;;) {
    await new Promise((r) => setTimeout(r, 500));
    // The user moved on: AppShell already ended the engine's place over the main area.
    if (run !== overRun) return null;
    if ((await xRun(`location.pathname === ${JSON.stringify(path)}`)) !== true) break;
  }
  over(false);
  return true;
};

/**
 * Follows or unfollows for the user's click through X's own button: in place when the engine page
 * shows one for this person (a profile, a people list), otherwise on their profile, reached
 * through X's router and left with Back. X asks to confirm an unfollow. True when X took it.
 */
export const xFollow = async (
  user: { readonly userId: string; readonly handle: string },
  follow: boolean,
): Promise<boolean> => {
  // Both go into scripts run in X's page: digits and a handle only.
  if (!/^\d{1,25}$/.test(user.userId) || !/^[A-Za-z0-9_]{1,15}$/.test(user.handle)) return false;
  const [press, turns] = follow ? ["follow", "unfollow"] : ["unfollow", "follow"];
  // This person's own button, waited for up to `tries` tenths of a second: briefly where the
  // engine already is, longer on a profile X is still drawing (another person's button, a
  // recommendation, may be drawn first).
  const script = (tries: number) => `(async () => {
    const mine = '[data-testid="${user.userId}-follow"], [data-testid="${user.userId}-unfollow"]';
    for (let i = 0; i < ${tries} && !document.querySelector(mine); i++)
      await new Promise((r) => setTimeout(r, 100));
    ${pressScript(
      `document.querySelector('[data-testid="${user.userId}-${press}"]')?.parentElement ?? null`,
      `${user.userId}-${press}`,
      `${user.userId}-${turns}`,
      follow ? undefined : "confirmationSheetConfirm",
      // The test id names the person, so X's page as a whole is where it turns.
      "document.documentElement",
    )}
  })()`;
  // Only when nothing was pressed here: pressing again where X refused could undo it.
  const here = await xRun(script(10));
  if (typeof here === "boolean") return here;
  const moved = await xGo(`https://x.com/${user.handle}`);
  const done = (await xRun(script(100))) === true;
  if (moved)
    await xRun(
      `location.pathname.toLowerCase() === ${JSON.stringify(`/${user.handle.toLowerCase()}`)} && history.back(), true`,
    );
  return done;
};

/**
 * X's own button for the user's click on Xtend's copy of a post: in place where the engine page
 * holds it, otherwise on the post's own page, reached through X's router and left with Back, so X
 * restores the list it was on, scroll included. True when X took the click.
 */
export const xAct = async (
  post: { readonly postId: string; readonly handle: string },
  action: XAction,
): Promise<boolean> => {
  // Both go into scripts run in X's page: digits and a handle only.
  if (!/^\d{1,25}$/.test(post.postId) || !/^[A-Za-z0-9_]{1,15}$/.test(post.handle)) return false;
  // Only when nothing was pressed here: pressing again where X refused could undo it.
  const here = await xActInPlace(post.postId, action);
  if (here !== null) return here;
  const moved = await xGo(`https://x.com/${post.handle}/status/${post.postId}`);
  const done = (await xActInPlace(post.postId, action)) === true;
  // Back only from a page this step opened, and only while the engine is still on it: the user
  // may have been there already, or moved it on meanwhile.
  if (moved)
    await xRun(
      `location.pathname.endsWith(${JSON.stringify(`/status/${post.postId}`)}) && history.back(), true`,
    );
  return done;
};

// X's GIF search, as read live on x.com on 2026-11-02: its own route, its field, its tiles.
const GIF_FIELD = 'input[placeholder="Search for GIFs"]';
const GIF_TILE = '[data-testid="gifSearchGifImage"]';
// X's Back for its search: the nearest one around the field. X draws the search as a dialog on a
// wide window and, in its compact layout (the engine's width), as a page whose only Back it is.
const GIF_BACK = `(() => {
  for (let n = document.querySelector(${JSON.stringify(GIF_FIELD)})?.parentElement; n; n = n.parentElement) {
    const back = n.querySelector('[data-testid="app-bar-back"]');
    if (back) return back;
  }
  return null;
})()`;
// X's own route for its search, in either layout; each query searched there is a history entry.
const GIF_ROUTE = "/i/foundmedia/search";
// Where X's search is: its URL and query while X is on its route, else null.
const GIF_WHERE = `(location.pathname === ${JSON.stringify(GIF_ROUTE)} ? location.href + "\\n" + (document.querySelector(${JSON.stringify(GIF_FIELD)})?.value ?? "") : null)`;
// Enough Backs for every query a picker searches in practice, each one a history entry.
const GIF_BACKS = 20;
// Every picker's steps go one after another: a search typed while X still opens its picker waits.
let gifStep: Promise<unknown> = Promise.resolve();
let gifPickers = 0;

/**
 * X's own GIF search, driven for one open GIF picker so X sends GifSearch: opened from X's GIF
 * button in the composer on X's page (Home's), the field set as typing sets it, X's list scrolled
 * on, and left with X's Back. Nothing here writes; a tile is pressed only by the desktop, for Post.
 * X's page marks the search the picker opened, so a full load (the desktop's Post) forgets it.
 */
export const xGifPicker = () => {
  const id = ++gifPickers;
  let open = true;
  // Dropped once the picker closed; in X's page, `live` stops a step already running.
  const run = (code: string) => (gifStep = gifStep.then(() => (open ? xRun(code) : null)));
  const live = `(window.__xtendGifLive === ${id})`;
  const wait = `await new Promise((r) => setTimeout(r, 150))`;
  return {
    /** Types `query` into X's search, opened first; true while it shows. */
    search: (query: string) =>
      run(`(async () => {
        window.__xtendGifLive = ${id};
        const field = () => document.querySelector(${JSON.stringify(GIF_FIELD)});
        if (window.__xtendGif !== ${id}) {
          // Only a search this picker opens is its own, never one already up.
          if (field() || location.pathname === ${JSON.stringify(GIF_ROUTE)}) return false;
          document.querySelector('[data-testid="gifSearchButton"]')?.click();
          window.__xtendGif = ${id};
        }
        for (let i = 0; i < 40 && !field() && ${live}; i++) ${wait};
        const input = field();
        if (!input || !${live}) return false;
        // React keeps the field's value itself: its native setter and an input event are a keystroke.
        if (input.value !== ${JSON.stringify(query)}) {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(query)});
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }
        return true;
      })()`).then((shown) => shown === true),
    /** Scrolls X's list to its end so X fetches its next page; true once X's last tile changed. */
    more: () =>
      run(`(async () => {
        const last = () => [...document.querySelectorAll(${JSON.stringify(GIF_TILE)})].at(-1);
        const seen = (el) => el && getComputedStyle(el).backgroundImage;
        const before = seen(last());
        for (let attempt = 0; attempt < 3 && before && ${live}; attempt++) {
          last()?.scrollIntoView({ block: "end" });
          for (let i = 0; i < 10 && ${live}; i++) {
            await new Promise((r) => setTimeout(r, 200));
            if (seen(last()) !== before) return true;
          }
          // A step back, so the next scroll reaches X's end again.
          last()?.scrollIntoView({ block: "start" });
        }
        return false;
      })()`).then((more) => more === true),
    /**
     * Leaves the search this picker opened with X's Back, one history entry at a time and only
     * while X is on its route; true once X left it. False keeps the search this picker's.
     */
    close: () => {
      open = false;
      // Not behind the queue: a step running in X's page (paging) stops now.
      void xRun(`${live} && (window.__xtendGifLive = 0), true`);
      return (gifStep = gifStep.then(() =>
        xRun(`(async () => {
          if (window.__xtendGif !== ${id}) return false;
          for (let press = 0; press < ${GIF_BACKS}; press++) {
            const at = ${GIF_WHERE};
            if (at === null) break;
            const back = ${GIF_BACK};
            if (back) back.click();
            else history.back();
            // X has taken the Back once its URL or query moved; one that did not stops here.
            for (let i = 0; i < 33 && ${GIF_WHERE} === at; i++) ${wait};
            if (${GIF_WHERE} === at) return false;
          }
          if (${GIF_WHERE} !== null) return false;
          window.__xtendGif = 0;
          return true;
        })()`),
      )).then((closed) => closed === true);
    },
  };
};
export type XGifPicker = ReturnType<typeof xGifPicker>;

/** Resolves once every GIF picker's steps in X's page are done, closes included; Post waits for it. */
export const xGifIdle = () => gifStep.then(() => undefined);

/** One row of X's search dropdown: a search to run, or a person to open ("Go to @x" has no name). */
export type XSuggestion =
  | { readonly kind: "query"; readonly text: string }
  | {
      readonly kind: "user";
      readonly handle: string;
      readonly name: string;
      readonly avatarUrl: string | null;
    };

const isSuggestion = (row: unknown): row is XSuggestion => {
  if (typeof row !== "object" || row === null) return false;
  const r = row as Record<string, unknown>;
  return r.kind === "query"
    ? typeof r.text === "string" && r.text !== ""
    : r.kind === "user" &&
        typeof r.handle === "string" &&
        /^\w{1,15}$/.test(r.handle) &&
        typeof r.name === "string" &&
        (r.avatarUrl === null || typeof r.avatarUrl === "string");
};

// X's search box, the same test id on its Search and Explore pages in both of X's clients.
const SEARCH_BOX = '[data-testid="SearchBox_Search_Input"]';
let typeaheadStep: Promise<unknown> = Promise.resolve();
let typeaheadAsked: string | null = null;

/**
 * Types `query` into X's own search box on the engine's page (Search or Explore) and reads the
 * rows X's dropdown draws for it: X's typeahead while there is text, X's recent searches (kept in
 * X's own page) while there is none. Reads only: nothing in X's dropdown is pressed. Calls go one
 * at a time; one a newer query overtook resolves null, as does a page with no box or no engine.
 */
export const xTypeahead = (query: string): Promise<ReadonlyArray<XSuggestion> | null> => {
  typeaheadAsked = query;
  const step = typeaheadStep.then(() =>
    typeaheadAsked !== query
      ? null
      : xRun(`(async () => {
    const run = (window.__xtendTypeahead = (window.__xtendTypeahead ?? 0) + 1);
    // A screen focuses its box as it opens, while the engine may still be moving to X's page.
    let box = null;
    for (let i = 0; i < 30 && !(box = document.querySelector(${JSON.stringify(SEARCH_BOX)})); i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (window.__xtendTypeahead !== run) return null;
    }
    if (!box) return null;
    // X opens its dropdown on focus; a parked page may not send the event, so it is sent here.
    if (document.activeElement !== box) {
      let heard = false;
      box.addEventListener("focusin", () => (heard = true), { once: true });
      box.focus();
      if (!heard) box.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    }
    // React keeps the field's value itself: its native setter and an input event are a keystroke.
    if (box.value !== ${JSON.stringify(query)}) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(box, ${JSON.stringify(query)});
      box.dispatchEvent(new Event("input", { bubbles: true }));
    }
    const list = () => document.getElementById(box.getAttribute("aria-controls") ?? "") ?? document.querySelector('[role="listbox"]');
    const rows = () => [...(list()?.querySelectorAll('[role="option"]') ?? [])].map((o) => {
      const lines = (o.innerText || o.textContent || "").split("\\n").map((l) => l.trim()).filter(Boolean);
      const at = lines.find((l) => /^@\\w{1,15}$/.test(l));
      const go = /^Go to @(\\w{1,15})$/.exec(lines[0] ?? "");
      if (at) return { kind: "user", handle: at.slice(1), name: lines.find((l) => l !== at) ?? "", avatarUrl: o.querySelector("img")?.src ?? null };
      if (go) return { kind: "user", handle: go[1], name: "", avatarUrl: null };
      return { kind: "query", text: lines[0] ?? "" };
    });
    // X waits a moment after a keystroke, then asks; its rows count once they hold for 300 ms,
    // and rows still showing the last query's answer only after 1.5 s (X found the same).
    const before = JSON.stringify(rows());
    let seen = "", same = 0, found = [];
    for (let i = 0; i < 30 && same < 3; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (window.__xtendTypeahead !== run) return null;
      found = rows();
      const now = JSON.stringify(found);
      const settled = i >= 3 && (now !== before || i >= 15);
      [seen, same] = now === seen && settled ? [seen, same + 1] : [now, 0];
    }
    return found;
  })()`),
  );
  typeaheadStep = step;
  return step.then((rows) => (Array.isArray(rows) ? rows.filter(isSuggestion) : null));
};

/** Closes X's dropdown, as leaving its box does, once Xtend's own box loses focus. */
export const xTypeaheadClose = () => {
  typeaheadAsked = null;
  void xRun(
    `(() => {
      window.__xtendTypeahead = (window.__xtendTypeahead ?? 0) + 1;
      const box = document.querySelector(${JSON.stringify(SEARCH_BOX)});
      if (!box || document.activeElement !== box) return false;
      let heard = false;
      box.addEventListener("focusout", () => (heard = true), { once: true });
      box.blur();
      if (!heard) box.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      return true;
    })()`,
  );
};

/**
 * Opens X's own "Choose audience" card and closes it with Escape, picking nothing, so X sends the
 * user's Communities. X draws it only on /compose/post, where nothing is typed (X asks to discard
 * a draft only then); X's page before comes back after, unless X was moved meanwhile.
 * In the GIF picker's queue, which Post waits for. True once X showed its rows.
 */
export const xAudienceCard = () =>
  (gifStep = gifStep.then(async () => {
    // No engine (a browser, before X loads): nothing to open, and nothing for Post to wait on.
    if (!ready || element === null) return null;
    let from = "";
    try {
      from = element.getURL();
    } catch {}
    const moved = await xGo("https://x.com/compose/post");
    const asked = moves;
    const shown = await xRun(`(async () => {
      const wait = () => new Promise((r) => setTimeout(r, 150));
      const button = () => document.querySelector('button[aria-label="Choose audience"]');
      const card = () => document.querySelector('[data-testid="HoverCard"]:has([role="menuitem"])');
      for (let i = 0; i < 40 && !button(); i++) await wait();
      if (!button() || card()) return false;
      button().click();
      for (let i = 0; i < 40 && !card(); i++) await wait();
      const count = () => card()?.querySelectorAll('[role="menuitem"]').length ?? 0;
      // X draws its rows (and asks for them) over about a second: Escape once some are drawn and their count holds.
      for (let i = 0, n = -1, same = 0; i < 60 && same < 7; i++, await wait()) [n, same] = count() === n && n > 0 ? [n, same + 1] : [count(), 0];
      const shown = !!card();
      document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      for (let i = 0; i < 20 && card(); i++) await wait();
      // A card Escape left open closes on its own button, still picking nothing.
      if (card()) button()?.click();
      return shown;
    })()`);
    // The page the user had beside them, unless a screen or the user moved X since: X's own
    // links and the panel's Back count no moves, so X must still be on its compose page.
    let still = false;
    try {
      still = new URL(element?.getURL() ?? "").pathname === "/compose/post";
    } catch {}
    if (moved && moves === asked && still) await xGo(from);
    return shown;
  })).then((shown) => shown === true);

export const xBack = () => (ready ? element?.goBack() : undefined);
export const xForward = () => (ready ? element?.goForward() : undefined);
export const xReload = () => (ready ? element?.reload() : undefined);
/** Find in page; null stops and clears the highlights. Results arrive as `found-in-page`. */
export const xFind = (
  find: { readonly text: string; readonly forward: boolean; readonly findNext: boolean } | null,
) => {
  if (!ready || element === null) return;
  if (find === null || find.text === "") element.stopFindInPage("clearSelection");
  else element.findInPage(find.text, { forward: find.forward, findNext: find.findNext });
};

/** The routes where x.com fills the main area; everywhere else it is the side panel. */
export const isXRoute = (pathname: string) => pathname === "/x" || pathname === "/";

/**
 * A route opened from X itself (Reply with AI, Full report) keeps x.com on the post the user was
 * reading instead of moving it to the new section's page.
 * shortcut: a time window, not tied to the one navigation; tie it to the route if a slow load
 * ever lets the panel move anyway.
 */
let holdXPageUntil = 0;
export const holdXPage = () => {
  holdXPageUntil = Date.now() + 1000;
};
export const xPageHeld = () => Date.now() < holdXPageUntil;

/** The last tool route the user was on, so ⌘\ from X's own pages can return beside it. */
let lastToolHref = "/compose";
export const rememberToolRoute = (href: string) => {
  lastToolHref = href;
};
export const lastToolRoute = () => lastToolHref;

/** The URL x.com shows now; XPane sets it on every navigation. */
export const xUrlAtom = Atom.make("");

/**
 * Whether x.com at `url` is where X sends a signed-out session: signed out, X answers Home with
 * its landing page and most other pages with its sign-in, naming the page to return to. Read
 * from X's own navigation alone, never its cookies. A profile X shows signed-out is not caught.
 */
export const xSignedOut = (url: string) => {
  try {
    const { hostname, pathname, searchParams } = new URL(url);
    return (
      X_HOSTS.has(hostname) &&
      (pathname === "/" ||
        pathname === "/login" ||
        pathname.startsWith("/i/flow/login") ||
        searchParams.has("redirect_after_login"))
    );
  } catch {
    return false;
  }
};

/** X's unread count, read from the "(3) Home / X" page title: free and passive. */
export const xUnreadAtom = Atom.make(0);

/** Whether the find bar over x.com is open. */
export const xFindOpenAtom = Atom.make(false);

export const stored = <A>(key: string, decode: (raw: string) => A | undefined, fallback: A) =>
  Atom.keepAlive(
    Atom.writable(
      () => {
        try {
          const raw = window.localStorage.getItem(key);
          return (raw === null ? undefined : decode(raw)) ?? fallback;
        } catch {
          return fallback;
        }
      },
      (ctx, value: A) => {
        try {
          window.localStorage.setItem(key, String(value));
        } catch {}
        ctx.setSelf(value);
      },
    ),
  );

/** Whether x.com sits beside the tool screens (⌘\). Kept across launches. */
export const xPanelOpenAtom = stored("xtend:x-panel-open", (raw) => raw === "true", true);

const X_PANEL_MIN = 360;
const X_PANEL_MAX = 760;
const clampWidth = (n: number) => Math.min(X_PANEL_MAX, Math.max(X_PANEL_MIN, Math.round(n)));

/** The side panel's width in CSS pixels, dragged from its left edge. */
export const xPanelWidthAtom = stored(
  "xtend:x-panel-width",
  (raw) => (Number.isFinite(Number(raw)) ? clampWidth(Number(raw)) : undefined),
  440,
);
export const clampXPanelWidth = clampWidth;

/**
 * Pinned: the sidebar's X rows load into the panel beside the open tool instead of taking
 * the main area, so a tool and X stay side by side.
 */
export const xPanelPinnedAtom = stored("xtend:x-panel-pinned", (raw) => raw === "true", false);

/** The enabled Clean X toggles, the CSS the desktop puts over x.com. Stored as a comma list. */
export const xSkinAtom = stored<ReadonlyArray<XSkinToggle>>(
  "xtend:x-skin-toggles",
  (raw) => raw.split(",").filter(isXSkinToggle),
  X_SKIN_DEFAULTS,
);

/**
 * How the open X screen loads again: "reload" is ⌘R's full load from X; "new" brings X's newer
 * posts to the top, shown at once when some already wait behind the pill.
 */
export type ScreenRefresh = (mode: "reload" | "new") => void;

let screenRefresh: ScreenRefresh | null = null;
let lastRefresh = 0;
const REFRESH_FLOOR_MS = 2_000;

/** The open X screen's refresh, set by its column while it shows; returns the unset. */
export const setScreenRefresh = (refresh: ScreenRefresh) => {
  screenRefresh = refresh;
  return () => {
    if (screenRefresh === refresh) screenRefresh = null;
  };
};

// A full load costs X's Viewer call, which X rate-limits: a hammered key loads once.
const floored = () => {
  if (Date.now() - lastRefresh < REFRESH_FLOOR_MS) return false;
  lastRefresh = Date.now();
  return true;
};

/**
 * ⌘R or F5: the open X screen loads its page from X again, as reloading x.com does. Any other
 * screen reloads the app page, the browser's own refresh.
 */
export const refreshScreen = () => {
  if (screenRefresh === null) return window.location.reload();
  if (floored()) screenRefresh("reload");
};

/**
 * Home or the open tab clicked again, ".", or a pull at the top: X's newer posts, from the top,
 * as on X. A screen without a list ignores it.
 */
export const loadNewPosts = () => {
  if (screenRefresh !== null && floored()) screenRefresh("new");
};

// DevTools keys skip main's before-input-event, so the engine benchmark presses ⌘R through this.
if (typeof window !== "undefined" && (import.meta.env.DEV || isElectron))
  Reflect.set(window, "__xtendRefresh", refreshScreen);
