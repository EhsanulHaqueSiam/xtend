import { afterAll, beforeAll, expect, test } from "vite-plus/test";

import { type Engine, startEngine } from "./harness.ts";

/**
 * Compose's Post now on the desktop, with mock X as the engine: the images go in through X's own
 * file input, and each one's alt text through X's own media editor, before X's Post.
 */

let e: Engine;
beforeAll(async () => {
  e = await startEngine();
  // Post now goes through the session only while session actions are on.
  await e.service.rpc("settings.update", { sessionPostingEnabled: true });
  await e.app.reload();
});
afterAll(() => e?.close());

const go = (route: string) => e.app.evaluate((hash) => void (location.hash = hash), `#${route}`);
// A 1x1 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

test("Post now describes each image in X's own media editor, then presses X's Post", async () => {
  await go("/compose?new=1");
  await e.app.getByLabel("Post 1", { exact: true }).fill("two of them");
  await e.app.locator('input[type="file"][accept^="image/"]').setInputFiles([
    { name: "cat.png", mimeType: "image/png", buffer: PNG },
    { name: "dog.png", mimeType: "image/png", buffer: PNG },
  ]);
  const alts = e.app.getByLabel("Alt text");
  await expect.poll(() => alts.count()).toBe(2);
  await alts.first().fill("A cat asleep on a desk");

  await e.app.getByRole("button", { name: /^Post now/ }).click();
  await e.app.getByRole("button", { name: "Confirm and post" }).click();
  await e.app.getByText(/^Posted 1 posts/).waitFor();

  // Only the described image was described, through X's editor, and before X's create.
  const done = e.mock.state.presses.map((p) => `${p.kind} ${p.name}`);
  expect(done.filter((p) => p.startsWith("press altSave") || p.startsWith("write"))).toEqual([
    "press altSave",
    "write media/metadata/create",
    "write CreateTweet",
  ]);
  expect([...e.mock.state.mediaAlts.values()]).toEqual(["A cat asleep on a desk"]);
});
