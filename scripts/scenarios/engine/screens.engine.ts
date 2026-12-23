import { afterAll, beforeAll, expect, test } from "vite-plus/test";

import { EXPLORE_EVENT } from "../../../apps/web/src/components/xnative/engineFixtures.ts";
import { inspirationTimelineId, radarRange } from "../mockX/state.ts";
import { shot } from "../harness.ts";
import { type Engine, startEngine } from "./harness.ts";

/**
 * Xtend's own X screens on the desktop, with mock X as the engine: what the screens draw is what
 * mock X's page fetched, in X's order, and a click in Xtend presses mock X's own button. The mock
 * tier of `apps/desktop/scripts/engine-bench.mjs`, which stays the real-account proof.
 */

let e: Engine;
beforeAll(async () => {
  e = await startEngine();
});
afterAll(() => e?.close());

/** Opens an Xtend route, as the sidebar or a link does. */
const go = (route: string) => e.app.evaluate((hash) => void (location.hash = hash), `#${route}`);
const nativeIds = () =>
  e.app
    .locator("main article[data-post]")
    .evaluateAll((as) => as.map((a) => (a as HTMLElement).dataset.post));
const nativeHandles = () =>
  e.app
    .locator('main [data-x="user"] button[aria-label^="@"]')
    .evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label")!.slice(1)));
const enginePath = () => e.engine<string>("location.pathname + location.search");
const engineHas = (selector: string) =>
  e.engine<boolean>(`!!document.querySelector(${JSON.stringify(selector)})`);
/** X's article for a post on the engine page, by its timestamp link, as `x.ts` finds it. */
const xArticle = (id: string) =>
  `document.querySelector('article a[href$="/status/${id}"] time')?.closest("article")`;
const presses = () =>
  e.mock.state.presses.map((p) => `${p.kind} ${p.name} ${p.target ?? ""}`.trim());
/** X's menu rows as Xtend's menu shows them, once read from X. */
const appMenuRows = () =>
  e.app
    .locator('[role="menu"] [role="menuitem"]')
    .allTextContents()
    .then((rows) => (rows.includes("Loading from X") ? [] : rows));
const pane = () => e.app.locator('section[aria-label="x.com"]').getAttribute("data-mode");

test("Home renders mock X's Following and For you in X's order, with the engine on X's Home", async () => {
  const following = e.mock.state.feed("following");
  await go("/home?feed=following");
  await expect.poll(async () => (await nativeIds()).slice(0, 4)).toEqual(following.slice(0, 4));
  await expect.poll(enginePath).toBe("/home");
  expect(
    await e.engine(
      `document.querySelector('[role="tab"][aria-selected="true"]').textContent.trim()`,
    ),
  ).toBe("Following");

  await go("/home?feed=forYou");
  await expect
    .poll(async () => (await nativeIds()).slice(0, 3))
    .toEqual(e.mock.state.feed("forYou").slice(0, 3));
  await expect
    .poll(() =>
      e.engine(`document.querySelector('[role="tab"][aria-selected="true"]').textContent.trim()`),
    )
    .toBe("For you");
  // The engine took no request off the machine, nor did the app page.
  expect(
    await e.engine(`fetch("https://example.com/").then((r) => r.status, () => "refused")`),
  ).toBe(404);
  expect(
    await e.app.evaluate(() =>
      fetch("https://example.com/").then(
        (r) => r.status,
        () => "refused",
      ),
    ),
  ).toBe("refused");
});

test("For you draws X's Who to follow under the post X put it after, and its Follow presses X's own button", async () => {
  const { module, after } = e.mock.state.whoToFollow("forYou")!;
  const people = e.mock.state
    .fixtures()
    .home!.batches.flatMap((b) => b.users)
    .filter((u) => module.userIds.includes(u.userId));
  await go("/home?feed=forYou");
  const box = e.app.locator('main [data-x="module"]');
  await box.waitFor();
  expect(
    await box.evaluate(
      (m) =>
        m
          .closest("[data-index]")
          ?.previousElementSibling?.querySelector<HTMLElement>("article[data-post]")?.dataset.post,
    ),
  ).toBe(after);
  expect(
    await box
      .locator('[data-x="user"] button[aria-label^="@"]')
      .evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label")!.slice(1))),
  ).toEqual(module.userIds.slice(0, 3).map((id) => people.find((u) => u.userId === id)!.handle));

  const [target] = module.userIds;
  await box
    .locator('[data-x="user"]')
    .first()
    .getByRole("button", { name: "Follow", exact: true })
    .click();
  await expect
    .poll(presses)
    .toEqual(
      expect.arrayContaining([
        `press ${target}-follow ${target}`,
        `write friendships/create ${target}`,
      ]),
    );
  await expect
    .poll(() =>
      box.locator('[data-x="user"]').first().getByRole("button", { pressed: true }).count(),
    )
    .toBe(1);
  await expect.poll(enginePath).toBe("/home");
});

test("Home's pinned tabs are read from X and switch through the engine", async () => {
  const [design] = e.mock.state.pinnedTabs;
  const tab = e.app.getByRole("tab", { name: design!.label });
  await tab.click();
  const ids = e.mock.state.batchFor("HomeTimeline", {
    tag: design!.id.slice("tag:".length),
  })!.order;
  await expect.poll(nativeIds).toEqual(ids);
  expect(
    await e.engine(
      `document.querySelector('[role="tab"][aria-selected="true"]').textContent.trim()`,
    ),
  ).toBe(design!.label);
});

test("For you pages through X's next page at the list's end, and newer posts wait behind Show N posts", async () => {
  await go("/home?feed=forYou");
  const next = e.mock.state.feedPageIds("forYou", 2);
  // The native list's end asks the engine to scroll X's page, which fetches its next page.
  await expect
    .poll(async () => {
      await e.app.evaluate(() => {
        const s = document.querySelector("main [data-virtuoso-scroller]");
        if (s !== null) s.scrollTop = s.scrollHeight;
      });
      return nativeIds();
    })
    .toEqual(expect.arrayContaining([...next]));

  await e.app.evaluate(() => {
    const s = document.querySelector("main [data-virtuoso-scroller]");
    if (s !== null) s.scrollTop = 0;
  });
  // The virtualized list redraws after the scroll: until then its first row is one from further
  // down. The top is X's first post, so wait for the list to draw it there.
  const top = e.mock.state.feed("forYou")[0];
  await expect.poll(async () => (await nativeIds())[0]).toBe(top);
  const fresh = e.mock.state.arrive("forYou", 2).map((p) => p.postId);
  // X loading its first page again under an open list is what its "Show 2 posts" fetch is.
  await e.engine("location.reload()");
  const pill = e.app.getByRole("button", { name: /Show 2 posts/ });
  await pill.waitFor();
  expect((await nativeIds())[0]).toBe(top);
  await pill.click();
  await expect.poll(async () => (await nativeIds()).slice(0, 2)).toEqual(fresh);
});

test("A bookmark presses mock X's own button in place, and pressing again takes it back", async () => {
  await go("/home?feed=following");
  const id = e.mock.state
    .feed("following")
    .find((pid) => e.mock.state.post(pid)?.bookmarked === false)!;
  const button = e.app.locator(`main [data-post="${id}"] button[aria-label="Bookmark on X"]`);
  await expect.poll(() => engineHas(`article a[href$="/status/${id}"] time`)).toBe(true);
  await button.click();
  await expect
    .poll(presses)
    .toEqual(expect.arrayContaining([`press bookmark ${id}`, `write CreateBookmark ${id}`]));
  expect(await e.engine(`!!${xArticle(id)}.querySelector('[data-testid="removeBookmark"]')`)).toBe(
    true,
  );
  // In place: the engine never left the list it feeds.
  expect(await enginePath()).toBe("/home");
  expect(e.mock.state.post(id)?.bookmarked).toBe(true);

  // Xtend takes no second press on a button while X is still saving the first.
  const undone = () => presses().includes(`press removeBookmark ${id}`);
  await expect
    .poll(async () => {
      if (!undone()) await button.click();
      return presses();
    })
    .toEqual(expect.arrayContaining([`press removeBookmark ${id}`, `write DeleteBookmark ${id}`]));
  expect(presses().filter((p) => p === `press removeBookmark ${id}`)).toHaveLength(1);
  expect(await e.engine(`!!${xArticle(id)}.querySelector('[data-testid="bookmark"]')`)).toBe(true);
  expect(e.mock.state.post(id)?.bookmarked).toBe(false);
});

test("A post's ... lists mock X's own rows, read and closed on the engine, and Report opens X's page over the main area", async () => {
  await go("/home?feed=following");
  const id = e.mock.state.feed("following")[0]!;
  const want = (await (await fetch(`${e.mock.url}/__mock/menu?spec=post:${id}`)).json()) as Array<{
    label: string;
  }>;
  await e.app.locator(`main [data-post="${id}"] button[aria-label="More"]`).click();
  await expect.poll(appMenuRows).toEqual(expect.arrayContaining(want.map((r) => r.label)));
  // The mock page logs a press over HTTP, a moment after it happened.
  await expect
    .poll(presses)
    .toEqual(expect.arrayContaining([`press menu:post:${id}`, "press menu:closed"]));
  expect(await engineHas('[data-testid="Dropdown"]')).toBe(false);

  await e.app.getByRole("menuitem", { name: "Report post", exact: true }).click();
  await expect.poll(pane).toBe("main");
  expect(await enginePath()).toBe(`/i/safety/report_story_start?tweet_id=${id}`);
  expect(await engineHas('[role="dialog"]')).toBe(true);
  // Out of X's report the way its own close does, before any choice is made.
  await e.engine(`document.querySelector('[data-testid="app-bar-close"]').click()`);
  await expect.poll(pane).toBe("hidden");
  expect(await enginePath()).toBe("/home");
});

test("Follow from a post's ... presses X's own row, and Xtend holds what X's menu says after", async () => {
  const id = e.mock.state.feed("following").find((pid) => {
    const author = e.mock.state.post(pid)!.author;
    return e.mock.state.user(author.userId)?.youFollow === false;
  })!;
  const author = e.mock.state.post(id)!.author;
  // The post's own page draws Follow beside its author until Xtend holds that the user follows.
  await go(`/post/${id}?h=${author.handle}`);
  const post = e.app.locator(`main [data-post="${id}"]`).first();
  const follow = post.getByRole("button", { name: "Follow", exact: true });
  await follow.waitFor();
  await expect.poll(enginePath).toBe(`/${author.handle}/status/${id}`);

  await post.locator('button[aria-label="More"]').click();
  await e.app.getByRole("menuitem", { name: `Follow @${author.handle}`, exact: true }).click();
  // X's menu is opened to press the row, and once more after X took it, to read what it says now.
  const order = () => {
    const log = presses();
    const at = (entry: string, from = 0) => log.indexOf(entry, from);
    const write = at(`write friendships/create ${author.userId}`);
    return [
      at(`press menu:post:${id}`) < at(`press row:Follow @${author.handle} post:${id}`),
      at(`press row:Follow @${author.handle} post:${id}`) < write,
      write !== -1 && at(`press menu:post:${id}`, write) !== -1,
    ];
  };
  await expect.poll(order).toEqual([true, true, true]);
  // Nothing refetched the author meanwhile: only that read can tell Xtend the follow went through.
  await expect.poll(() => follow.count()).toBe(0);
  expect(e.mock.state.user(author.userId)?.youFollow).toBe(true);
});

test("Following's arrow sorts it Popular and back to Recent through X's own menu", async () => {
  const recent = e.mock.state.feed("following");
  const popular = e.mock.state.batchFor("HomeLatestTimeline", { enableRanking: true })!.order;
  const top = async () => (await nativeIds()).slice(0, 4);
  const sort = async (to: "Popular" | "Recent") => {
    await e.app.locator('main button[aria-label="Sort Following"]').click();
    await e.app
      .locator('[role="menu"] [role="menuitem"]', { hasText: new RegExp(`^${to}$`) })
      .click();
  };
  await go("/home?feed=following");
  await expect.poll(top).toEqual(recent.slice(0, 4));
  expect(popular.slice(0, 4)).not.toEqual(recent.slice(0, 4));

  await sort("Popular");
  await expect.poll(top).toEqual(popular.slice(0, 4));
  expect(presses()).toContain("press row:Popular following");
  await sort("Recent");
  await expect.poll(top).toEqual(recent.slice(0, 4));
});

test("A post opens with its replies, and Recent re-sorts them as X's page orders them", async () => {
  const focal = e.mock.state.fixtures().post!.batches[0]!;
  const id = focal.key!;
  const handle = focal.posts[0]!.author.handle;
  await go(`/post/${id}?h=${handle}`);
  await expect.poll(nativeIds).toEqual(focal.order);
  await expect.poll(enginePath).toBe(`/${handle}/status/${id}`);

  await e.app.locator("main button", { hasText: /^Relevant$/ }).click();
  await e.app.locator('[role="menu"] [role="menuitem"]', { hasText: /^Recent$/ }).click();
  const recent = e.mock.state.batchFor("TweetDetail", {
    focalTweetId: id,
    rankingMode: "Recency",
  })!.order;
  await expect.poll(enginePath).toBe(`/${handle}/status/${id}?sort_replies=recency`);
  await expect.poll(nativeIds).toEqual(recent);
  const xOrder = await e.engine<Array<string>>(
    `[...document.querySelectorAll("article")].map((a) => a.querySelector('a[href*="/status/"] time')?.parentElement.getAttribute("href").split("/status/")[1])`,
  );
  expect(xOrder).toEqual(recent);
});

test("A thread's Show more replies and Show probable spam press X's own buttons, and its hidden replies open natively", async () => {
  const focal = e.mock.state.fixtures().post!.batches[0]!;
  const id = focal.key!;
  const handle = focal.posts[0]!.author.handle;
  const more = (label: string) => e.app.locator("main button", { hasText: label });
  await go(`/post/${id}?h=${handle}`);
  await expect.poll(nativeIds).toEqual(focal.order);
  await expect.poll(enginePath).toBe(`/${handle}/status/${id}`);

  // Each press is X's own button on X's page; X's next replies go under the ones shown.
  await more("Show more replies").click();
  await expect.poll(() => more("Show probable spam").count()).toBe(1);
  expect(await nativeIds()).toHaveLength(focal.order.length + 2);
  await more("Show probable spam").click();
  await expect.poll(async () => (await nativeIds()).length).toBe(focal.order.length + 3);
  await expect.poll(() => e.app.locator("main button", { hasText: /^Show / }).count()).toBe(0);
  expect(presses()).toEqual(
    expect.arrayContaining([
      `press show-replies ${focal.replyMore![0]!.cursor}`,
      "press show-replies show-probable-spam",
    ]),
  );

  // X's "..." row is Xtend's own screen of X's Hidden replies page.
  await e.app.locator(`main [data-post="${id}"] button[aria-label="More"]`).first().click();
  await e.app.getByRole("menuitem", { name: "View hidden replies", exact: true }).click();
  await expect.poll(enginePath).toBe(`/${handle}/status/${id}/hidden`);
  const hidden = e.mock.state.batchFor("ModeratedTimeline", { rootTweetId: id })!;
  await expect.poll(nativeIds).toEqual(hidden.order);
});

test("Your own post's views and X's ... row open Post Analytics natively, with the numbers X's analytics page draws", async () => {
  const [profile, activity] = e.mock.state.fixtures().analytics!.batches;
  const yours = profile!.posts[0]!;
  const handle = yours.author.handle;
  const page = `/${handle}/status/${yours.postId}/analytics`;
  const numbers = () =>
    e.app
      .locator('main [data-x="analytics"] > div')
      .evaluateAll((ds) => ds.map((d) => [...d.children].map((c) => c.textContent)));
  const xNumbers = () =>
    e.engine<Array<Array<string>>>(
      `[...document.querySelectorAll('[data-testid="analytics"] > div')].map((d) => [...d.querySelectorAll("span")].map((s) => s.textContent))`,
    );
  await go(`/u/${handle}`);
  await expect.poll(nativeIds).toEqual([yours.postId]);

  await e.app
    .locator(`main [data-post="${yours.postId}"] button[aria-label="View post analytics"]`)
    .click();
  await expect.poll(enginePath).toBe(page);
  // Four: X draws link clicks only on a post with a link, and this one has none.
  await expect
    .poll(async () => {
      const ours = await numbers();
      return ours.length === 4 && JSON.stringify(ours) === JSON.stringify(await xNumbers());
    })
    .toBe(true);
  expect((await numbers())[0]).toEqual([
    "Impressions",
    activity!.analytics!.Impressions!.toLocaleString("en"),
  ]);

  // X's own "..." row is Xtend's screen too: nothing is pressed on X's menu.
  await go(`/u/${handle}`);
  await expect.poll(enginePath).toBe(`/${handle}`);
  await e.app.locator(`main [data-post="${yours.postId}"] button[aria-label="More"]`).click();
  await e.app.getByRole("menuitem", { name: "View post analytics", exact: true }).click();
  await expect.poll(enginePath).toBe(page);
  expect(await e.app.evaluate(() => location.hash)).toBe(
    `#/post/${yours.postId}/analytics?h=${handle}`,
  );
  expect(
    presses().filter((p) => p.startsWith("press row:") && p.endsWith(`post:${yours.postId}`)),
  ).toEqual([]);
});

