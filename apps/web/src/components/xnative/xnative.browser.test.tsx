import type { DraftPatch, EnginePost } from "@xtend/contracts";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { installFakeBridge } from "../../../test/fakeBridge";
import { draft, settings } from "../../../test/fixtures";
import { fakeTimers, render } from "../../../test/render";
import {
  loadNewPosts,
  markXReady,
  refreshScreen,
  registerXWebview,
  type XWebview,
} from "../../state/x";
import { CommunityHeader } from "./CommunityHeader";
import { EngineSync } from "./EngineSync";
import { HomeComposer } from "./HomeComposer";
import { synth } from "./engineFixtures";
import { Poll } from "./PostParts";
import { ReplyComposer } from "./ReplyComposer";
import { ReplySort } from "./ReplySort";
import { ShellHotkeys } from "../shell/ShellHotkeys";
import { Timeline } from "./Timeline";
import { resetSurface, updateEngine } from "../../state/engine";
import { Suspense } from "react";
import { Route as ListsRoute } from "../../routes/lists.index";
import { Route as CommunityRoute } from "../../routes/communities.$id";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";

// Polls count their days left from now; these tests run at this moment.
const NOW = Date.parse("2026-10-31T12:00:00.000Z");

const post = (postId: string, text: string, extra: Partial<EnginePost> = {}): EnginePost => ({
  postId,
  author: { userId: "1", handle: "theo", name: "Theo", followers: 300000, verified: true },
  text,
  createdAt: "2026-10-31T08:00:00.000Z",
  isReply: false,
  isRepost: false,
  isPromoted: false,
  hasMedia: false,
  hasLink: false,
  metrics: { views: 9900, likes: 120, reposts: 4, replies: 12, quotes: 1, bookmarks: 3 },
  avatarUrl: null,
  media: [],
  quotedId: null,
  replyToId: null,
  replyingTo: [],
  entities: { urls: [], mentions: [], hashtags: [], cashtags: [] },
  card: null,
  poll: null,
  note: null,
  context: null,
  liked: false,
  reposted: false,
  bookmarked: false,
  conversation: null,
  edits: [],
  editsRemaining: null,
  editableUntil: null,
  aiGenerated: false,
  translation: null,
  ...extra,
});

