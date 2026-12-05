import { afterAll, beforeAll, expect, test } from "vite-plus/test";

import { shot } from "../harness.ts";
import { type Engine, startEngine } from "./harness.ts";

let e: Engine;
beforeAll(async () => {
  e = await startEngine();
});
afterAll(() => e?.close());

const scrollTop = () =>
  e.app.evaluate(
    () => document.querySelector<HTMLElement>("main [data-virtuoso-scroller]")?.scrollTop ?? -1,
  );

test("Back to Explore lands on the row the reader left, not at the top", async () => {
  await e.app.evaluate(() => void (location.hash = "#/explore"));
  await e.app.locator("main article[data-post]").first().waitFor();
  await e.app.evaluate(() => {
    const s = document.querySelector<HTMLElement>("main [data-virtuoso-scroller]")!;
    s.scrollTop = 900;
  });
  await expect.poll(scrollTop).toBeGreaterThan(0);
  const left = await scrollTop();

  await e.app.evaluate(() => void (location.hash = "#/scores"));
  await e.app.locator("main article[data-post]").first().waitFor({ state: "detached" });
  await e.app.evaluate(() => history.back());
  await e.app.locator("main article[data-post]").first().waitFor();
  await shot(e.app, "explore-after-back");
  await expect.poll(scrollTop).toBe(left);
});