test("Analyze draws X's own analytics for the range X's page shows, a range presses X's own button, a post opens its Post Analytics, and audience and Live read X's pages", async () => {
  const impressions = (key: string) => {
    const a = e.mock.state.fixture("accountOverviewDailyQuery", key)!.accountAnalytics!;
    return a.kind === "overview"
      ? a.daily.reduce((n, d) => n + (d.Impressions ?? 0), 0).toLocaleString("en")
      : null;
  };
  const tile = () =>
    e.app.locator('main [data-x-tile="Impressions"] .font-mono').first().textContent();
  const xTile = () =>
    e.engine<string>(
      `[...document.querySelectorAll('[data-testid="analytics-tile"]')].find((t) => t.firstChild.textContent === "Impressions")?.lastChild.textContent`,
    );
  await go("/analyze?tab=x-overview");
  await expect.poll(enginePath).toBe("/i/account_analytics");
  await expect.poll(tile).toBe(impressions("overview:7"));
  expect(await xTile()).toBe(impressions("overview:7"));

  await e.app.getByRole("tab", { name: "4W", exact: true }).click();
  await expect.poll(tile).toBe(impressions("overview:28"));
  expect(await xTile()).toBe(impressions("overview:28"));
  // Back to 7D: X shows it from its own store and asks for nothing; the week X sent stays.
  const asked = e.mock.reads.length;
  await e.app.getByRole("tab", { name: "7D", exact: true }).click();
  await expect.poll(tile).toBe(impressions("overview:7"));
  expect(e.mock.reads.slice(asked).map((r) => r.op)).not.toContain("accountOverviewDailyQuery");
  expect(presses().filter((p) => p.startsWith("press range:"))).toEqual([
    "press range:4W",
    "press range:7D",
  ]);

  // A post opens its page of X's account analytics, as X's Content does.
  await go("/analyze?tab=x-content");
  await expect.poll(enginePath).toBe("/i/account_analytics/content");
  await e.app.getByText("Shipped a dark mode for the editor.", { exact: false }).click();
  await expect.poll(enginePath).toBe("/i/account_analytics/content/700000000902");

  // X's audience page answers with who follows the user and its Active times by the hour.
  await go("/analyze?tab=x-audience");
  await expect.poll(enginePath).toBe("/i/account_analytics/audience");
  const following = e.app
    .locator("main section")
    .filter({ has: e.app.getByRole("heading", { name: "Following", exact: true }) });
  await expect
    .poll(() => following.locator("li").allTextContents())
    .toEqual(["Followers63.4%", "Non-followers36.6%"]);
  const cells = e.app.locator("main [data-cell]");
  expect(await cells.count()).toBe(7 * 24);
  // The launch hour stands far above the rest: capped, it is X's deepest.
  const deepest = () =>
    cells.evaluateAll((cs) =>
      cs.flatMap((c) =>
        (c as HTMLElement).style.opacity === "1" ? [(c as HTMLElement).dataset.cell] : [],
      ),
    );
  const likes = await deepest();
  expect(likes).toHaveLength(1);
  // Another metric is picked in X's own dropdown, and X asks its Active times for it.
  const metricsAsked = () =>
    e.mock.reads.flatMap((r) =>
      r.op === "audienceOverviewDataQuery" && Array.isArray(r.variables.requested_metrics)
        ? [String(r.variables.requested_metrics[0])]
        : [],
    );
  const metricBefore = metricsAsked().length;
  await e.app.getByRole("button", { name: "Metric: Likes" }).click();
  await e.app.getByRole("menuitem", { name: "Impressions" }).click();
  await expect.poll(() => metricsAsked().slice(metricBefore)).toEqual(["Impressions"]);
  expect(presses()).toContain("press metric:Impressions");
  await expect.poll(deepest).not.toEqual(likes);
  // Back to Likes, which X's page holds: it asks nothing, and Likes's heatmap is back.
  await e.app.getByRole("button", { name: "Metric: Impressions" }).click();
  await e.app.getByRole("menuitem", { name: "Likes" }).click();
  await expect.poll(presses).toContain("press metric:Likes");
  await expect.poll(deepest).toEqual(likes);
  expect(metricsAsked().slice(metricBefore)).toEqual(["Impressions"]);

  // X's Live page lists the user's broadcasts; one opens its own page and X's numbers for it.
  await go("/analyze?tab=x-live");
  await expect.poll(enginePath).toBe("/i/account_analytics/live");
  const rows = e.app.locator('main [data-x="broadcast-row"]');
  await expect
    .poll(async () => (await rows.locator(".font-medium").allTextContents()).slice(0, 3))
    .toEqual(["Launch week AMA", "Building Xtend live", "Office hours"]);
  await rows.getByRole("button", { name: /^Building Xtend live/ }).click();
  await expect.poll(enginePath).toBe("/i/account_analytics/live/900000800001");
  const views = () => e.app.locator('main [data-x-metric="Views"] td').last().textContent();
  await expect.poll(views).toBe("1,284");
  expect(
    await e.engine<string>(
      `document.querySelector('[data-testid="live-metric"] span')?.textContent`,
    ),
  ).toBe("1284");
  await e.app.getByText("Peak Viewers: 120").waitFor();
});

test("Analyze reads X's Active followers for a window X's dropdown picks, X's 48H by the hour, a video's own page, and a post's page with its last hour and audience", async () => {
  const tile = (label: string) =>
    e.app.locator(`main [data-x-tile="${label}"] .font-mono`).first().textContent();
  const asked = (op: string) => e.mock.reads.filter((r) => r.op === op).map((r) => r.variables);
  await go("/analyze?tab=x-overview");
  await expect.poll(enginePath).toBe("/i/account_analytics");
  // The last 24 hours ride on X's overview.
  await expect.poll(() => tile("Active followers")).toBe("1,102 / 1,840");
  await e.app.getByRole("button", { name: "Active window: Last 24 hours" }).click();
  await e.app.getByRole("menuitem", { name: "Last hour" }).click();
  await expect.poll(() => tile("Active followers")).toBe("96 / 1,840");
  expect(presses()).toContain("press window:OneHour");
  expect(asked("activeFollowersTileQuery")).toEqual([{ window: "OneHour" }]);

  // 48H: X's page asks by the hour, and the chart draws each hour.
  await e.app.getByRole("tab", { name: "48H", exact: true }).click();
  await expect.poll(() => asked("accountOverviewHourlyQuery").length).toBe(1);
  await expect
    .poll(() => e.app.locator("main [role=slider]").first().getAttribute("aria-valuemax"))
    .toBe("48");

  // A video opens its own page of X's analytics, and Back returns to X's Video overview.
  await go("/analyze?tab=x-video");
  await expect.poll(enginePath).toBe("/i/account_analytics/video");
  await e.app.getByText("Editor dark mode walkthrough").click();
  await expect.poll(enginePath).toMatch(/^\/i\/account_analytics\/video\/13_\d+$/);
  await expect.poll(() => tile("Completion Rate")).toBe("66.7%");
  await e.app.getByText("Posts (1)").waitFor();
  await e.app.getByRole("button", { name: "Back to videos" }).click();
  await expect.poll(enginePath).toBe("/i/account_analytics/video");

  // A post's page of X's account analytics: X's totals, its last hour by the minute, who engaged.
  await go("/analyze?tab=x-content");
  await expect.poll(enginePath).toBe("/i/account_analytics/content");
  await e.app.getByText("Rewrote our pricing page", { exact: false }).click();
  await expect.poll(enginePath).toBe("/i/account_analytics/content/700000000027");
  await expect.poll(() => tile("Impressions")).toBe("48,210");
  await expect
    .poll(() => e.app.locator("main [role=slider]").first().getAttribute("aria-valuemax"))
    .toBe("60");
  // The innermost section with that heading: the post's column is a section too.
  const gender = e.app
    .locator("main section")
    .filter({ has: e.app.getByRole("heading", { name: "Gender", exact: true }) })
    .last();
  await expect
    .poll(() => gender.locator("li").allTextContents())
    .toEqual(["Male62.3%", "Female37.7%", "Not specified0.0%"]);
});

test("Without Premium X sends no claims: Analyze reads X's upsell on X's page and shows X's paywall", async () => {
  const lone = await startEngine({ premium: false, sendsClaims: false });
  const open = (route: string) =>
    lone.app.evaluate((hash) => void (location.hash = hash), `#${route}`);
  const walled = () =>
    expect
      .poll(() => lone.app.locator("main").innerText())
      .toContain("Advanced analytics with Plus");
  try {
    // X live first, with nothing known yet: its own page's upsell says it.
    await open("/analyze?tab=x-live");
    await lone.app.getByRole("heading", { name: "X live", exact: true }).waitFor();
    await expect
      .poll(() => lone.engine<string>("location.pathname"))
      .toBe("/i/account_analytics/live");
    await walled();
    await open("/analyze?tab=x-overview");
    await expect.poll(() => lone.engine<string>("location.pathname")).toBe("/i/account_analytics");
    await walled();
    await expect
      .poll(() => lone.app.getByRole("link", { name: "Upgrade" }).getAttribute("href"))
      .toBe("https://x.com/i/premium_sign_up");
    const ops = lone.mock.reads.map((r) => r.op);
    expect(
      ["GetUserClaims", "accountOverviewDailyQuery", "liveOverviewProviderQuery"].map((op) =>
        ops.includes(op),
      ),
    ).toEqual([false, false, false]);
  } finally {
    await lone.close();
  }
});

test("A news row in Explore opens X's story natively, its Latest tab is X's own page, and the NBA league page reads X's tabs", async () => {
  const id = "900000600001";
  const story = e.mock.state.batchFor("AiTrendByRestId", { trendId: id })!.story!;
  const posts = (timelineId: string) =>
    e.mock.state.batchFor("GenericTimelineById", { timelineId })!.order;
  await go("/explore");
  await e.app.locator('main [data-x="trend"] button').getByText(story.title).click();
  await expect.poll(enginePath).toBe(`/i/trending/${id}`);
  await expect
    .poll(() => e.app.locator('main [data-x="story"] h2').textContent())
    .toBe(story.title);
  await expect.poll(nativeIds).toEqual(posts("story-top"));
  await e.app.getByRole("tab", { name: "Latest", exact: true }).click();
  await expect.poll(enginePath).toBe(`/i/trending/${id}?timeline=story-latest`);
  await expect.poll(nativeIds).toEqual(posts("story-latest"));
  await e.app.getByRole("link", { name: "Open on X", exact: true }).click();
  await expect.poll(pane).toBe("panel");
  await expect.poll(enginePath).toBe(`/i/trending/${id}?timeline=story-latest`);
  await e.app.getByRole("button", { name: "Close X panel" }).click();

  // The league page: each tab is X's own page, its answer drawn as X's page has it.
  const standings = e.mock.state.batchFor("NBAStandings", {})!.standings!;
  await go("/nba?tab=standings");
  await expect.poll(enginePath).toBe("/i/nba/standings");
  await expect
    .poll(() =>
      e.app.locator('main [data-x="standings"] tbody tr td:first-child').allTextContents(),
    )
    .toEqual(standings[0]!.divisions[0]!.teams.map((t, i) => `${i + 1}${t.abbreviation}`));
  await e.app.getByRole("tab", { name: "Stats", exact: true }).click();
  await expect.poll(enginePath).toBe("/i/nba/players");
  const leader = e.mock.state.batchFor("NBALeaders", {})!.leaders![0]!.leaders[0]!;
  await expect
    .poll(() => e.app.locator('main [data-x="leaders"]').innerText())
    .toContain(leader.name);
});

test("Explore opens X's event pages and Global Trending beside it, then returns to its tab", async () => {
  await go("/explore");
  await e.app.getByRole("link", { name: new RegExp(EXPLORE_EVENT.name) }).click();
  await expect.poll(pane).toBe("panel");
  await expect.poll(enginePath).toBe(new URL(EXPLORE_EVENT.url).pathname);
  await expect
    .poll(() => e.engine<string>('document.querySelector("main h1")?.textContent'))
    .toBe(EXPLORE_EVENT.name);
  await e.app.getByRole("button", { name: "Close X panel" }).click();
  await expect.poll(enginePath).toBe("/explore");

  await e.app.getByRole("tab", { name: "Trending", exact: true }).click();
  await expect.poll(enginePath).toBe("/explore/tabs/trending");
  await e.app.getByRole("link", { name: "Global Trending", exact: true }).click();
  await expect.poll(pane).toBe("panel");
  await expect.poll(enginePath).toBe("/i/jf/global-trending/home");
  await e.app.getByRole("button", { name: "Close X panel" }).click();
  await expect.poll(enginePath).toBe("/explore/tabs/trending");
});

test("A profile renders X's header and posts; its ... rows come from X, its bell is X's, and About draws X's answer", async () => {
  const user = e.mock.state.people[0]!;
  await go(`/u/${user.handle}`);
  const profile = e.app.locator('main [data-x="profile"]');
  await profile.getByText(user.bio).waitFor();
  const posts = e.mock.state.batchFor("UserTweets", { userId: user.userId })!.order;
  await expect.poll(nativeIds).toEqual(posts);
  expect(await enginePath()).toBe(`/${user.handle}`);

  // Someone the account follows: X draws the bell, and Xtend's says the same.
  const bell =
    '[aria-label="Turn on post notifications"], [aria-label="Turn off post notifications"]';
  await expect
    .poll(() => profile.locator(bell).getAttribute("aria-label"))
    .toBe(await e.engine(`document.querySelector('${bell}').getAttribute("aria-label")`));

  await profile.locator('button[aria-label="More"]').click();
  await expect
    .poll(appMenuRows)
    .toEqual(
      expect.arrayContaining([
        "About this account",
        "Mute",
        `Block @${user.handle}`,
        `Report @${user.handle}`,
      ]),
    );
  expect(await engineHas('[data-testid="Dropdown"]')).toBe(false);
  await e.app.getByRole("menuitem", { name: "About this account", exact: true }).click();
  // X's About page loads under Xtend's own screen, which draws its rows from X's answer.
  await expect.poll(enginePath).toBe(`/${user.handle}/about`);
  const about = e.mock.state.batchFor("AboutAccountQuery", { screenName: user.handle })!.about!;
  const rows = e.app.getByRole("list", { name: "About this account" });
  await rows.getByText("Connected via", { exact: true }).waitFor();
  await rows.getByText(about.connectedVia!, { exact: true }).waitFor();
  await rows.getByText(`An affiliate of @${about.affiliate!.handle}`).waitFor();
  expect(await pane()).toBe("hidden");
  await e.app.getByRole("button", { name: "Back", exact: true }).click();
  await profile.getByText(user.bio).waitFor();
  await expect.poll(enginePath).toBe(`/${user.handle}`);
});

test("Your own profile's Edit profile is X's dialog over the main area: closing it changes nothing, and what X saves shows natively", async () => {
  const me = e.mock.state.user(e.mock.state.viewer.userId!)!;
  await go(`/u/${me.handle}`);
  const profile = e.app.locator('main [data-x="profile"]');
  await profile.getByText(me.bio).waitFor();
  const edit = profile.getByRole("button", { name: "Edit profile", exact: true });
  const writes = () => presses().filter((p) => p.startsWith("write account/"));

  // Closed with X's own ✕: X saved nothing, and the engine is back on the profile.
  await edit.click();
  await expect.poll(pane).toBe("main");
  expect(await enginePath()).toBe("/settings/profile");
  await e.engine(`document.querySelector('[role="dialog"] [data-testid="app-bar-close"]').click()`);
  await expect.poll(pane).toBe("hidden");
  expect([await enginePath(), writes()]).toEqual([`/${me.handle}`, []]);

  // The user edits in X's dialog, picks a picture and presses X's Save.
  await edit.click();
  await expect.poll(pane).toBe("main");
  await e.engine(`(() => {
    const box = document.querySelector('[role="dialog"]');
    box.querySelector('[name="displayName"]').value = "Mock Me";
    box.querySelector('[name="description"]').value = "Edited in X's own dialog.";
    box.querySelector('[name="location"]').value = "Dhaka";
    box.querySelector('[data-pick="avatar"]').click();
    box.querySelector('[data-testid="Profile_Save_Button"]').click();
    return true;
  })()`);
  await expect.poll(pane).toBe("hidden");
  await profile.getByText("Edited in X's own dialog.").waitFor();
  await profile.getByText("Dhaka").waitFor();
  await expect.poll(() => profile.getByText("Mock Me").count()).toBeGreaterThan(0);
  // The picture X stored for the upload, in the size the header draws.
  await expect
    .poll(() =>
      profile
        .locator("img")
        .evaluateAll((is) =>
          is.some((i) => i.getAttribute("src")?.includes("/profile_images/1950000000000000001/")),
        ),
    )
    .toBe(true);
  expect(writes().toSorted()).toEqual([
    "write account/update_profile",
    "write account/update_profile_image",
  ]);
  expect(await enginePath()).toBe(`/${me.handle}`);
});

