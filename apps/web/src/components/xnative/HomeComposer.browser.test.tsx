import {
  ComposeError,
  type DraftPatch,
  type EngineGif,
  type EngineUser,
  MEDIA_UPLOAD_MAX_BYTES,
} from "@xtend/contracts";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { installFakeBridge } from "../../../test/fakeBridge";
import type { FakeService } from "../../../test/fakeService";

// Inside the desktop app (macOS) with session actions on: the box posts free through the session.
// Everything that reads isElectron loads after the bridge exists.
const bridge = installFakeBridge();
const { draft, quoting, rates, settings } = await import("../../../test/fixtures");
const { fakeTimers, render } = await import("../../../test/render");
const { usd } = await import("../../state/costs");
const { EngineSync } = await import("./EngineSync");
const { HomeComposer } = await import("./HomeComposer");
const { markXReady, registerXWebview } = await import("../../state/x");
const { emptyEngine, updateEngine } = await import("../../state/engine");

const person = (handle: string, followers: number, youFollow: boolean) =>
  ({
    userId: handle,
    handle,
    name: handle,
    avatarUrl: null,
    verified: false,
    followers,
    youFollow,
  }) as EngineUser;

/** One engine response carrying only people, as the capture sends a profile's. */
const people = {
  op: "UserByScreenName",
  key: null,
  cursor: null,
  top: null,
  bottom: null,
  posts: [],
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
};

/** The handles the mention list offers, top first. */
const handles = () =>
  Array.from(
    document.querySelectorAll('[role="option"] span span:last-child'),
    (e) => e.textContent,
  );

/**
 * The service behind the box: what it was asked to create, attach, delete and post. Files named
 * in `failing` fail to upload; `posted` holds Post now until the test settles it.
 */
const setup = ({
  failing = [],
  posted = Promise.resolve(),
}: { failing?: ReadonlyArray<string>; posted?: Promise<void> } = {}) => {
  const log: Array<string> = [];
  const creates: Array<DraftPatch> = [];
  const service: FakeService = {
    "costs.quote": quoting(),
    "compose.draftDelete": ({ id }) => Effect.sync(() => void log.push(`delete ${id}`)),
    "settings.get": () => Effect.succeed({ ...settings, sessionPostingEnabled: true }),
    "compose.draftCreate": (patch) =>
      Effect.sync(() => {
        creates.push(patch);
        return draft("h1", "draft");
      }),
    "compose.mediaAdd": (input) =>
      failing.includes(input.name)
        ? Effect.fail(new ComposeError({ operation: "mediaAdd", detail: "disk full" }))
        : Effect.sync(() => {
            log.push(`media ${input.draftId} ${input.kind} ${input.name}`);
            return draft("h1", "draft");
          }),
    "compose.postNow": (input) =>
      Effect.promise(() => posted).pipe(
        Effect.map(() => {
          const gif = input.gif === undefined ? "" : ` gif=${input.gif.query}:${input.gif.id}`;
          const to =
            input.community === undefined
              ? ""
              : ` community=${input.community.id} share=${String(input.community.shareWithFollowers)}`;
          log.push(`post ${input.id} sessionOnly=${String(input.sessionOnly)}${gif}${to}`);
          return draft(input.id, "posted", { postIds: ["99"] });
        }),
      ),
  };
  return { log, creates, service };
};

