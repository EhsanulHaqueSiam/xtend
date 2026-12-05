import type { EngineBatch, EngineBroadcastRow } from "@xtend/contracts";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

// The app's layout, so the list has a height to draw its rows in.
import "~/index.css";
import { installFakeBridge } from "../../../test/fakeBridge";
import { render } from "../../../test/render";
import { emptyEngine, updateEngine } from "../../state/engine";
import { markXReady, registerXWebview, type XWebview } from "../../state/x";
import { EngineSync } from "../xnative/EngineSync";
import { earlierBroadcasts, ENDED_BROADCAST, synth } from "../xnative/engineFixtures";
import { XLiveSection } from "./XLive";

const batches = synth().accountAnalytics!.batches;
const list = batches.find((b) => b.op === "liveOverviewProviderQuery")!;
const details = batches.find((b) => b.op === "liveDetailsQuery" && b.key === ENDED_BROADCAST)!;
const hours48 = batches.find((b) => b.key === `${ENDED_BROADCAST}:2`)!;
const [stats] = batches.flatMap((b) =>
  b.liveAnalytics?.kind === "broadcast" ? [b.liveAnalytics.broadcast] : [],
);
const { liveAnalytics: _, ...base } = list;
const noClaims: EngineBatch = { ...base, op: "GetUserClaims", key: null, claims: [] };
/** A page of X's list after its first, and whether X has more. */
const nextPage = (broadcasts: ReadonlyArray<EngineBroadcastRow>, more: boolean): EngineBatch => ({
  ...base,
  key: null,
  liveAnalytics: { kind: "list", broadcasts, first: false, more },
});
const fixtureRows = list.liveAnalytics?.kind === "list" ? list.liveAnalytics.broadcasts : [];

/**
 * The section on a fresh store, the engine a fake webview whose scripts the test reads; `upsells`
 * are what X's Live page answers its upsell reads with in turn: its upsell (true), its list
 * (false), or no answer (null, as while X loads anew), and then no answer.
 */
async function open(upsells: Array<boolean | null> = []) {
  updateEngine(() => emptyEngine);
  const bridge = installFakeBridge();
  const scripts: Array<string> = [];
  registerXWebview({
    getURL: () => "https://x.com/home",
    loadURL: () => Promise.resolve(),
    executeJavaScript: (code: string) => (
      scripts.push(code),
      Promise.resolve(code.includes("Upgrade to continue") ? (upsells.shift() ?? null) : null)
    ),
  } as unknown as XWebview);
  markXReady();
  const container = document.createElement("div");
  container.style.height = "800px";
  const screen = await render(
    <>
      <EngineSync />
      <XLiveSection />
    </>,
    { service: {}, container },
  );
  // Each row's Status, title, and X's three numbers; its Date is X's own words for the day.
  const rows = () =>
    [...screen.container.querySelectorAll('[data-x="broadcast-row"]')].map((r) =>
      [...r.querySelectorAll("td")]
        .map((td, i) => (i === 1 ? td.querySelector(".font-medium")?.textContent : td.textContent))
        .filter((_, i) => i !== 2),
    );
  const dates = () =>
    [...screen.container.querySelectorAll('[data-x="broadcast-row"] td:nth-child(3)')].map(
      (td) => td.textContent,
    );
  return {
    bridge,
    scripts,
    screen,
    rows,
    dates,
    async [Symbol.asyncDispose]() {
      await screen[Symbol.asyncDispose]();
      registerXWebview(null);
    },
  };
}