test("A creator's profile has X's Reposts and Subs: Reposts reads X's tab, Subs shows X's prompt, and its Subscribe opens X's dialog", async () => {
  const creator = e.mock.state.user(
    e.mock.state.fixture("ConnectTabTimeline", "connect:creators")!.people[0]!,
  )!;
  await go(`/u/${creator.handle}`);
  await expect.poll(enginePath).toBe(`/${creator.handle}`);
  const tabs = () =>
    e.app.getByRole("tablist", { name: "Profile" }).getByRole("tab").allTextContents();
  await expect
    .poll(tabs)
    .toEqual(["Posts", "Replies", "Reposts", "Subs", "Highlights", "Articles", "Media"]);

  await e.app.getByRole("tab", { name: "Reposts", exact: true }).click();
  await expect.poll(enginePath).toBe(`/${creator.handle}/reposts`);
  await expect
    .poll(nativeIds)
    .toEqual(e.mock.state.batchFor("UserRepostsTimeline", { userId: creator.userId })!.order);

  await e.app.getByRole("tab", { name: "Subs", exact: true }).click();
  await expect.poll(enginePath).toBe(`/${creator.handle}/subs`);
  const prompt = e.mock.state.batchFor("UserSuperFollowTweets", {
    userId: creator.userId,
  })!.prompt!;
  const subs = e.app.locator('main [data-x="subs"]');
  await expect.poll(() => subs.getByText(prompt.body).isVisible()).toBe(true);
  // #83's Subscribe: X's own button in place, X's dialog over the main area until it closes.
  await subs.getByRole("button", { name: "Subscribe", exact: true }).click();
  await expect.poll(() => engineHas('#layers [role="dialog"]')).toBe(true);
  await expect.poll(pane).toBe("main");
  await expect.poll(presses).toEqual(expect.arrayContaining([`press subscribe ${creator.userId}`]));
  await e.engine(`document.querySelector('#layers [data-testid="app-bar-close"]').click()`);
  await expect.poll(pane).toBe("hidden");
  expect(await enginePath()).toBe(`/${creator.handle}/subs`);
});

test("Profile details, Message and Subscribe use X's profile and focal post", async () => {
  const creator = e.mock.state.fixtures().profile!.batches[0]!.users[0]!;
  const profilePath = `/u/${creator.handle}`;
  await go(profilePath);
  const profile = e.app.locator('main [data-x="profile"]');
  const snapshot = e.mock.state.knownFollowers(creator.userId);
  const known = profile.getByRole("link", {
    name: new RegExp(`Followed by ${snapshot.users[0]!.name}`),
  });
  await profile.getByText("Writer", { exact: true }).waitFor();
  await profile.getByText("Born June 12", { exact: true }).waitFor();
  await known.click();
  await expect.poll(enginePath).toBe(`/${creator.handle}/followers_you_follow`);
  await go(profilePath);

  const writes = () => presses().filter((entry) => entry.startsWith("write "));
  const before = writes();
  await profile.getByRole("button", { name: "Message", exact: true }).click();
  await expect.poll(enginePath).toBe(`/messages/compose?recipient_id=${creator.userId}`);
  await expect.poll(pane).toBe("main");
  await expect.poll(() => engineHas('[role="dialog"] textarea[aria-label="Message"]')).toBe(true);
  await e.engine(`document.querySelector('[data-testid="app-bar-close"]').click()`);
  await expect.poll(pane).toBe("hidden");
  expect(await enginePath()).toBe(`/${creator.handle}`);

  const subscribe = async (
    button: ReturnType<typeof profile.getByRole>,
    id: string,
    restored: string,
  ) => {
    const pressed = () => presses().filter((entry) => entry === `press subscribe ${id}`).length;
    const previous = pressed();
    await button.click();
    await expect.poll(pressed).toBe(previous + 1);
    await expect.poll(pane).toBe("main");
    await expect.poll(() => engineHas('#layers [role="dialog"]')).toBe(true);
    await e.engine(`document.querySelector('#layers [data-testid="app-bar-close"]').click()`);
    await expect.poll(pane).toBe("hidden");
    await expect.poll(enginePath).toBe(restored);
  };
  await subscribe(
    profile.getByRole("button", { name: "Subscribe", exact: true }),
    creator.userId,
    `/${creator.handle}`,
  );

  const post = e.mock.state.fixtures().post!.batches[0]!.posts[0]!;
  await go(`/post/${post.postId}?h=${post.author.handle}`);
  await subscribe(
    e.app
      .locator(`main [data-post="${post.postId}"]`)
      .getByRole("button", { name: "Subscribe", exact: true }),
    post.author.userId,
    `/${post.author.handle}/status/${post.postId}`,
  );
  expect(writes()).toEqual(before);

  const subscriber = e.mock.state.user(
    e.mock.state.fixture("ConnectTabTimeline", "connect:creators")!.people[1]!,
  )!;
  await go(`/u/${subscriber.handle}`);
  await profile.getByText("Subscribed", { exact: true }).waitFor();
  await profile.getByRole("tab", { name: "Subs", exact: true }).click();
  await expect.poll(enginePath).toBe(`/${subscriber.handle}/subs`);
  const timeline = e.mock.state.batchFor("UserSuperFollowTweets", { userId: subscriber.userId })!;
  expect(timeline.order.length).toBeGreaterThan(0);
  await expect.poll(nativeIds).toEqual(timeline.order);
  expect(await profile.getByRole("button", { name: "Subscribe", exact: true }).count()).toBe(0);
});

test("The Follow page lists X's two tabs with X's buttons, and Follow presses <id>-follow on the engine", async () => {
  await go("/follow");
  const who = e.mock.state.batchFor("ConnectTabTimeline", { context: "{}" })!.people;
  const handleOf = (id: string) =>
    e.mock.state.user(id)?.handle ??
    e.mock.state.fixtures().follow!.batches[0]!.users.find((u) => u.userId === id)!.handle;
  await expect.poll(nativeHandles).toEqual(who.map(handleOf));
  await expect.poll(enginePath).toBe("/i/connect_people");

  const target = e.mock.state.fixtures().follow!.batches[0]!.users.find((u) => !u.youFollow)!;
  await e.app
    .locator('main [data-x="user"]', { hasText: `@${target.handle}` })
    .getByRole("button", { name: "Follow", exact: true })
    .click();
  await expect
    .poll(presses)
    .toEqual(
      expect.arrayContaining([
        `press ${target.userId}-follow ${target.userId}`,
        `write friendships/create ${target.userId}`,
      ]),
    );
  expect(await engineHas(`[data-testid="${target.userId}-unfollow"]`)).toBe(true);

  await go("/follow?tab=creators");
  const creators = e.mock.state.batchFor("ConnectTabTimeline", {
    context: JSON.stringify({ isCreatorOnlyConnectTab: true }),
  })!.people;
  await expect.poll(nativeHandles).toEqual(creators.map(handleOf));
  await expect.poll(enginePath).toBe("/i/connect_people?is_creator_only=true");
  expect(await engineHas(`[data-testid="${creators[0]}-subscribe"]`)).toBe(true);

  // A creator X's page does not draw near its scroll: Subscribe goes to their profile, where X
  // labels it "Subscribe to @handle", and X's dialog shows over the main area until it closes.
  const far = e.mock.state.user(creators[3]!)!;
  expect(await engineHas(`[data-testid="${far.userId}-subscribe"]`)).toBe(false);
  await e.app
    .locator('main [data-x="user"]', { hasText: `@${far.handle}` })
    .getByRole("button", { name: "Subscribe", exact: true })
    .click();
  await expect.poll(enginePath).toBe(`/${far.handle}`);
  await expect.poll(() => engineHas('#layers [role="dialog"]')).toBe(true);
  await expect.poll(pane).toBe("main");
  await expect.poll(presses).toEqual(expect.arrayContaining([`press subscribe ${far.userId}`]));
  await e.engine(`document.querySelector('#layers [data-testid="app-bar-close"]').click()`);
  await expect.poll(pane).toBe("hidden");
  await expect.poll(enginePath).toBe("/i/connect_people?is_creator_only=true");
});

test("Communities: the hub's Home and Explore, and a Community's tabs, read X's pages", async () => {
  const hub = `/${e.mock.state.viewer.handle}/communities`;
  await go("/communities");
  await expect.poll(enginePath).toBe(hub);
  const read = (op: string, variables: Record<string, unknown> = {}) =>
    e.mock.state.batchFor(op, variables)!;
  await expect.poll(nativeIds).toEqual(read("CommunitiesRankedTimeline").order);
  await expect
    .poll(() => e.app.locator('main [data-x="community-tile"]').allTextContents())
    .toEqual(read("CarouselQuery").communities.map((c) => c.name));

  await e.app.getByRole("tab", { name: "Explore", exact: true }).click();
  await expect.poll(enginePath).toBe(`${hub}/explore`);
  const explore = read("CommunitiesExploreTimeline");
  await expect.poll(nativeIds).toEqual(explore.order);
  // X labels each post with the Community it is from.
  await e.app.locator("main").getByText(explore.posts[0]!.context!.text).first().waitFor();

  const tweets = (rankingMode: string, communityId: string) =>
    read("CommunityTweetsTimeline", { communityId, rankingMode }).order;
  const selected = () => e.app.locator('main [role="tab"][aria-selected="true"]').textContent();
  const xSelected = () =>
    e.engine(`document.querySelector('[role="tab"][aria-selected="true"]')?.textContent.trim()`);
  // A Community the user is in opens on Latest on X, so Xtend draws Latest, and Top is X's tab.
  const mine = read("CarouselQuery").communities[0]!.communityId;
  await go(`/communities/${mine}`);
  await expect.poll(enginePath).toBe(`/i/communities/${mine}`);
  await expect.poll(selected).toBe("Latest");
  await expect.poll(nativeIds).toEqual(tweets("Recency", mine));
  await e.app.getByRole("tab", { name: "Top", exact: true }).click();
  await expect.poll(xSelected).toBe("Top");
  await expect.poll(nativeIds).toEqual(tweets("Relevance", mine));
  // Back again after the hub: X shows the tab last picked from its cache, asking nothing, and
  // Xtend draws what it kept.
  await go("/communities");
  await expect.poll(enginePath).toBe(hub);
  await go(`/communities/${mine}`);
  await expect.poll(enginePath).toBe(`/i/communities/${mine}`);
  await expect.poll(selected).toBe("Top");
  await expect.poll(nativeIds).toEqual(tweets("Relevance", mine));

  // The Community the fixtures give a page of its own.
  const community = e.mock.state
    .fixtures()
    .communities!.batches.find((b) => b.op === "CommunityQuery")!.communities[0]!;
  const id = community.communityId;
  await go(`/communities/${id}`);
  await expect.poll(enginePath).toBe(`/i/communities/${id}`);
  const header = e.app.locator('main [data-x="community"]');
  await header.getByText("Members").waitFor();
  expect(await header.innerText()).toContain(community.name);
  // One the user is not in opens on Top.
  await expect.poll(selected).toBe("Top");
  await expect.poll(nativeIds).toEqual(tweets("Relevance", id));

  // X switches Top, Latest and Media in place, on one URL: Xtend presses X's own tab there.
  const tab = async (label: string, path = "") => {
    await e.app.getByRole("tab", { name: label, exact: true }).click();
    await expect.poll(enginePath).toBe(`/i/communities/${id}${path}`);
    if (path === "") await expect.poll(xSelected).toBe(label);
  };
  await tab("Latest");
  await expect.poll(nativeIds).toEqual(tweets("Recency", id));
  await tab("Media");
  await expect.poll(nativeIds).toEqual(read("CommunityMediaTimeline", { communityId: id }).order);
  await tab("About", "/about");
  const about = read("CommunityAboutTimeline", { communityId: id });
  await expect
    .poll(nativeHandles)
    .toEqual(about.people.map((u) => about.users.find((x) => x.userId === u)!.handle));
  await e.app
    .locator('main [data-x="community-about"]')
    .getByText(community.rules![0]!.name)
    .waitFor();
});

test("Join presses X's own Join, and Ask to join shows X's rules over the main area", async () => {
  const communities = e.mock.state
    .fixtures()
    .communities!.batches.flatMap((b) =>
      b.op === "CommunitiesFetchOneQuery" ? b.communities : [],
    );
  const open = communities.find((c) => c.role === "NonMember" && c.joinPolicy === "Open")!;
  const asks = communities.find((c) => c.role === "NonMember" && c.joinPolicy !== "Open")!;
  const membership = (label: string) =>
    e.app.locator('main [data-x="community"]').getByRole("button", { name: `${label} ` });

  await go(`/communities/${open.communityId}`);
  await expect.poll(enginePath).toBe(`/i/communities/${open.communityId}`);
  await membership("Join").click();
  await expect
    .poll(presses)
    .toEqual(
      expect.arrayContaining([
        `press communityJoin:Join ${open.communityId}`,
        `write JoinCommunity ${open.communityId}`,
      ]),
    );
  await membership("Joined").waitFor();
  expect(e.mock.state.community(open.communityId)!.role).toBe("Member");

  // Leaving: X's confirm shows over the main area, and Xtend says Join as X does, also back on X's
  // cached page, which fetches nothing to say so.
  const confirm = `document.querySelector('#layers [data-testid="confirmationSheetConfirm"]')`;
  await membership("Joined").click();
  await expect.poll(() => e.engine(`!!${confirm}`)).toBe(true);
  await expect.poll(pane).toBe("main");
  await e.engine(`${confirm}.click()`);
  await expect.poll(pane).toBe("hidden");
  await membership("Join").waitFor();
  expect(presses()).toContain(`write LeaveCommunity ${open.communityId}`);
  await go("/communities");
  await expect.poll(enginePath).toBe(`/${e.mock.state.viewer.handle}/communities`);
  await go(`/communities/${open.communityId}`);
  await expect.poll(enginePath).toBe(`/i/communities/${open.communityId}`);
  await membership("Join").waitFor();

  // Joined again, then left on x.com itself: Xtend's Joined no longer matches X's button, so
  // pressing it presses nothing on X and takes X's word.
  await membership("Join").click();
  await membership("Joined").waitFor();
  await e.engine(`document.querySelector('[data-community-join="${open.communityId}"]').click()`);
  await expect.poll(() => e.engine(`!!${confirm}`)).toBe(true);
  await e.engine(`${confirm}.click()`);
  await expect
    .poll(() => presses().filter((p) => p === `write LeaveCommunity ${open.communityId}`).length)
    .toBe(2);
  const before = presses().length;
  await membership("Joined").click();
  await membership("Join").waitFor();
  expect(presses().slice(before)).toEqual([]);

  await go(`/communities/${asks.communityId}`);
  await expect.poll(enginePath).toBe(`/i/communities/${asks.communityId}`);
  await membership("Ask to join").click();
  await expect.poll(() => engineHas('#layers [role="dialog"]')).toBe(true);
  await expect.poll(pane).toBe("main");
  expect(presses()).toContain(`press communityJoin:Ask to join ${asks.communityId}`);
  // The user closes X's rules without asking: nothing was sent, and the screen is back.
  await e.engine(`document.querySelector('#layers [data-testid="app-bar-close"]').click()`);
  await expect.poll(pane).toBe("hidden");
  expect(presses()).not.toContain(`write RequestToJoinCommunity ${asks.communityId}`);
  await membership("Ask to join").waitFor();
});

test("Pin presses X's own Pin and holds until X's pinned tabs agree, Home then lists it, and Unpin takes it back", async () => {
  const community = e.mock.state
    .fixtures()
    .communities!.batches.find((b) => b.op === "CommunityQuery")!.communities[0]!;
  const id = community.communityId;
  const header = e.app.locator('main [data-x="community"]');
  const pin = (label: string) => header.getByRole("button", { name: label, exact: true });
  await go(`/communities/${id}`);
  await expect.poll(enginePath).toBe(`/i/communities/${id}`);
  await pin("Pin Community").click();
  await expect
    .poll(presses)
    .toEqual(expect.arrayContaining([`press communityPin:Pin ${id}`, `write PinTimeline ${id}`]));
  // X's toast comes back as Xtend's, and X's Home has not said so yet: the pin is held.
  await e.app.getByText("Pinned to your Home timeline").waitFor();
  await pin("Unpin Community").waitFor();
  expect(e.mock.state.communityPinned(id)).toBe(true);

  // Home lists the tab once X's Home sends its pinned tabs again, on its next full load.
  await go("/home?feed=following");
  await expect.poll(enginePath).toBe("/home");
  await e.engine("setTimeout(() => location.reload()), true");
  const tab = e.app.getByRole("tab", { name: community.name, exact: true });
  await tab.waitFor();
  await tab.click();
  await expect.poll(nativeIds).toEqual(
    e.mock.state.batchFor("CommunityTweetsTimeline", {
      communityId: id,
      rankingMode: "Relevance",
    })!.order,
  );

  await go(`/communities/${id}`);
  await expect.poll(enginePath).toBe(`/i/communities/${id}`);
  await pin("Unpin Community").click();
  await expect.poll(presses).toContain(`write UnpinTimeline ${id}`);
  await pin("Pin Community").waitFor();
  expect(e.mock.state.communityPinned(id)).toBe(false);

  // Pinned again on x.com itself: Xtend's Pin no longer matches X's button, so pressing it presses
  // nothing on X and takes X's word.
  await e.engine(`document.querySelector('[data-community-pin="${id}"]').click()`);
  await expect.poll(() => e.mock.state.communityPinned(id)).toBe(true);
  const before = presses().length;
  await pin("Pin Community").click();
  await pin("Unpin Community").waitFor();
  expect(presses().slice(before)).toEqual([]);
  await pin("Unpin Community").click();
  await expect.poll(() => e.mock.state.communityPinned(id)).toBe(false);
});

