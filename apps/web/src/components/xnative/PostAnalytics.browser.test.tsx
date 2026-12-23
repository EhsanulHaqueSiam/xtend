import * as Effect from "effect/Effect";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { installFakeBridge } from "../../../test/fakeBridge";
import { settings } from "../../../test/fixtures";
import { render } from "../../../test/render";
import { markXReady, registerXWebview, type XWebview } from "../../state/x";
import { EngineSync } from "./EngineSync";
import { synth } from "./engineFixtures";
import { PostAnalytics } from "./PostAnalytics";
import { Timeline } from "./Timeline";

const { home, analytics, accountAnalytics } = synth();
const [profile, activity] = analytics!.batches;
const yours = profile!.posts[0]!;
const postPage = (op: string) => accountAnalytics!.batches.find((b) => b.op === op)!;

it("draws your post, then X's Post Analytics in X's order and words, without the Follows X counts, and link clicks only for a post with a link", async () => {
  const bridge = installFakeBridge();
  await using screen = await render(
    <>
      <EngineSync />
      <PostAnalytics postId={yours.postId} onReopen={() => {}} />
    </>,
    { service: {} },
  );
  await expect.element(screen.getByText("Loading the post's analytics from X.")).toBeVisible();
  bridge.emitEngine(profile!);
  bridge.emitEngine(activity!);
  await expect.element(screen.getByText(yours.text)).toBeVisible();
  const drawn = () =>
    Array.from(screen.container.querySelectorAll("dl > div"), (d) => [
      d.querySelector("dt")?.textContent,
      d.querySelector("dd")?.textContent,
    ]);
  await expect.poll(drawn).toEqual([
    ["Impressions", "48,210"],
    ["Engagements", "1,380"],
    ["Detail expands", "214"],
    ["Profile visits", "96"],
  ]);
  bridge.emitEngine({
    ...profile!,
    posts: [{ ...yours, text: `${yours.text} https://example.com/launch` }],
  });
  await expect.poll(() => drawn().at(-1)).toEqual(["Link clicks", "0"]);
});

it("from Analyze, draws the post's page of X's account analytics: its totals, its last hour by the minute, and who engaged", async () => {
  const bridge = installFakeBridge();
  await using screen = await render(
    <div className="@container">
      <EngineSync />
      <PostAnalytics postId={yours.postId} account onReopen={() => {}} />
    </div>,
    { service: {} },
  );
  const tile = (label: string) =>
    screen.container.querySelector(`[data-x-tile="${label}"]`)?.textContent;
  const shares = (title: string) =>
    Array.from(
      [...screen.container.querySelectorAll("section")]
        .find((s) => s.querySelector("h2")?.textContent === title)
        ?.querySelectorAll("li") ?? [],
      (li) => li.textContent,
    );
  await expect.element(screen.getByText("Loading the post's analytics from X.")).toBeVisible();
  bridge.emitEngine(postPage("postDetailsProviderMetricsTotalQuery"));
  await expect.poll(() => tile("Impressions")).toBe("Impressions48,210");
  // X's rate is its engagements over its impressions.
  expect([tile("Reposts"), tile("Engagement rate"), tile("New follows")]).toEqual([
    "Reposts77",
    "Engagement rate2.9%",
    "New follows7",
  ]);
  await expect.element(screen.getByText("Loading the last hour from X.")).toBeVisible();

  // X's minutes, the hour up to the end X asked for; X asks again every ten seconds.
  bridge.emitEngine(postPage("postDetailsProviderRealtimeDataQuery"));
  bridge.emitEngine(postPage("postDetailsProviderAudienceQuery"));
  await expect.element(screen.getByRole("slider")).toHaveAttribute("aria-valuemax", "60");
  await expect
    .poll(() => shares("Gender"))
    .toEqual(["Male62.3%", "Female37.7%", "Not specified0.0%"]);
  expect(shares("Country")).toEqual(["United States64.3%", "United Kingdom35.7%"]);

  // Likes: none in the hour or the breakdown.
  await userEvent.click(screen.getByRole("button", { name: "Metric: Impressions" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Likes" }));
  await expect.element(screen.getByRole("heading", { name: "LikesLast hour" })).toBeVisible();
  expect(shares("Gender")).toEqual([]);
});

it("opens Post Analytics from your own post's views and X's ... row without pressing X, by the account X's nav names, and others' views still open the post", async () => {
  const bridge = installFakeBridge();
  // X's "..." for your own post; any press of X's row would run a script that clicks it.
  const scripts: Array<string> = [];
  registerXWebview({
    getURL: () => "https://x.com/home",
    loadURL: () => Promise.resolve(),
    executeJavaScript: (code: string) => {
      scripts.push(code);
      return Promise.resolve(
        code.includes("const labels") ? ["Delete", "View post analytics"] : false,
      );
    },
  } as unknown as XWebview);
  markXReady();
  try {
    await using screen = await render(
      <div style={{ height: 800, display: "flex" }}>
        <EngineSync />
        <Timeline surface="following" header={null} empty="Loading" onReopen={() => {}} />
      </div>,
      { service: { "settings.get": () => Effect.succeed(settings) } },
    );
    const following = home!.batches.find((b) => b.op === "HomeLatestTimeline")!;
    // Someone else's post, its handle in another case than X's nav writes it.
    const first = following.posts[0]!;
    const theirs = {
      ...first,
      author: { ...first.author, handle: first.author.handle.toUpperCase() },
    };
    // X's nav names the signed-in account by handle alone; X may never make its Viewer call.
    const navViewer = (handle: string) => ({
      ...home!.batches.find((b) => b.op === "Viewer")!,
      op: "ViewerFromNav",
      viewer: { userId: null, handle, name: null, avatarUrl: null },
    });
    bridge.emitEngine(navViewer(yours.author.handle));
    bridge.emitEngine({
      ...following,
      posts: [yours, theirs],
      order: [yours.postId, theirs.postId],
    });
    const [own, other] = [screen.getByRole("article").nth(0), screen.getByRole("article").nth(1)];
    const at = () => screen.router!.state.location.href;
    const analyticsHref = `/post/${yours.postId}/analytics?h=${yours.author.handle}`;

    await other.getByRole("button", { name: "Views", exact: true }).click();
    await expect.poll(at).toBe(`/post/${theirs.postId}?h=${theirs.author.handle}`);

    await own.getByRole("button", { name: "View post analytics" }).click();
    await expect.poll(at).toBe(analyticsHref);

    await screen.router!.navigate({ to: "/" });
    await own.getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "View post analytics" }).click();
    await expect.poll(at).toBe(analyticsHref);
    expect(scripts.some((s) => s.includes("item.click()"))).toBe(false);

    // Signed in to the other account now: its post is the user's own, and yours is not.
    bridge.emitEngine(navViewer(first.author.handle));
    await expect.element(other.getByRole("button", { name: "View post analytics" })).toBeVisible();
    await own.getByRole("button", { name: "Views", exact: true }).click();
    await expect.poll(at).toBe(`/post/${yours.postId}?h=${yours.author.handle}`);
  } finally {
    registerXWebview(null);
  }
});
