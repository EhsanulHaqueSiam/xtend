import { afterAll, beforeAll, expect, test } from "vite-plus/test";

import {
  GONE_SPACE,
  LIVE_SPACE,
  RECORDED_SPACE,
  UPCOMING_SPACE,
} from "../../../apps/web/src/components/xnative/engineFixtures.ts";
import { STARTED_SPACE } from "../mockX/spaces.ts";
import { type Engine, startEngine } from "./harness.ts";

/**
 * Xtend's Space dock on the desktop, with mock X's Spaces as the engine: opening a Space reads X's
 * answer for it, and only Start listening joins, through X's own button; X's dock then plays in
 * X's page across Xtend's screens, and every control presses X's own.
 */

let e: Engine;
beforeAll(async () => {
  e = await startEngine();
});
afterAll(() => e?.close());

const go = (route: string) => e.app.evaluate((hash) => void (location.hash = hash), `#${route}`);
const enginePath = () => e.engine<string>("location.pathname + location.search");
const pane = () => e.app.locator('section[aria-label="x.com"]').getAttribute("data-mode");
const presses = () =>
  e.mock.state.presses.map((p) => `${p.kind} ${p.name} ${p.target ?? ""}`.trim());
const dock = () => e.app.locator('[data-x="space-dock"]');
const palette = async (command: string) => {
  await e.app.keyboard.press("Control+k");
  await e.app.getByRole("option", { name: command, exact: true }).click();
};

test("A post's Space opens the dock and joins nothing; Start listening joins through X's own button, and X keeps playing across Xtend's screens", async () => {
  const post = e.mock.state.fixtures().spaces!.batches[0]!.posts[0]!;
  const page = `/${post.author.handle}/status/${post.postId}`;
  const open = `/post/${post.postId}?h=${post.author.handle}`;
  await go(open);
  await expect.poll(enginePath).toBe(page);
  await e.app.locator('main [data-x="space-card"]').click();
  await dock().getByText("214 listening").waitFor();
  // X's card already answered for the Space: the dock moved nothing and pressed nothing.
  expect(await enginePath()).toBe(page);
  expect(presses().filter((p) => p.includes("space:"))).toEqual([]);
  expect(e.mock.state.spaces.dock).toBeNull();

  await dock().getByRole("button", { name: "Start listening" }).click();
  await dock().getByRole("button", { name: "Leave" }).waitFor();
  expect(presses()).toEqual(
    expect.arrayContaining([
      `press space:Start listening ${LIVE_SPACE}`,
      `write space:listen ${LIVE_SPACE}`,
    ]),
  );
  // X closes the Space's page as it joins; the engine is back on the post.
  await expect.poll(enginePath).toBe(page);

  await dock().getByRole("button", { name: "Request to speak" }).click();
  await dock().getByRole("button", { name: "Cancel request" }).waitFor();
  expect(presses()).toContain(`write space:request ${LIVE_SPACE}`);
  await dock().getByRole("button", { name: "Show captions" }).click();
  await dock().getByText("Welcome in. We'll do twenty minutes on churn").waitFor();
  await dock().getByRole("button", { name: "React" }).click();
  await e.app.getByRole("menuitem", { name: "💯" }).click();
  await expect.poll(presses).toContain("write space:react 💯");

  // Xtend's screens, and a page Xtend does not draw (a full load anywhere else), move X's page
  // through X's router while it plays: the same page, its dock still up.
  await e.engine("window.__stillLoaded = true");
  await go("/bookmarks");
  await expect.poll(enginePath).toBe("/i/bookmarks");
  await palette("Notifications");
  await expect.poll(enginePath).toBe("/notifications");
  expect(await e.engine("window.__stillLoaded === true")).toBe(true);
  expect(e.mock.state.spaces.dock?.spaceId).toBe(LIVE_SPACE);
  expect(presses()).not.toContain("write space:unload");

  await go(open);
  await expect.poll(enginePath).toBe(page);
  await dock().getByRole("button", { name: "Leave" }).click();
  await dock().getByRole("button", { name: "Start listening" }).waitFor();
  expect(presses()).toContain(`write space:leave ${LIVE_SPACE}`);
  expect(e.mock.state.spaces.dock).toBeNull();
});

