import { expect, it } from "vite-plus/test";

import {
  markXReady,
  registerXWebview,
  xAct,
  xGo,
  xKeepPage,
  xNavigate,
  xSignedOut,
  type XWebview,
} from "./x";

/** A webview that records what it was asked to do, showing `url`; scripts answer `answers` in turn. */
const fakeWebview = (url: string, answers: Array<unknown> = []) => {
  const calls: Array<string> = [];
  const el = {
    loadURL: async (u: string) => void calls.push(`load ${u}`),
    executeJavaScript: async (code: string) => (
      calls.push(`run ${code.slice(0, 41)}`),
      answers.shift()
    ),
    getURL: () => url,
  } satisfies Pick<XWebview, "loadURL" | "executeJavaScript" | "getURL">;
  // The engine steps under test touch only these three of the element's methods.
  return { el: el as unknown as XWebview, calls };
};

it("moves within x.com through X's router, and loads anything it cannot", async () => {
  const onX = fakeWebview("https://x.com/home");
  registerXWebview(onX.el);
  markXReady();
  await xGo("https://x.com/theo/media");
  await xGo("https://x.com/home");
  await xGo("https://example.com/");
  expect(onX.calls).toEqual(['run history.pushState(null, "", "/theo/media"']);

  // X's login flow is not a page its router can leave for a signed-in one.
  const signingIn = fakeWebview("https://x.com/i/flow/login");
  registerXWebview(signingIn.el);
  markXReady();
  await xGo("https://x.com/home");
  expect(signingIn.calls).toEqual(["load https://x.com/home"]);

  // X leaves the Space it plays when its page unloads: while it plays, a load goes through X's
  // router, unless X's page is one its router cannot leave.
  const playing = fakeWebview("https://x.com/home");
  registerXWebview(playing.el);
  markXReady();
  xKeepPage(true);
  await xNavigate("https://x.com/i/bookmarks");
  registerXWebview(signingIn.el);
  markXReady();
  await xNavigate("https://x.com/home");
  xKeepPage(false);
  registerXWebview(playing.el);
  markXReady();
  await xNavigate("https://x.com/i/bookmarks");
  expect(playing.calls).toEqual([
    'run history.pushState(null, "", "/i/bookmarks',
    "load https://x.com/i/bookmarks",
  ]);
  expect(signingIn.calls.at(-1)).toBe("load https://x.com/home");

  // Another search on the search page is another page: X's router moves there.
  const searching = fakeWebview("https://x.com/search?q=rising");
  registerXWebview(searching.el);
  markXReady();
  xKeepPage(true);
  await xNavigate("https://x.com/search?q=launch");
  xKeepPage(false);
  expect(searching.calls).toEqual(['run history.pushState(null, "", "/search?q=la']);
});

it("presses X's button in place, or on the post's page and then back to the list", async () => {
  const held = fakeWebview("https://x.com/home", [true]);
  registerXWebview(held.el);
  markXReady();
  expect(await xAct({ postId: "42", handle: "theo" }, "bookmark")).toBe(true);
  expect(held.calls).toHaveLength(1);

  // Not on the page: X's router to the post, the press there, then Back.
  const gone = fakeWebview("https://x.com/home", [null, true, true, true]);
  registerXWebview(gone.el);
  markXReady();
  expect(await xAct({ postId: "42", handle: "theo" }, "like")).toBe(true);
  expect(gone.calls.slice(1).map((c) => c.slice(4, 22))).toEqual([
    "history.pushState(",
    "(async () => {\n   ",
    "location.pathname.",
  ]);
});

it("sends nothing to X's page for an id or handle that is not X's", async () => {
  const page = fakeWebview("https://x.com/home");
  registerXWebview(page.el);
  markXReady();
  expect(await xAct({ postId: '1"); alert(1); ("', handle: "theo" }, "like")).toBe(false);
  expect(await xAct({ postId: "42", handle: "a/b" }, "like")).toBe(false);
  expect(page.calls).toEqual([]);
});