it("posts a poll only verified accounts can answer, with a mention picked by keyboard", async () => {
  const { log, creates, service } = setup();
  await using screen = await render(
    <>
      <EngineSync />
      <HomeComposer />
    </>,
    { service },
  );
  bridge.emitEngine({
    ...people,
    users: [person("theo_b", 50, true), person("thalia", 9000, false), person("zed", 10, true)],
  });
  const box = screen.getByLabelText("Post text");
  await userEvent.click(box);
  await userEvent.keyboard("Which @th");
  // Followed first; the second suggestion by arrow key.
  await expect.poll(handles).toEqual(["@theo_b", "@thalia"]);
  await userEvent.keyboard("{ArrowDown}{Enter}?");
  await expect.element(box).toHaveValue("Which @thalia ?");

  await userEvent.click(screen.getByRole("button", { name: "Poll" }));
  await expect.element(screen.getByRole("button", { name: "Media" })).toBeDisabled();
  await userEvent.fill(screen.getByPlaceholder("Choice 1"), "tea");
  await userEvent.fill(screen.getByPlaceholder("Choice 2"), "coffee");
  await userEvent.click(screen.getByRole("button", { name: "Add a choice" }));
  await userEvent.click(screen.getByRole("button", { name: "Remove choice 3" }));

  // As on X: a radio group in a popover, which stays open after the pick.
  await userEvent.click(screen.getByRole("button", { name: "Everyone can reply" }));
  const rows = page.getByRole("radiogroup", { name: "Who can reply?" });
  await expect.element(rows.getByRole("radio", { name: "Everyone" })).toBeChecked();
  await userEvent.click(rows.getByRole("radio", { name: "Verified accounts" }));
  await expect.element(rows.getByRole("radio", { name: "Verified accounts" })).toBeChecked();
  await userEvent.keyboard("{Escape}");
  await expect.element(rows).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "Only Verified accounts can reply" }))
    .toBeVisible();

  await userEvent.click(screen.getByRole("button", { name: "Post", exact: true }));
  await expect.poll(() => log).toEqual(["post h1 sessionOnly=true"]);
  expect(creates).toEqual([
    {
      blocks: [{ text: "Which @thalia ?" }],
      quoteUrl: null,
      replySettings: "verified",
      poll: { options: ["tea", "coffee"], durationMinutes: 1440 },
    },
  ]);
  // Posted, the box starts over: no poll, everyone can reply again.
  await expect.element(box).toHaveValue("");
  await expect.element(screen.getByPlaceholder("Choice 1")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "Everyone can reply" })).toBeVisible();
});

it("previews picked media with remove, sends it through mediaAdd, and opens the OS emoji panel", async () => {
  const { log, creates, service } = setup();
  await using screen = await render(<HomeComposer />, { service });
  const files = screen.getByLabelText("Media files");

  await userEvent.upload(files, png("a.png"));
  await expect.element(screen.getByRole("button", { name: "Poll" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Remove a.png" }));
  await expect
    .element(screen.getByRole("list", { name: "Attached media" }))
    .not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "Poll" })).toBeEnabled();

  await userEvent.upload(files, png("b.png"));
  await userEvent.click(screen.getByRole("button", { name: "Emoji" }));
  expect(bridge.calls).toContain("emoji panel");
  await expect.element(screen.getByLabelText("Post text")).toHaveFocus();

  await userEvent.click(screen.getByRole("button", { name: "Post", exact: true }));
  await expect.poll(() => log).toEqual(["media h1 image b.png", "post h1 sessionOnly=true"]);
  expect(creates).toEqual([{ blocks: [{ text: "" }], quoteUrl: null }]);
});

const png = (name: string) =>
  new File([new Uint8Array([137, 80, 78, 71])], name, { type: "image/png" });

it("replaces the whole mention around the caret, not just what is before it", async () => {
  const { service } = setup();
  await using screen = await render(
    <>
      <EngineSync />
      <HomeComposer />
    </>,
    { service },
  );
  bridge.emitEngine({ ...people, users: [person("theo_b", 50, true)] });
  const box = screen.getByLabelText("Post text");
  await userEvent.click(box);
  // The caret after "@the": "o" is the rest of the mention.
  await userEvent.keyboard("hi @theo{ArrowLeft}");
  await expect.poll(handles).toEqual(["@theo_b"]);
  await userEvent.keyboard("{Enter}");
  await expect.element(box).toHaveValue("hi @theo_b ");
});

it("deletes the draft a failed upload left, so a retry starts clean", async () => {
  const { log, service } = setup({ failing: ["b.png"] });
  await using screen = await render(<HomeComposer />, { service });
  await userEvent.upload(screen.getByLabelText("Media files"), [png("a.png"), png("b.png")]);
  await userEvent.click(screen.getByRole("button", { name: "Post", exact: true }));
  await expect.poll(() => log).toEqual(["media h1 image a.png", "delete h1"]);
  // Both stay in the box for the retry.
  await expect.element(screen.getByRole("button", { name: "Remove b.png" })).toBeVisible();
});

