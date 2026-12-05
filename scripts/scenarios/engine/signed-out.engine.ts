import { afterAll, beforeAll, expect, test } from "vite-plus/test";

import { shot } from "../harness.ts";
import { type Engine, startEngine } from "./harness.ts";

/**
 * A session view signed out of X: an X screen with nothing yet shows X's own sign-in page over the
 * main area, read from where X sent the session view, and fills once the user signs in there.
 * Xtend draws none of the sign-in; the Log in here is the user's click, on mock X.
 */

let e: Engine;
beforeAll(async () => {
  e = await startEngine({ signedOut: true });
});
afterAll(() => e?.close());

const go = (route: string) => e.app.evaluate((hash) => void (location.hash = hash), `#${route}`);
const enginePath = () => e.engine<string>("location.pathname + location.search");
const pane = () => e.app.locator('section[aria-label="x.com"]').getAttribute("data-mode");
const nativeIds = () =>
  e.app
    .locator("main article[data-post]")
    .evaluateAll((as) => as.map((a) => (a as HTMLElement).dataset.post));

test("Bookmarks signed out shows X's sign-in over the main area; Back says so, Sign in shows it again", async () => {
  await go("/bookmarks");
  await expect
    .poll(enginePath)
    .toBe("/i/jf/onboarding/web?redirect_after_login=%2Fi%2Fbookmarks&mode=login");
  await shot(e.app, "bookmarks-signed-out");
  await expect.poll(pane).toBe("main");
  const bar = e.app.locator('section[aria-label="x.com"]');
  await expect.poll(() => bar.getByText("Sign in to X").isVisible()).toBe(true);
  expect(await e.engine<boolean>(`!!document.querySelector("[data-mock-sign-in]")`)).toBe(true);

  await bar.getByRole("button", { name: "Back" }).click();
  await expect.poll(pane).not.toBe("main");
  await expect.poll(() => e.app.getByText("Signed out of X.").isVisible()).toBe(true);
  await e.app.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect.poll(pane).toBe("main");
});

test("Home signed out shows X's landing page; signed in there, X's page goes and Home fills", async () => {
  await go("/home?feed=forYou");
  await expect.poll(enginePath).toBe("/");
  await expect.poll(pane).toBe("main");
  // The user's clicks in X's own pages: its landing's Sign in, then its Log in.
  await e.engine(`document.querySelector('[data-testid="loginButton"]').click(), true`);
  await expect.poll(enginePath).toBe("/i/flow/login");
  await e.engine(`document.querySelector("[data-mock-sign-in]").click(), true`);
  await expect.poll(pane, { timeout: 20_000 }).not.toBe("main");
  await expect
    .poll(async () => (await nativeIds()).slice(0, 3), { timeout: 20_000 })
    .toEqual(e.mock.state.feed("forYou").slice(0, 3));
});