test("Search in a Community lists what X finds there, Top and Latest by X's own tabs", async () => {
  const community = e.mock.state
    .fixtures()
    .communities!.batches.find((b) => b.op === "CommunityQuery")!.communities[0]!;
  const id = community.communityId;
  await go(`/communities/${id}`);
  await expect.poll(enginePath).toBe(`/i/communities/${id}`);
  const posts = e.mock.state.batchFor("CommunityTweetsTimeline", {
    communityId: id,
    rankingMode: "Relevance",
  })!;
  const word = posts.posts
    .find((p) => p.postId === posts.order[0])!
    .text.split(/\W+/)
    .find((w) => w.length > 3)!;
  await e.app.getByRole("button", { name: "Search Community", exact: true }).click();
  await expect.poll(enginePath).toBe(`/i/communities/${id}/search`);
  const box = e.app.getByRole("textbox", { name: "Search Community" });
  await box.fill(word);
  await box.press("Enter");
  await expect.poll(enginePath).toBe(`/i/communities/${id}/search?q=${encodeURIComponent(word)}`);
  const found = e.mock.state.batchFor("CommunityTweetSearchModuleQuery", {
    communityId: id,
    query: word,
    timelineRankingMode: "Likes",
  })!.order;
  expect(found.length).toBeGreaterThan(0);
  await expect.poll(nativeIds).toEqual(found);

  // Latest is X's other tab on the same page: the engine presses it there and X sends its order.
  await e.app.getByRole("tab", { name: "Latest", exact: true }).click();
  const xTab = () =>
    e.engine(`document.querySelector('[role="tab"][aria-selected="true"]')?.textContent.trim()`);
  await expect.poll(xTab).toBe("Latest");
  expect(await enginePath()).toBe(`/i/communities/${id}/search?q=${encodeURIComponent(word)}`);
  await expect.poll(nativeIds).toEqual(
    e.mock.state.batchFor("CommunityTweetSearchModuleQuery", {
      communityId: id,
      query: word,
      timelineRankingMode: "Recency",
    })!.order,
  );
  await e.app.getByRole("tab", { name: "Top", exact: true }).click();
  await expect.poll(xTab).toBe("Top");
  await expect.poll(nativeIds).toEqual(found);
});

test("Library's Inspiration lists X's top posts, and a pick presses X's own filter on X's page", async () => {
  const order = (engagement: string, period: string, language = "en", country = "") =>
    e.mock.state.batchFor("GenericTimelineById", {
      timelineId: inspirationTimelineId(engagement, period, language, country),
    })!.order;
  const libraryIds = () =>
    e.app
      .locator('main article a[href*="/status/"]')
      .evaluateAll((as) => as.map((a) => a.getAttribute("href")!.split("/status/")[1]));
  const [daily, weekly, quotes] = [
    order("Likes", "Daily"),
    order("Likes", "Weekly"),
    order("Quotes", "Daily"),
  ];
  // Each set of filters is its own list on X, so a list drawn from the wrong answer shows.
  expect(new Set([daily, weekly, quotes].map(String)).size).toBe(3);
  await go("/library?tab=inspiration");
  await expect.poll(enginePath).toBe("/i/jf/creators/inspiration/top_posts");
  await expect.poll(libraryIds).toEqual(daily);
  // X's buttons there take only a pointer's whole press; a filter not shown yet fetches its list.
  await e.app.getByRole("tab", { name: "Last 7d", exact: true }).click();
  await expect.poll(libraryIds).toEqual(weekly);
  // Back to a day: X shows it from its own cache and asks for nothing; the list it sent stays.
  const asked = e.mock.reads.length;
  await e.app.getByRole("tab", { name: "Last 24h", exact: true }).click();
  await expect.poll(presses).toContain("press jf:Last 24h");
  await expect.poll(libraryIds).toEqual(daily);
  expect(e.mock.reads.slice(asked).map((r) => r.op)).not.toContain("GenericTimelineById");
  await e.app.getByRole("button", { name: "Most Likes", exact: true }).click();
  await e.app.getByRole("menuitem", { name: "Most Quotes", exact: true }).click();
  await expect.poll(libraryIds).toEqual(quotes);
  expect(presses().filter((p) => p.startsWith("press jf:"))).toEqual([
    "press jf:Last 7d",
    "press jf:Last 24h",
    "press jf:Most Quotes",
  ]);
  // A country, then a language, then neither: each through X's own sheet, each X's own list.
  const [german, filipino, all] = [
    order("Quotes", "Daily", "", "DEU"),
    order("Quotes", "Daily", "fil"),
    order("Quotes", "Daily", ""),
  ];
  expect(new Set([quotes, german, filipino, all].map(String)).size).toBe(4);
  const pick = async (pill: string, tab: string, row: string) => {
    await e.app.getByRole("button", { name: pill, exact: true }).click();
    await e.app.getByRole("tab", { name: tab, exact: true }).click();
    await e.app.getByRole("radio", { name: row, exact: true }).click();
  };
  await pick("💬 EN", "Country", "Germany");
  await expect.poll(libraryIds).toEqual(german);
  await shot(e.app, "country");
  await pick("🇩🇪 DEU", "Language", "Filipino");
  await expect.poll(libraryIds).toEqual(filipino);
  await pick("💬 FIL", "Language", "All Languages");
  await expect.poll(libraryIds).toEqual(all);
  await e.app.getByRole("button", { name: "🌎 All", exact: true }).waitFor();
});

test("The hub's search lists the Communities X finds, its Top and Latest on X's own pages, and X's line when it finds none", async () => {
  const read = (op: string, variables: Record<string, unknown>) =>
    e.mock.state.batchFor(op, variables)!;
  await go("/communities");
  await e.app.getByRole("button", { name: "Search Communities", exact: true }).click();
  await expect.poll(enginePath).toBe("/i/communities/suggested");
  const box = e.app.getByRole("textbox", { name: "Search Communities" });
  await box.fill("founders");
  await box.press("Enter");
  await expect.poll(enginePath).toBe("/i/communities/suggested?q=founders");
  const found = read("CommunitiesSearchQuery", { query: "founders" }).communities;
  expect(found.length).toBeGreaterThan(1);
  await expect
    .poll(() => e.app.locator('main [data-x="community-row"] b').allTextContents())
    .toEqual(found.map((c) => c.name));

  // Top and Latest are X's own pages for the query, each its posts from Communities.
  for (const [label, page, op] of [
    ["Top", "top", "GlobalCommunitiesPostSearchTimeline"],
    ["Latest", "latest", "GlobalCommunitiesLatestPostSearchTimeline"],
  ] as const) {
    await e.app.getByRole("tab", { name: label, exact: true }).click();
    await expect.poll(enginePath).toBe(`/i/communities/${page}?q=founders`);
    await expect.poll(nativeIds).toEqual(read(op, { rawQuery: "founders" }).order);
  }

  // A row opens its Community.
  await e.app.getByRole("tab", { name: "Communities", exact: true }).click();
  await e.app.locator('main [data-x="community-row"]').first().click();
  await expect.poll(enginePath).toBe(`/i/communities/${found[0]!.communityId}`);

  await go("/communities?q=zzzz");
  await expect.poll(enginePath).toBe("/i/communities/suggested?q=zzzz");
  await e.app
    .getByText("The term you entered did not bring up any results. Try a different search term.")
    .waitFor();
});

test("A team's profile shows X's schedule, a card opens its game, and Latest is X's own tab there", async () => {
  const schedule = e.mock.state
    .fixtures()
    .sports!.batches.find((b) => b.op === "UserSportsProfile")!;
  const team = e.mock.state.user(schedule.key!)!;
  const season = schedule.games!;
  await go(`/u/${team.handle}`);
  await expect.poll(enginePath).toBe(`/${team.handle}`);
  const cards = () =>
    e.app
      .locator('main [data-x="game-card"]')
      .evaluateAll((as) => as.map((a) => a.getAttribute("href")!.split("/nba/game/")[1]));
  await expect.poll(cards).toEqual(season.map((g) => g.gameId));

  const game = season.find((g) => g.status === "IN_PROGRESS")!;
  await e.app.locator(`main [data-x="game-card"][href$="/nba/game/${game.gameId}"]`).click();
  await expect.poll(enginePath).toBe(`/i/nba/game/${game.gameId}`);
  await expect
    .poll(nativeIds)
    .toEqual(e.mock.state.batchFor("SportsGameTopTimeline", { gameId: game.gameId })!.order);
  // X's header and the day's strip, from X's own calls on that page.
  await expect.poll(() => e.app.getByText(game.lastPlay!.description).isVisible()).toBe(true);
  const strip = e.app.getByRole("navigation", { name: "Today's games" }).getByRole("link");
  await expect
    .poll(() => strip.count())
    .toBe(e.mock.state.fixture("NBASchedule", null)!.games!.length);

  // Latest is X's tab on the same page: the engine presses it there and X sends its posts.
  await e.app.getByRole("tab", { name: "Latest", exact: true }).click();
  const xTab = () =>
    e.engine(`document.querySelector('[role="tab"][aria-selected="true"]')?.textContent.trim()`);
  await expect.poll(xTab).toBe("Latest");
  expect(await enginePath()).toBe(`/i/nba/game/${game.gameId}`);
  await expect
    .poll(nativeIds)
    .toEqual(e.mock.state.batchFor("SportsGameLatestTimeline", { gameId: game.gameId })!.order);
  await e.app.getByRole("tab", { name: "Top", exact: true }).click();
  await expect.poll(xTab).toBe("Top");

  // Back to the game after the profile: X serves it from its router cache, with no request, and
  // its score hero naming the game's teams says it is drawn, so Latest is X's tab again.
  const reads = e.mock.reads.length;
  await go(`/u/${team.handle}`);
  await expect.poll(enginePath).toBe(`/${team.handle}`);
  await e.app.locator(`main [data-x="game-card"][href$="/nba/game/${game.gameId}"]`).click();
  await expect.poll(enginePath).toBe(`/i/nba/game/${game.gameId}`);
  await e.app.getByRole("tab", { name: "Latest", exact: true }).click();
  await expect.poll(xTab).toBe("Latest");
  expect(
    e.mock.reads
      .slice(reads)
      .filter((r) => r.op.startsWith("NBA") || r.op.startsWith("SportsGame")),
  ).toEqual([]);
});

test("A game's Stats and Odds are X's own numbers from the calls its page made, read without a press", async () => {
  const hydrate = e.mock.state.fixtures().sports!.batches.find((b) => b.op === "NBAGameHydrate")!;
  const game = hydrate.games![0]!;
  const odds = e.mock.state.batchFor("NBAGameOdds", { rest_id: game.gameId })!.games![0]!.odds!;
  await go(`/nba/game/${game.gameId}`);
  await expect.poll(enginePath).toBe(`/i/nba/game/${game.gameId}`);
  const reads = e.mock.reads.length;
  await e.app.getByRole("tab", { name: "Stats", exact: true }).click();
  // The box score names the away side's players, the line score its quarters, from X's hydrate.
  const box = e.app.locator('main [data-x="box-score"] th[scope="row"]');
  await expect
    .poll(() => box.allTextContents())
    .toEqual([...game.boxScore!.away.players.map((p) => `${p.name}, ${p.position}`), "Team"]);
  const quarters = game.lineScore!.map((p) => String(p.away));
  await expect
    .poll(() => e.app.locator('main [data-x="line-score"] tbody tr').first().textContent())
    .toBe(`${game.away.name}${quarters.join("")}-${game.away.points}`);
  await shot(e.app, "game-stats");
  await e.app.locator('main [data-x="box-score"]').scrollIntoViewIfNeeded();
  await shot(e.app, "game-box-score");
  await e.app.locator('main [data-x="game-info"]').scrollIntoViewIfNeeded();
  await shot(e.app, "game-leaders-info");
  await e.app.getByRole("tab", { name: "Odds", exact: true }).click();
  await expect
    .poll(() => e.app.locator('main [data-x="game-odds"] tbody tr').first().textContent())
    .toBe(
      `${game.away.name}${[odds.away!.spread, odds.away!.total, odds.away!.moneyLine]
        .map((m) => `${m!.title}${m!.subTitle ?? ""}`)
        .join("")}`,
    );
  await shot(e.app, "game-odds");
  // Both tabs come from what X already sent: X's page stays on Top and is asked nothing more.
  const xTab = () =>
    e.engine(`document.querySelector('[role="tab"][aria-selected="true"]')?.textContent.trim()`);
  expect(await xTab()).toBe("Top");
  expect(e.mock.reads.slice(reads)).toEqual([]);
});

test("The NBA Game tab draws X's pregame matchup without a press or extra request", async () => {
  const id = "900000500005";
  await go(`/nba/game/${id}`);
  await expect.poll(enginePath).toBe(`/i/nba/game/${id}`);
  await expect.poll(() => e.mock.reads.some((r) => r.op === "NBAMatchup")).toBe(true);
  const reads = e.mock.reads.length;
  await e.app.getByRole("tab", { name: "Game", exact: true }).click();
  const season = e.app.locator('main [data-x="season-stats"]');
  await season.getByText("Points per game", { exact: true }).waitFor();
  expect(await season.getByText("115.9", { exact: true }).count()).toBe(1);
  await shot(e.app, "nba-pregame-stats");
  const injuries = e.app.locator('main [data-x="injury-report"]');
  await injuries.getByText("Ada Quinn", { exact: true }).waitFor();
  const recent = e.app.getByRole("region", { name: "Recent games" });
  await recent.getByText("117-111", { exact: false }).waitFor();
  await recent.scrollIntoViewIfNeeded();
  await shot(e.app, "nba-pregame-injuries-recent");
  await injuries.getByRole("button", { name: "Hawks", exact: true }).click();
  await injuries.getByText("No injuries reported", { exact: true }).waitFor();
  expect(
    await e.engine(
      `document.querySelector('[role="tab"][aria-selected="true"]')?.textContent.trim()`,
    ),
  ).toBe("Top");
  expect(e.mock.reads.slice(reads)).toEqual([]);
});

test("NHL Stats and Odds use the game's passive responses and leave X on Top", async () => {
  const id = "900000500021";
  await go(`/nhl/game/${id}`);
  await expect.poll(enginePath).toBe(`/i/nhl/game/${id}`);
  await e.app.getByText("The Foxes take the lead on the power play.", { exact: true }).waitFor();
  await e.app.getByRole("tab", { name: "Odds", exact: true }).waitFor();
  await e.app.getByText("P2 04:19", { exact: true }).waitFor();
  const reads = e.mock.reads.length;
  const earlier = presses().length;
  await e.app.getByRole("tab", { name: "Stats", exact: true }).click();
  const line = e.app.locator('main [data-x="line-score"]');
  await line.getByRole("columnheader", { name: "SOG", exact: true }).waitFor();
  expect(await line.getByRole("columnheader").allTextContents()).toEqual([
    "Team",
    "1",
    "2",
    "3",
    "T",
    "SOG",
  ]);
  expect(await line.locator("tbody tr").first().textContent()).toBe("Harbor Foxes11-219");
  await shot(e.app, "nhl-stats");
  const skaters = e.app.getByRole("table", { name: "Skaters" });
  await skaters.getByRole("row", { name: /Nika Vale/ }).waitFor();
  await skaters.getByRole("row", { name: /Tess Morrow/ }).waitFor();
  await e.app.getByRole("table", { name: "Goalies" }).getByText(".923", { exact: true }).waitFor();
  const box = e.app.locator('main [data-x="box-score"]');
  await box.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await shot(e.app, "nhl-box-score");
  await box.getByRole("button", { name: "PNO", exact: true }).click();
  await e.app
    .getByRole("table", { name: "Goalies" })
    .getByText("Oona Bell", { exact: false })
    .waitFor();
  await e.app.getByRole("tab", { name: "Odds", exact: true }).click();
  await e.app.getByText("+1.5", { exact: true }).waitFor();
  await shot(e.app, "nhl-odds");
  expect(
    await e.engine(
      `document.querySelector('[role="tab"][aria-selected="true"]')?.textContent.trim()`,
    ),
  ).toBe("Top");
  expect(presses().slice(earlier)).toEqual([]);
  expect(e.mock.reads.slice(reads)).toEqual([]);
  await e.app.getByRole("link", { name: "Open on X", exact: true }).click();
  try {
    await expect.poll(pane).toBe("panel");
    await shot(e.app, "nhl-on-x");
  } finally {
    await e.app.getByRole("button", { name: "Close X panel", exact: true }).click();
    await expect.poll(pane).toBe("hidden");
  }
});