test("Start a Space opens X's own Create your Space over the main area, and End asks in X's own confirm", async () => {
  await go("/home?feed=following");
  await palette("Start a Space");
  await expect.poll(enginePath).toBe("/i/spaces/start");
  await expect.poll(pane).toBe("main");
  await e.engine(
    `(() => { document.querySelector('[data-space-start] input[name="title"]').value = "Office hours"; document.querySelector("[data-space-start-now]").click(); return true; })()`,
  );
  await expect.poll(pane).toBe("hidden");
  expect(presses()).toContain("write space:start Office hours");
  // Xtend's dock follows X's to the Space the user hosts, as X's answer names its host.
  await dock().getByText("Office hours").waitFor();
  await dock().getByRole("button", { name: "Mute" }).click();
  await dock().getByRole("button", { name: "Unmute" }).waitFor();

  await dock().getByRole("button", { name: "End", exact: true }).click();
  await expect.poll(pane).toBe("main");
  const confirm = `document.querySelector('#layers [data-testid="confirmationSheetConfirm"]')`;
  await expect.poll(() => e.engine(`!!${confirm}`)).toBe(true);
  await e.engine(`${confirm}.click(), true`);
  await expect.poll(pane).toBe("hidden");
  await expect.poll(presses).toContain(`write space:end ${STARTED_SPACE}`);
  // X showed the Space ended; the engine is back on Home, and the dock says so.
  await dock().getByText("ENDED").waitFor();
  await expect.poll(enginePath).toBe("/home");
});

test("Hosting, People offers X's own Manage rows on each guest, Mute among them, and X's Requests to Speak with Approve and Deny, each pressed in X's Guests view; a scheduled Space sets X's reminder through X's own button", async () => {
  await go("/home?feed=following");
  await palette("Start a Space");
  await expect.poll(pane).toBe("main");
  await e.engine(
    `(() => { document.querySelector('[data-space-start] input[name="title"]').value = "Host tools"; document.querySelector("[data-space-start-now]").click(); return true; })()`,
  );
  await expect.poll(pane).toBe("hidden");
  await dock().getByText("Host tools").waitFor();
  const guest = (role: "cohost" | "speaker" | "listener") =>
    e.mock.state.spaces.space(LIVE_SPACE)!.people.find((p) => p.role === role)!;
  const [cohost, speaker, listener] = [guest("cohost"), guest("speaker"), guest("listener")];
  const [asker, denied] = e.mock.state.spaces
    .space(LIVE_SPACE)!
    .people.filter((p) => p.role === "listener")
    .slice(1, 3);
  e.mock.state.spaces.join([cohost, speaker, listener, asker!, denied!]);
  await e.engine("window.__mockDrawDock().then(() => true)");
  await dock().getByRole("button", { name: "People" }).click();
  const people = dock().locator('[data-x="space-people"]');
  const row = (handle: string) =>
    people.getByText(`@${handle}`, { exact: true }).locator("xpath=../..");
  await row(listener.handle).waitFor();
  const pick = async (name: string, item: string) => {
    await dock()
      .getByRole("button", { name: `Manage ${name}` })
      .click();
    await e.app.getByRole("menuitem", { name: item, exact: true }).click();
  };

  await pick(listener.name, "Invite to Speak");
  await expect.poll(presses).toContain(`write space:guest Invite to Speak @${listener.handle}`);
  // X invited them already: its row is disabled, so the pick presses nothing and says so.
  await pick(listener.name, "Invite to Speak");
  await e.app.getByText("X did not take that. Try again in a moment.").waitFor();
  await pick(speaker.name, "Mute");
  await expect.poll(presses).toContain(`write space:guest Mute @${speaker.handle}`);
  await row(speaker.handle).getByLabel("Muted").waitFor();
  // X mutes only a mic that is on: its menu has no Mute for them now.
  await dock()
    .getByRole("button", { name: `Manage ${speaker.name}` })
    .click();
  const invite = e.app.getByRole("menuitem", { name: "Invite to Co-host", exact: true });
  await invite.waitFor();
  expect(await e.app.getByRole("menuitem", { name: "Mute", exact: true }).count()).toBe(0);
  await invite.click();
  await expect.poll(presses).toContain(`write space:guest Invite to Co-host @${speaker.handle}`);
  // Xtend's list follows X's answer as X's roster changes.
  await pick(speaker.name, "Remove from Speakers");
  await expect.poll(() => row(speaker.handle).textContent()).toContain("Listener");
  await pick(cohost.name, "Remove from Co-hosts");
  await expect.poll(() => row(cohost.handle).textContent()).toContain("Speaker");
  await pick(listener.name, "Remove");
  await expect.poll(() => people.getByText(`@${listener.handle}`).count()).toBe(0);
  expect(presses().filter((p) => p.startsWith("write space:guest"))).toHaveLength(6);

  // Two listeners ask to speak: X's dock counts them, and its Requests to Speak lists them.
  e.mock.state.spaces.request([asker!.handle, denied!.handle]);
  await e.engine("window.__mockDrawDock().then(() => true)");
  await dock().getByRole("button", { name: "Requested (2)" }).click();
  const requests = dock().locator('[data-x="space-requests"]');
  const request = (handle: string) =>
    requests.locator("li").filter({ has: e.app.getByText(`@${handle}`, { exact: true }) });
  await request(asker!.handle).waitFor();
  await request(denied!.handle).waitFor();
  await request(asker!.handle).getByRole("button", { name: "Approve" }).click();
  await expect.poll(presses).toContain(`write space:answer Approve @${asker!.handle}`);
  await expect.poll(() => row(asker!.handle).textContent()).toContain("Speaker");
  await request(denied!.handle).getByRole("button", { name: "Deny" }).click();
  await expect.poll(presses).toContain(`write space:answer Deny @${denied!.handle}`);
  await expect.poll(() => requests.count()).toBe(0);
  await expect
    .poll(() =>
      dock()
        .getByRole("button", { name: /^Requested/ })
        .count(),
    )
    .toBe(0);
  await expect.poll(() => row(denied!.handle).textContent()).toContain("Listener");
  // X's Guests view closed after each pick, and the Space plays on.
  expect(await e.engine("!!document.querySelector('[data-mock-dock] [data-space-word]')")).toBe(
    true,
  );
  expect(e.mock.state.spaces.dock?.spaceId).toBe(STARTED_SPACE);

  await dock().getByRole("button", { name: "End", exact: true }).click();
  const confirm = `document.querySelector('#layers [data-testid="confirmationSheetConfirm"]')`;
  await expect.poll(() => e.engine(`!!${confirm}`)).toBe(true);
  await e.engine(`${confirm}.click(), true`);
  await expect.poll(presses).toContain(`write space:end ${STARTED_SPACE}`);
  await dock().getByRole("button", { name: "Close" }).click();

  const upcoming = e.mock.state
    .fixtures()
    .spaces!.batches.find((b) => b.op === "TweetDetail" && b.posts[0]!.spaceId === UPCOMING_SPACE)!
    .posts[0]!;
  const page = `/${upcoming.author.handle}/status/${upcoming.postId}`;
  await go(`/post/${upcoming.postId}?h=${upcoming.author.handle}`);
  await expect.poll(enginePath).toBe(page);
  await e.app.locator('main [data-x="space-card"]').click();
  await dock().getByText("SCHEDULED").waitFor();
  await dock().getByRole("button", { name: "Set reminder" }).click();
  await dock().getByRole("button", { name: "Reminder set" }).waitFor();
  expect(presses()).toContain(`write space:remind ${UPCOMING_SPACE}`);
  expect(e.mock.state.spaces.reminded(UPCOMING_SPACE)).toBe(true);
  await expect.poll(enginePath).toBe(page);
  await dock().getByRole("button", { name: "Reminder set" }).click();
  await dock().getByRole("button", { name: "Set reminder" }).waitFor();
  expect(e.mock.state.spaces.reminded(UPCOMING_SPACE)).toBe(false);
  await expect.poll(enginePath).toBe(page);
  await dock().getByRole("button", { name: "Close" }).click();
});

