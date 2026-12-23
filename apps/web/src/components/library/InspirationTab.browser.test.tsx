import type { EngineBatch, EnginePost } from "@xtend/contracts";
import * as Effect from "effect/Effect";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { installFakeBridge } from "../../../test/fakeBridge";
import { render } from "../../../test/render";
import { markXReady, registerXWebview, type XWebview } from "../../state/x";
import { EngineSync } from "../xnative/EngineSync";
import { synth } from "../xnative/engineFixtures";
import { InspirationTab } from "./InspirationTab";

/** X's answer for one set of Inspiration filters, as the capture keys it. */
const answer = (filters: string, post: EnginePost): EngineBatch => ({
  op: "GenericTimelineById",
  key: `inspiration:${filters}`,
  cursor: null,
  top: null,
  bottom: null,
  posts: [post],
  users: [],
  people: [],
  sections: [],
  order: [post.postId],
  modules: [],
  trends: [],
  notifications: [],
  lists: [],
  communities: [],
  homeTabs: null,
  exploreTabs: null,
  viewer: null,
});

it("draws X's Inspiration as X's page filters it, presses X's own filter for a pick, and saves a post", async () => {
  const [today, week] = synth()
    .home!.batches.flatMap((b) => b.posts)
    .filter((p) => p.quotedId === null);
  const bridge = installFakeBridge();
  const scripts: Array<string> = [];
  registerXWebview({
    getURL: () => "https://x.com/home",
    loadURL: () => Promise.resolve(),
    executeJavaScript: (code: string) => {
      scripts.push(code);
      return Promise.resolve(true);
    },
  } as unknown as XWebview);
  markXReady();
  const saves: Array<string> = [];
  try {
    await using screen = await render(
      <>
        <EngineSync />
        <InspirationTab />
      </>,
      {
        service: {
          "library.savedIds": () => Effect.succeed([]),
          "library.savedList": () => Effect.succeed({ items: [], total: 0 }),
          "library.collectionsList": () => Effect.succeed([]),
          "library.save": ({ post }) => {
            saves.push(post.url);
            return Effect.succeed({
              id: 1,
              post,
              note: "",
              savedAt: "2026-11-02T09:00:00.000Z",
              collectionIds: [],
            });
          },
        },
      },
    );
    // Before X answers, the web app alone says where Inspiration comes from; the engine moves there.
    await expect
      .element(screen.getByText("Inspiration comes from X's own page, in the desktop app."))
      .toBeVisible();
    expect(scripts.some((s) => s.includes('"/i/jf/creators/inspiration/top_posts"'))).toBe(true);

    bridge.emitEngine(answer("Likes:Daily:en", today!));
    await expect.element(screen.getByText(today!.text)).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "💬 EN" })).toBeVisible();
    await expect
      .element(screen.getByRole("tab", { name: "Last 24h" }))
      .toHaveAttribute("aria-selected", "true");

    // A pick presses X's own button and waits for X's answer for it, not the last list.
    await userEvent.click(screen.getByRole("tab", { name: "Last 7d" }));
    await expect.poll(() => scripts.some((s) => s.includes('"Last 7d"'))).toBe(true);
    await expect
      .element(screen.getByRole("tab", { name: "Last 7d" }))
      .toHaveAttribute("aria-selected", "true");
    await expect.element(screen.getByText(today!.text)).not.toBeInTheDocument();
    bridge.emitEngine(answer("Likes:Weekly:en", week!));
    const card = screen.getByRole("article").filter({ hasText: week!.text });
    await userEvent.hover(card);
    await userEvent.click(card.getByRole("button", { name: "Save", exact: true }));
    expect(saves).toEqual([`https://x.com/${week!.author.handle}/status/${week!.postId}`]);

    // Back to a period X sent before: X may show it from its own cache and send nothing.
    await userEvent.click(screen.getByRole("tab", { name: "Last 24h" }));
    await expect.element(screen.getByText(today!.text)).toBeVisible();

    await userEvent.click(screen.getByRole("button", { name: "Most Likes" }));
    await userEvent.click(page.getByRole("menuitem", { name: "Most Replies" }));
    await expect.poll(() => scripts.some((s) => s.includes('"Most Replies"'))).toBe(true);
    bridge.emitEngine(answer("Replies:Daily:en", today!));

    // A country ends the language, as on X, and its list waits for X's answer.
    await userEvent.click(screen.getByRole("button", { name: "💬 EN" }));
    await expect.element(page.getByRole("radio", { name: "English" })).toBeChecked();
    await userEvent.click(page.getByRole("tab", { name: "Country" }));
    await userEvent.click(page.getByRole("radio", { name: "Germany" }));
    await expect.poll(() => scripts.some((s) => s.includes('"Germany"'))).toBe(true);
    const pill = screen.getByRole("button", { name: "🇩🇪 DEU" });
    await expect.element(pill).toBeVisible();
    await expect.element(screen.getByText(today!.text)).not.toBeInTheDocument();
    bridge.emitEngine(answer("Replies:Daily::DEU", week!));
    await expect.element(screen.getByText(week!.text)).toBeVisible();
    await userEvent.click(pill);
    await userEvent.click(page.getByRole("radio", { name: "All Countries" }));
    await expect.element(screen.getByRole("button", { name: "🌎 All" })).toBeVisible();
  } finally {
    registerXWebview(null);
  }
});