/** One response as the desktop's capture sends it, with nothing but posts. */
const batch = (op: string, posts: ReadonlyArray<EnginePost>) => ({
  op,
  key: null,
  cursor: null,
  top: null,
  bottom: null,
  posts,
  users: [],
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

it("draws what the engine received: the post, its media opening in the viewer by click and by keyboard, and the post it quotes", async () => {
  const bridge = installFakeBridge();
  await using screen = await render(
    <div style={{ height: 800, display: "flex" }}>
      <EngineSync />
      <Timeline surface="following" header={null} empty="Loading" onReopen={() => {}} />
    </div>,
    { service: {} },
  );
  bridge.emitEngine(
    batch("HomeLatestTimeline", [
      // The capture hands over the text X shows: its trailing media link already gone.
      post("2", "Day 31/ side chats", {
        quotedId: "1",
        media: [
          {
            kind: "video",
            url: "https://pbs.twimg.com/poster.jpg",
            videoUrl: "https://video.twimg.com/high.mp4",
            width: 1280,
            height: 720,
            durationMs: 24866,
            altText: null,
          },
          {
            kind: "photo",
            url: "https://pbs.twimg.com/board.jpg",
            videoUrl: null,
            width: 1200,
            height: 675,
            durationMs: null,
            altText: "A whiteboard",
          },
        ],
      }),
      post("1", "Day 30/ panels"),
    ]),
  );
  const first = screen.getByRole("article").first();
  await expect.element(first.getByText("Day 31/ side chats", { exact: true })).toBeVisible();
  await expect.element(first.getByText("Day 30/ panels")).toBeVisible();
  const video = first.element().querySelector("video")!;
  expect(video.getAttribute("src")).toBe("https://video.twimg.com/high.mp4");
  // As on X: it plays muted on its own while in view, with the player's controls (speed, picture
  // in picture, sound) already there, and a click on it opens the viewer.
  expect(video.muted).toBe(true);
  await userEvent.click(video);
  const shown = page.getByRole("dialog", { name: "Media" }).getByLabelText("Video");
  await expect.element(shown).toHaveAttribute("src", "https://video.twimg.com/high.mp4");
  await userEvent.keyboard("{Escape}");
  await expect.element(shown).not.toBeInTheDocument();
  expect(video.controls).toBe(true);
  // A photo is a button named by its description: Enter opens it, not the post.
  first.getByRole("button", { name: "A whiteboard" }).element().focus();
  await userEvent.keyboard("{Enter}");
  const photo = page.getByRole("dialog", { name: "Media" }).getByRole("img");
  await expect.element(photo).toHaveAttribute("src", expect.stringContaining("board.jpg"));
  expect(screen.router?.state.location.pathname).toBe("/");
  await userEvent.keyboard("{Escape}");
  await expect.element(photo).not.toBeInTheDocument();
  // The quoted post is inside the first, not a row of its own.
  expect(screen.getByRole("article").elements()).toHaveLength(1);
});

it("covers sensitive media until Show, with no video playing under it, and draws X's rows for unavailable posts", async () => {
  const bridge = installFakeBridge();
  // The store outlives each test: Following holds the first test's posts, and ids of its own keep
  // these rows off later tests' posts.
  updateEngine((s) => resetSurface(s, "following"));
  await using screen = await render(
    <div style={{ width: 390, height: 1200, display: "flex" }}>
      <EngineSync />
      <Timeline surface="following" header={null} empty="Loading" onReopen={() => {}} />
    </div>,
    { service: {} },
  );
  const gone = (id: string, text: string, reveal: string | null = null) => ({
    id,
    text,
    link: null,
    reveal,
  });
  bridge.emitEngine({
    ...batch("HomeLatestTimeline", [
      post("801", "Flagged clip", {
        media: [
          {
            kind: "video",
            url: "https://pbs.twimg.com/poster.jpg",
            videoUrl: "https://video.twimg.com/high.mp4",
            width: 1280,
            height: 720,
            durationMs: 24866,
            altText: null,
          },
        ],
        sensitive: {
          title: "Content warning: Violence",
          text: "The post author flagged this post as showing sensitive content.",
        },
      }),
      post("802", "Quoting a gone post", {
        quotedId: "803",
        quotedUnavailable: { text: "This post is from a suspended account.", link: null },
      }),
      post("803", "Cached quoted post"),
      post("805", "Under X's notice"),
    ]),
    order: ["801", "802", "804", "805"],
    tombstones: [
      gone("804", "This post was deleted by the post author."),
      gone("805", "This post violated the X Rules.", "View"),
    ],
  });
  const flagged = screen.getByRole("article").first();
  await expect.element(flagged.getByText("Content warning: Violence")).toBeVisible();
  // X's still under the cover, never its player.
  expect(flagged.element().querySelector("video")).toBeNull();
  await flagged.getByRole("button", { name: "Show" }).click();
  expect(flagged.element().querySelector("video")?.getAttribute("src")).toBe(
    "https://video.twimg.com/high.mp4",
  );
  await flagged.getByRole("button", { name: "Hide" }).click();
  expect(flagged.element().querySelector("video")).toBeNull();
  // A quote X answered as unavailable, a deleted post in X's place, and X's notice until View.
  await expect.element(screen.getByText("This post is from a suspended account.")).toBeVisible();
  await expect.element(screen.getByText("Cached quoted post")).not.toBeInTheDocument();
  await expect.element(screen.getByText("This post was deleted by the post author.")).toBeVisible();
  await expect.element(screen.getByText("Under X's notice")).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "View" }).click();
  await expect.element(screen.getByText("Under X's notice")).toBeVisible();
  // The viewer's own X setting shows sensitive media: X draws no cover at all.
  bridge.emitEngine({ ...batch("AccountSettings", []), showSensitive: true });
  await expect.element(flagged.getByText("Content warning: Violence")).not.toBeInTheDocument();
  expect(flagged.element().querySelector("video")).not.toBeNull();
  bridge.emitEngine({ ...batch("AccountSettings", []), showSensitive: false });
});

it("draws X's Who to follow between the posts X put it between: three people with Follow, and Show more", async () => {
  const bridge = installFakeBridge();
  await using screen = await render(
    <div style={{ height: 800, display: "flex" }}>
      <EngineSync />
      <Timeline surface="forYou" header={null} empty="Loading" onReopen={() => {}} />
    </div>,
    { service: {} },
  );
  // The module and people of the dev fixture `?engine=home`, between two short posts so the
  // virtualized list draws all three whatever the layout.
  const forYou = synth().home!.batches.find((b) => b.op === "HomeTimeline")!;
  const wtf = forYou.modules[0]!;
  bridge.emitEngine({
    ...batch("HomeTimeline", [post("1", "First"), post("2", "Second")]),
    users: forYou.users,
    order: ["1", wtf.id, "2"],
    modules: [wtf],
  });
  const module = screen.getByRole("region", { name: "Who to follow" });
  await expect.element(module).toBeVisible();
  expect(module.getByRole("button", { name: "Follow", exact: true }).elements()).toHaveLength(3);
  await expect
    .element(module.getByRole("link", { name: "Show more" }))
    .toHaveAttribute("href", "/follow?tab=who");
  // Second in the list, after post 1, however many rows the virtualized list has drawn.
  const index = (el: Element) => el.closest("[data-index]")?.getAttribute("data-index");
  expect(index(module.element())).toBe("1");
  expect(index(screen.getByRole("article").first().element())).toBe("0");
});

