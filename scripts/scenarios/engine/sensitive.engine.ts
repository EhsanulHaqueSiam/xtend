import { afterAll, beforeAll, expect, test } from "vite-plus/test";

import { shot } from "../harness.ts";
import { type Engine, startEngine } from "./harness.ts";

/**
 * A post page as X answers it with its covers and rows in a post's place (the `sensitive`
 * fixture): media under X's sensitive media warning until Show, a deleted post above, a quote of
 * a suspended account's post, and a reply under X's notice until View. The viewer's own X setting
 * for sensitive media, read when X's page loads, takes every cover away.
 */

let e: Engine;
beforeAll(async () => {
  e = await startEngine();
});
afterAll(() => e?.close());

const go = (route: string) => e.app.evaluate((hash) => void (location.hash = hash), `#${route}`);
const enginePath = () => e.engine<string>("location.pathname + location.search");

test("covers flagged media until Show and draws X's rows for unavailable posts, then follows X's setting", async () => {
  await go("/post/700000000037?h=sam_sato");
  await expect.poll(enginePath).toBe("/sam_sato/status/700000000037");
  const main = e.app.locator("main");
  const focal = main.locator('article[data-post="700000000037"]');
  await focal.waitFor();
  await shot(e.app, "sensitive-covered");
  expect(await focal.getByText("Content warning: Violence").count()).toBe(1);
  // X's still under the cover, and X's words for the posts it answered in a post's place.
  expect(await focal.locator('[data-x="media"] img').count()).toBe(1);
  expect(await focal.locator('[data-x="media"] video').count()).toBe(0);
  await main.getByText("This post was deleted by the post author.").waitFor();
  await main.getByText("This post is from a suspended account.").waitFor();
  await main.getByText("This post violated the X Rules.").waitFor();
  expect(await main.getByText("Stay away from the pier today.").count()).toBe(0);
  await main.getByText("The following may contain sensitive material").waitFor();

  const before = e.mock.state.presses.length;
  await focal.getByRole("button", { name: "Show" }).click();
  await focal.getByRole("button", { name: "Hide" }).waitFor();
  await shot(e.app, "sensitive-revealed");
  const view = main.getByRole("button", { name: "View", exact: true });
  await view.scrollIntoViewIfNeeded();
  await shot(e.app, "unavailable-reply");
  await view.click();
  await main.getByText("Stay away from the pier today.").waitFor();
  await shot(e.app, "sensitive-shown");
  // Show and View are the viewer's own: nothing is pressed in X's page.
  expect(e.mock.state.presses.slice(before)).toEqual([]);

  // The viewer turns X's "Display media that may contain sensitive content" on; X's page reads
  // its settings again on its next full load.
  e.mock.state.settings.display_sensitive_media = true;
  await e.engine("location.reload()");
  await expect.poll(() => main.getByText(/^Content warning:/).count()).toBe(0);
  expect(await main.getByRole("button", { name: "Show" }).count()).toBe(0);
});
