import { afterAll, beforeAll, expect, test } from "vite-plus/test";

import { shot } from "../harness.ts";
import { type Engine, startEngine } from "./harness.ts";

/**
 * The X side panel in a narrow window, on the real desktop: below 900px x.com floats over the
 * tool's right side as a sheet, on top of the tool for the pointer too, and the dimmed tool beside
 * it takes the click that closes it.
 */

let e: Engine;
beforeAll(async () => {
  e = await startEngine();
});
afterAll(() => e?.close());

/** Resizes the window and waits for the page to have the new width (Linux applies it later). */
const size = async (width: number) => {
  await e.electron.evaluate(
    ({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]!.setContentSize(w, 800),
    width,
  );
  await expect.poll(() => e.app.evaluate(() => window.innerWidth)).toBe(width);
};
const mode = () => e.app.locator('section[aria-label="x.com"]').getAttribute("data-mode");
const box = async (selector: string) => (await e.app.locator(selector).boundingBox())!;

test("Below 900px X floats over the tool and a click on the dimmed tool closes it", async () => {
  await e.app.evaluate(() => void (location.hash = "#/plan"));
  await e.app.locator("main").getByText("Calendar", { exact: true }).waitFor();
  await size(900);
  await expect.poll(mode).toBe("panel");
  const profile = `/${e.mock.state.viewer.handle}`;
  await expect.poll(() => e.engine<string>("location.pathname")).toBe(profile);
  await shot(e.app, "side-panel-900");

  await size(600);
  // The sheet opens only for the user, so narrowing into it shuts the panel.
  await expect.poll(mode).toBe("hidden");
  await e.app.getByRole("button", { name: "Show X panel" }).click();
  await expect.poll(mode).toBe("sheet");
  await shot(e.app, "side-panel-600");
  expect((await box("main")).width).toBe(556);
  const sheet = await box('section[aria-label="x.com"]');
  expect(sheet.width).toBe(360);
  expect(sheet.x + sheet.width).toBe(600);

  // Over the sheet the pointer reaches X's page, not the tool or the scrim under it.
  await e.engine(
    `window.__sheetHits = 0, addEventListener("pointerdown", () => window.__sheetHits++, true), true`,
  );
  // Chromium takes the moved view's input region a frame or two after it moves, so the click
  // is sent until X's page has one.
  await expect
    .poll(async () => {
      await e.app.mouse.click(sheet.x + sheet.width / 2, sheet.y + sheet.height - 40);
      return e.engine<number>("window.__sheetHits");
    })
    .toBeGreaterThan(0);
  expect(await mode()).toBe("sheet");

  await e.app.mouse.click(120, 400);
  await expect.poll(mode).toBe("hidden");
});
