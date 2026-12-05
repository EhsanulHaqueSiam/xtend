import type { EngineBatch, EnginePost } from "@xtend/contracts";
import { expect, it } from "vite-plus/test";

import { installFakeBridge } from "../../../test/fakeBridge";
import { render } from "../../../test/render";
import { EngineSync } from "./EngineSync";
import { Timeline } from "./Timeline";

const post = (
  postId: string,
  handle: string,
  conversation: EnginePost["conversation"],
): EnginePost => ({
  postId,
  author: { userId: `u-${handle}`, handle, name: handle, followers: 10, verified: false },
  text: `post ${postId}`,
  createdAt: "2026-10-31T08:00:00.000Z",
  isReply: conversation !== null && conversation.index > 0,
  isRepost: false,
  isPromoted: false,
  hasMedia: false,
  hasLink: false,
  metrics: { views: 10, likes: 1, reposts: 0, replies: 0, quotes: 0, bookmarks: 0 },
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
  conversation,
  edits: [],
  editsRemaining: null,
  editableUntil: null,
  aiGenerated: false,
  translation: null,
});

const timeline = (posts: ReadonlyArray<EnginePost>): EngineBatch => ({
  op: "HomeLatestTimeline",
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

it("ends a self-thread X groups with Show this thread, opening its first post, and a reply chain without one", async () => {
  const bridge = installFakeBridge();
  await using screen = await render(
    <div style={{ height: 1200, display: "flex" }}>
      <EngineSync />
      <Timeline surface="following" header={null} empty="Loading" onReopen={() => {}} />
    </div>,
    { service: {} },
  );
  const thread = (index: number) => ({ id: "home-conversation-1", index, size: 2 });
  const replies = (index: number) => ({ id: "home-conversation-2", index, size: 2 });
  bridge.emitEngine(
    timeline([
      post("11", "ann", thread(0)),
      post("12", "ann", thread(1)),
      post("21", "bob", replies(0)),
      post("22", "cat", replies(1)),
      post("31", "dan", null),
    ]),
  );
  await expect.element(screen.getByText("post 31")).toBeVisible();
  const links = screen.getByRole("button", { name: "Show this thread" });
  expect(links.elements()).toHaveLength(1);
  // It sits under the thread's last post, before the next one.
  const last = screen.getByText("post 12").element().closest("article")!;
  expect(
    last.compareDocumentPosition(links.element()) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  await links.click();
  await expect.poll(() => screen.router?.state.location.href).toBe("/post/11?h=ann");
});