test("MLB keeps its innings and box scores through a live poll, and Stats, Odds and teams read nothing new", async () => {
  const id = "900000500031";
  await go(`/mlb/game/${id}`);
  await expect.poll(enginePath).toBe(`/i/mlb/game/${id}`);
  await e.app.getByText("The Herons put two more on the board.", { exact: true }).waitFor();
  await e.app.getByRole("tab", { name: "Odds", exact: true }).waitFor();
  const situation = e.app.getByRole("region", { name: "Game situation" });
  await situation.getByRole("img", { name: "Runners on first, third" }).waitFor();
  await situation.getByText("1 out · 2-1", { exact: true }).waitFor();
  await e.app.locator('main [data-x="game"]').getByText("Bot 7", { exact: true }).waitFor();
  const reads = e.mock.reads.length;
  const earlier = presses().length;

  await e.app.getByRole("tab", { name: "Stats", exact: true }).click();
  const inning = e.app.getByRole("region", { name: "Inning scores" });
  expect(await inning.getByRole("columnheader").allTextContents()).toEqual([
    "Team",
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "7",
    "8",
    "9",
    "R",
    "H",
    "E",
  ]);
  expect(await inning.locator("tbody tr").first().getByRole("cell").allTextContents()).toEqual([
    "Harbor Herons",
    "1",
    "0",
    "2",
    "0",
    "0",
    "2",
    "-",
    "-",
    "-",
    "5",
    "8",
    "0",
  ]);
  await shot(e.app, "mlb-innings");
  const batting = e.app.getByRole("table", { name: "Batting" });
  const pitching = e.app.getByRole("table", { name: "Pitching" });
  const batter = batting.getByRole("row", { name: /Jo Arden/ });
  await batter.getByText("3/4", { exact: true }).waitFor();
  await pitching.getByText("92-61", { exact: true }).waitFor();
  const box = e.app.locator('main [data-x="box-score"]');
  await box.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await shot(e.app, "mlb-box-score");
  await box.getByRole("button", { name: "CYN", exact: true }).click();
  await batting.getByRole("row", { name: /Tala Reyes/ }).waitFor();
  await pitching.getByText("79-52", { exact: true }).waitFor();
  await e.app.getByRole("tab", { name: "Odds", exact: true }).click();
  await e.app.getByText("+135", { exact: true }).waitFor();
  await shot(e.app, "mlb-odds");
  expect(e.mock.reads.slice(reads)).toEqual([]);
  expect(presses().slice(earlier)).toEqual([]);

  const finalId = "900000500032";
  await e.app
    .getByRole("navigation", { name: "Today's games" })
    .getByRole("link", { name: /Final\/10/ })
    .click();
  await expect.poll(enginePath).toBe(`/i/mlb/game/${finalId}`);
  await e.app.getByRole("tab", { name: "Stats", exact: true }).click();
  await inning.getByRole("columnheader", { name: "10", exact: true }).waitFor();
  await e.app.getByRole("heading", { name: "Pitching decisions" }).waitFor();
  await e.app.getByText("3-1 · 2.71 ERA", { exact: true }).waitFor();
  await shot(e.app, "mlb-final");
  expect(await e.app.getByRole("tab", { name: "Odds", exact: true }).count()).toBe(0);
  expect(await situation.count()).toBe(0);
});

test("EPL draws home first, keeps its stats through X's live window, and Stats, Odds and teams read nothing new", async () => {
  const id = "900000500041";
  await go(`/epl/game/${id}`);
  await expect.poll(enginePath).toBe(`/i/epl/game/${id}`);
  await e.app.getByText("Millbrook break again and Vale finishes it.", { exact: true }).waitFor();
  await e.app.getByRole("tab", { name: "Odds", exact: true }).waitFor();
  // X's live window poll moved the clock and score after the match's own call.
  const header = e.app.locator('main [data-x="game"]');
  await header.getByText("90’+2’", { exact: true }).waitFor();
  expect(await header.locator('[data-x="points"]').allTextContents()).toEqual(["3", "1"]);
  const strip = e.app.getByRole("navigation", { name: "Today's games" }).getByRole("link");
  expect((await strip.allTextContents()).slice(0, 2)).toEqual([
    "MIL 90’+2’ FEN",
    "ASH Final 1-1 COR",
  ]);
  const reads = e.mock.reads.length;
  const earlier = presses().length;

  await e.app.getByRole("tab", { name: "Stats", exact: true }).click();
  const team = e.app.locator('main [data-x="team-stats"]');
  expect(await team.locator("li").first().textContent()).toBe("58%Possession42%");
  await e.app.locator('main [data-x="set-pieces"]').getByText("Corners").waitFor();
  await shot(e.app, "epl-stats");
  const box = e.app.locator('main [data-x="box-score"]');
  await box.evaluate((el) => el.scrollIntoView({ block: "start" }));
  expect(
    await box
      .getByRole("rowgroup", { name: "Forwards" })
      .getByRole("row", { name: /Ines Vale/ })
      .getByRole("cell")
      .allTextContents(),
  ).toEqual(["2", "0", "4", "3", "0", "0"]);
  const midfield = box.getByRole("rowgroup", { name: "Midfielders" });
  await midfield.getByRole("row", { name: /Dami Okafor/ }).waitFor();
  expect(await box.getByText("Lio Grant").count()).toBe(0);
  await shot(e.app, "epl-box-score");
  await box.getByRole("button", { name: "FEN", exact: true }).click();
  await box
    .getByRole("rowgroup", { name: "Forwards" })
    .getByRole("row", { name: /Remy Stone/ })
    .waitFor();
  await e.app.locator('main [data-x="coaching-staff"]').getByText("Robin Hart").waitFor();
  await e.app.getByRole("tab", { name: "Odds", exact: true }).click();
  const odds = e.app.locator('main [data-x="game-odds"] tbody th');
  expect(await odds.allTextContents()).toEqual(["Millbrook", "Fenwick", "Draw"]);
  await e.app.getByText("+550", { exact: true }).waitFor();
  await shot(e.app, "epl-odds");
  expect(e.mock.reads.slice(reads)).toEqual([]);
  expect(presses().slice(earlier)).toEqual([]);

  // Full time, with a lineup that names no positions: X's Starting XI and Substitutes.
  await strip.filter({ hasText: "ASH Final 1-1 COR" }).click();
  await expect.poll(enginePath).toBe("/i/epl/game/900000500042");
  await e.app.getByRole("tab", { name: "Stats", exact: true }).click();
  await box
    .getByRole("rowgroup", { name: "Starting XI" })
    .getByRole("row", { name: /Ada Rowe/ })
    .waitFor();
  await box
    .getByRole("rowgroup", { name: "Substitutes" })
    .getByRole("row", { name: /Nils Cobb/ })
    .waitFor();
  expect(await e.app.getByRole("tab", { name: "Odds", exact: true }).count()).toBe(0);
});

test("NFL keeps its stats through a live poll, its strip is the week, and Stats, Odds and teams read nothing new; NCAAFB shares the page", async () => {
  const id = "900000500051";
  await go(`/nfl/game/${id}`);
  await expect.poll(enginePath).toBe(`/i/nfl/game/${id}`);
  await e.app.getByText("Kestrel Bay go deep and Sato hauls it in.", { exact: true }).waitFor();
  await e.app.getByRole("tab", { name: "Odds", exact: true }).waitFor();
  // X's live poll moved the score, clock, down and newest play after the game's own call.
  const header = e.app.locator('main [data-x="game"]');
  await header.getByText("Q4 02:15", { exact: true }).waitFor();
  expect(await header.locator('[data-x="points"]').allTextContents()).toEqual(["24", "20"]);
  await header.getByText("2 of 3 timeouts remaining", { exact: true }).waitFor();
  await header.getByText("M.Sato 9 yard pass from T.Rook (J.Pell kick)", { exact: true }).waitFor();
  await e.app
    .getByRole("region", { name: "Game situation" })
    .getByText("IRV ball · 1st & 10 at IRV 25", { exact: true })
    .waitFor();
  // The strip is week 9 in start order; week 8's final is not in it.
  const strip = e.app.getByRole("navigation", { name: "Today's games" }).getByRole("link");
  await expect.poll(() => strip.count()).toBe(2);
  expect(await strip.first().textContent()).toBe("KBY Q4 IRV");
  expect(await strip.nth(1).textContent()).toMatch(/^OKM .+ SLT$/);
  const reads = e.mock.reads.length;
  const earlier = presses().length;

  await e.app.getByRole("tab", { name: "Stats", exact: true }).click();
  const line = e.app.locator('main [data-x="line-score"]');
  expect(await line.locator("thead th").allTextContents()).toEqual([
    "Team",
    "1",
    "2",
    "3",
    "4",
    "T",
  ]);
  expect(await line.locator("tbody tr").first().getByRole("cell").allTextContents()).toEqual([
    "Kestrel Bay",
    "3",
    "7",
    "0",
    "14",
    "24",
  ]);
  const leaders = e.app.locator('main [data-x="game-leaders"]');
  await leaders
    .getByRole("listitem", { name: "Passing" })
    .getByText("22/31, 2 TD, 1 INT")
    .waitFor();
  await leaders.getByRole("listitem", { name: "Sacks" }).getByText("Bo Varga").waitFor();
  await shot(e.app, "nfl-stats");
  const box = e.app.locator('main [data-x="box-score"]');
  await box.evaluate((el) => el.scrollIntoView({ block: "start" }));
  expect(
    await box
      .getByRole("table", { name: "Passing" })
      .getByRole("row", { name: /Tova Rook/ })
      .getByRole("cell")
      .allTextContents(),
  ).toEqual(["22/31", "268", "8.6", "2", "1", "2-14", "101.3"]);
  // X ranks rushers by yards.
  expect(
    await box.getByRole("table", { name: "Rushing" }).locator("tbody th").allTextContents(),
  ).toEqual(["Ade Moss", "Tova Rook"]);
  await box.getByRole("table", { name: "Defense" }).getByText("1.5", { exact: true }).waitFor();
  await box.getByRole("table", { name: "Kicking" }).getByText("1/1", { exact: true }).waitFor();
  await shot(e.app, "nfl-box-score");
  await box.getByRole("button", { name: "IRV", exact: true }).click();
  await box
    .getByRole("table", { name: "Passing" })
    .getByRole("row", { name: /Cal Brandt/ })
    .waitFor();
  const team = e.app.locator('main [data-x="team-stats"] li');
  expect(await team.first().textContent()).toBe("340Total yards319");
  await team.filter({ hasText: "Penalties" }).getByText("5–40", { exact: true }).waitFor();
  await team.filter({ hasText: "Time of poss." }).getByText("26:14", { exact: true }).waitFor();
  await e.app.getByRole("tab", { name: "Odds", exact: true }).click();
  await e.app.getByText("O 44.5", { exact: true }).first().waitFor();
  await shot(e.app, "nfl-odds");
  expect(e.mock.reads.slice(reads)).toEqual([]);
  expect(presses().slice(earlier)).toEqual([]);

  // NCAAFB is the same page: a final in overtime, with no odds and no down.
  const college = "900000500053";
  await go(`/ncaafb/game/${college}?tab=stats`);
  await expect.poll(enginePath).toBe(`/i/ncaafb/game/${college}`);
  await header.getByText("Final/OT", { exact: true }).waitFor();
  expect(await line.locator("thead th").allTextContents()).toEqual([
    "Team",
    "1",
    "2",
    "3",
    "4",
    "OT",
    "T",
  ]);
  await e.app
    .getByRole("table", { name: "Passing" })
    .getByRole("row", { name: /Eli Fenn/ })
    .waitFor();
  await shot(e.app, "ncaafb-final");
  expect(await e.app.getByRole("tab", { name: "Odds", exact: true }).count()).toBe(0);
  expect(await e.app.getByRole("region", { name: "Game situation" }).count()).toBe(0);
});

test("Library's Radar is X's: its intro without Premium, then X's queries, a query's days and posts, its range, tab, alerts and title through X's own controls, and a new query and a delete through X's own form and dialog", async () => {
  const radar = e.mock.state.radar;
  const earlier = presses().length;
  const rows = () => e.app.locator("main li").allTextContents();
  const cards = () =>
    e.app
      .locator('main article a[href*="/status/"]')
      .evaluateAll((as) => [
        ...new Set(as.map((a) => a.getAttribute("href")!.split("/status/")[1])),
      ]);
  const { from, to, since } = radarRange();
  const total = (id: string, range = { from, to }) =>
    e.mock.state
      .batchFor("usePostCountQuery", { id, from_time: range.from, to_time: range.to })!
      .radarCounts!.reduce((n, d) => n + (d.count ?? 0), 0)
      .toLocaleString("en");

  // Without Premium X's page is its upsell and makes no Radar call; the section shows X's intro.
  await go("/library?tab=radar");
  await expect.poll(enginePath).toBe("/i/radar");
  await e.app.getByRole("link", { name: "Subscribe to Premium" }).waitFor();
  expect(e.mock.reads.filter((r) => /^(insight|usePostCount|postList)/.test(r.op))).toEqual([]);

  radar.premium = true;
  // An account X gives 30 days, hours and Radar Alerts.
  Object.assign(radar, { days: 30, hourly: true, alerts: true });
  await go("/home");
  await expect.poll(enginePath).toBe("/home");
  await go("/library?tab=radar");
  await expect
    .poll(rows)
    .toEqual([
      expect.stringMatching(new RegExp(`^Untitled query.*design systemPosts${total("1802")}$`)),
      expect.stringMatching(new RegExp(`^Growth.*growth OR adsPosts${total("1801")}$`)),
    ]);

  // A query's page: X's Posts count and X's Top posts for its query, in X's order.
  await e.app.getByRole("button", { name: /^Growth/ }).click();
  await expect.poll(enginePath).toBe("/i/radar/1801");
  const top = e.mock.state.batchFor("postListQuery", {
    cursor: null,
    product: "Top",
    query: `growth OR ads -is:retweet since:${since}`,
  })!.order;
  await expect.poll(cards).toEqual(top);
  await e.app.getByText(total("1801"), { exact: true }).waitFor();

  // 30D and Latest press X's own buttons there; Xtend shows X's answer for 30 days, then Latest.
  const month = radarRange(30);
  await e.app.getByRole("tablist", { name: "Range" }).getByRole("tab", { name: "30D" }).click();
  await e.app.getByText(total("1801", month), { exact: true }).waitFor();
  await e.app.getByRole("tablist", { name: "Posts" }).getByRole("tab", { name: "Latest" }).click();
  const latest = { cursor: null, query: `growth OR ads -is:retweet since:${month.since}` };
  await expect
    .poll(cards)
    .toEqual(e.mock.state.batchFor("postListQuery", { ...latest, product: "Latest" })!.order);
  expect(
    e.mock.reads.filter((r) => r.op === "postListQuery").map((r) => r.variables.product),
  ).toEqual(["Top", "Top", "Latest"]);

  // X's Radar Alerts toggle and X's own title field: X's answers change the query in Xtend.
  await e.app.getByRole("button", { name: "Radar Alerts" }).click();
  await expect
    .poll(() => e.app.getByRole("button", { name: "Radar Alerts" }).getAttribute("aria-pressed"))
    .toBe("true");
  await e.app.getByRole("button", { name: "Edit title" }).click();
  await e.app.getByRole("textbox", { name: "Title" }).fill("Growth loops");
  await e.app.getByRole("button", { name: "Save title" }).click();
  await e.app.getByRole("heading", { name: "Growth loops" }).waitFor();

  // A new query goes into X's own form and X's own Submit; X opens its page, and so does Xtend.
  await e.app.getByRole("button", { name: "All queries" }).click();
  await e.app.getByRole("button", { name: "New query" }).click();
  await e.app.getByRole("textbox", { name: "Query" }).fill("pricing");
  await e.app.getByRole("button", { name: "Create" }).click();
  await expect.poll(enginePath).toBe("/i/radar/1803");
  await e.app.getByRole("heading", { name: "Untitled query" }).waitFor();
  await e.app.getByText("pricing", { exact: true }).waitFor();

  // Delete presses X's own Delete on X's row; X's dialog asks over the main area, and X's answer
  // takes the row off.
  await e.app.getByRole("button", { name: "All queries" }).click();
  await expect.poll(async () => (await rows()).length).toBe(3);
  await e.app.getByRole("button", { name: "Delete Growth loops" }).click();
  await expect.poll(() => engineHas('#layers [role="dialog"]')).toBe(true);
  await expect.poll(pane).toBe("main");
  await e.engine(
    `[...document.querySelectorAll('#layers [role="dialog"] button')].find((b) => b.textContent === "Delete").click()`,
  );
  await expect.poll(pane).toBe("hidden");
  await expect
    .poll(rows)
    .toEqual([
      expect.stringMatching(/^Untitled query.*pricing/),
      expect.stringMatching(/^Untitled query.*design system/),
    ]);
  expect(
    presses()
      .slice(earlier)
      .filter((p) => /radar|[Ii]nsight|Alert|dialog:/.test(p)),
  ).toEqual([
    "press radar:30D",
    "press radar:Latest",
    "press radar:Radar Alerts 1801",
    "write toggleAlertNotificationMutation 1801",
    "press radar:Edit title 1801",
    "write insightProviderUpdateMutation 1801",
    "press radar:Submit",
    "write createInsightInputMutation",
    "press radar:Delete 1801",
    "press dialog:Delete",
    "write deleteInsightButtonMutation 1801",
  ]);
});