it("deletes the draft and frees the box when a picked file can no longer be read", async () => {
  const { log, service } = setup();
  await using screen = await render(<HomeComposer />, { service });
  await userEvent.upload(screen.getByLabelText("Media files"), [png("a.png"), png("b.png")]);
  // The second file changed on disk after it was picked.
  const read = FileReader.prototype.readAsDataURL;
  using _read = vi.spyOn(FileReader.prototype, "readAsDataURL").mockImplementation(function (
    this: FileReader,
    file: Blob,
  ) {
    if (file instanceof File && file.name === "b.png")
      queueMicrotask(() => this.dispatchEvent(new ProgressEvent("error")));
    else read.call(this, file);
  });
  await userEvent.click(screen.getByRole("button", { name: "Post", exact: true }));
  await expect.poll(() => log).toEqual(["media h1 image a.png", "delete h1"]);
  await expect.element(screen.getByLabelText("Post text")).toBeEnabled();
});

it("freezes the box while Post sends, so nothing added or handed off meanwhile is lost", async () => {
  let release = () => {};
  const posted = new Promise<void>((resolve) => (release = resolve));
  const { log, service } = setup({ posted });
  await using screen = await render(<HomeComposer />, { service });
  // Focused once, as on X, so the reply row is there too.
  await userEvent.click(screen.getByLabelText("Post text"));
  await userEvent.upload(screen.getByLabelText("Media files"), png("a.png"));
  await userEvent.click(screen.getByRole("button", { name: "Post", exact: true }));
  for (const name of [
    "Media",
    "Poll",
    "Emoji",
    "Schedule",
    "Add another post",
    "Remove a.png",
    "Everyone can reply",
  ])
    await expect.element(screen.getByRole("button", { name })).toBeDisabled();
  await expect.element(screen.getByLabelText("Post text")).toBeDisabled();
  release();
  await expect.poll(() => log).toEqual(["media h1 image a.png", "post h1 sessionOnly=true"]);
  await expect.element(screen.getByLabelText("Post text")).toBeEnabled();
});

it("builds a thread in Home and sends all remaining posts in one session-only request", async () => {
  const { log, creates, service } = setup();
  await using screen = await render(<HomeComposer />, { service });
  const add = screen.getByRole("button", { name: "Add another post" });
  await expect.element(add).toBeDisabled();
  await userEvent.fill(screen.getByLabelText("Post text"), "First post");
  await userEvent.click(add);
  const second = screen.getByLabelText("Post 2 text");
  await expect.element(second).toHaveFocus();
  const send = screen.getByRole("button", { name: "Post all", exact: true });
  await expect.element(send).toBeDisabled();
  await userEvent.fill(second, " Second post ");
  await userEvent.click(add);
  await userEvent.fill(screen.getByLabelText("Post 3 text"), "Discard this post");
  await userEvent.click(screen.getByRole("button", { name: "Remove post 3" }));
  await userEvent.click(send);
  await expect.poll(() => log).toEqual(["post h1 sessionOnly=true"]);
  expect(creates).toEqual([
    { blocks: [{ text: "First post" }, { text: "Second post" }], quoteUrl: null },
  ]);
  await expect.element(second).not.toBeInTheDocument();
});

