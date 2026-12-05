import { WS_METHODS } from "@xtend/contracts";
import { afterAll, beforeAll, expect, test } from "vite-plus/test";

import { type Engine, startEngine } from "./harness.ts";

/**
 * Xtend's Notifications beside Engage's inbox, with mock X as the engine: a mention X's page sent
 * reaches the inbox as an observation, and the handled state set there shows on Notifications.
 */

let e: Engine;
beforeAll(async () => {
  e = await startEngine();
});
afterAll(() => e?.close());

const go = (route: string) => e.app.evaluate((hash) => void (location.hash = hash), `#${route}`);

test("Notifications follows the handled state in Engage's inbox", async () => {
  await e.service.rpc(WS_METHODS.settingsUpdate, { handle: "you" });
  const mention = e.mock.state.batchFor("NotificationsTimeline", { timeline_type: "Mentions" })!
    .posts[0]!;
  const main = e.app.locator("main");
  const row = main.locator(`article[data-post="${mention.postId}"]`);
  const marker = row.getByText("Handled in Engage", { exact: true });
  await go("/notifications?tab=mentions");
  await row.waitFor();
  expect(await marker.count()).toBe(0);

  await go("/engage?tab=inbox");
  await main.getByText(mention.text, { exact: true }).first().click();
  await main.getByRole("button", { name: "Mark handled", exact: true }).click();
  await e.app.getByRole("status").filter({ hasText: "Marked handled" }).waitFor();
  await go("/notifications?tab=mentions");
  await marker.waitFor();
  await main.getByRole("tab", { name: "All", exact: true }).click();
  await marker.waitFor();

  await go("/engage?tab=inbox");
  await main.getByRole("tab", { name: /^All\b/ }).click();
  await main.getByText(mention.text, { exact: true }).first().click();
  await main.getByRole("button", { name: "Reopen", exact: true }).click();
  await main.getByRole("button", { name: "Mark handled", exact: true }).waitFor();
  await go("/notifications?tab=mentions");
  await row.waitFor();
  await marker.waitFor({ state: "hidden" });
});