it("opens on Your own; Angles reads the post with its replies, rereads on a correction, and sends the picked angle", async () => {
  const reads: Array<string | undefined> = [];
  const seen: Array<unknown> = [];
  const sent: Array<string> = [];
  await using screen = await render(
    <ReplyComposer
      post={post("7", "I caved.", {
        media: [
          {
            kind: "photo",
            url: "https://pbs.twimg.com/a.jpg",
            videoUrl: null,
            width: 1,
            height: 1,
            durationMs: null,
            altText: null,
          },
        ],
      })}
      thread={[]}
      replies={[
        post("9", "the users always win", {
          author: {
            userId: "9",
            handle: "levelsio",
            name: "Pieter",
            followers: 621000,
            verified: true,
          },
        }),
      ]}
      onSent={() => {}}
    />,
    {
      service: {
        "engage.readPost": ({ images, correction, replies }) =>
          Effect.sync(() => {
            reads.push(correction);
            seen.push(replies);
            expect(images).toEqual(["https://pbs.twimg.com/a.jpg"]);
            return {
              read: correction ?? "Reluctant feature drop",
              signals: ['"I caved"'],
              angles: [
                { label: "Play along with the caving", text: "day 31 and the users are winning" },
              ],
              why: "he jokes about it",
            };
          }),
        "engage.reply": ({ text }) =>
          Effect.sync(() => {
            sent.push(text);
            return {
              id: 1,
              postId: "8",
              inReplyTo: "7",
              text,
              at: "2026-10-31T08:01:00.000Z",
              error: null,
              attributedFollowers: 0,
              targetAuthor: "theo",
              targetText: "I caved.",
            } as never;
          }),
      },
    },
  );
  // Your own first, and nothing read until Angles opens.
  await expect
    .element(screen.getByRole("tab", { name: "Your own" }))
    .toHaveAttribute("aria-selected", "true");
  expect(reads).toEqual([]);
  await userEvent.click(screen.getByRole("tab", { name: "Angles" }));
  await expect.element(screen.getByText("Reluctant feature drop")).toBeVisible();
  expect(seen[0]).toEqual([
    {
      author: "levelsio",
      followers: 621000,
      verified: true,
      likes: 120,
      text: "the users always win",
    },
  ]);
  await userEvent.click(screen.getByRole("button", { name: "Sarcastic" }));
  await expect.element(screen.getByText("Sarcastic", { exact: true }).first()).toBeVisible();
  expect(reads).toEqual([undefined, "Sarcastic"]);

  await userEvent.click(screen.getByRole("button", { name: /Play along with the caving/ }));
  await expect
    .element(screen.getByLabelText("Your reply"))
    .toHaveValue("day 31 and the users are winning");
  await userEvent.click(screen.getByRole("button", { name: /^Reply/ }));
  await expect.poll(() => sent).toEqual(["day 31 and the users are winning"]);
});

it("draws what X draws around a post: its context line, live text, card, poll, note and the viewer's own like", async () => {
  const TEXT = "same here https://t.co/abc @rauchg #buildinpublic costs $5,000";
  const span = (part: string) => [TEXT.indexOf(part), TEXT.indexOf(part) + part.length] as const;
  const bridge = installFakeBridge();
  await using screen = await render(
    <div style={{ height: 1200, display: "flex" }}>
      <EngineSync />
      <Timeline surface="search" header={null} empty="Loading" onReopen={() => {}} />
    </div>,
    { service: {} },
  );
  bridge.emitEngine(
    // Its own surface: the store outlives a test, and Following already holds the first test's posts.
    batch("SearchTimeline", [
      post("7", TEXT, {
        context: { type: "Retweet", text: "Guillermo reposted", handle: "rauchg" },
        replyingTo: ["levelsio"],
        // Where X's entities sit in the shown text; the card's link is drawn as the card (no
        // indices), and the price has none, as on X.
        entities: {
          urls: [
            {
              url: "https://t.co/abc",
              expanded: "https://x.com/rauchg/status/9",
              display: "x.com/rauchg/st…",
              indices: span("https://t.co/abc"),
            },
            {
              url: "https://t.co/card",
              expanded: "https://levels.io/vps",
              display: "levels.io/vps",
              indices: null,
            },
          ],
          mentions: [{ handle: "rauchg", indices: span("@rauchg") }],
          hashtags: [{ tag: "buildinpublic", indices: span("#buildinpublic") }],
          cashtags: [],
        },
        card: {
          kind: "link",
          url: "https://levels.io/vps",
          title: "One VPS",
          domain: "levels.io",
          description: null,
          imageUrl: null,
        },
        poll: {
          choices: [
            { label: "Yes", votes: 58 },
            { label: "No", votes: 42 },
          ],
          endsAt: null,
          final: true,
          voted: null,
        },
        note: "The bench measures one task set.",
        liked: true,
        aiGenerated: true,
        styles: [{ start: 0, end: span("@rauchg")[1], style: "Bold" }],
      }),
    ]),
  );
  const row = screen.getByRole("article").first();
  await expect.element(row.getByText("Guillermo reposted")).toBeVisible();
  await expect.element(row.getByText(/^Replying to @levelsio$/)).toBeVisible();
  // X shows a link's short form in place of its t.co.
  await expect.element(row.getByRole("link", { name: "x.com/rauchg/st…" })).toBeVisible();
  expect(row.element().textContent).not.toContain("t.co");
  await expect.element(row.getByRole("link", { name: "@rauchg" })).toBeVisible();
  // X's bold on the text, never on a link or mention inside it.
  const weight = (el: Element) => getComputedStyle(el).fontWeight;
  expect(weight(row.getByText("same here", { exact: true }).element())).toBe("700");
  expect(weight(row.getByRole("link", { name: "@rauchg" }).element())).toBe("400");
  await expect.element(row.getByRole("link", { name: "#buildinpublic" })).toBeVisible();
  // A price is not a cashtag.
  expect(row.getByRole("link", { name: "$5" }).elements()).toHaveLength(0);
  await expect.element(row.getByText("One VPS")).toBeVisible();
  await expect.element(row.getByText("58%")).toBeVisible();
  await expect.element(row.getByText("Readers added context")).toBeVisible();
  // Liked on X already: the button shows it, and the count is X's, not one more.
  await expect
    .element(row.getByRole("button", { name: "Like" }))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(row.getByRole("button", { name: "Like" })).toHaveTextContent("120");
  // X counts quotes with reposts (4 + 1), and labels AI-made posts.
  await expect.element(row.getByRole("button", { name: "Repost" })).toHaveTextContent("5");
  await expect.element(row.getByText("Made with AI")).toBeVisible();
});