test("X's Space analytics show X's paywall to an account without Premium", async () => {
  // X's claims come with a full load of its page.
  e.mock.state.setPremium(false);
  try {
    await e.engine("location.reload(), true");
    await go("/analyze?tab=x-spaces");
    await e.app.getByText("Advanced analytics with Plus").waitFor();
    expect(await e.app.getByRole("link", { name: "Upgrade" }).getAttribute("href")).toBe(
      "https://x.com/i/premium_sign_up",
    );
  } finally {
    e.mock.state.setPremium(true);
    await e.engine("location.reload(), true");
  }
});

test("X's Space analytics read X's next page of Spaces only as the reader scrolls toward the end", async () => {
  const nextPages = () =>
    e.mock.reads.filter(
      (r) => r.op === "spacesOverviewProviderQuery" && typeof r.variables.cursor === "string",
    ).length;
  const before = nextPages();
  await go("/analyze?tab=x-spaces");
  await expect.poll(enginePath).toBe("/i/account_analytics/spaces");
  const rows = e.app.locator('main [data-x="space-row"]');
  await rows.getByText("Earlier Space 3", { exact: true }).waitFor();
  expect(nextPages()).toBe(before);
  // The reader heads for the end: X's own list box is scrolled, X asks for its next page, and the
  // box goes back where it was.
  await e.app.evaluate(() => {
    const s = document.querySelector("main [data-virtuoso-scroller]");
    if (s !== null) s.scrollTop = s.scrollHeight;
  });
  await expect.poll(nextPages).toBe(before + 1);
  await e.app.evaluate(() => {
    const s = document.querySelector("main [data-virtuoso-scroller]");
    if (s !== null) s.scrollTop = s.scrollHeight;
  });
  await rows.getByText("Earlier Space 31", { exact: true }).waitFor();
  // X's last page has no more: X's box is back at its top, and X was asked once.
  await expect
    .poll(() => e.engine<number>(`document.querySelector("[data-list]").parentElement.scrollTop`))
    .toBe(0);
  expect(nextPages()).toBe(before + 1);
  await e.app.evaluate(() => {
    const s = document.querySelector("main [data-virtuoso-scroller]");
    if (s !== null) s.scrollTop = 0;
  });
});

