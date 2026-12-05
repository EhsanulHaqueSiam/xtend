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

const size = (width: number) =>
  e.electron.evaluate(
    ({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]!.setContentSize(w, 800),
    width,
  );
const mode = () => e.app.locator('section[aria-label="x.com"]').getAttribute("data-mode");
const box = async (selector: string) => (await e.app.locator(selector).boundingBox())!;
/** Opens the panel when it is shut, so both apps are captured with X showing. */
const showPanel = async () => {
  const show = e.app.getByRole("button", { name: "Show X panel" });
  if ((await show.count()) > 0) await show.click();
  await expect.poll(mode).not.toBe("hidden");
};

test("Below 900px X floats over the tool and a click on the dimmed tool closes it", async () => {
  await e.app.evaluate(() => void (location.hash = "#/plan"));
  await e.app.locator("main").getByText("Calendar", { exact: true }).waitFor();
  await size(900);
  await showPanel();
  await expect.poll(mode).toBe("panel");
  const profile = `/${e.mock.state.viewer.handle}`;
  await expect.poll(() => e.engine<string>("location.pathname")).toBe(profile);
  await shot(e.app, "side-panel-900");

  await size(600);
  // Docked beside it the tool would get 196px, under a shut sheet all 556.
  await expect.poll(async () => (await box("main")).width).toBeOneOf([196, 556]);
  await showPanel();
  await shot(e.app, "side-panel-600");
  await expect.poll(mode).toBe("sheet");
  expect((await box("main")).width).toBe(556);
  const sheet = await box('section[aria-label="x.com"]');
  expect(sheet.width).toBe(360);
  expect(sheet.x + sheet.width).toBe(600);

  // Over the sheet the pointer reaches X's page, not the tool or the scrim under it.
  await e.engine(
    `window.__sheetHits = 0, addEventListener("pointerdown", () => window.__sheetHits++, true), true`,
  );
  await e.app.mouse.click(sheet.x + sheet.width / 2, sheet.y + sheet.height - 40);
  await expect.poll(() => e.engine<number>("window.__sheetHits")).toBe(1);
  expect(await mode()).toBe("sheet");

  await e.app.mouse.click(120, 400);
  await expect.poll(mode).toBe("hidden");
});
