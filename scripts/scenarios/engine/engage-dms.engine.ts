import { afterAll, beforeAll, expect, test } from "vite-plus/test";

import { shot } from "../harness.ts";
import { type Engine, startEngine } from "./harness.ts";

/**
 * Engage's DMs with mock X as the engine: X's Chat opens beside the section and its inbox lists
 * free, while one page of DM events through X's API (broken upstream, as the fake treg answers it)
 * is asked for only on the priced click.
 */

let e: Engine;
beforeAll(async () => {
  e = await startEngine();
});
afterAll(() => e?.close());

const go = (engine: Engine, route: string) =>
  engine.app.evaluate((hash) => void (location.hash = hash), `#${route}`);
const rows = (engine: Engine) => engine.app.locator('main [data-x="dm-row"]');
const dmCalls = (engine: Engine) =>
  engine.service.treg.calls.filter((c) => c.endpoint === "x/2/dm_events").length;

test("DMs list X's Chat beside for free, and ask X's API only on the priced click", async () => {
  const { conversations } = e.mock.state.chat;
  await go(e, "/engage?tab=dms");
  // Captured once the rows came, or the wait for them ended: before and after line up under prove.
  try {
    await expect.poll(() => rows(e).count()).toBe(conversations.length);
  } finally {
    await shot(e.app, "dms-chat-beside");
  }
  expect(await e.engine<string>("location.pathname")).toBe("/i/chat");
  expect(await rows(e).allTextContents()).toEqual(
    conversations.map((c) => expect.stringContaining(c.name)),
  );
  await expect.poll(() => e.app.locator("main").innerText()).toContain("X's Chat beside");
  // Listing X's inbox opens no conversation, which would mark it read in X, and pays nothing.
  expect([e.mock.state.chat.opened, dmCalls(e)]).toEqual([[], 0]);

  const load = e.app.locator("main").getByRole("button", { name: /^Load DM history/ });
  // The price shows before it runs.
  expect(await load.innerText()).toMatch(/\$0\.2$/);
  await load.click();
  await expect.poll(() => dmCalls(e)).toBe(1);
  await e.app.locator("main p.text-error-foreground").waitFor();
  await shot(e.app, "dms-api-failed");
  // X's API failed: what X's Chat drew stays.
  expect(await rows(e).count()).toBe(conversations.length);
});

test("a Chat behind X's passcode says so and opens Chat, where only the user types it", async () => {
  const locked = await startEngine({ chatLocked: true });
  try {
    await go(locked, "/engage?tab=dms");
    try {
      await locked.app
        .locator("main")
        .getByText(/X's passcode/)
        .waitFor();
    } finally {
      await shot(locked.app, "dms-passcode");
    }
    expect(await locked.engine<string>("location.pathname")).toBe("/i/chat");
    expect([await rows(locked).count(), dmCalls(locked)]).toEqual([0, 0]);
    await locked.app.locator("main").getByRole("link", { name: "Open Chat", exact: true }).click();
    await expect.poll(() => locked.app.evaluate(() => location.hash.split("?")[0])).toBe("#/chat");
    // Chat draws X's passcode screen itself; each key the user types goes into X's own field.
    await locked.app.getByRole("heading", { name: "Enter Passcode" }).waitFor();
    expect(
      await locked.app.locator('section[aria-label="x.com"]').getAttribute("data-mode"),
    ).not.toBe("main");
  } finally {
    await locked.close();
  }
});