test("Search reads X's Top, People, Media and Lists tabs for the query", async () => {
  const q = "design system";
  await go(`/search?q=${encodeURIComponent(q)}&f=top`);
  await expect
    .poll(nativeIds)
    .toEqual(e.mock.state.batchFor("SearchTimeline", { product: "Top", rawQuery: q })!.order);
  // Latest opens in X's default order, and X's own menu sorts it by most recent and back.
  const latest = (product: string) =>
    e.mock.state.batchFor("SearchTimeline", { rawQuery: q, product })!.order.slice(0, 3);
  expect(latest("LatestRelevant")).not.toEqual(latest("Latest"));
  const top = async () => (await nativeIds()).slice(0, 3);
  await go(`/search?q=${encodeURIComponent(q)}&f=latest`);
  await expect.poll(top).toEqual(latest("LatestRelevant"));
  for (const [sort, product] of [
    ["Most recent", "Latest"],
    ["Relevant", "LatestRelevant"],
  ] as const) {
    await e.app.getByRole("button", { name: "Sort Latest" }).click();
    await e.app.getByRole("menuitem", { name: sort, exact: true }).click();
    await expect.poll(top).toEqual(latest(product));
    expect(presses()).toContain(`press row:${sort} latest`);
  }

  await go(`/search?q=${encodeURIComponent(q)}&f=people`);
  const people = e.mock.state.batchFor("SearchTimeline", { product: "People", rawQuery: q })!;
  await expect
    .poll(nativeHandles)
    .toEqual(people.people.map((id) => people.users.find((u) => u.userId === id)!.handle));
  await expect.poll(enginePath).toBe(`/search?q=${encodeURIComponent(q)}&src=typed_query&f=user`);

  // Media is X's grid: a tile per post, each the post's first photo or video.
  await go(`/search?q=${encodeURIComponent(q)}&f=media`);
  const media = e.mock.state.batchFor("SearchTimeline", { product: "Media", rawQuery: q })!;
  await expect
    .poll(() =>
      e.app
        .locator('main [data-x="media-tile"] img')
        .evaluateAll((imgs) => imgs.map((i) => i.getAttribute("src"))),
    )
    .toEqual(media.order.map((id) => media.posts.find((p) => p.postId === id)!.media[0]!.url));
  await expect.poll(enginePath).toBe(`/search?q=${encodeURIComponent(q)}&src=typed_query&f=media`);

  // Lists is X's own tab, its Lists in X's order; a row opens the List.
  await go(`/search?q=${encodeURIComponent(q)}&f=lists`);
  const lists = e.mock.state.batchFor("SearchTimeline", { product: "Lists", rawQuery: q })!.lists;
  await expect.poll(enginePath).toBe(`/search?q=${encodeURIComponent(q)}&src=typed_query&f=list`);
  const rows = e.app.locator('main [data-x="list-row"]');
  await expect
    .poll(() => rows.evaluateAll((rs) => rs.map((r) => r.querySelector("b")?.textContent)))
    .toEqual(lists.map((l) => l.name));
  await rows.first().click();
  await expect.poll(() => e.app.evaluate(() => location.hash)).toBe(`#/lists/${lists[0]!.listId}`);
});

test("Search's box shows what X's own box suggests as it types, and X's recent searches while empty", async () => {
  const pressed = presses().length;
  const typed = () => e.mock.reads.filter((r) => r.op === "search/typeahead");
  const rows = () =>
    e.app
      .getByRole("listbox", { name: "Search suggestions" })
      .getByRole("option")
      .allTextContents();
  const person = (u: { name: string; screen_name: string }) => `${u.name}@${u.screen_name}`;
  // No query yet: the engine is on X's Explore, whose box lists X's recent searches.
  await go("/search");
  await expect.poll(enginePath).toBe("/explore");
  const box = e.app.locator("main").getByLabel("Search X");
  await box.focus();
  const recent = e.mock.state.recentSearches();
  await expect.poll(rows).toEqual([...recent.queries, ...recent.users.map(person)]);
  expect(typed()).toEqual([]);

  // Typing types into X's box, and X asks its own typeahead: searches, people, Go to @.
  await box.fill("mira");
  const found = e.mock.state.typeahead("mira");
  await expect
    .poll(rows)
    .toEqual([...found.topics.map((t) => t.topic), ...found.users.map(person), "Go to @mira"]);
  expect(typed().at(-1)?.variables).toEqual({ q: "mira" });
  // A person opens their profile in Xtend.
  await e.app.getByRole("option", { name: found.users[0]!.name }).click();
  await expect
    .poll(() => e.app.evaluate(() => location.hash))
    .toBe(`#/u/${found.users[0]!.screen_name}`);

  // Explore's box is X's too; a search row runs it on Search's Top.
  await go("/explore");
  await expect.poll(enginePath).toBe("/explore");
  await e.app.locator("main").getByLabel("Search X").fill("design");
  await e.app.getByRole("option", { name: "design", exact: true }).click();
  await expect.poll(enginePath).toBe("/search?q=design&src=typed_query");
  // Reading X's dropdown pressed nothing in X.
  expect(presses().length).toBe(pressed);
});

test("Advanced search writes X's operators, and X's SearchTimeline runs them", async () => {
  const form = e.app.getByRole("dialog", { name: "Advanced search" });
  const allWords = () => form.getByLabel("All of these words").inputValue();
  const fromPalette = async () => {
    await e.app.keyboard.press("Control+k");
    await e.app.getByRole("option", { name: "Advanced search", exact: true }).click();
  };
  // From the palette over an open search, the form edits that search on its tab; elsewhere it is empty.
  await go(`/search?q=design&f=latest`);
  await fromPalette();
  await expect.poll(allWords).toBe("design");
  expect(await e.app.evaluate(() => location.hash)).toContain("f=latest");
  await form.getByRole("button", { name: "Close" }).click();
  await go("/home?feed=following");
  await fromPalette();
  await expect.poll(allWords).toBe("");
  await form.getByRole("button", { name: "Close" }).click();

  // The box's typed, unsent text is what the form opens with.
  await go(`/search?q=design&f=top`);
  await e.app.getByLabel("Search X").fill("design system");
  await e.app.locator("main").getByRole("button", { name: "Advanced search" }).click();
  await expect.poll(allWords).toBe("design system");
  await form.getByLabel("None of these words").fill("crypto");
  await form.getByLabel("Minimum Likes").fill("10");
  await form.getByRole("switch", { name: "Replies" }).click();
  // A date counts once Month, Day and Year are all picked.
  for (const [list, option] of [
    ["From month", "March"],
    ["From day", "7"],
    ["From year", "2026"],
  ] as const) {
    await form.getByRole("combobox", { name: list }).click();
    await e.app.getByRole("option", { name: option, exact: true }).click();
  }
  await form.getByRole("button", { name: "Search" }).click();

  const q = "design system -crypto min_faves:10 since:2026-03-07 -filter:replies";
  await expect
    .poll(() => e.mock.reads.filter((r) => r.op === "SearchTimeline").map((r) => r.variables))
    .toContainEqual(expect.objectContaining({ rawQuery: q, product: "Top" }));
  await expect
    .poll(nativeIds)
    .toEqual(e.mock.state.batchFor("SearchTimeline", { product: "Top", rawQuery: q })!.order);
  await expect.poll(() => e.app.getByLabel("Search X").inputValue()).toBe(q);

  // The box shows what the form searched even when that is the search already open: cut the box
  // back, put the same filters back in the form, and the box must say so again.
  await e.app.getByLabel("Search X").fill("design system");
  await e.app.locator("main").getByRole("button", { name: "Advanced search" }).click();
  await form.getByLabel("None of these words").fill("crypto");
  await form.getByLabel("Minimum Likes").fill("10");
  await form.getByRole("switch", { name: "Replies" }).click();
  for (const [list, option] of [
    ["From month", "March"],
    ["From day", "7"],
    ["From year", "2026"],
  ] as const) {
    await form.getByRole("combobox", { name: list }).click();
    await e.app.getByRole("option", { name: option, exact: true }).click();
  }
  await form.getByRole("button", { name: "Search" }).click();
  await expect.poll(() => e.app.getByLabel("Search X").inputValue()).toBe(q);
});

test("Lists, a List's posts and its members read X's pages", async () => {
  await go("/lists");
  const [list] = e.mock.state.lists().filter((l) => l.owner?.userId === e.mock.state.viewer.userId);
  await e.app.locator("main").getByText(list!.name).first().waitFor();
  await go(`/lists/${list!.listId}`);
  const header = e.app.locator('main [data-x="list"]');
  await header.getByText("Members").waitFor();
  expect(await header.innerText()).toContain(list!.name);
  await expect
    .poll(nativeIds)
    .toEqual(e.mock.state.batchFor("ListLatestTweetsTimeline", { listId: list!.listId })!.order);

  await go(`/lists/${list!.listId}/people?of=members`);
  const members = e.mock.state.batchFor("ListMembers", { listId: list!.listId })!;
  await expect
    .poll(nativeHandles)
    .toEqual(members.people.map((id) => members.users.find((u) => u.userId === id)!.handle));
  expect(await enginePath()).toBe(`/i/lists/${list!.listId}/members`);
});

test("A List's Follow presses X's own button in its header, and Pin presses X's own in its row of X's Lists", async () => {
  const viewer = e.mock.state.viewer;
  const list = (id: string) => e.mock.state.lists().find((l) => l.listId === id)!;
  const others = e.mock.state.lists().find((l) => l.owner?.userId !== viewer.userId)!;
  const header = e.app.locator('main [data-x="list"]');
  const follow = (label: string) => header.getByRole("button", { name: `${label} ${others.name}` });
  await go(`/lists/${others.listId}`);
  await expect.poll(enginePath).toBe(`/i/lists/${others.listId}`);
  await follow("Follow").click();
  await expect
    .poll(presses)
    .toEqual(
      expect.arrayContaining([
        `press listFollow:Follow ${others.listId}`,
        `write ListSubscribe ${others.listId}`,
      ]),
    );
  await follow("Following").waitFor();
  expect(list(others.listId).following).toBe(true);
  await follow("Following").click();
  await expect.poll(presses).toContain(`write ListUnsubscribe ${others.listId}`);
  await follow("Follow").waitFor();

  // X's Pin is on its Lists page, in the List's row of Your Lists; the fixtures' List is pinned.
  const mine = e.mock.state.lists().find((l) => l.owner?.userId === viewer.userId)!;
  const pin = (label: string) => e.app.locator("main").getByRole("button", { name: label });
  await go("/lists");
  await expect.poll(enginePath).toBe(`/${viewer.handle}/lists`);
  await pin("Unpin List").click();
  await expect.poll(presses).toContain(`write UnpinTimeline ${mine.listId}`);
  await pin("Pin List").waitFor();
  expect(e.mock.state.pinnedTabs.map((t) => t.id)).not.toContain(`list:${mine.listId}`);
  await pin("Pin List").click();
  await expect.poll(presses).toContain(`write PinTimeline ${mine.listId}`);
  await pin("Unpin List").waitFor();
  expect(list(mine.listId).pinned).toBe(true);
});

test("X's own Create a new List and Edit List show over the main area, and Xtend shows the List X saved", async () => {
  const header = e.app.locator('main [data-x="list"]');
  const fill = (name: string, button: string) =>
    e.engine(
      `(() => { document.querySelector('[role="dialog"] [name="name"]').value = ${JSON.stringify(name)}; document.querySelector('[data-list-form^="${button}"]').click(); return true; })()`,
    );
  await go("/lists");
  await expect.poll(enginePath).toBe(`/${e.mock.state.viewer.handle}/lists`);
  await e.app.getByRole("button", { name: "Create a new List" }).click();
  await expect.poll(pane).toBe("main");
  await expect.poll(enginePath).toBe("/i/lists/create");
  await fill("Shipping", "create");
  // X's Add to your List is still X's dialog.
  await expect.poll(enginePath).toMatch(/^\/i\/lists\/\d+\/members\/suggested$/);
  expect(await pane()).toBe("main");
  const made = e.mock.state.lists().find((l) => l.name === "Shipping")!;
  await e.engine(`document.querySelector('[data-list-form^="done:"]').click(), true`);
  await expect.poll(pane).toBe("hidden");
  // Xtend follows X to the List it made, drawn from X's answer, with X's Edit List.
  await header.getByText("Shipping").waitFor();
  await header.getByRole("button", { name: "Edit List" }).waitFor();
  expect(presses()).toContain(`write CreateList`);

  // Renamed in X's Edit List: X goes back to the List, and Xtend's header says the new name.
  await header.getByRole("button", { name: "Edit List" }).click();
  await expect.poll(enginePath).toBe(`/i/lists/${made.listId}/info`);
  await expect.poll(pane).toBe("main");
  await fill("Shipped", "save:");
  await expect.poll(pane).toBe("hidden");
  await header.getByText("Shipped").waitFor();
  await go("/lists");
  const rows = () => e.app.locator('main [data-x="list-row"] b').allTextContents();
  // First under Your Lists, as X lists a List it just made.
  await expect.poll(rows).toEqual(expect.arrayContaining(["Shipped"]));
  const shown = await rows();
  expect(shown.indexOf("Shipped")).toBeLessThan(
    shown.indexOf(e.mock.state.lists().find((l) => l.name === "Indie founders")!.name),
  );

  // Delete List asks in X's own confirm; X then opens its Lists page, and so does Xtend.
  await go(`/lists/${made.listId}`);
  await header.getByRole("button", { name: "Edit List" }).click();
  await expect.poll(enginePath).toBe(`/i/lists/${made.listId}/info`);
  await expect.poll(pane).toBe("main");
  await e.engine(`document.querySelector('[data-list-form^="delete:"]').click(), true`);
  const confirm = `document.querySelector('#layers [data-testid="confirmationSheetConfirm"]')`;
  await expect.poll(() => e.engine(`!!${confirm}`)).toBe(true);
  await e.engine(`${confirm}.click()`);
  await expect.poll(pane).toBe("hidden");
  expect(presses()).toContain(`write DeleteList ${made.listId}`);
  await expect.poll(() => e.app.evaluate(() => location.hash)).toBe("#/lists");
  await expect.poll(rows).not.toContain("Shipped");
});

test("Hide post is X's own row on a Community's posts for its moderators, and opens X's flow over the main area", async () => {
  const community = e.mock.state
    .fixtures()
    .communities!.batches.find((b) => b.op === "CommunityQuery")!.communities[0]!;
  const id = community.communityId;
  e.mock.state.setCommunityRole(id, "Moderator");
  try {
    await go(`/communities/${id}`);
    await expect.poll(enginePath).toBe(`/i/communities/${id}`);
    // X's page as a moderator sees it, afresh.
    await e.engine("setTimeout(() => location.reload()), true");
    await expect.poll(async () => (await nativeIds()).length).toBeGreaterThan(0);
    const [postId] = await nativeIds();
    await expect.poll(() => engineHas(`[data-menu="post:${postId}:community:${id}"]`)).toBe(true);
    await e.app.locator(`main [data-post="${postId}"] button[aria-label="More"]`).click();
    await expect.poll(appMenuRows).toContain("Hide post");
    await e.app.getByRole("menuitem", { name: "Hide post", exact: true }).click();
    await expect.poll(pane).toBe("main");
    expect(await enginePath()).toBe(`/i/report/hidetweet/${postId}`);
    // The moderator picks the rule in X's flow; X goes back to the Community.
    await e.engine(`document.querySelector('[data-hide-rule]').click(), true`);
    await expect.poll(pane).toBe("hidden");
    expect(await enginePath()).toBe(`/i/communities/${id}`);
    await expect.poll(presses).toContain(`press hide:Keep posts on topic. ${postId}`);
  } finally {
    e.mock.state.setCommunityRole(id, community.role);
  }
});

const xtendHash = () => e.app.evaluate(() => location.hash);