it("shows the full API price before scheduling a thread in the account's time zone", async () => {
  const { log, creates, service } = setup();
  await using screen = await render(<HomeComposer />, {
    service: {
      ...service,
      "settings.get": () => Effect.succeed({ ...settings, timeZone: "Asia/Dhaka" }),
      "plan.schedule": ({ id, at }) =>
        Effect.sync(() => {
          log.push(`schedule ${id} ${at}`);
          return draft(id, "queued", { scheduledAt: at });
        }),
    },
  });
  using _time = fakeTimers({ now: new Date("2026-12-01T00:00:00Z"), shouldAdvanceTime: true });
  await userEvent.fill(screen.getByLabelText("Post text"), "First post");
  await userEvent.click(screen.getByRole("button", { name: "Add another post" }));
  await userEvent.fill(screen.getByLabelText("Post 2 text"), "https://example.com Second post");
  await userEvent.click(screen.getByRole("button", { name: "Schedule", exact: true }));
  const date = page.getByLabelText("Date", { exact: true });
  const time = page.getByLabelText("Time", { exact: true });
  const confirm = page.getByRole("button", { name: /Confirm.*\$/ });
  await expect.element(page.getByText("Asia/Dhaka")).toBeVisible();
  await expect.element(confirm).toHaveTextContent(`Confirm${usd(rates.post + rates.postWithLink)}`);
  await userEvent.fill(date, "2026-11-30");
  await userEvent.fill(time, "09:30");
  await expect.element(confirm).toBeDisabled();
  expect(log).toEqual([]);
  expect(creates).toEqual([]);
  await userEvent.fill(date, "2026-12-02");
  await expect.element(page.getByText("Will send on Dec 2, 2026, 9:30 AM")).toBeVisible();
  await userEvent.click(confirm);
  await expect.poll(() => log).toEqual(["schedule h1 2026-12-02T03:30:00.000Z"]);
  expect(creates[0]?.blocks).toEqual([
    { text: "First post" },
    { text: "https://example.com Second post" },
  ]);
  await expect.element(screen.getByLabelText("Post text")).toHaveValue("");
  expect(screen.router?.state.location.pathname).toBe("/");
});

it("schedules a post with media at a price that covers its upload, unless the X API would refuse a file", async () => {
  const { log, service } = setup();
  await using screen = await render(<HomeComposer />, {
    service: {
      ...service,
      "settings.get": () => Effect.succeed({ ...settings, timeZone: "Asia/Dhaka" }),
      "plan.schedule": ({ id, at }) =>
        Effect.sync(() => {
          log.push(`schedule ${id} ${at}`);
          return draft(id, "queued", { scheduledAt: at });
        }),
    },
  });
  using _time = fakeTimers({ now: new Date("2026-12-01T00:00:00Z"), shouldAdvanceTime: true });
  const files = screen.getByLabelText("Media files");
  const schedule = screen.getByRole("button", { name: "Schedule", exact: true });
  await userEvent.fill(screen.getByLabelText("Post text"), "With a photo");
  const big = new File([new Uint8Array(MEDIA_UPLOAD_MAX_BYTES + 1)], "big.png", {
    type: "image/png",
  });
  await userEvent.upload(files, [png("a.png"), big]);
  await userEvent.click(schedule);
  await expect.element(page.getByText(/takes images up to 5 MB/)).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Confirm" })).toBeDisabled();
  await userEvent.click(page.getByRole("button", { name: "Cancel" }));

  await userEvent.click(screen.getByRole("button", { name: "Remove big.png" }));
  await userEvent.click(schedule);
  const confirm = page.getByRole("button", { name: /Confirm.*\$/ });
  await expect.element(confirm).toHaveTextContent(`Confirm${usd(rates.post + rates.mediaUpload)}`);
  await userEvent.fill(page.getByLabelText("Date", { exact: true }), "2026-12-02");
  await userEvent.fill(page.getByLabelText("Time", { exact: true }), "09:30");
  expect(log).toEqual([]);
  await userEvent.click(confirm);
  await expect
    .poll(() => log)
    .toEqual(["media h1 image a.png", "schedule h1 2026-12-02T03:30:00.000Z"]);
  await expect
    .element(screen.getByRole("list", { name: "Attached media" }))
    .not.toBeInTheDocument();
});

it("frees picked files when the box goes away with them", async () => {
  const { service } = setup();
  await using screen = await render(<HomeComposer />, { service });
  await userEvent.upload(screen.getByLabelText("Media files"), png("a.png"));
  const url = screen.container.querySelector("img")?.getAttribute("src");
  expect(url).toMatch(/^blob:/);
  using revoke = vi.spyOn(URL, "revokeObjectURL");
  await screen.unmount();
  expect(revoke).toHaveBeenCalledWith(url);
});

