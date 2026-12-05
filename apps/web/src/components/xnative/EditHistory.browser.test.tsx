import * as Effect from "effect/Effect";
import { expect, it } from "vite-plus/test";

import { installFakeBridge } from "../../../test/fakeBridge";
import { settings } from "../../../test/fixtures";
import { render } from "../../../test/render";
import { EditHistory } from "./EditHistory";
import { EngineSync } from "./EngineSync";
import { synth } from "./engineFixtures";
import { XColumn } from "./XColumn";

const { post: thread } = synth();
const detail = thread!.batches.find((b) => b.op === "TweetDetail")!;
const base = detail.posts[0]!;
const [first, second] = ["900000000101", "900000000102"];
const version = (postId: string, text: string) => ({
  ...base,
  postId,
  text,
  edits: [first, second],
});

it("lists X's versions of an edited post newest first, and each one's Last edited opens it", async () => {
  const bridge = installFakeBridge();
  await using screen = await render(
    <div style={{ height: 800, display: "flex" }}>
      <EngineSync />
      <XColumn header={null}>
        <EditHistory postId={second} onReopen={() => {}} />
      </XColumn>
    </div>,
    { service: { "settings.get": () => Effect.succeed(settings) } },
  );
  await expect.element(screen.getByText("Loading history")).toBeVisible();
  // X's answer in another order than newest first: the post's own edit chain decides.
  bridge.emitEngine({
    ...detail,
    op: "TweetEditHistory",
    key: second,
    cursor: null,
    top: null,
    bottom: null,
    posts: [version(first, "First take."), version(second, "Second take.")],
    order: [first, second],
  });
  await expect.element(screen.getByText("Second take.")).toBeVisible();
  const ids = () => Array.from(screen.container.querySelectorAll("article"), (a) => a.dataset.post);
  await expect.poll(ids).toEqual([second, first]);

  await screen
    .getByRole("article")
    .nth(1)
    .getByText(/^Last edited /)
    .click();
  await expect
    .poll(() => screen.router!.state.location.href)
    .toBe(`/post/${second}/history?h=${base.author.handle}`);
});
