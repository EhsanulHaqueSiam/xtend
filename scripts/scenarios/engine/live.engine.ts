import { afterAll, beforeAll, expect, test } from "vite-plus/test";

import { ENDED_BROADCAST } from "../../../apps/web/src/components/xnative/engineFixtures.ts";
import { type Engine, startEngine } from "./harness.ts";

/**
 * X live on the desktop, with mock X's Live analytics as the engine: X's next page of broadcasts
 * only as the reader scrolls, and a broadcast's range only through X's own button.
 */

let e: Engine;
beforeAll(async () => {
  e = await startEngine();
});
afterAll(() => e?.close());

const go = (route: string) => e.app.evaluate((hash) => void (location.hash = hash), `#${route}`);
const enginePath = () => e.engine<string>("location.pathname + location.search");
const presses = () =>
  e.mock.state.presses.map((p) => `${p.kind} ${p.name} ${p.target ?? ""}`.trim());
const scrollList = (to: "end" | "top") =>
  e.app.evaluate((end) => {
    const s = document.querySelector("main [data-virtuoso-scroller]");
    if (s !== null) s.scrollTop = end ? s.scrollHeight : 0;
  }, to === "end");

test("X live reads X's next page of broadcasts only as the reader scrolls toward the end", async () => {
  const nextPages = () =>
    e.mock.reads.filter((r) => r.op === "liveOverviewProviderQuery" && r.variables.cursor !== null)
      .length;
  await go("/analyze?tab=x-live");
  await expect.poll(enginePath).toBe("/i/account_analytics/live");
  const rows = e.app.locator('main [data-x="broadcast-row"]');
  await rows.getByText("Earlier broadcast 3", { exact: true }).waitFor();
  expect(nextPages()).toBe(0);
  // The reader heads for the end: X's own list box is scrolled, X asks for its next page with
  // its offset, and the box goes back where it was.
  await scrollList("end");
  await expect.poll(nextPages).toBe(1);
  await expect
    .poll(async () => {
      await scrollList("end");
      return rows.getByText("Older broadcast 3", { exact: true }).count();
    })
    .toBe(1);
  // X's last page has no more: X's box is back at its top, and X was asked once.
  await expect
    .poll(() => e.engine<number>(`document.querySelector("[data-list]").closest("div").scrollTop`))
    .toBe(0);
  expect(nextPages()).toBe(1);
  await scrollList("top");
});

test("A broadcast's page splits X's numbers Live, Replay and Total, and a range presses X's own button", async () => {
  const hoursAsked = () =>
    e.mock.reads.flatMap((r) =>
      r.op === "liveDetailsTimeSeriesQuery"
        ? [(Number(r.variables.endTime) - Number(r.variables.startTime)) / 86_400_000]
        : [],
    );
  await go("/analyze?tab=x-live");
  await expect.poll(enginePath).toBe("/i/account_analytics/live");
  await scrollList("top");
  await e.app
    .locator('main [data-x="broadcast-row"]')
    .getByRole("button", { name: /^Building Xtend live/ })
    .click();
  await expect.poll(enginePath).toBe(`/i/account_analytics/live/${ENDED_BROADCAST}`);
  const views = e.app.locator('main [data-x-metric="Views"] td');
  await expect.poll(() => views.allTextContents()).toEqual(["Views", "900", "384", "1,284"]);
  const country = e.app
    .locator("main section")
    .filter({ has: e.app.getByRole("heading", { name: "Country", exact: true }) });
  expect((await country.locator("li").allTextContents())[0]).toBe("Bangladesh47.5%");
  // X opens it on 48H and asks for its hours itself.
  await e.app.getByText("1,462 views in its first 48H").waitFor();
  const before = hoursAsked().length;
  expect(hoursAsked().at(-1)).toBe(2);

  await e.app.getByRole("tab", { name: "7D", exact: true }).click();
  await e.app.getByText("1,462 views in its first 7D").waitFor();
  expect(hoursAsked().slice(before)).toEqual([7]);
  // Back to 48H: its hours are Xtend's already, and X's own button is pressed again.
  await e.app.getByRole("tab", { name: "48H", exact: true }).click();
  await e.app.getByText("1,462 views in its first 48H").waitFor();
  await expect.poll(presses).toContain("press range:live:48H");
  expect(presses().filter((p) => p.startsWith("press range:live:"))).toEqual([
    "press range:live:7D",
    "press range:live:48H",
  ]);
});