it("picks a GIF from X's own search in the engine and posts it free, leaving X's search on close", async () => {
  const { log, creates, service } = setup();
  // The engine: each script X's page would run, answered as X's search showing. X's Back, which
  // leaves the search, finishes when the test says.
  const scripts: Array<string> = [];
  let leave = () => {};
  const left = new Promise<boolean>((resolve) => (leave = () => resolve(true)));
  registerXWebview({
    executeJavaScript: (code: string) => (
      scripts.push(code),
      code.includes("app-bar-back") ? left : Promise.resolve(true)
    ),
  } as unknown as Parameters<typeof registerXWebview>[0]);
  markXReady();
  try {
    await using screen = await render(
      <>
        <EngineSync />
        <HomeComposer />
      </>,
      { service },
    );
    await userEvent.click(screen.getByRole("button", { name: "GIF" }));
    const picker = page.getByRole("dialog", { name: "Choose a GIF" });
    await expect.poll(() => scripts.some((s) => s.includes("gifSearchButton"))).toBe(true);
    await userEvent.fill(picker.getByPlaceholder("Search for GIFs"), "cat");
    await expect.element(picker.getByText("Loading from X")).toBeVisible();
    expect(scripts.at(-1)).toContain('"cat"');

    const gif = (id: string, altText: string | null): EngineGif => ({
      id,
      altText,
      url: `data:image/gif;base64,R0lGODlhAQABAAAAACw=`,
      stillUrl: null,
      width: 200,
      height: 150,
      provider: "GIPHY",
    });
    bridge.emitEngine({
      ...people,
      op: "GifSearch",
      key: "gifs:cat",
      bottom: "go50c50",
      gifs: [
        gif("giphy_g1", "Cat Jump GIF"),
        ...Array.from({ length: 49 }, (_, i) => gif(`giphy_m${i}`, null)),
      ],
    });
    // Scrolled to the end of X's first page, the engine scrolls X's list on for its next.
    const grid = () => document.querySelector("[data-virtuoso-scroller]");
    await expect
      .poll(() => {
        grid()?.scrollTo(0, grid()!.scrollHeight);
        return scripts.some((s) => s.includes("scrollIntoView"));
      })
      .toBe(true);
    grid()?.scrollTo(0, 0);
    // Tests load no CSS, so Base UI's inert layer covers the picker: the click goes to the tile.
    const tile = picker.getByRole("button", { name: "Cat Jump GIF" });
    await expect.element(tile).toBeVisible();
    (tile.element() as HTMLElement).click();
    await expect.element(picker).not.toBeInTheDocument();
    // Closed, the engine leaves X's search with its own Back.
    await expect.poll(() => scripts.at(-1)).toContain("app-bar-back");

    // As on X: a GIF stands alone on the post.
    await expect.element(screen.getByRole("img", { name: "Cat Jump GIF" })).toBeVisible();
    for (const name of ["Media", "GIF", "Poll"])
      await expect.element(screen.getByRole("button", { name })).toBeDisabled();
    // Post waits for X's search to be left: the desktop opens X's composer in the same page.
    await userEvent.click(screen.getByRole("button", { name: "Post", exact: true }));
    expect(creates).toEqual([]);
    leave();
    await expect.poll(() => log).toEqual(["post h1 sessionOnly=true gif=cat:giphy_g1"]);
    expect(creates).toEqual([{ blocks: [{ text: "" }], quoteUrl: null }]);
    await expect
      .element(screen.getByRole("button", { name: "Remove GIF" }))
      .not.toBeInTheDocument();
  } finally {
    registerXWebview(null);
  }
});

// X's own command key for bold and italic, as the box reads it.
const COMMAND = navigator.userAgent.includes("Mac") ? "Meta" : "Control";