test("X's Admin tools: a moderator's gear opens X's list natively, each tool X's own page; a member gets X's More and Home", async () => {
  const community = e.mock.state
    .fixtures()
    .communities!.batches.find((b) => b.op === "CommunityQuery")!.communities[0]!;
  const id = community.communityId;
  const gear = e.app.locator("main").getByRole("link", { name: "Admin tools" });
  // A member: X's More in the top bar, and X's tools send them Home, as X does.
  await go(`/communities/${id}`);
  await expect.poll(enginePath).toBe(`/i/communities/${id}`);
  await e.app.locator('main [data-x="community"]').waitFor();
  expect(await gear.count()).toBe(0);
  await go(`/communities/${id}/tools`);
  await expect.poll(xtendHash).toMatch(/^#\/home/);

  e.mock.state.setCommunityRole(id, "Admin");
  try {
    await go(`/communities/${id}`);
    await expect.poll(enginePath).toBe(`/i/communities/${id}`);
    await e.engine("setTimeout(() => location.reload()), true");
    // X's count of what waits on its moderators: requests and reported posts.
    const admin = e.mock.state.communityAdmin(id)!;
    await expect
      .poll(() => gear.textContent())
      .toBe(String((admin.requests ?? 0) + (admin.reported ?? 0)));
    await gear.click();
    await expect.poll(enginePath).toBe(`/i/communities/${id}/tools`);
    const tools = e.app.locator('main [data-x="community-tools"] button span span:first-child');
    await expect
      .poll(() => tools.allTextContents())
      .toEqual([
        "Review all",
        "Reported posts",
        ...(admin.requests === null ? [] : ["Member requests"]),
        "Moderation log",
        "General settings",
        "Spam settings",
        "Members",
        "Rules",
        "Analytics",
        "Community list",
        "Spotlight your Community",
        "Support and resources",
      ]);
    // Members is X's own page over the main area; X's back hands the main area back to Xtend.
    await e.app
      .locator('main [data-x="community-tools"]')
      .getByText("Members", { exact: true })
      .click();
    await expect.poll(pane).toBe("main");
    await expect.poll(enginePath).toBe(`/i/communities/${id}/tools/members`);
    await e.engine(`document.querySelector('[data-testid="app-bar-back"]').click(), true`);
    await expect.poll(pane).toBe("hidden");
    expect(await xtendHash()).toBe(`#/communities/${id}/tools`);

    // A moderator's own: X's Leave moderation team, which asks in X's own sheet.
    e.mock.state.setCommunityRole(id, "Moderator");
    await e.engine("setTimeout(() => location.reload()), true");
    await e.app
      .locator('main [data-x="community-tools"]')
      .getByText("Leave moderation team")
      .click();
    const confirm = `document.querySelector('#layers [data-testid="confirmationSheetConfirm"]')`;
    await expect.poll(() => e.engine(`!!${confirm}`)).toBe(true);
    expect(await pane()).toBe("main");
    await e.engine(`${confirm}.click()`);
    await expect.poll(pane).toBe("hidden");
    await expect.poll(presses).toContain(`write CommunityUpdateRole ${id}`);
    // The Community, on the tab X opened it on.
    await expect.poll(xtendHash).toMatch(new RegExp(`^#/communities/${id}(\\?tab=\\w+)?$`));
  } finally {
    e.mock.state.setCommunityRole(id, community.role);
  }
});

test("General settings: each edit is X's own page over the main area, and Xtend shows what X saved", async () => {
  const community = e.mock.state
    .fixtures()
    .communities!.batches.find((b) => b.op === "CommunityQuery")!.communities[0]!;
  const id = community.communityId;
  e.mock.state.setCommunityRole(id, "Admin");
  try {
    // As an admin reaches it: the Community's page as X now sends it, then its gear.
    await go(`/communities/${id}`);
    await expect.poll(enginePath).toBe(`/i/communities/${id}`);
    await e.engine("setTimeout(() => location.reload()), true");
    await e.app.locator("main").getByRole("link", { name: "Admin tools" }).waitFor();
    await go(`/communities/${id}/tools/settings`);
    await expect.poll(enginePath).toBe(`/i/communities/${id}/tools/settings`);
    const settings = e.app.locator('main [data-x="community-settings"]');
    await settings.getByText(community.name).waitFor();
    await settings.getByRole("button", { name: /^Name/ }).click();
    await expect.poll(pane).toBe("main");
    await expect.poll(enginePath).toBe(`/i/communities/${id}/tools/settings/name`);
    await e.engine(
      `(() => { document.querySelector('[name="name"]').value = "Bootstrapped SaaS"; document.querySelector('[data-x-save]').click(); return true; })()`,
    );
    await expect.poll(pane).toBe("hidden");
    // X goes back to Settings, whose page loads again: X's fetch carries the new name.
    await settings.getByText("Bootstrapped SaaS").waitFor();
    expect(presses()).toContain(`write CommunityEditName ${id}`);
    expect(await xtendHash()).toBe(`#/communities/${id}/tools/settings`);

    // Adult Content is X's own box, pressed while X shows it as Xtend does; X loads its page again.
    const nsfw = settings.getByRole("checkbox", { name: /Adult Content/ });
    expect(await nsfw.isChecked()).toBe(false);
    await nsfw.click();
    await expect.poll(presses).toContain(`write SettingsUpdateAdultContentMutation ${id}`);
    await expect.poll(() => nsfw.isChecked()).toBe(true);
    // X's Admin tools sit in the rail, General settings open.
    expect(
      await e.app
        .locator('[data-x="community-tools"] [aria-current="page"]')
        .textContent()
        .then((t) => t?.trim()),
    ).toBe("General settings");
  } finally {
    e.mock.state.resetCommunity(id);
    e.mock.state.setCommunityRole(id, community.role);
  }
});

test("Create a new Community: X's form over the main area, X's summary, then the new Community and X's checklist; without Premium X's upsell", async () => {
  const create = e.app.locator("main").getByRole("button", { name: "Create a new Community" });
  const hub = `/${e.mock.state.viewer.handle}/communities`;
  await go("/communities");
  await expect.poll(enginePath).toBe(hub);
  // X's own button, which the press finds, is drawn once X's page has loaded.
  await expect.poll(() => engineHas('[aria-label="Create a new Community"]')).toBe(true);
  await create.click();
  await expect.poll(enginePath).toBe("/i/communities/create");
  await expect.poll(pane).toBe("main");
  await e.engine(
    `(() => { document.querySelector('[name="name"]').value = "Bootstrapped SaaS"; document.querySelector('[data-x-save="CreateCommunity"]').click(); return true; })()`,
  );
  // X's summary is X's own dialog over the new Community, still over the main area.
  await expect.poll(enginePath).toMatch(/^\/i\/communities\/\d+\?show_creation_summary$/);
  const made = (await enginePath())!.split("/")[3]!.split("?")[0]!;
  expect(await pane()).toBe("main");
  await e.engine(`document.querySelector('[data-x-got-it]').click(), true`);
  await expect.poll(pane).toBe("hidden");
  // The Community, on the tab X opened it on.
  await expect.poll(xtendHash).toMatch(new RegExp(`^#/communities/${made}(\\?tab=\\w+)?$`));
  expect(presses()).toContain(`write CreateCommunity`);

  // X's checklist drawn natively over X's empty state; a row presses X's own, which opens its step.
  const card = e.app.locator('main [data-x="community-checklist"]');
  await card.getByText("Review your rules").waitFor();
  await e.app.getByText("There aren’t any posts in this Community yet").waitFor();
  await card.getByRole("button", { name: /Personalize your Community/ }).click();
  await expect.poll(xtendHash).toBe(`#/communities/${made}/tools/settings`);
  expect(presses()).toContain(`press checklist:setup_clicked_personalization ${made}`);
  await go(`/communities/${made}`);
  await expect.poll(() => card.getByLabel("Completed", { exact: true }).count()).toBe(1);
  await card.getByRole("button", { name: "Dismiss Checklist" }).click();
  await expect.poll(() => card.count()).toBe(0);
  expect(presses()).toContain(`press checklist:dismiss ${made}`);

  // Without Premium, X's button leads to X's upsell, over the main area until the user leaves it.
  e.mock.state.setPremium(false);
  try {
    await go("/communities");
    await expect.poll(enginePath).toBe(hub);
    await e.engine("setTimeout(() => location.reload()), true");
    await expect.poll(() => engineHas('a[href="/i/verified-get-verified"]')).toBe(true);
    await create.click();
    await expect.poll(pane).toBe("main");
    await expect.poll(enginePath).toBe("/i/verified-get-verified");
    await e.engine("history.back(), true");
    await expect.poll(pane).toBe("hidden");
  } finally {
    e.mock.state.setPremium(true);
  }
});

test("A profile's Followers and Following open X's people pages, in X's tabs and X's order", async () => {
  const user = e.mock.state.people[1]!;
  const listed = (op: string) => {
    const b = e.mock.state.batchFor(op, { userId: user.userId })!;
    return b.people.map((id) => b.users.find((u) => u.userId === id)!.handle);
  };
  await go(`/u/${user.handle}`);
  const profile = e.app.locator('main [data-x="profile"]');
  // As X's own link does, Followers opens Verified Followers.
  await profile.getByRole("link", { name: /Followers$/ }).click();
  await expect.poll(nativeHandles).toEqual(listed("BlueVerifiedFollowers"));
  expect(await enginePath()).toBe(`/${user.handle}/verified_followers`);
  // X's tabs, as its page draws them: Followers you know only for someone with any.
  const tabs = () => e.app.locator("main").getByRole("tab").allTextContents();
  const xTabs = () =>
    e.engine<ReadonlyArray<string>>(
      `[...document.querySelectorAll('[role="tab"]')].map((t) => t.textContent.trim())`,
    );
  const all = ["Verified Followers", "Followers you know", "Followers", "Following"];
  await expect.poll(tabs).toEqual(all);
  expect(await xTabs()).toEqual(all);
  await e.app.locator("main").getByRole("tab", { name: "Following", exact: true }).click();
  await expect.poll(nativeHandles).toEqual(listed("Following"));
  await expect.poll(enginePath).toBe(`/${user.handle}/following`);

  // Someone none of the people the account follows follow: X draws no Followers you know.
  const stranger = e.mock.state.people.find((u) => u.handle === "noor_lind")!;
  await go(`/u/${stranger.handle}`);
  await profile.getByRole("link", { name: /Followers$/ }).click();
  await expect.poll(enginePath).toBe(`/${stranger.handle}/verified_followers`);
  const none = ["Verified Followers", "Followers", "Following"];
  await expect.poll(xTabs).toEqual(none);
  await expect.poll(tabs).toEqual(none);
});

test("Explore, Notifications and Bookmarks render what X sends", async () => {
  await go("/explore");
  const explore = e.mock.state.batchFor("ExplorePage", {})!;
  await e.app.locator("main").getByText(explore.trends[0]!.name).first().waitFor();
  await expect.poll(enginePath).toBe("/explore");

  await go("/notifications");
  const event = e.mock.state
    .batchFor("NotificationsTimeline", { timeline_type: "All" })!
    .notifications.find((n) => n.kind === "event")!;
  await e.app.locator("main").getByText(event.text).first().waitFor();

  await go("/bookmarks");
  await expect.poll(nativeIds).toEqual(e.mock.state.batchFor("Bookmarks", {})!.order);
  await expect.poll(enginePath).toBe("/i/bookmarks");

  // Back on a page X's router already showed: X serves it from its cache and fetches nothing,
  // and Xtend's screen still has its list.
  const before = e.mock.reads.length;
  await go("/explore");
  await expect.poll(enginePath).toBe("/explore");
  await e.app.locator("main").getByText(explore.trends[0]!.name).first().waitFor();
  expect(e.mock.reads.slice(before)).toEqual([]);
});

test("Explore For you draws X's modules in X's order, then pages X's next posts in under them", async () => {
  await go("/explore");
  await expect.poll(enginePath).toBe("/explore");
  const first = e.mock.state.batchFor("ExplorePage", {})!;
  const main = e.app.locator("main");
  const heading = main.getByRole("heading", { name: "Posts For You", exact: true });
  await heading.waitFor();
  // Today's News and the trends, then Who to follow, then Posts For You over its first post.
  const rows = await Promise.all(
    [
      main.getByRole("heading", { name: "Today's News", exact: true }),
      main.locator('[data-x="trend"]').last(),
      main.getByRole("region", { name: "Who to follow" }),
      heading,
      main.locator(`article[data-post="${first.order.find((id) => /^\d+$/.test(id))}"]`),
    ].map((l) =>
      l.evaluate((el) => Number(el.closest("[data-index]")?.getAttribute("data-index"))),
    ),
  );
  expect(rows).toEqual(rows.toSorted((a, b) => a - b));
  const next = e.mock.state.exploreNextIds();
  // The native list's end asks the engine to scroll X's page, which fetches For you's next page.
  await expect
    .poll(async () => {
      await e.app.evaluate(() => {
        const s = document.querySelector("main [data-virtuoso-scroller]");
        if (s !== null) s.scrollTop = s.scrollHeight;
      });
      return nativeIds();
    })
    .toEqual(expect.arrayContaining([...next]));
  expect(e.mock.reads.filter((r) => r.op === "ExplorePage").at(-1)?.variables.cursor).toBe(
    first.bottom,
  );
});

test("Explore's trend menu lists X's rows, dismisses only that trend, and Undo restores it", async () => {
  await go("/explore");
  const news = e.mock.state.exploreTabs.find((t) => t.id === "news")!;
  await e.app.getByRole("tab", { name: news.label, exact: true }).click();
  await expect.poll(enginePath).toBe("/explore/tabs/news");
  const trends = e.mock.state.batchFor("GenericTimelineById", {
    timelineId: news.timelineId,
  })!.trends;
  const name = trends[1]!.name;
  const row = e.app.locator('main [data-x="trend"]', { hasText: name });
  await row.getByRole("button", { name: "More", exact: true }).click();
  const want = [
    "The associated content is not relevant",
    "This trend is spam",
    "This trend is abusive or harmful",
    "Not interested in this",
    "This trend is a duplicate",
    "This trend is harmful or spammy",
  ];
  await expect.poll(appMenuRows).toEqual(want);
  expect(await engineHas('[data-testid="Dropdown"]')).toBe(false);
  await e.app.getByRole("menuitem", { name: "Not interested in this", exact: true }).click();
  await expect.poll(() => row.count()).toBe(0);
  await expect
    .poll(presses)
    .toEqual(expect.arrayContaining([`press row:Not interested in this trend:${name}`]));
  expect(
    e.mock.state
      .batchFor("GenericTimelineById", { timelineId: news.timelineId })!
      .trends.map((t) => t.name),
  ).toEqual(trends.filter((t) => t.name !== name).map((t) => t.name));
  await e.app.getByRole("button", { name: "Undo", exact: true }).click();
  await row.waitFor();
  expect(await enginePath()).toBe("/explore/tabs/news");
});

test("Explore finds virtualized trends above and below X's scroll for menu reads and presses", async () => {
  await go("/explore");
  const trending = e.mock.state.exploreTabs.find((t) => t.id === "trending")!;
  await e.app.getByRole("tab", { name: trending.label, exact: true }).click();
  await expect.poll(enginePath).toBe("/explore/tabs/trending");
  const trends = e.mock.state.batchFor("GenericTimelineById", {
    timelineId: trending.timelineId,
  })!.trends;
  const name = trends.at(-1)!.name;
  const row = e.app.locator('main [data-x="trend"]', { hasText: name });
  const scroller = e.app.locator("main [data-virtuoso-scroller]").first();
  const engineHasTrend = (name: string) =>
    e.engine<boolean>(
      `[...document.querySelectorAll('[data-testid="trend"]')].some((c) => c.dataset.trend === ${JSON.stringify(name)})`,
    );
  const first = trends[0]!.name;
  await expect.poll(() => engineHasTrend(first)).toBe(true);
  await e.engine('scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" })');
  await scroller.evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect.poll(() => engineHasTrend(first)).toBe(false);
  await e.app
    .locator('main [data-x="trend"]', { hasText: first })
    .getByRole("button", { name: "More", exact: true })
    .click();
  await e.app.getByRole("menuitem", { name: "Not interested in this", exact: true }).waitFor();
  expect(await engineHasTrend(first)).toBe(true);
  await e.app.keyboard.press("Escape");
  await expect
    .poll(async () => {
      await scroller.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      return row.count();
    })
    .toBe(1);
  await row.waitFor();
  await e.engine('scrollTo({ top: 0, behavior: "instant" })');
  await expect.poll(() => engineHasTrend(name)).toBe(false);
  const closed = presses().filter((p) => p === "press menu:closed").length;
  await row.getByRole("button", { name: "More", exact: true }).click();
  await e.app.getByRole("menuitem", { name: "Not interested in this", exact: true }).waitFor();
  await expect.poll(presses).toEqual(expect.arrayContaining([`press menu:trend:${name}`]));
  await expect
    .poll(() => presses().filter((p) => p === "press menu:closed").length)
    .toBe(closed + 1);
  // The press must find it again if X has since virtualized that cell away.
  await e.engine('scrollTo({ top: 0, behavior: "instant" })');
  await expect.poll(() => engineHasTrend(name)).toBe(false);
  await e.app.getByRole("menuitem", { name: "Not interested in this", exact: true }).click();
  await expect.poll(() => row.count()).toBe(0);
  await expect
    .poll(presses)
    .toEqual(expect.arrayContaining([`press row:Not interested in this trend:${name}`]));
  await e.app.getByRole("button", { name: "Undo", exact: true }).click();
  await row.waitFor();
});

test("Home's GIF picker searches X's own GIF search on the engine, pages it, and leaves it with X's Back", async () => {
  await go("/home?feed=following");
  await expect.poll(enginePath).toBe("/home");
  const writes = () => e.mock.state.presses.filter((p) => p.kind === "write").length;
  const backs = () => presses().filter((p) => p === "press app-bar-back").length;
  const before = writes();
  const backsBefore = backs();
  await e.app.getByRole("button", { name: "GIF", exact: true }).click();
  // X's own GIF button on its Home composer opened X's search, which lists X's trending GIFs.
  await expect.poll(enginePath).toBe("/i/foundmedia/search");
  expect(presses()).toContain("press gifSearchButton");
  const picker = e.app.getByRole("dialog", { name: "Choose a GIF" });
  const scroller = picker.locator("[data-virtuoso-scroller]");
  const labels = () =>
    picker
      .locator('button[aria-label$=" GIF"]')
      .evaluateAll((bs) => bs.map((b) => b.getAttribute("aria-label")));
  await expect.poll(async () => (await labels())[0]).toBe("Trending 1 GIF");

  // Typed into X's field, X runs the search and sends its first page.
  await picker.getByPlaceholder("Search for GIFs").fill("cat");
  await expect
    .poll(() => e.engine(`document.querySelector('input[placeholder="Search for GIFs"]').value`))
    .toBe("cat");
  await expect.poll(async () => (await labels())[0]).toBe("cat 1 GIF");
  // At the list's end, X's list scrolls on and X sends its next page, with X's cursor.
  await expect
    .poll(async () => {
      await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      return (await labels()).at(-1);
    })
    .toBe("cat 60 GIF");
  expect(e.mock.reads.filter((r) => r.op === "GifSearch").map((r) => r.variables)).toEqual(
    expect.arrayContaining([{ query: "cat" }, { query: "cat", cursor: "go50c50" }]),
  );

  // A pick fills Xtend's box only; the engine goes Back to X's Home, and nothing went to X.
  await scroller.evaluate((el) => el.scrollTo(0, 0));
  await picker.getByRole("button", { name: "cat 2 GIF", exact: true }).click();
  await expect.poll(enginePath).toBe("/home");
  // One Back for the query X searched and one for the search it opened on, none from Home.
  expect(backs() - backsBefore).toBe(2);
  await e.app.getByRole("img", { name: "cat 2 GIF", exact: true }).waitFor();
  await e.app.getByRole("button", { name: "Remove GIF", exact: true }).click();
  expect(writes()).toBe(before);
});

test("Home's box posts to one of the user's Communities, listed by X's own audience card and set in X's composer", async () => {
  await go("/home?feed=following");
  await expect.poll(enginePath).toBe("/home");
  const mine = e.mock.state.batchFor("CommunitiesMembershipsSlice", {})!.communities;
  const box = e.app.getByLabel("Post text");
  await box.click();
  await box.pressSequentially("hello members");
  await e.app.getByRole("button", { name: "Choose audience", exact: true }).click();
  // The engine opened X's own card on X's compose page, so X sent the list, closed it with
  // nothing picked, and brought X's Home back.
  await expect
    .poll(() => e.mock.reads.some((r) => r.op === "CommunitiesMembershipsSlice"))
    .toBe(true);
  await expect.poll(enginePath).toBe("/home");
  await expect.poll(() => engineHas('[data-testid="HoverCard"]')).toBe(false);
  const rows = e.app.getByRole("menuitemradio");
  await expect
    .poll(() =>
      rows.evaluateAll((rs) =>
        rs.map((r) => r.querySelector("span.font-bold, .font-bold")?.textContent),
      ),
    )
    .toEqual(["Everyone", ...mine.map((c) => c.name)]);
  expect(presses().filter((p) => p.startsWith("press audience:"))).toEqual([]);
  await rows.nth(1).click();
  await e.app.getByRole("switch").click();
  await e.app.getByRole("button", { name: "Post", exact: true }).click();
  await e.app.getByText("Posted on X").waitFor({ timeout: 30_000 });
  // X's own row, picked in X's composer for the click, then X's create naming the Community.
  expect(presses()).toEqual(
    expect.arrayContaining([
      `press audience:${mine[0]!.name}`,
      `write CreateTweet ${mine[0]!.communityId}`,
    ]),
  );
});

test("Bold in Home's box opens X's own upsell for an account X does not let format", async () => {
  await go("/home?feed=following");
  await e.app.getByLabel("Post text").click();
  const bold = e.app.getByRole("button", { name: "Bold", exact: true });
  await bold.click();
  const upsell = e.app.getByText(
    "Write longer posts and apply text formatting such as bold and italic.",
  );
  await upsell.waitFor();
  expect(await e.app.getByRole("link", { name: "Subscribe on X" }).getAttribute("href")).toBe(
    "https://x.com/i/premium_sign_up?referring_page=sidebar_longform",
  );
  await bold.click();
  await upsell.waitFor({ state: "detached" });
});

test("An Article's card opens Xtend's reader with the engine on X's reader page, the body from X's answer", async () => {
  const reader = e.mock.state.fixtures().article!.batches[0]!;
  const post = reader.posts[0]!;
  const pressed = presses().length;
  await go(`/post/${post.postId}?h=${post.author.handle}`);
  await e.app.locator(`main article[data-post="${post.postId}"] [data-x="card"]`).click();
  await expect.poll(enginePath).toBe(`/${post.author.handle}/article/${post.postId}`);
  const column = e.app.locator('main [data-x="column"]');
  await expect
    .poll(() => column.locator('[data-x="article-title"]').textContent())
    .toBe(post.card!.title);
  const body = column.locator('[data-x="article-body"]');
  await expect.poll(() => body.locator("h3").first().textContent()).toBe("What we tried");
  // X's own page drew the same Article, and nothing was pressed to read it.
  const first = reader.articles![0]!.blocks[0]!.text;
  expect(
    await e.engine<boolean>(`document.body.innerText.includes(${JSON.stringify(first)})`),
  ).toBe(true);
  expect(presses()).toHaveLength(pressed);
});

/** The Bookmarks title, which opens X's folder menu (or, without X's claim, X's upsell). */
const folderTitle = () => e.app.locator("main").getByRole("button", { name: /bookmark folders$/ });
/** Picks `name` in X's folder menu as Xtend draws it. */
const pickFolderRow = async (name: string) => {
  await folderTitle().click();
  await e.app.getByRole("menuitem", { name, exact: true }).click();
};

test("Bookmarks lists X's folders and opens one on X's page; X's own Create and Delete show over the main area", async () => {
  const [reading, ideas] = e.mock.state.folders();
  await go("/bookmarks");
  await expect.poll(enginePath).toBe("/i/bookmarks");
  await folderTitle().click();
  await expect
    .poll(appMenuRows)
    .toEqual(["All Bookmarks", reading!.name, ideas!.name, "Create Folder"]);
  await e.app.getByRole("menuitem", { name: reading!.name, exact: true }).click();
  await expect.poll(enginePath).toBe(`/i/bookmarks/${reading!.folderId}`);
  await expect.poll(nativeIds).toEqual(e.mock.state.folderPosts(reading!.folderId));

  // X's Create Folder over the main area: the user names it there and presses X's Create.
  await pickFolderRow("Create Folder");
  await expect.poll(pane).toBe("main");
  expect(await enginePath()).toBe("/i/bookmarks/create_folder");
  await e.engine(
    `(() => { document.querySelector('[role="dialog"] input[name="name"]').value = "Recipes"; document.querySelector('[data-folder="create"]').click(); return true; })()`,
  );
  await expect.poll(pane).toBe("hidden");
  expect(presses()).toContain("write createBookmarkFolder");
  const recipes = e.mock.state.folders()[0]!;
  await folderTitle().click();
  // X lists the folder it just created first.
  await expect
    .poll(appMenuRows)
    .toEqual([
      "All Bookmarks",
      "Recipes",
      reading!.name,
      ideas!.name,
      "Create Folder",
      "Edit Folder",
      "Delete Folder",
    ]);
  await e.app.getByRole("menuitem", { name: "Recipes", exact: true }).click();
  await expect.poll(enginePath).toBe(`/i/bookmarks/${recipes.folderId}`);

  // Delete presses X's own Delete Folder row, and X asks to confirm over the main area.
  await pickFolderRow("Delete Folder");
  const confirm = `document.querySelector('#layers [data-testid="confirmationSheetConfirm"]')`;
  await expect.poll(() => e.engine(`!!${confirm}`)).toBe(true);
  await expect.poll(pane).toBe("main");
  expect(await enginePath()).toBe(`/i/bookmarks/${recipes.folderId}/edit`);
  expect(presses()).not.toContain(`write DeleteBookmarkFolder ${recipes.folderId}`);
  await e.engine(`${confirm}.click()`);
  await expect.poll(pane).toBe("hidden");
  expect(presses()).toContain(`write DeleteBookmarkFolder ${recipes.folderId}`);
  await expect.poll(enginePath).toBe("/i/bookmarks");
  await expect
    .poll(() => folderTitle().getAttribute("aria-label"))
    .toBe("Bookmarks, bookmark folders");
});

test("A post goes into a folder through X's own Bookmark to Folder and out with X's Remove from Folder; without X's claim, X's upsell", async () => {
  const ideas = e.mock.state.folders().find((f) => f.name === "Launch ideas")!;
  await go("/bookmarks");
  await expect.poll(enginePath).toBe("/i/bookmarks");
  await expect.poll(async () => (await nativeIds()).length).toBeGreaterThan(0);
  const [id] = await nativeIds();
  const share = () =>
    e.app.locator(`main [data-post="${id}"] button[aria-label="Share post"]`).click();

  await share();
  await expect.poll(appMenuRows).toEqual(expect.arrayContaining(["Bookmark to Folder"]));
  await e.app.getByRole("menuitem", { name: "Bookmark to Folder", exact: true }).click();
  await expect.poll(pane).toBe("main");
  expect(await enginePath()).toBe(`/i/bookmarks/add?tweet_id=${id}`);
  // The user picks the folder in X's Add to Folder.
  await e.engine(`document.querySelector('[data-folder="put:${ideas.folderId}:${id}"]').click()`);
  await expect.poll(pane).toBe("hidden");
  expect(presses()).toEqual(
    expect.arrayContaining([`write CreateBookmark ${id}`, `write bookmarkTweetToFolder ${id}`]),
  );
  await pickFolderRow(ideas.name);
  await expect.poll(enginePath).toBe(`/i/bookmarks/${ideas.folderId}`);
  await expect.poll(nativeIds).toEqual([id]);

  // On the folder's page X's share menu offers Remove from Folder; the folder is empty again.
  await share();
  await expect.poll(appMenuRows).toEqual(expect.arrayContaining(["Remove from Folder"]));
  await e.app.getByRole("menuitem", { name: "Remove from Folder", exact: true }).click();
  await expect.poll(presses).toContain(`write RemoveTweetFromBookmarkFolder ${id}`);
  await e.app.locator("main").getByText("Save posts for later").waitFor();

  // An account X's claims give no folders (never Premium, or a plan that lapsed): X's next load
  // says so, the folder closes, and the title offers X's upsell with X's own Upgrade.
  e.mock.state.setPremium(false);
  try {
    await e.engine("location.reload(), true");
    await expect
      .poll(() => folderTitle().getAttribute("aria-label"))
      .toBe("Bookmarks, bookmark folders");
    await expect.poll(enginePath).toBe("/i/bookmarks");
    await folderTitle().click();
    await e.app.getByText("Unlock bookmark folders with Plus").waitFor();
    expect(await e.app.getByRole("link", { name: "Upgrade" }).getAttribute("href")).toBe(
      "https://x.com/i/premium_sign_up?referring_page=bookmark_folders",
    );
    await e.app.keyboard.press("Escape");
    await share();
    await expect.poll(appMenuRows).toEqual(expect.arrayContaining(["Send via Chat"]));
    expect(await appMenuRows()).not.toContain("Bookmark to Folder");
    await e.app.keyboard.press("Escape");
  } finally {
    e.mock.state.setPremium(true);
    await e.engine("location.reload(), true");
  }
});

test("A Community's queues: Review all, Member requests and Reported posts drawn natively, each press X's own button", async () => {
  // Founder therapy asks before people join, so it has requests.
  const id = "600000000104";
  const community = e.mock.state.community(id)!;
  const requests = e.app.locator('main [data-x="join-request"]');
  const cases = e.app.locator('main [data-x="report-case"]');
  // Not a mod: X's queues draw its not-found page, and so does Xtend.
  await go(`/communities/${id}/moderation/member_requests`);
  await e.app.getByText("Hmm...this page doesn’t exist.").waitFor();

  e.mock.state.setCommunityRole(id, "Admin");
  try {
    await go(`/communities/${id}`);
    await expect.poll(enginePath).toBe(`/i/communities/${id}`);
    await e.engine("setTimeout(() => location.reload()), true");
    await e.app.locator("main").getByRole("link", { name: "Admin tools" }).click();
    await e.app.locator('main [data-x="community-tools"]').getByText("Review all").click();
    await expect.poll(xtendHash).toBe(`#/communities/${id}/moderation/review`);
    // Both of X's lists in one, read off X's two pages: X's first page of each, and no more
    // until the reader scrolls (the engine pages at the user's pace).
    const pending = e.mock.state.memberRequests(id);
    const reported = e.mock.state.reportCases(id);
    const pages = (op: string) =>
      e.mock.reads.filter((r) => r.op === op && r.variables.communityId === id);
    const nextPages = () =>
      [...pages("MemberRequests_Query"), ...pages("CommunityModerationTweetCasesSlice")].filter(
        (r) => r.variables.cursor !== undefined,
      ).length;
    await expect.poll(() => requests.count()).toBe(3);
    await expect.poll(() => cases.count()).toBe(2);
    let still = 0;
    await expect
      .poll(async () => (nextPages() === 0 && (await requests.count()) === 3 ? ++still : -1), {
        interval: 100,
      })
      .toBeGreaterThan(15);
    // The reader scrolls Xtend's list down: X's next page of each, on that queue's own page.
    const scroll = () =>
      e.app
        .locator("main [data-virtuoso-scroller]")
        .first()
        .evaluate((el) => el.scrollBy(0, el.scrollHeight));
    await expect
      .poll(async () => (await scroll(), (await requests.count()) + (await cases.count())), {
        interval: 500,
        timeout: 20_000,
      })
      .toBe(pending.length + reported.length);
    expect(pages("MemberRequests_Query").some((r) => r.variables.cursor !== undefined)).toBe(true);
    expect(
      pages("CommunityModerationTweetCasesSlice").some((r) => r.variables.cursor !== undefined),
    ).toBe(true);
    // ⌘R, as main sends it, asks X for both queues again, the second once the first answered.
    const asked = (op: string) => pages(op).filter((r) => r.variables.cursor === undefined).length;
    const before = [asked("MemberRequests_Query"), asked("CommunityModerationTweetCasesSlice")];
    await e.electron.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.webContents.send("xtend:shortcut", "refresh"),
    );
    await expect
      .poll(() => [asked("MemberRequests_Query"), asked("CommunityModerationTweetCasesSlice")])
      .toEqual([before[0]! + 1, before[1]! + 1]);
    await expect.poll(() => requests.count()).toBeGreaterThan(0);
    await expect.poll(enginePath).toBe(`/i/communities/${id}/moderation/reported_tweets`);
    // X's warning for someone the user muted, and Xtend's line from what the account holds.
    const muted = requests.filter({ hasText: "You’ve muted this person." });
    await muted
      .locator('[data-x="xtend-line"]')
      .getByText(/followers/)
      .waitFor();
    // Deny on a request moves the engine to X's Member requests for X's own button, then back.
    const deniedUser = e.mock.state.user(pending[2]!.userId)!;
    await muted.getByRole("button", { name: "Deny" }).click();
    await e.app
      .getByText(`@${deniedUser.handle} was denied and can’t join your Community`)
      .waitFor();
    expect(presses()).toContain(`write actions_denyMemberRequest_Mutation ${id}`);
    await expect.poll(enginePath).toBe(`/i/communities/${id}/moderation/reported_tweets`);

    // Member requests alone: Approve, and X's words take the row's place.
    await go(`/communities/${id}/moderation/member_requests`);
    await expect.poll(enginePath).toBe(`/i/communities/${id}/moderation/member_requests`);
    const approved = e.mock.state.user(pending[0]!.userId)!;
    await requests.first().getByText(pending[0]!.answer!).waitFor();
    await requests.first().getByRole("button", { name: "Approve" }).click();
    await e.app
      .getByText(`@${approved.handle} was approved and is now a member of your Community`)
      .waitFor();
    expect(presses()).toContain(`write actions_approveMemberRequest_Mutation ${id}`);

    // Reported posts: who reported it and the rule each named, then X's Keep and X's Hide.
    await go(`/communities/${id}/moderation/reported_tweets`);
    await expect.poll(enginePath).toBe(`/i/communities/${id}/moderation/reported_tweets`);
    await cases.first().getByText("Reported by 2 members").waitFor();
    await cases.nth(1).getByText("Reported by @X").waitFor();
    const keptAuthor = e.mock.state.post(reported[0]!.postId)!.author.handle;
    await cases.first().getByRole("button", { name: "Keep" }).click();
    await e.app.getByText(`You kept @${keptAuthor}’s post`).waitFor();
    expect(presses()).toContain("write CommunityModerationKeepTweet");
    // Hide opens X's own rule picker over the main area; X goes back and takes the post off.
    await cases.first().getByRole("button", { name: "Hide" }).click();
    await expect.poll(pane).toBe("main");
    await expect.poll(enginePath).toBe(`/i/report/hidetweet/${reported[1]!.postId}`);
    await e.engine(`document.querySelector('[data-hide-rule]').click(), true`);
    await expect.poll(pane).toBe("hidden");
    // X lists what still waits afresh: the kept and the hidden post are off it.
    await expect.poll(() => cases.count()).toBe(reported.length - 2);
    expect(presses()).toContain(`press hide:Keep posts on topic. ${reported[1]!.postId}`);
  } finally {
    e.mock.state.resetCommunity(id);
    e.mock.state.setCommunityRole(id, community.role);
  }
});