test("A recording plays through X's own player and reads as X's captions; X's Space analytics list it with X's numbers", async () => {
  const recorded = e.mock.state.spaces.space(RECORDED_SPACE)!;
  const before = presses().length;
  // From X's Space analytics, the user's recorded Space opens its recording.
  await go("/analyze?tab=x-spaces");
  await expect.poll(enginePath).toBe("/i/account_analytics/spaces");
  const row = e.app.locator('[data-x="space-row"]').first();
  await row.getByText(recorded.title).waitFor();
  await row.click();
  await expect.poll(enginePath).toBe(`/i/account_analytics/spaces/${RECORDED_SPACE}`);
  await e.app.locator('[data-x-tile="Peak Concurrent Listeners"]').getByText("226").waitFor();
  await e.app.getByRole("button", { name: "Open the recording" }).click();

  const screen = e.app.locator('[data-x="space-recording"]');
  await screen.getByText(recorded.title).waitFor();
  expect(
    presses()
      .slice(before)
      .filter((p) => p.includes("space:")),
  ).toEqual([]);
  await screen.getByRole("button", { name: "Play recording" }).click();
  await expect.poll(presses).toContain(`write space:play ${RECORDED_SPACE}`);
  await screen.getByText("0:00 / 48:20").waitFor();
  // X sends the recording's captions only while they are on, from its recording chat.
  await screen.getByRole("button", { name: "Show captions" }).click();
  await expect.poll(() => screen.locator('[data-x="caption"]').count()).toBe(5);
  await screen.getByRole("button", { name: "Skip forward 15 seconds" }).click();
  await screen.getByText("0:15 / 48:20").waitFor();
  // A line is a place in the recording: X's own seek slider goes there.
  await screen.locator('[data-x="caption"]').nth(3).click();
  await expect.poll(() => e.mock.state.spaces.dock?.at).toBeGreaterThan(890_000);
  await screen.getByRole("button", { name: "1x" }).click();
  await e.app.getByRole("menuitem", { name: "1.5x speed" }).click();
  await screen.getByRole("button", { name: "1.5x" }).waitFor();
  await screen.getByRole("button", { name: "Pause" }).click();
  await screen.getByRole("button", { name: "Play", exact: true }).waitFor();

  // Elsewhere the dock shows what X plays, and its Close stops it.
  await go("/home?feed=following");
  await expect.poll(enginePath).toBe("/home");
  await dock().getByRole("button", { name: "Open the recording" }).waitFor();
  await dock().getByRole("button", { name: "Close", exact: true }).click();
  await expect.poll(() => e.mock.state.spaces.dock).toBeNull();
});

test("In X's compact layout (a narrow engine) X's Space pages are routes and End's confirm a sheet with no dialog role, and each still works", async () => {
  e.mock.state.spaces.setCompact(true);
  try {
    const post = e.mock.state.fixtures().spaces!.batches[0]!.posts[0]!;
    const page = `/${post.author.handle}/status/${post.postId}`;
    await go(`/post/${post.postId}?h=${post.author.handle}`);
    await expect.poll(enginePath).toBe(page);
    await e.app.locator('main [data-x="space-card"]').click();
    await dock().getByRole("button", { name: "Start listening" }).click();
    await dock().getByRole("button", { name: "Leave" }).waitFor();
    await expect.poll(enginePath).toBe(page);
    await dock().getByRole("button", { name: "Leave" }).click();
    await expect.poll(() => e.mock.state.spaces.dock).toBeNull();

    await palette("Start a Space");
    await expect.poll(enginePath).toBe("/i/spaces/start");
    await expect.poll(pane).toBe("main");
    await e.engine(
      `(() => { document.querySelector('[data-space-start] input[name="title"]').value = "Compact hours"; document.querySelector("[data-space-start-now]").click(); return true; })()`,
    );
    await expect.poll(pane).toBe("hidden");
    await dock().getByText("Compact hours").waitFor();
    await dock().getByRole("button", { name: "End", exact: true }).click();
    // X's sheet has no dialog role here; it shows over the main area all the same.
    await expect.poll(pane).toBe("main");
    const confirm = `document.querySelector('#layers [data-testid="confirmationSheetConfirm"]')`;
    await expect
      .poll(() =>
        e.engine(
          `!!${confirm} && !${confirm}.closest('[role]:not([role="button"]):not([role="none"])')`,
        ),
      )
      .toBe(true);
    await e.engine(`${confirm}.click(), true`);
    await expect.poll(pane).toBe("hidden");
    await expect.poll(presses).toContain(`write space:end ${STARTED_SPACE}`);
  } finally {
    e.mock.state.spaces.setCompact(false);
  }
});