it("lists the user's broadcasts newest first in X's columns, X's filters narrow them, and one opens X's numbers", async () => {
  await using x = await open();
  const { bridge, scripts, screen, rows } = x;
  await expect.poll(() => scripts.some((s) => s.includes("/i/account_analytics/live"))).toBe(true);
  // X's claims leave the account out, until X answers with its broadcasts.
  bridge.emitEngine(noClaims);
  await expect.element(screen.getByText("Advanced analytics with Plus")).toBeVisible();
  bridge.emitEngine(list);
  // X's order: when it is scheduled, else when it started. X's columns: Status, Broadcast,
  // Minutes Watched, Views, Viewers.
  await expect.poll(() => rows().length).toBeGreaterThan(3);
  expect(rows().slice(0, 3)).toEqual([
    ["Scheduled", "Launch week AMA", "0", "0", "0"],
    ["Ended", "Building Xtend live", "3,910", "1,284", "402"],
    ["Ended", "Office hours", "866", "318", "121"],
  ]);
  // X's Date: a scheduled one's start to come, an ended one's hours.
  expect(x.dates()[0]).toMatch(/^Nov 3, 2026Scheduled for: \d+:\d\d [AP]M$/);
  expect(x.dates()[1]).toMatch(/^Oct 30, 2026\d+:\d\d [AP]M - \d+:\d\d [AP]M$/);

  await userEvent.click(screen.getByRole("button", { name: "Filter: All" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Live" }));
  await expect
    .element(screen.getByText("No broadcasts available for the selected filter"))
    .toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Filter: Live" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Scheduled" }));
  await expect.poll(() => rows().map((r) => r[1])).toEqual(["Launch week AMA"]);
  await userEvent.click(screen.getByRole("button", { name: "Filter: Scheduled" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Ended" }));
  await expect.poll(() => rows()[0]?.[1]).toBe("Building Xtend live");

  await userEvent.click(screen.getByRole("button", { name: /^Building Xtend live/ }));
  await expect
    .poll(() => scripts.some((s) => s.includes(`/i/account_analytics/live/${ENDED_BROADCAST}`)))
    .toBe(true);
  bridge.emitEngine(details);
  // X's Broadcast Metrics: each count split Live, Replay and Total.
  const metric = (label: string) =>
    [...screen.container.querySelectorAll(`[data-x-metric="${label}"] td`)].map(
      (td) => td.textContent,
    );
  await expect.poll(() => metric("Views")).toEqual(["Views", "900", "384", "1,284"]);
  expect(metric("Unique Viewers")).toEqual(["Unique Viewers", "300", "102", "402"]);
  expect(metric("Minutes Watched")).toEqual(["Minutes Watched", "3,000", "910", "3,910"]);
  await expect.element(screen.getByText(/1:12:40 · Ended$/)).toBeVisible();
  // X's Live Viewers by the minute, with its peak.
  await expect.element(screen.getByText("Peak Viewers: 120")).toBeVisible();
  // X's Country, its top four and then Other, and X's devices gathered as X's page does.
  const shares = (title: string) =>
    Array.from(
      [...screen.container.querySelectorAll("section")]
        .find((s) => s.querySelector("h2")?.textContent === title)
        ?.querySelectorAll("li") ?? [],
      (li) => li.textContent,
    );
  expect(shares("Country")).toEqual([
    "Bangladesh47.5%",
    "United States21.8%",
    "India14.8%",
    "United Kingdom8.1%",
    "Other7.8%",
  ]);
  expect(shares("Device")).toEqual(["iOS42.1%", "Android31.9%", "Web23.4%", "Other2.6%"]);
});

it("charts a broadcast's views and watch time for X's range, pressing X's own range button for another", async () => {
  await using x = await open();
  x.bridge.emitEngine(list);
  await x.screen.getByRole("button", { name: /^Building Xtend live/ }).click();
  x.bridge.emitEngine(details);
  // X opens a broadcast on 48H, and asks its hours itself.
  await expect
    .element(x.screen.getByText("Loading the broadcast's first 48H from X."))
    .toBeVisible();
  x.bridge.emitEngine(hours48);
  await expect.element(x.screen.getByText("1,462 views in its first 48H")).toBeVisible();
  // Every hour from the hour it started to 48 hours on, the hours X sent nothing for at 0.
  expect(x.screen.container.querySelectorAll("svg rect")).toHaveLength(49);
  await userEvent.click(x.screen.getByRole("button", { name: "Metric: Views" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Watch Time" }));
  await expect.element(x.screen.getByText("3,892 minutes in its first 48H")).toBeVisible();

  // 2W: X's own button is pressed on the broadcast's page; its days then sum by the day.
  const presses = () =>
    x.scripts.filter((s) => s.includes('"Broadcast Metrics"') && s.includes('"2W"'));
  await userEvent.click(x.screen.getByRole("tab", { name: "2W" }));
  await expect.poll(() => presses().length).toBe(1);
  expect(presses()[0]).toContain(`/i/account_analytics/live/${ENDED_BROADCAST}`);
  await expect
    .element(x.screen.getByText("Loading the broadcast's first 2W from X."))
    .toBeVisible();
  const two = hours48.liveAnalytics!;
  x.bridge.emitEngine({
    ...hours48,
    key: `${ENDED_BROADCAST}:14`,
    liveAnalytics: two.kind === "hours" ? { ...two, days: 14 } : two,
  });
  await expect.element(x.screen.getByText("3,892 minutes in its first 2W")).toBeVisible();
  // 14 days from the hour it started end on a 15th calendar day.
  expect(x.screen.container.querySelectorAll("svg rect")).toHaveLength(15);
});

it("reads X's upsell on its Live page again once X's page loads anew, as after X's redirect to Premium", async () => {
  // X's redirect loads its page anew under the first read, which so has no answer.
  await using x = await open([null, true]);
  const reads = () => x.scripts.filter((s) => s.includes("Upgrade to continue")).length;
  await expect.poll(reads).toBe(1);
  markXReady();
  await expect.element(x.screen.getByText("Advanced analytics with Plus")).toBeVisible();
  expect(reads()).toBe(2);
});

it("reads X's next page of broadcasts only as the reader scrolls toward the end", async () => {
  await using x = await open();
  // X's first page of 30, with X's cursor for more.
  x.bridge.emitEngine(list);
  const titles = () => x.rows().map((r) => r[1]);
  await expect.poll(() => titles()[0]).toBe("Launch week AMA");
  const asks = () => x.scripts.filter((s) => s.includes('querySelectorAll("tbody tr")')).length;
  expect(asks()).toBe(0);

  // The reader heads for the end: X's own list is scrolled for its next page, which adds to it.
  const scroller = x.screen.container.querySelector<HTMLElement>("[data-virtuoso-scroller]")!;
  scroller.scrollTop = scroller.scrollHeight;
  await expect.poll(asks).toBe(1);
  // X may list a broadcast again on its next page: it shows once.
  x.bridge.emitEngine(nextPage(earlierBroadcasts(fixtureRows[0]!, 27, 3), false));
  // Its rows land under the reader's scroll, so the end is scrolled to as it grows.
  await expect
    .poll(() => {
      scroller.scrollTop = scroller.scrollHeight;
      return titles().at(-1);
    })
    .toBe("Earlier broadcast 29");
  expect(titles().filter((t) => t === "Earlier broadcast 27")).toHaveLength(1);
});

it("draws every minute of a long broadcast's viewers, its peak at its own minute, and says when X has no such broadcast", async () => {
  await using x = await open();
  x.bridge.emitEngine(list);
  await x.screen.getByRole("button", { name: /^Building Xtend live/ }).click();
  // 241 minutes, 12 viewers but 500 at minute 239.
  x.bridge.emitEngine({
    ...details,
    liveAnalytics: {
      kind: "broadcast",
      broadcast: {
        ...stats!,
        concurrent: Array.from({ length: 241 }, (_, i) => (i === 239 ? 500 : 12)),
      },
    },
  });
  await expect.element(x.screen.getByText("Peak Viewers: 500")).toBeVisible();
  // Every minute is drawn, each at its own x: the peak sits at minute 239 of 240.
  await expect.element(x.screen.getByRole("slider")).toHaveAttribute("aria-valuemax", "241");
  const line = x.screen.container.querySelector('svg path[fill="none"]')!.getAttribute("d")!;
  const peak = [...line.matchAll(/[ML]([\d.]+),([\d.]+)/g)]
    .map((m) => [Number(m[1]), Number(m[2])] as const)
    .reduce((top, v) => (v[1] < top[1] ? v : top));
  expect(peak[0]).toBe((239 / 240) * 600);
  expect(
    [...x.screen.container.querySelectorAll('[aria-live="polite"] span')].map((s) => s.textContent),
  ).toEqual(["0:00", "12 to 500", "4:00:00"]);

  await x.screen.getByRole("button", { name: "Back to broadcasts" }).click();
  await x.screen.getByRole("button", { name: /^Office hours/ }).click();
  x.bridge.emitEngine({
    ...details,
    key: "900000800002",
    liveAnalytics: { kind: "unavailable", broadcastId: "900000800002" },
  });
  await expect
    .element(x.screen.getByText("X has no analytics for this broadcast. It may have been deleted."))
    .toBeVisible();
});
