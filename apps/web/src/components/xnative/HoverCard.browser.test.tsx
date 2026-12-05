import type { EngineBatch, EngineUser, ScoreReport } from "@xtend/contracts";
import * as Effect from "effect/Effect";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { installFakeBridge } from "../../../test/fakeBridge";
import { settings } from "../../../test/fixtures";
import { render } from "../../../test/render";
import { markXReady, registerXWebview, type XWebview } from "../../state/x";
import { Toasts } from "../ui/toast";
import { EngineSync } from "./EngineSync";
import { HoverCard } from "./HoverCard";

const ann: EngineUser = {
  userId: "5",
  handle: "ann",
  name: "Ann",
  avatarUrl: null,
  bannerUrl: null,
  bio: "Builds things.",
  location: null,
  website: null,
  joinedAt: null,
  followers: 1200,
  following: 80,
  posts: 10,
  verified: false,
  isProtected: false,
  youFollow: false,
  followsYou: false,
  pinnedPostId: null,
  verifiedType: null,
  avatarShape: "Circle",
  affiliate: null,
};

const described = (user: EngineUser): EngineBatch => ({
  op: "UserByScreenName",
  key: user.handle,
  cursor: null,
  top: null,
  bottom: null,
  posts: [],
  users: [user],
  people: [],
  sections: [],
  order: [],
  modules: [],
  trends: [],
  notifications: [],
  lists: [],
  communities: [],
  homeTabs: null,
  exploreTabs: null,
  viewer: null,
});

const report = (handle: string, score: number | null): ScoreReport => ({
  handle,
  latest:
    score === null
      ? null
      : {
          handle,
          at: "2026-10-22T03:00:00.000Z",
          score,
          tier: "Credible",
          followers: 1200,
          sampled: 500,
          pages: 5,
          botShare: 0.02,
          topFollowers: [],
          categories: [],
          bot: { botShare: 0.02, followRatio: 50, suspicious: [] },
        },
  history: [],
  moved: null,
  profileHistory: [],
});

/**
 * Opens `user`'s card with session actions `posting`; X's page records each script it is handed.
 * The engine store outlives a test, so each test hovers a person of its own.
 */
async function openCard(posting: boolean, user: EngineUser) {
  const bridge = installFakeBridge();
  const scripts: Array<string> = [];
  registerXWebview({
    executeJavaScript: (code: string) => (scripts.push(code), Promise.resolve(true)),
    getURL: () => "https://x.com/home",
    loadURL: () => Promise.resolve(),
  } as unknown as XWebview);
  markXReady();
  const reports: Array<string> = [];
  const { userId, handle, name, followers, verified } = user;
  const card = (
    <>
      <EngineSync />
      <Toasts />
      <HoverCard author={{ userId, handle, name, followers, verified }} avatarUrl={null}>
        <button type="button">{name}'s face</button>
      </HoverCard>
    </>
  );
  const screen = await render(card, {
    service: {
      "settings.get": () => Effect.succeed({ ...settings, sessionPostingEnabled: posting }),
      "scores.report": ({ handle }) =>
        Effect.sync(() => (reports.push(handle), report(handle, posting ? 72.4 : null))),
    },
  });
  bridge.emitEngine(described(user));
  // Nothing asks for the score until the card opens.
  expect(reports).toEqual([]);
  await userEvent.hover(screen.getByRole("button", { name: `${name}'s face` }));
  await expect.element(page.getByText(user.bio)).toBeVisible();
  return {
    scripts,
    reports,
    [Symbol.asyncDispose]: async () => {
      registerXWebview(null);
      await screen[Symbol.asyncDispose]();
    },
  };
}

it("presses X's own Follow for the click in the card, and shows the score the account stored", async () => {
  await using opened = await openCard(true, ann);
  // Xtend's score is what the account already holds: one free read, never a run.
  await expect.element(page.getByRole("button", { name: "Score 72 · Credible" })).toBeVisible();
  expect(opened.reports).toEqual(["ann"]);
  expect(opened.scripts.some((s) => s.includes("5-follow"))).toBe(false);
  await page.getByRole("button", { name: "Follow", exact: true }).click();
  await expect.poll(() => opened.scripts.some((s) => s.includes('"5-follow"'))).toBe(true);
  await expect.element(page.getByRole("button", { pressed: true })).toBeVisible();
});

it("presses nothing while session actions are off, and offers the report when no score is stored", async () => {
  await using opened = await openCard(false, { ...ann, userId: "6", handle: "bob", name: "Bob" });
  await expect.element(page.getByRole("button", { name: "Score report" })).toBeVisible();
  await page.getByRole("button", { name: "Follow", exact: true }).click();
  await expect.element(page.getByText(/^Session actions are off/)).toBeVisible();
  expect(opened.scripts.some((s) => s.includes("6-follow"))).toBe(false);
});