test("A Space X has none of shows X's own error in the dock, and Xtend asks X for it once, not on every screen", async () => {
  const gone = e.mock.state
    .fixtures()
    .spaces!.batches.find((b) => b.op === "TweetDetail" && b.posts[0]!.spaceId === GONE_SPACE)!
    .posts[0]!;
  // Xtend asks X for a Space by opening X's page for it; X's card polls it by itself meanwhile.
  const asked = () => e.mock.views.filter((p) => p === `/i/spaces/${GONE_SPACE}/peek`).length;
  const open = `/post/${gone.postId}?h=${gone.author.handle}`;
  await go(open);
  await expect.poll(enginePath).toBe(`/${gone.author.handle}/status/${gone.postId}`);
  await e.app.locator('main [data-x="space-card"]').click();
  await dock().getByText("Something went wrong. Please try again later.").waitFor();
  await expect.poll(asked).toBe(1);
  await expect.poll(enginePath).toBe(`/${gone.author.handle}/status/${gone.postId}`);
  // Other screens with the dock beside them, and back: X is asked nothing more for it.
  await go("/bookmarks");
  await expect.poll(enginePath).toBe("/i/bookmarks");
  await go(open);
  await expect.poll(enginePath).toBe(`/${gone.author.handle}/status/${gone.postId}`);
  await dock().getByText("Something went wrong. Please try again later.").waitFor();
  expect(asked()).toBe(1);
  await dock().getByRole("button", { name: "Close" }).click();
});

test("A search full of Space cards loads X's next page only for the reader's scroll: opening Spaces, X's pages for them and Back load none", async () => {
  const pages = () =>
    e.mock.reads.filter(
      (r) => r.op === "SearchTimeline" && r.variables.rawQuery === "filter:spaces",
    ).length;
  await go(`/search?q=${encodeURIComponent("filter:spaces")}&f=latest`);
  const cards = e.app.locator('main [data-x="space-card"]');
  await expect.poll(() => cards.count()).toBeGreaterThan(1);
  const first = pages();
  // The bench's steps: a card, its dock, X's own page for the Space and Back, a second card.
  for (const id of [LIVE_SPACE, GONE_SPACE]) {
    await e.app.locator(`main [data-x="space-card"][data-space-id="${id}"]`).first().click();
    await dock().waitFor();
    await e.engine(
      `(history.pushState(null, "", "/i/spaces/${id}/peek"), dispatchEvent(new PopStateEvent("popstate", { state: null })), true)`,
    );
    await expect.poll(enginePath).toBe(`/i/spaces/${id}/peek`);
    await e.engine("history.back(), true");
    await expect.poll(enginePath).toContain("/search");
  }
  // X's Space cards keep polling, resizing as their Spaces load or fail. Once the steps are done,
  // X loads no page Xtend's list did not ask for, however long that goes on; and a handful at most.
  // (X may fetch once more to fill its own screen as its cards shrink, then it stops.)
  const polls = () => e.mock.reads.filter((r) => r.op === "AudioSpaceById").length;
  const ours = () => e.engine<number>("window.__xtendScroll ?? 0");
  const rounds = async (n: number) => {
    const at = polls();
    await expect.poll(polls, { timeout: 20_000 }).toBeGreaterThan(at + n);
  };
  await rounds(8);
  const settled = { pages: pages(), asks: await ours() };
  await rounds(12);
  expect([pages(), await ours()]).toEqual([settled.pages, settled.asks]);
  expect(pages() - first).toBeLessThanOrEqual(4);
  await dock().getByRole("button", { name: "Close" }).click();
});
