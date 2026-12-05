import { afterAll, beforeAll, expect, test } from "vite-plus/test";

import { type Engine, startEngine } from "./harness.ts";

let e: Engine;
beforeAll(async () => {
  e = await startEngine();
});
afterAll(() => e?.close());

const go = (route: string) => e.app.evaluate((hash) => void (location.hash = hash), `#${route}`);
const enginePath = () => e.engine<string>("location.pathname + location.search");

test("Home's box posts a thread through X's composer, each post a reply to the one before", async () => {
  await go("/home?feed=forYou");
  await expect.poll(enginePath).toBe("/home");
  await e.app.getByLabel("Post text").fill("First post");
  await e.app.getByRole("button", { name: "Add another post" }).click();
  await e.app.getByLabel("Post 2 text").fill("Second post");
  const before = e.mock.state.presses.length;
  await e.app.getByRole("button", { name: "Post all", exact: true }).click();
  // Two of X's composers, one after the other.
  await e.app.getByText("Posted on X").waitFor({ timeout: 30_000 });

  const writes = e.mock.state.presses
    .slice(before)
    .filter((p) => p.kind === "write" && p.name === "CreateTweet");
  expect(writes.map((p) => p.path.split("=")[0])).toEqual([
    "/compose/post",
    "/compose/post?in_reply_to",
  ]);
  // The reply names the post X made for the first one.
  const first = writes[1]!.path.split("=")[1]!;
  expect(e.mock.state.post(first)?.text).toBe("First post");
});
