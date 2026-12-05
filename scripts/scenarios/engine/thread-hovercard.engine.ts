import { afterAll, beforeAll, expect, test } from "vite-plus/test";

import { type Engine, startEngine } from "./harness.ts";

/**
 * Two of X's touches on a list, on mock X: a self-thread X groups ends with Show this thread, and
 * the hover card on a name has X's Follow, which presses mock X's own button for the click.
 */

let e: Engine;
beforeAll(async () => {
  e = await startEngine();
});
afterAll(() => e?.close());

const go = (route: string) => e.app.evaluate((hash) => void (location.hash = hash), `#${route}`);
const presses = () =>
  e.mock.state.presses.map((p) => `${p.kind} ${p.name} ${p.target ?? ""}`.trim());

test("A self-thread mock X groups on Following ends with Show this thread, which opens its first post", async () => {
  await go("/home?feed=following");
  const following = e.mock.state.feed("following");
  // The thread mock X sends as one conversation module, all by one author.
  const ids = following.filter((id) => e.mock.state.post(id)?.conversation != null);
  const start = e.mock.state.post(ids[0]!)!;
  expect(ids.every((id) => e.mock.state.post(id)!.author.userId === start.author.userId)).toBe(
    true,
  );
  const link = e.app.locator("main").getByRole("button", { name: "Show this thread" });
  await link.waitFor();
  expect(await link.count()).toBe(1);
  await link.click();
  await expect
    .poll(() => e.app.evaluate(() => location.hash))
    .toBe(`#/post/${start.postId}?h=${start.author.handle}`);
});

test("The hover card's Follow presses mock X's own button for that person", async () => {
  await go("/home?feed=following");
  const id = e.mock.state.feed("following").find((pid) => {
    const author = e.mock.state.post(pid)!.author;
    return e.mock.state.user(author.userId)?.youFollow === false;
  })!;
  const author = e.mock.state.post(id)!.author;
  const before = presses().length;
  const article = e.app.locator(`main article[data-post="${id}"]`);
  await article.getByRole("button", { name: author.name, exact: true }).hover();
  const card = e.app.locator('[data-x="hover-card"]');
  await card.getByText(`@${author.handle}`).waitFor();
  // Opening the card pressed nothing on X.
  expect(presses().slice(before)).toEqual([]);
  await card.getByRole("button", { name: "Follow", exact: true }).click();
  await expect
    .poll(() => presses().slice(before))
    .toEqual(
      expect.arrayContaining([
        `press ${author.userId}-follow ${author.userId}`,
        `write friendships/create ${author.userId}`,
      ]),
    );
  await expect.poll(() => card.getByRole("button", { pressed: true }).count()).toBe(1);
  expect(e.mock.state.user(author.userId)?.youFollow).toBe(true);
});