it("opens X's Repost / Quote popover, and Quote posts the comment over the quoted link through the session", async () => {
  const bridge = installFakeBridge();
  const creates: Array<DraftPatch> = [];
  await using screen = await render(
    <div style={{ height: 800, display: "flex" }}>
      <EngineSync />
      <Timeline surface="bookmarks" header={null} empty="Loading" onReopen={() => {}} />
    </div>,
    {
      service: {
        "settings.get": () => Effect.succeed({ ...settings, sessionPostingEnabled: true }),
        "compose.draftCreate": (patch) =>
          Effect.sync(() => {
            creates.push(patch);
            return draft("q1", "draft");
          }),
        "compose.postNow": ({ id }) => Effect.succeed(draft(id, "posted", { postIds: ["99"] })),
      },
    },
  );
  bridge.emitEngine(batch("Bookmarks", [post("40", "Ship the quote box")]));
  const row = screen.getByRole("article").first();
  // By keyboard throughout: Enter on the button and on the row is theirs, not the list's
  // "open the post".
  const repost = row.getByRole("button", { name: "Repost" });
  await expect.element(repost).toBeVisible();
  (repost.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("menuitem", { name: "Repost" })).toBeVisible();
  (page.getByRole("menuitem", { name: "Quote" }).element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");

  // The column's quote box opens over it, in a portal outside the rendered tree.
  const box = page.getByRole("dialog", { name: "Quote" });
  await expect.element(box.getByText("Ship the quote box")).toBeVisible();
  expect(screen.router?.state.location.pathname).toBe("/");
  await userEvent.fill(box.getByLabelText("Your comment"), "this is the way");
  await expect.element(box.getByRole("button", { name: "Post" })).toBeEnabled();
  // Tests load no CSS, so Base UI's backdrop covers the unstyled box: post by X's shortcut.
  await userEvent.keyboard("{Meta>}{Enter}{/Meta}");
  await expect
    .poll(() => creates)
    .toEqual([{ blocks: [{ text: "this is the way" }], quoteUrl: "https://x.com/theo/status/40" }]);
  await expect.element(box).not.toBeInTheDocument();
});

it("votes in an open poll through X's own radio, then shows the results with the vote counted", async () => {
  using _clock = fakeTimers({ now: NOW, shouldAdvanceTime: true });
  const bridge = installFakeBridge();
  const scripts: Array<string> = [];
  // The engine: X takes the vote and draws its results.
  registerXWebview({
    executeJavaScript: (code: string) => (scripts.push(code), Promise.resolve(true)),
  } as unknown as XWebview);
  markXReady();
  try {
    await using screen = await render(
      <div style={{ height: 800, display: "flex" }}>
        <EngineSync />
        <Timeline surface="likes" header={null} empty="Loading" onReopen={() => {}} />
      </div>,
      {
        service: {
          "settings.get": () => Effect.succeed({ ...settings, sessionPostingEnabled: true }),
        },
      },
    );
    bridge.emitEngine(
      batch("Likes", [
        post("50", "Tabs or spaces?", {
          poll: {
            choices: [
              { label: "Tabs", votes: 58 },
              { label: "Spaces", votes: 41 },
            ],
            endsAt: new Date(NOW + 49 * 3_600_000).toISOString(),
            final: false,
            voted: null,
          },
        }),
      ]),
    );
    const row = screen.getByRole("article").first();
    // Open and not voted: X's choices, no counts yet.
    await expect.element(row.getByText("100 votes", { exact: false })).not.toBeInTheDocument();
    await expect.element(row.getByText("99 votes · 2 days left")).toBeVisible();
    await row.getByRole("radio", { name: "Spaces" }).click();
    await expect.element(row.getByText("Spaces ✓")).toBeVisible();
    await expect.element(row.getByText("100 votes · 2 days left")).toBeVisible();
    await expect.element(row.getByText("42%")).toBeVisible();
    expect(scripts.some((s) => s.includes('"Spaces"') && s.includes("cardPoll"))).toBe(true);
    // The vote stayed on the list, not the post's own page.
    expect(screen.router?.state.location.pathname).toBe("/");
  } finally {
    registerXWebview(null);
  }
});

it("keeps a vote X took when the poll is drawn again, as a list does after scrolling", async () => {
  using _clock = fakeTimers({ now: NOW, shouldAdvanceTime: true });
  const poll = {
    choices: [
      { label: "Tabs", votes: 1 },
      { label: "Spaces", votes: 0 },
    ],
    endsAt: new Date(NOW + 49 * 3_600_000).toISOString(),
    final: false,
    voted: null,
  };
  const vote = () => Promise.resolve(true);
  await using screen = await render(<Poll key="a" postId="51" poll={poll} onVote={vote} />, {
    service: {},
  });
  await screen.getByRole("radio", { name: "Spaces" }).click();
  await expect.element(screen.getByText("Spaces ✓")).toBeVisible();
  // Every poll scrolled out of the virtualized list, long enough for unused state to go...
  await screen.rerender(<p>Elsewhere in the list</p>);
  await vi.advanceTimersByTimeAsync(200);
  // ...then the row scrolled back in, a new Poll.
  await screen.rerender(<Poll key="b" postId="51" poll={poll} onVote={vote} />);
  await expect.element(screen.getByText("Spaces ✓")).toBeVisible();
  expect(screen.getByRole("radio").elements()).toHaveLength(0);
});

it("sorts replies through X's own menu: Relevant, Recent, Likes, the open one checked", async () => {
  const picked: Array<string> = [];
  await using screen = await render(
    <ReplySort value="Relevance" onChange={(sort) => picked.push(sort)} />,
    { service: {} },
  );
  await screen.getByRole("button", { name: "Relevant" }).click();
  await expect.element(screen.getByText("Sort replies")).toBeVisible();
  const rows = screen.getByRole("menuitem");
  expect(rows.elements().map((r) => r.textContent)).toEqual(["Relevant", "Recent", "Likes"]);
  expect(rows.first().element().querySelector("svg")).not.toBeNull();
  await screen.getByRole("menuitem", { name: "Recent" }).click();
  expect(picked).toEqual(["Recency"]);
  await screen.rerender(<ReplySort value="Recency" onChange={() => {}} />);
  await expect.element(screen.getByRole("button", { name: "Recent" })).toBeVisible();
});

it("keeps a follow X took from its own post menu, as X's menu says afterwards", async () => {
  const bridge = installFakeBridge();
  // The engine: X's menu rows, and what pressing a row turns them into (X's own state).
  let rows = ["Follow @theo"];
  let afterPress = ["Unfollow @theo"];
  let pressed: unknown = { kind: "done", toast: null, undo: false };
  registerXWebview({
    getURL: () => "https://x.com/home",
    loadURL: () => Promise.resolve(),
    executeJavaScript: (code: string) => {
      if (code.includes("const labels")) return Promise.resolve(rows);
      if (!code.includes("item.click()")) return Promise.resolve(false);
      rows = afterPress;
      return Promise.resolve(pressed);
    },
  } as unknown as XWebview);
  markXReady();
  const asked = () =>
    (Reflect.get(window, "__xtendEngine") as () => { asked: ReadonlyMap<string, boolean> })().asked;
  const press = async (label: string) => {
    await row().getByRole("button", { name: "More" }).click();
    await screenRef!.getByRole("menuitem", { name: label }).click();
  };
  let screenRef: Awaited<ReturnType<typeof render>> | undefined;
  const row = () => screenRef!.getByRole("article").first();
  try {
    await using screen = await render(
      <div style={{ height: 800, display: "flex" }}>
        <EngineSync />
        <Timeline surface="likes" header={null} empty="Loading" onReopen={() => {}} />
      </div>,
      {
        service: {
          "settings.get": () => Effect.succeed({ ...settings, sessionPostingEnabled: true }),
        },
      },
    );
    screenRef = screen;
    bridge.emitEngine(batch("Likes", [post("60", "Shipping today")]));
    await press("Follow @theo");
    await expect.poll(() => asked().get("1")).toBe(true);

    // Unfollow asks in X's dialog; the user cancels, and X's menu still says Unfollow.
    afterPress = ["Unfollow @theo"];
    pressed = { kind: "over", path: "/home" };
    await press("Unfollow @theo");
    await expect.poll(() => asked().get("1"), { timeout: 5000 }).toBe(true);

    // X refuses an Unfollow without a dialog: its menu still says Unfollow, so nothing changes;
    // then it takes one, and its menu says Follow.
    pressed = { kind: "done", toast: "Something went wrong", undo: false };
    await press("Unfollow @theo");
    rows = ["Unfollow @theo"];
    afterPress = ["Follow @theo"];
    pressed = { kind: "done", toast: null, undo: false };
    await press("Unfollow @theo");
    await expect.poll(() => asked().get("1")).toBe(false);
  } finally {
    registerXWebview(null);
  }
});

it("keys act on the post under the keyboard through its own buttons, ahead of the app's letters", async () => {
  const bridge = installFakeBridge();
  // The store outlives each test; an earlier one left its own posts on Likes.
  updateEngine((s) => resetSurface(s, "likes"));
  const scripts: Array<string> = [];
  registerXWebview({
    getURL: () => "https://x.com/home",
    loadURL: () => Promise.resolve(),
    executeJavaScript: (code: string) => {
      scripts.push(code);
      return Promise.resolve(
        code.includes("item.click()")
          ? { kind: "done", toast: "You muted @theo", undo: true }
          : false,
      );
    },
  } as unknown as XWebview);
  markXReady();
  try {
    await using screen = await render(
      <div style={{ height: 800, display: "flex" }}>
        <ShellHotkeys />
        <EngineSync />
        <Timeline surface="likes" header={null} empty="Loading" onReopen={() => {}} />
        <textarea data-shortcut="reply" aria-label="Reply box" />
      </div>,
      {
        service: {
          "settings.get": () => Effect.succeed({ ...settings, sessionPostingEnabled: true }),
        },
      },
    );
    bridge.emitEngine(batch("Likes", [post("70", "Mute me")]));
    await expect.element(screen.getByText("Mute me")).toBeVisible();

    // L likes the post; the app's own L (Library) leaves it to the list.
    await userEvent.keyboard("l");
    await expect.poll(() => scripts.some((c) => c.includes('/status/70"]'))).toBe(true);
    expect(screen.router?.state.location.href).toBe("/");

    // U presses X's own "Mute @theo" row, as a click on it in the post's "..." does.
    await userEvent.keyboard("u");
    await expect
      .poll(() => scripts.some((c) => c.includes("item.click()") && c.includes('"Mute @theo"')))
      .toBe(true);

    // R opens the post with its reply box ready.
    await userEvent.keyboard("r");
    await expect.poll(() => screen.router?.state.location.href).toBe("/post/70?h=theo");
    await expect.element(screen.getByRole("textbox", { name: "Reply box" })).toHaveFocus();
  } finally {
    registerXWebview(null);
  }
});

it("opens X's Lists page of the account X is signed in to, not the one Settings names, once X names it", async () => {
  const bridge = installFakeBridge();
  const scripts: Array<string> = [];
  registerXWebview({
    executeJavaScript: (code: string) => (scripts.push(code), Promise.resolve(true)),
    getURL: () => "https://x.com/home",
    loadURL: (url: string) => (scripts.push(url), Promise.resolve()),
  } as unknown as XWebview);
  markXReady();
  try {
    const Lists = ListsRoute.options.component!;
    await using screen = await render(
      <>
        <EngineSync />
        <Suspense>
          <Lists />
        </Suspense>
      </>,
      {
        service: { "settings.get": () => Effect.succeed({ ...settings, handle: "someone_else" }) },
      },
    );
    // X's first load named no account: ⌘R loads Home, which names it, then the Lists open.
    await expect.element(screen.getByText("Loading your Lists from X.")).toBeVisible();
    refreshScreen();
    expect(scripts).toEqual(["https://x.com/home"]);
    bridge.emitEngine({
      ...batch("Viewer", []),
      viewer: { userId: "7", handle: "me", name: "Me", avatarUrl: null },
    });
    await expect.poll(() => scripts.some((s) => s.includes('"/me/lists"'))).toBe(true);
    expect(scripts.some((s) => s.includes("someone_else"))).toBe(false);
  } finally {
    registerXWebview(null);
  }
});

it("draws X's Lists page in X's order with X's Pin on Your Lists, and keeps a pin X took over a stale answer", async () => {
  const bridge = installFakeBridge();
  // X's page takes the Pin press and turns its button.
  registerXWebview({
    getURL: () => "https://x.com/me/lists",
    loadURL: () => Promise.resolve(),
    executeJavaScript: (code: string) =>
      Promise.resolve(
        code.includes("button.click()") ? { over: null, toast: null, label: "Unpin List" } : true,
      ),
  } as unknown as XWebview);
  markXReady();
  const list = (listId: string, name: string, group: string | null) => ({
    listId,
    name,
    description: "",
    members: 3,
    followers: 9,
    isPrivate: false,
    bannerUrl: null,
    owner: null,
    group,
  });
  const listsPage = (pinned: boolean) => ({
    ...batch("ListsManagementPageTimeline", []),
    lists: [
      { ...list("91", "Found on X", "Discover new Lists"), button: "follow" as const },
      { ...list("92", "Mine", "Your Lists"), button: "pin" as const, pinned },
    ],
  });
  try {
    const Lists = ListsRoute.options.component!;
    await using screen = await render(
      <>
        <EngineSync />
        <Suspense>
          <Lists />
        </Suspense>
      </>,
      {
        service: {
          "settings.get": () => Effect.succeed({ ...settings, sessionPostingEnabled: true }),
        },
      },
    );
    bridge.emitEngine({
      ...batch("Viewer", []),
      viewer: { userId: "7", handle: "me", name: "Me", avatarUrl: null },
    });
    // A List opened elsewhere is not on X's Lists page.
    bridge.emitEngine({
      ...batch("ListByRestId", []),
      lists: [list("93", "Opened elsewhere", null)],
    });
    bridge.emitEngine(listsPage(false));
    await expect.element(screen.getByText("Mine")).toBeVisible();
    expect(screen.getByText("Opened elsewhere").query()).toBeNull();
    // X draws its Pin on Your Lists only.
    expect(screen.getByRole("button", { name: "Pin List" }).all()).toHaveLength(1);
    await screen.getByRole("button", { name: "Pin List" }).click();
    await expect.element(screen.getByRole("button", { name: "Unpin List" })).toBeVisible();
    // X's Lists page answered again from before the press: X's Pin's word holds.
    bridge.emitEngine(listsPage(false));
    await expect.element(screen.getByRole("button", { name: "Unpin List" })).toBeVisible();
  } finally {
    registerXWebview(null);
  }
});

it("runs one of a Community header's presses at a time: Join waits while X takes Pin", async () => {
  // X's page holds the Pin press until the test lets it finish.
  let finish: (done: unknown) => void = () => {};
  registerXWebview({
    getURL: () => "https://x.com/i/communities/20",
    loadURL: () => Promise.resolve(),
    executeJavaScript: (code: string) =>
      code.includes("button.click()")
        ? new Promise((resolve) => (finish = resolve))
        : Promise.resolve(true),
  } as unknown as XWebview);
  markXReady();
  try {
    await using screen = await render(
      <CommunityHeader
        community={{
          communityId: "20",
          name: "C20",
          description: null,
          bannerUrl: null,
          members: 9,
          topic: null,
          rules: null,
          joinPolicy: "Open",
          role: "NonMember",
        }}
      />,
      {
        service: {
          "settings.get": () => Effect.succeed({ ...settings, sessionPostingEnabled: true }),
        },
      },
    );
    const join = screen.getByRole("button", { name: "Join C20" });
    await screen.getByRole("button", { name: "Pin Community" }).click();
    await expect.element(join).toBeDisabled();
    finish({ over: null, toast: null, label: "Unpin" });
    await expect.element(join).toBeEnabled();
  } finally {
    registerXWebview(null);
  }
});

/** The Community screen at `path`, under its route as the app declares it, its route loaded. */
const communityScreen = async (path: string) => {
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/communities/$id",
        validateSearch: CommunityRoute.options.validateSearch,
        component: CommunityRoute.options.component!,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  return render(
    <div style={{ height: 800, display: "flex" }}>
      <EngineSync />
      <RouterProvider router={router} />
    </div>,
    { router: false, service: {} },
  );
};

it("in a browser with no engine, a replayed Community opens on the list the replay holds", async () => {
  const bridge = installFakeBridge();
  const { batches } = synth().communities!;
  const id = batches.find((b) => b.op === "CommunityQuery")!.communities[0]!.communityId;
  // No x.com page answers here.
  await using screen = await communityScreen(`/communities/${id}`);
  for (const b of batches) bridge.emitEngine(b);
  const top = batches.find(
    (b) => b.op === "CommunityTweetsTimeline" && b.key === `community:${id}`,
  )!;
  await expect.element(screen.getByText(top.posts[0]!.text)).toBeVisible();
  await expect
    .element(screen.getByRole("tab", { name: "Top" }))
    .toHaveAttribute("aria-selected", "true");
});

it("in the browser alone, says free posting needs the desktop and carries a poll to Compose as a draft", async () => {
  const creates: Array<DraftPatch> = [];
  await using screen = await render(<HomeComposer />, {
    service: {
      "settings.get": () => Effect.succeed({ ...settings, sessionPostingEnabled: true }),
      "compose.draftCreate": (patch) =>
        Effect.sync(() => {
          creates.push(patch);
          return draft("h1", "draft");
        }),
    },
  });
  await expect.element(screen.getByText("posting free needs the desktop app")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Emoji" })).not.toBeInTheDocument();
  await userEvent.fill(screen.getByLabelText("Post text"), "Ship it?");
  await userEvent.click(screen.getByRole("button", { name: "Poll" }));
  await userEvent.fill(screen.getByPlaceholder("Choice 1"), "yes");
  await userEvent.fill(screen.getByPlaceholder("Choice 2"), "no");
  await userEvent.click(screen.getByRole("button", { name: "Continue in Compose" }));
  await expect.poll(() => screen.router?.state.location.href).toBe("/compose?draft=h1");
  expect(creates).toEqual([
    {
      blocks: [{ text: "Ship it?" }],
      quoteUrl: null,
      poll: { options: ["yes", "no"], durationMinutes: 1440 },
    },
  ]);
});

it("loads new posts as X does: waiting ones show at once, and X loads again only when none wait", async () => {
  // Past any clock an earlier test refreshed at, so its refresh floor does not hold this one.
  const later = Date.parse("2099-01-01T00:00:00.000Z");
  using _clock = fakeTimers({ now: later, shouldAdvanceTime: true });
  const bridge = installFakeBridge();
  // The store outlives each test; earlier ones left their own posts on Following.
  updateEngine((s) => resetSurface(s, "following"));
  let loads = 0;
  await using screen = await render(
    <div style={{ height: 800, display: "flex" }}>
      <EngineSync />
      <Timeline surface="following" header={null} empty="Loading" onReopen={() => loads++} />
    </div>,
    { service: {} },
  );
  bridge.emitEngine({ ...batch("HomeLatestTimeline", [post("1", "Older")]), top: "t1" });
  await expect.element(screen.getByText("Older")).toBeVisible();
  bridge.emitEngine({
    ...batch("HomeLatestTimeline", [post("2", "Newer")]),
    cursor: "t1",
    top: "t2",
  });
  await expect.element(screen.getByRole("button", { name: "Show 1 post" })).toBeVisible();

  // ".", X's own key: the waiting post shows, nothing is fetched.
  await userEvent.keyboard(".");
  await expect.element(screen.getByText("Newer")).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Show 1 post" })).not.toBeInTheDocument();
  expect(loads).toBe(0);

  // With none waiting, X loads the page again.
  vi.setSystemTime(later + 5_000);
  loadNewPosts();
  expect(loads).toBe(1);
});

it("lands where it was left on a list opened again in the same screen, as Back to a query or tab does", async () => {
  const bridge = installFakeBridge();
  updateEngine((s) => resetSurface(resetSurface(s, "following"), "forYou"));
  const many = (prefix: string) =>
    Array.from({ length: 30 }, (_, i) => post(`${prefix}${i}`, `${prefix} post ${i}`));
  const list = (surface: "following" | "forYou") => (
    <div style={{ height: 600, display: "flex" }}>
      <EngineSync />
      <Timeline surface={surface} header={null} empty="Loading" keepPlace onReopen={() => {}} />
    </div>
  );
  await using screen = await render(list("following"), { service: {} });
  bridge.emitEngine(batch("HomeLatestTimeline", many("f")));
  bridge.emitEngine(batch("HomeTimeline", many("y")));
  await expect.element(screen.getByText("f post 0", { exact: true })).toBeVisible();
  const scroller = document.querySelector<HTMLElement>("[data-virtuoso-scroller]")!;
  // This file loads no stylesheet; the column's scroller needs its own two rules to scroll.
  Object.assign(scroller.style, { height: "600px", overflowY: "auto" });
  scroller.scrollTo({ top: 1500, behavior: "instant" });
  await expect.element(screen.getByText("f post 3", { exact: true })).toBeInTheDocument();
  const left = scroller.scrollTop;

  await screen.rerender(list("forYou"));
  scroller.scrollTo({ top: 0, behavior: "instant" });
  await expect.element(screen.getByText("y post 0", { exact: true })).toBeVisible();
  await screen.rerender(list("following"));
  await expect.poll(() => scroller.scrollTop).toBe(left);
});

it("shows X's ads with X's Ad label, and leaves them out once Settings hides promoted posts", async () => {
  for (const hidePromoted of [false, true]) {
    const bridge = installFakeBridge();
    // The store outlives each test: newer posts on a list already holding some wait behind the pill.
    updateEngine((s) => resetSurface(s, "forYou"));
    await using screen = await render(
      <div style={{ height: 800, display: "flex" }}>
        <EngineSync />
        <Timeline surface="forYou" header={null} empty="Loading" onReopen={() => {}} />
      </div>,
      { service: { "settings.get": () => Effect.succeed({ ...settings, hidePromoted }) } },
    );
    bridge.emitEngine(
      batch("HomeTimeline", [
        post("1", "Ship it on Friday"),
        post("2", "One dashboard for every deploy", { isPromoted: true }),
        post("3", "Retro notes"),
      ]),
    );
    await expect.element(screen.getByText("Retro notes")).toBeVisible();
    if (hidePromoted) {
      await expect
        .element(screen.getByText("One dashboard for every deploy"))
        .not.toBeInTheDocument();
    } else {
      const ad = screen.getByRole("article").filter({ hasText: "One dashboard for every deploy" });
      await expect.element(ad.getByText("Ad", { exact: true })).toBeVisible();
    }
  }
});

it("says when X rate-limits the account and when lists load more, and stops saying it once that passes", async () => {
  const bridge = installFakeBridge();
  await using screen = await render(
    <div style={{ height: 800, display: "flex" }}>
      <EngineSync />
      <Timeline surface="following" header={null} empty="Loading" onReopen={() => {}} />
    </div>,
    { service: {} },
  );
  // Far off and long past, so the test reads no clock.
  const until = new Date("2999-01-01T10:07:00.000Z");
  bridge.emitEngine({ ...batch("HomeLatestTimeline", []), rateLimitedUntil: until.toISOString() });
  const at = until.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent(`X is limiting this account's requests. Lists load more after ${at}.`);
  bridge.emitEngine({
    ...batch("HomeLatestTimeline", []),
    rateLimitedUntil: "2000-01-01T00:00:00.000Z",
  });
  await expect.element(screen.getByRole("status")).not.toBeInTheDocument();
});