it("waits for the guest before a page asked for early, so the step after it has a page", async () => {
  const cold = fakeWebview("https://x.com/home");
  registerXWebview(cold.el);
  let loaded = false;
  const home = xNavigate("https://x.com/home").then(() => (loaded = true));
  const search = xNavigate("https://x.com/search?q=a");
  await Promise.resolve();
  expect(loaded).toBe(false);
  markXReady();
  await Promise.all([home, search]);
  // The last ask wins; both callers waited for it.
  expect(cold.calls).toEqual(["load https://x.com/search?q=a"]);

  // The guest's first page is the one asked for: nothing loads twice.
  const same = fakeWebview("https://x.com/home");
  registerXWebview(same.el);
  const again = xNavigate("https://x.com/home");
  markXReady();
  await again;
  expect(same.calls).toEqual([]);
});

it("loads only the newest page a still-open screen asked for before the guest was ready", async () => {
  const boot = async (asks: (cold: XWebview) => Array<Promise<unknown>>) => {
    const cold = fakeWebview("https://x.com/");
    registerXWebview(cold.el);
    const waited = asks(cold.el);
    markXReady();
    return [await Promise.all(waited), cold.calls] as const;
  };
  const left = () => AbortSignal.abort();
  const open = () => new AbortController().signal;
  // A left screen's ask is dropped, and the still-open screen's older ask loads.
  expect(
    await boot(() => [xGo("https://x.com/home", open()), xGo("https://x.com/explore", left())]),
  ).toEqual([[true, false], ["load https://x.com/home"]]);
  // Every screen that asked was left: nothing loads, and each caller still settles.
  expect(
    await boot(() => [
      xNavigate("https://x.com/home", left()),
      xGo("https://x.com/i/bookmarks", left()),
    ]),
  ).toEqual([[undefined, false], []]);
  // The same page asked twice, once by a left screen: it loads once.
  expect(
    await boot(() => [xGo("https://x.com/home", open()), xGo("https://x.com/home", left())]),
  ).toEqual([[true, false], ["load https://x.com/home"]]);
  // Callers without a signal: the newest wins, even over a still-open screen's older ask.
  expect(
    await boot(() => [xGo("https://x.com/home", open()), xNavigate("https://x.com/i/bookmarks")]),
  ).toEqual([[true, undefined], ["load https://x.com/i/bookmarks"]]);
});

it("goes Back only from a post page it opened itself", async () => {
  // Already on the post: X's button is pressed on the second look, and the engine stays.
  const there = fakeWebview("https://x.com/theo/status/42", [null, true]);
  registerXWebview(there.el);
  markXReady();
  expect(await xAct({ postId: "42", handle: "theo" }, "like")).toBe(true);
  expect(there.calls).toHaveLength(2);
});

it("reads a signed-out session from where X's own page sent it", () => {
  // Where signed-out x.com sends its pages (live, 2026-12-05): Home to its landing page, the rest
  // to its sign-in with the page to return to.
  expect(xSignedOut("https://x.com/")).toBe(true);
  expect(
    xSignedOut("https://x.com/i/jf/onboarding/web?redirect_after_login=%2Fexplore&mode=login"),
  ).toBe(true);
  expect(xSignedOut("https://x.com/i/flow/login?redirect_after_login=%2Fhome")).toBe(true);
  expect(xSignedOut("https://x.com/login")).toBe(true);
  // A signed-in page, X's grok.com prompt, a profile, another host, nothing yet.
  expect(xSignedOut("https://x.com/home")).toBe(false);
  expect(xSignedOut("https://x.com/i/jf/grok")).toBe(false);
  expect(xSignedOut("https://x.com/theo")).toBe(false);
  expect(xSignedOut("https://example.com/")).toBe(false);
  expect(xSignedOut("")).toBe(false);
});