it("formats the selection with Bold and X's shortcut for an account X lets format, and posts the runs", async () => {
  const { log, creates, service } = setup();
  await using screen = await render(
    <>
      <EngineSync />
      <HomeComposer />
    </>,
    { service },
  );
  bridge.emitEngine({ ...people, op: "GetUserClaims", claims: ["subscriptions_feature_1014"] });
  const box = screen.getByLabelText("Post text");
  await userEvent.click(box);
  await userEvent.keyboard("  go big now");
  const area = box.element() as HTMLTextAreaElement;
  area.setSelectionRange(5, 8);
  const bold = screen.getByRole("button", { name: "Bold" });
  await userEvent.click(bold);
  await expect.element(bold).toHaveAttribute("aria-pressed", "true");
  area.setSelectionRange(9, 12);
  await userEvent.keyboard(`{${COMMAND}>}i{/${COMMAND}}`);
  await expect
    .element(screen.getByRole("button", { name: "Italic" }))
    .toHaveAttribute("aria-pressed", "true");
  // Typed at a run's end, it joins the run.
  area.setSelectionRange(12, 12);
  await userEvent.keyboard("!");

  await userEvent.click(screen.getByRole("button", { name: "Post", exact: true }));
  await expect.poll(() => log).toEqual(["post h1 sessionOnly=true"]);
  // Trimmed as posted, the runs move with the text.
  expect(creates).toEqual([
    {
      blocks: [
        {
          text: "go big now!",
          styles: [
            { start: 3, end: 6, style: "Bold" },
            { start: 7, end: 11, style: "Italic" },
          ],
        },
      ],
      quoteUrl: null,
    },
  ]);
});

it("shows X's own upsell on Bold for an account X does not let format, and posts the text plain", async () => {
  const { log, creates, service } = setup();
  await using screen = await render(
    <>
      <EngineSync />
      <HomeComposer />
    </>,
    { service },
  );
  bridge.emitEngine({ ...people, op: "GetUserClaims", claims: [] });
  const box = screen.getByLabelText("Post text");
  await userEvent.click(box);
  await userEvent.keyboard("hi");
  (box.element() as HTMLTextAreaElement).setSelectionRange(0, 2);
  await userEvent.keyboard(`{${COMMAND}>}b{/${COMMAND}}`);
  await userEvent.click(screen.getByRole("button", { name: "Bold" }));
  await expect
    .element(
      page.getByText("Write longer posts and apply text formatting such as bold and italic."),
    )
    .toBeVisible();
  await expect
    .element(page.getByRole("link", { name: "Subscribe on X" }))
    .toHaveAttribute("href", "https://x.com/i/premium_sign_up?referring_page=sidebar_longform");
  // Tests load no CSS, so Base UI's layer covers the box: Post is pressed in place.
  (screen.getByRole("button", { name: "Post", exact: true }).element() as HTMLElement).click();
  await expect.poll(() => log).toEqual(["post h1 sessionOnly=true"]);
  expect(creates).toEqual([{ blocks: [{ text: "hi" }], quoteUrl: null }]);
});

it("goes by X's composer when X never sends GetUserClaims, and offers X's upsell until X shows formatting", async () => {
  // As on a live account where X's page never asked for claims: nothing said either way.
  updateEngine(() => emptyEngine);
  const { service } = setup();
  await using screen = await render(
    <>
      <EngineSync />
      <HomeComposer />
    </>,
    { service },
  );
  const box = screen.getByLabelText("Post text");
  await userEvent.click(box);
  await userEvent.keyboard("hi");
  const area = box.element() as HTMLTextAreaElement;
  area.setSelectionRange(0, 2);
  const bold = screen.getByRole("button", { name: "Bold" });
  await userEvent.click(bold);
  const upsell = page.getByText(
    "Write longer posts and apply text formatting such as bold and italic.",
  );
  await expect.element(upsell).toBeVisible();
  await userEvent.click(bold);
  await expect.element(upsell).not.toBeInTheDocument();

  // X's composer draws formatting for the account (no claims still): Bold formats.
  bridge.emitEngine({
    ...people,
    op: "ViewerFromNav",
    viewer: { userId: null, handle: "you", name: null, avatarUrl: null },
    formatting: true,
  });
  area.setSelectionRange(0, 2);
  await userEvent.click(bold);
  await expect.element(bold).toHaveAttribute("aria-pressed", "true");
});