test("A moderator's \"...\" on a Community's post: X's own rows, its search Xtend's own, Ban X's flow", async () => {
  const community = e.mock.state
    .fixtures()
    .communities!.batches.find((b) => b.op === "CommunityQuery")!.communities[0]!;
  const id = community.communityId;
  e.mock.state.setCommunityRole(id, "Moderator");
  try {
    await go(`/communities/${id}`);
    await expect.poll(enginePath).toBe(`/i/communities/${id}`);
    await e.engine("setTimeout(() => location.reload()), true");
    await expect.poll(async () => (await nativeIds()).length).toBeGreaterThan(0);
    const [postId] = await nativeIds();
    const author = e.mock.state.post(postId!)!.author.handle;
    await expect.poll(() => engineHas(`[data-menu="post:${postId}:community:${id}"]`)).toBe(true);
    const open = () =>
      e.app.locator(`main [data-post="${postId}"] button[aria-label="More"]`).click();
    await open();
    await expect
      .poll(appMenuRows)
      .toEqual(
        expect.arrayContaining([
          `Search @${author}’s posts in this Community`,
          "Hide post",
          "Ban author from Community",
        ]),
      );
    // Ban is X's own flow over the main area, its rule picked there.
    await e.app.getByRole("menuitem", { name: "Ban author from Community", exact: true }).click();
    await expect.poll(pane).toBe("main");
    await expect.poll(enginePath).toMatch(/^\/i\/report\/removecommunitymember\//);
    await e.engine(`document.querySelector('[data-ban-rule]').click(), true`);
    await expect.poll(pane).toBe("hidden");
    // The search is Xtend's own, inside this Community.
    await open();
    await e.app
      .getByRole("menuitem", { name: `Search @${author}’s posts in this Community`, exact: true })
      .click();
    await expect
      .poll(() => e.app.evaluate(() => decodeURIComponent(location.hash)))
      .toBe(`#/communities/${id}?q=(from:${author})`);
  } finally {
    e.mock.state.resetCommunity(id);
    e.mock.state.setCommunityRole(id, community.role);
  }
});
