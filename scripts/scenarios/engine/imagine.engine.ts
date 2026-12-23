import { afterAll, beforeAll, expect, test } from "vite-plus/test";

import { type Engine, startEngine } from "./harness.ts";

/**
 * X's Imagine (bundle.Imagine, /i/imagine) drawn by Xtend: a picture made from the user's words
 * through X's own box, and Edit profile's Edit with Imagine, whose Update Profile hands the picture
 * back to X's Edit profile for X's own Save. Each press is X's own control, for the user's click.
 */

let e: Engine;
beforeAll(async () => {
  e = await startEngine();
});
afterAll(() => e?.close());

const go = (route: string) => e.app.evaluate((hash) => void (location.hash = hash), `#${route}`);
const route = () => e.app.evaluate(() => location.hash);
const enginePath = () => e.engine<string>("location.pathname");
const pane = () => e.app.locator('section[aria-label="x.com"]').getAttribute("data-mode");
const writes = () =>
  e.mock.state.presses.filter((p) => p.kind === "write").map((p) => `${p.kind} ${p.name}`);
const screen = () => e.app.getByRole("region", { name: "Imagine" });
const box = () => screen().getByRole("textbox", { name: "Imagine" });
/** Mock X finished the pictures it was asked for. */
const made = () => e.engine<boolean>(`!document.querySelector(".imagine-pill")`);

test("Imagine makes pictures from the user's words with X's own box, and Compose post hands one to X's composer", async () => {
  const { imagine } = e.mock.state;
  await go("/imagine");
  await expect.poll(enginePath).toBe("/i/imagine");
  await expect.poll(() => box().getAttribute("placeholder")).toBe("Describe your image...");
  expect(imagine.writes).toEqual([]);

  await box().fill("A lighthouse at dawn");
  await screen().getByRole("button", { name: "Send" }).click();
  await expect.poll(() => imagine.writes).toEqual(["generate A lighthouse at dawn"]);
  await expect.poll(made).toBe(true);
  // Grok's picture, X's box now editing it, and X's Next to the other one.
  await screen().getByRole("button", { name: "Imagine picture" }).waitFor();
  await expect.poll(() => box().getAttribute("placeholder")).toBe("Edit image");
  await screen().getByRole("button", { name: "Next" }).click();
  await expect.poll(() => imagine.active).toBe(1);
  await screen().getByRole("button", { name: "Previous" }).waitFor();

  // X's own Compose post: X's composer with the picture, over the main area, for the user to post.
  await screen().getByRole("button", { name: "Compose post" }).click();
  await expect.poll(pane).toBe("main");
  expect([await enginePath(), imagine.writes.at(-1)]).toEqual(["/compose/post", "compose made-2"]);
  await e.engine(`document.querySelector('[role="dialog"] [data-testid="app-bar-close"]').click()`);
  await expect.poll(pane).toBe("hidden");
  await expect.poll(route).not.toBe("#/imagine");
  expect(writes()).toEqual([]);
});

test("Edit profile's Edit with Imagine: the user's photo edited in Imagine, handed back to X's Edit profile by Update Profile, saved by X's Save", async () => {
  const { imagine } = e.mock.state;
  const me = e.mock.state.user(e.mock.state.viewer.userId!)!;
  await go(`/u/${me.handle}`);
  const profile = e.app.locator('main [data-x="profile"]');
  await profile.getByText(me.bio).waitFor();
  await profile.getByRole("button", { name: "Edit profile", exact: true }).click();
  await expect.poll(pane).toBe("main");

  // The user presses X's own Edit with Imagine in X's dialog: Xtend draws X's Imagine.
  await e.engine(
    `document.querySelector('[role="dialog"] [aria-label="Edit with Imagine"]').click()`,
  );
  await expect.poll(route).toBe("#/imagine");
  await expect.poll(pane).toBe("hidden");
  expect(await enginePath()).toBe("/i/imagine");
  // X shows the user's photo, its box edits it, and X's button hands it back.
  await expect.poll(() => box().getAttribute("placeholder")).toBe("Edit image");
  await screen().getByRole("button", { name: "Update Profile" }).waitFor();
  const picture = () =>
    screen().getByRole("button", { name: "Imagine picture" }).locator("img").getAttribute("src");
  const photo = await picture();

  await box().fill("Make it a watercolor");
  await screen().getByRole("button", { name: "Send" }).click();
  await expect.poll(() => imagine.writes.at(-1)).toBe("generate Make it a watercolor");
  await expect.poll(made).toBe(true);
  expect(imagine.active).toBe(1);
  // X's button is off while it works: the user presses it on the picture they asked for.
  await expect.poll(picture).not.toBe(photo);

  // Update Profile: X's Edit profile over the main area, holding the picture Grok made.
  await screen().getByRole("button", { name: "Update Profile" }).click();
  await expect.poll(pane).toBe("main");
  expect(await enginePath()).toBe("/settings/profile");
  expect([imagine.picked, writes()]).toEqual(["195000000000000091", []]);

  // X's own Save sends it; Xtend is back on the profile, which shows it.
  await e.engine(
    `document.querySelector('[role="dialog"] [data-testid="Profile_Save_Button"]').click()`,
  );
  await expect.poll(pane).toBe("hidden");
  await expect.poll(route).toBe(`#/u/${me.handle}`);
  expect(writes().toSorted()).toEqual([
    "write account/update_profile",
    "write account/update_profile_image",
  ]);
  await expect
    .poll(() =>
      profile
        .locator("img")
        .evaluateAll((is) =>
          is.some((i) => i.getAttribute("src")?.includes("/profile_images/195000000000000091/")),
        ),
    )
    .toBe(true);
});