it("posts past 280 once X's composer shows Premium's longer posts, and stores X's word for queued posts", async () => {
  updateEngine(() => emptyEngine);
  const { log, service: base } = setup();
  const updates: Array<unknown> = [];
  const service: FakeService = {
    ...base,
    "settings.update": (patch) =>
      Effect.sync(() => {
        updates.push(patch);
        return { ...settings, sessionPostingEnabled: true, longPosts: patch.longPosts ?? null };
      }),
  };
  await using screen = await render(
    <>
      <EngineSync />
      <HomeComposer />
    </>,
    { service },
  );
  await userEvent.fill(screen.getByLabelText("Post text"), "x".repeat(300));
  await expect.element(screen.getByText(/300\/280/)).toBeVisible();

  bridge.emitEngine({
    ...people,
    op: "ViewerFromNav",
    viewer: { userId: null, handle: "you", name: null, avatarUrl: null },
    formatting: true,
  });
  await expect.element(screen.getByText(/300\/25,000/)).toBeVisible();
  await expect.poll(() => updates).toEqual([{ longPosts: true }]);
  (screen.getByRole("button", { name: "Post", exact: true }).element() as HTMLElement).click();
  await expect.poll(() => log).toEqual(["post h1 sessionOnly=true"]);
});

it("leaves a mention plain in a bold sentence, as X's composer does, and as Compose keeps it", async () => {
  const { creates, service } = setup();
  await using screen = await render(
    <>
      <EngineSync />
      <HomeComposer />
    </>,
    { service },
  );
  bridge.emitEngine({ ...people, op: "GetUserClaims", claims: ["subscriptions_feature_1014"] });
  const box = screen.getByLabelText("Post text");
  await userEvent.click(box);
  await userEvent.keyboard("go @alice now");
  (box.element() as HTMLTextAreaElement).setSelectionRange(0, 13);
  await userEvent.click(screen.getByRole("button", { name: "Bold" }));
  // The box draws what will post: "@alice" not in bold.
  const drawn = () =>
    Array.from(screen.container.querySelectorAll("[aria-hidden] span"), (s) => s.textContent);
  await expect.poll(drawn).toEqual(["go ", " now"]);
  // Typed over the plain mention, the word stays plain, as it does in Compose.
  (box.element() as HTMLTextAreaElement).setSelectionRange(3, 9);
  await userEvent.keyboard("there");
  await userEvent.click(screen.getByRole("button", { name: "Post", exact: true }));
  await expect.poll(() => creates.length).toBe(1);
  expect(creates[0]?.blocks).toEqual([
    {
      text: "go there now",
      styles: [
        { start: 0, end: 3, style: "Bold" },
        { start: 8, end: 12, style: "Bold" },
      ],
    },
  ]);
});

it("posts to one of the user's Communities, picked from X's list in X's order, through the session", async () => {
  const { log, creates, service } = setup();
  await using screen = await render(
    <>
      <EngineSync />
      <HomeComposer />
    </>,
    { service },
  );
  const community = (communityId: string, name: string, members: number) => ({
    communityId,
    name,
    members,
    description: null,
    bannerUrl: null,
    topic: null,
    rules: null,
    joinPolicy: null,
    role: "Member",
  });
  bridge.emitEngine({
    ...people,
    op: "CarouselQuery",
    key: "communities:mine",
    communities: [
      community("1500000000000000002", "Design Systems", 88),
      community("1500000000000000001", "Indie Hackers", 1204),
    ],
  });
  await userEvent.click(screen.getByLabelText("Post text"));
  await userEvent.keyboard("hello");
  await userEvent.click(screen.getByRole("button", { name: "Choose audience" }));
  const rows = page.getByRole("menuitemradio");
  await expect
    .poll(() => rows.elements().map((r) => r.textContent))
    .toEqual(["Everyone", "Design Systems88 Members", "Indie Hackers1.2K Members"]);
  await userEvent.click(page.getByRole("menuitemradio", { name: /^Indie Hackers/ }));
  // A Community decides who replies, so the reply setting goes; X's share toggle comes.
  await expect
    .element(screen.getByRole("button", { name: "Choose audience" }))
    .toHaveTextContent("Indie Hackers");
  await expect
    .element(screen.getByRole("button", { name: "Everyone can reply" }))
    .not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("switch"));
  await userEvent.click(screen.getByRole("button", { name: "Post", exact: true }));
  await expect
    .poll(() => log)
    .toEqual(["post h1 sessionOnly=true community=1500000000000000001 share=true"]);
  expect(creates).toEqual([{ blocks: [{ text: "hello" }], quoteUrl: null }]);
});
