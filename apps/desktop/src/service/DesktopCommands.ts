import {
  type ArticlePart,
  DESKTOP_COMMAND_LIMIT_MS,
  Desktop_METHODS,
  type DesktopCommand,
  type DesktopCommandResult,
  Engage_METHODS,
  Library_METHODS,
  type MarkSubject,
  type PickedGif,
  type PostCommunity,
  type ReplyTone,
  type TextStyle,
  Marks_METHODS,
  WS_METHODS,
  WS_PATH,
  WsRpcGroup,
  type XPost,
} from "@xtend/contracts";
import type * as Electron from "electron";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as RpcClient from "effect/rpc/RpcClient";
import * as RpcSerialization from "effect/rpc/RpcSerialization";
import * as Schedule from "effect/Schedule";
import * as Socket from "effect/socket/Socket";
import * as Stream from "effect/Stream";

import {
  OVERLAY_MARKS_CHANNEL,
  OVERLAY_REPLY_CHANNEL,
  OVERLAY_SAVE_CHANNEL,
  type OverlaySave,
  type OverlayReply,
} from "../ipc/channels.ts";
import { X_ARTICLE, X_ARTICLE_REPLIES, X_COMPOSER, X_EDIT, X_REPLY_ROWS } from "../overlay/xDom.ts";

const RECONNECT_MS = 2_000;
const POLL_MS = 250;
const COMPOSER_TIMEOUT_MS = 15_000;
const CREATED_TIMEOUT_MS = 15_000;
// X draws the composer's controls with its text box; one still missing by then is not coming.
const CONTROL_TIMEOUT_MS = 5_000;
// X draws its audience card's rows over about a second; a count this long unchanged is all of them.
const ROWS_SETTLE_MS = 1_000;

type Cdp = (method: string, params?: Record<string, unknown>) => Promise<unknown>;

/** A refusal before Post was pressed: nothing went to X, so the service may send it again. */
class NotAttempted extends Error {
  readonly notAttempted = true;
}
const untouched = (error: unknown) =>
  new NotAttempted(error instanceof Error ? error.message : String(error));

export interface DesktopCommandsOptions {
  readonly serviceUrl: string;
  readonly serviceToken: string;
  /** Loads a URL in the session view; only x.com hosts are honoured. */
  readonly navigate: (url: string) => void;
  /** X's create requests and answers, for a post or an edit to tell its own apart. */
  readonly creates: CreateRequests;
  readonly log: (message: string, detail?: unknown) => void;
}

const makeClient = RpcClient.make(WsRpcGroup);
type Client = Effect.Success<typeof makeClient>;

/**
 * One RPC connection to the service, held open for as long as the window lives.
 * The service streams commands it cannot run itself (anything touching the
 * x.com session); each is answered with `desktop.completeCommand`. Nothing
 * here is retried on the x.com side: a failed post is reported, not repeated.
 */
export function attachDesktopCommands(
  contents: Electron.WebContents,
  options: DesktopCommandsOptions,
) {
  const url = new URL(WS_PATH, options.serviceUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.search = `?token=${encodeURIComponent(options.serviceToken)}`;

  // No transparent reconnect: a dropped socket must fail the stream so the loop
  // below subscribes again, otherwise the restarted service sees no desktop.
  const layerProtocol = RpcClient.layerProtocolSocket({ retryTransientErrors: false }).pipe(
    Layer.provide(Socket.layerWebSocket(url.toString())),
    Layer.provide(Socket.layerWebSocketConstructorGlobal),
    Layer.provide(RpcSerialization.layerJson),
  );

  let client: Client | undefined;
  const run = commandRunner({
    contents,
    cdp: (method, params) => contents.debugger.sendCommand(method, params),
    navigate: options.navigate,
    creates: options.creates,
    sessionPostingEnabled: async () => {
      if (client === undefined) throw new Error("service not connected");
      const settings = await Effect.runPromise(client[WS_METHODS.settingsGet]({}));
      return settings.sessionPostingEnabled;
    },
  });

  const serve = Effect.gen(function* () {
    const current = yield* makeClient;
    client = current;
    options.log("desktop commands connected");
    yield* current[Desktop_METHODS.subscribeCommands]({}).pipe(
      Stream.runForEach((request) =>
        Effect.promise(() =>
          run(request.command).then(
            (result) => ({ id: request.id, result, error: null }),
            (error: unknown) => {
              options.log("desktop command failed", {
                type: request.command.type,
                error: String(error),
              });
              return {
                id: request.id,
                result: null,
                error: String(error),
                notAttempted: error instanceof NotAttempted,
              };
            },
          ),
        ).pipe(
          Effect.flatMap((completion) => current[Desktop_METHODS.completeCommand](completion)),
        ),
      ),
    );
  }).pipe(
    Effect.provide(layerProtocol),
    Effect.scoped,
    Effect.tapError((error) =>
      Effect.sync(() => options.log("desktop commands disconnected", String(error))),
    ),
    Effect.ensuring(Effect.sync(() => (client = undefined))),
    Effect.retry(Schedule.spaced(RECONNECT_MS)),
    Effect.repeat(Schedule.spaced(RECONNECT_MS)),
  );
  const fiber = Effect.runFork(serve);

  /** Asks the service what it knows about these posts and hands the marks to the overlay. */
  const marks = (posts: ReadonlyArray<MarkSubject>) => {
    if (client === undefined || posts.length === 0) return;
    void Effect.runPromise(client[Marks_METHODS.forPosts]({ posts })).then(
      (found) => contents.send(OVERLAY_MARKS_CHANNEL, found),
      (error: unknown) => options.log("marks failed", String(error)),
    );
  };

  const subject = (post: XPost) => [{ postId: post.postId, handle: post.author.handle }];
  const reply = (postId: string, outcome: Omit<OverlayReply, "postId">) =>
    contents.send(OVERLAY_REPLY_CHANNEL, { postId, ...outcome });

  return {
    marks,
    /** Three drafts in a tone for the strip's reply panel. */
    draft: (post: XPost, tone: ReplyTone) => {
      if (client === undefined) return reply(post.postId, { error: "Service not connected." });
      void Effect.runPromise(client[Engage_METHODS.draftReply]({ post, tone })).then(
        (drafts) => reply(post.postId, { drafts: drafts.map((d) => d.text) }),
        (error: unknown) => reply(post.postId, { error: String(error).slice(0, 200) }),
      );
    },
    /** The reply the user clicked; the service picks the lane and records it. */
    reply: (post: XPost, text: string) => {
      if (client === undefined) return reply(post.postId, { error: "Service not connected." });
      void Effect.runPromise(client[Engage_METHODS.reply]({ post, text })).then(
        (sent) => {
          reply(post.postId, sent.error === null ? { replied: true } : { error: sent.error });
          marks(subject(post));
        },
        (error: unknown) => reply(post.postId, { error: String(error).slice(0, 200) }),
      );
    },
    /** Saves a post to the library with its metrics frozen; the overlay's Save action. */
    save: overlaySaver({
      save: async (post) => {
        if (client === undefined) throw new Error("Service not connected");
        await Effect.runPromise(client[Library_METHODS.save]({ post, collectionId: null }));
        marks(subject(post));
      },
      acknowledge: (status) => contents.send(OVERLAY_SAVE_CHANNEL, status),
    }),
    detach: () => void Effect.runPromise(Fiber.interrupt(fiber)),
  };
}

/** A click can be retried after failure; duplicate clicks while saving are ignored. */
export function overlaySaver({
  save,
  acknowledge,
}: {
  readonly save: (post: XPost) => Promise<void>;
  readonly acknowledge: (status: OverlaySave) => void;
}) {
  const pending = new Set<string>();
  return (post: XPost) => {
    if (pending.has(post.postId)) return;
    pending.add(post.postId);
    acknowledge({ postId: post.postId, state: "saving" });
    void save(post)
      .then(
        () => acknowledge({ postId: post.postId, state: "saved" }),
        () => acknowledge({ postId: post.postId, state: "failed" }),
      )
      .finally(() => pending.delete(post.postId));
  };
}

interface CommandRunnerDeps {
  readonly contents: Pick<Electron.WebContents, "loadURL">;
  readonly cdp: Cdp;
  readonly navigate: (url: string) => void;
  /** Fed by the capture: a post or an edit takes only X's answer to its own request. */
  readonly creates: CreateRequests;
  /** The service's setting, asked again before every post. */
  readonly sessionPostingEnabled: () => Promise<boolean>;
}

/**
 * Runs the service's commands in the session view one at a time, across reconnects too: a post
 * whose socket dropped mid-flow still owns X's composer until it ends, and the next command waits
 * for it. Each command gets DESKTOP_COMMAND_LIMIT_MS from when it arrived, waiting included, and
 * one that has none left is refused before it touches the page: the service has given up on it.
 */
export function commandRunner(deps: CommandRunnerDeps) {
  let busy: Promise<unknown> = Promise.resolve();

  const run = async (command: DesktopCommand, deadline: number): Promise<DesktopCommandResult> => {
    if (Date.now() >= deadline)
      throw new NotAttempted(`${command.type} waited out its time behind another command`);
    switch (command.type) {
      case "sessionScreenshot": {
        const shot = (await deps.cdp("Page.captureScreenshot", { format: "png" })) as {
          data: string;
        };
        return { type: "sessionScreenshot", pngBase64: shot.data };
      }
      case "sessionNavigate":
        deps.navigate(command.url);
        return { type: "sessionNavigate" };
      case "sessionPost": {
        const enabled = await deps.sessionPostingEnabled().catch((error: unknown) => {
          throw untouched(error);
        });
        if (!enabled) throw new NotAttempted("session posting is off in Settings");
        const postId = await postThroughComposer(
          deps.contents,
          deps.cdp,
          command,
          deps.creates,
          deadline,
        );
        return { type: "sessionPost", postId };
      }
      case "sessionEditPost": {
        // The service's own deadline too: an edit that reached the desktop late never starts.
        const by = Math.min(deadline, command.deadline);
        if (Date.now() >= by)
          throw new NotAttempted("the edit waited out its time behind another command");
        const enabled = await until(
          deps.sessionPostingEnabled(),
          by,
          "Settings did not answer",
        ).catch((error: unknown) => {
          throw untouched(error);
        });
        if (!enabled) throw new NotAttempted("session posting is off in Settings");
        const postId = await editThroughComposer(
          deps.contents,
          deps.cdp,
          command,
          deps.creates,
          by,
          deps.sessionPostingEnabled,
        );
        return { type: "sessionEditPost", postId };
      }
      case "sessionLike": {
        const enabled = await deps.sessionPostingEnabled().catch((error: unknown) => {
          throw untouched(error);
        });
        if (!enabled) throw new NotAttempted("session posting is off in Settings");
        await likeOnPage(deps.contents, deps.cdp, command.postId, deadline);
        return { type: "sessionLike" };
      }
      case "sessionDm": {
        const enabled = await deps.sessionPostingEnabled().catch((error: unknown) => {
          throw untouched(error);
        });
        if (!enabled) throw new NotAttempted("session posting is off in Settings");
        await dmThroughComposer(deps.contents, deps.cdp, command, deadline);
        return { type: "sessionDm" };
      }
      case "sessionArticle": {
        const enabled = await deps.sessionPostingEnabled().catch((error: unknown) => {
          throw untouched(error);
        });
        if (!enabled) throw new NotAttempted("session posting is off in Settings");
        const postId = await articleThroughEditor(deps.contents, deps.cdp, command, deadline);
        return { type: "sessionArticle", postId };
      }
    }
  };

  return (command: DesktopCommand): Promise<DesktopCommandResult> => {
    const deadline = Date.now() + DESKTOP_COMMAND_LIMIT_MS[command.type];
    const result = busy.then(() => run(command, deadline));
    busy = result.catch(() => {});
    return result;
  };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** `promise`, or `message` as an error once the deadline passes. */
const until = <A>(promise: Promise<A>, deadline: number, message: string): Promise<A> =>
  Promise.race([
    promise,
    sleep(deadline - Date.now()).then(() => {
      throw new Error(message);
    }),
  ]);

const attributes = async (cdp: Cdp, nodeId: number): Promise<Record<string, string>> => {
  const { attributes: flat } = (await cdp("DOM.getAttributes", { nodeId })) as {
    attributes: Array<string>;
  };
  const out: Record<string, string> = {};
  for (let i = 0; i < flat.length; i += 2) out[flat[i]!] = flat[i + 1] ?? "";
  return out;
};

/**
 * Polls for a selector until it matches (and `ready` agrees) or the deadline passes. The last
 * match wins: X draws the compose modal in its layers root, after the page's own inline
 * composer, which carries the same test ids.
 */
async function waitForNode(
  cdp: Cdp,
  selector: string,
  deadline: number,
  ready: (attrs: Record<string, string>) => boolean = () => true,
): Promise<number> {
  // Checked first, so a flow that outlived its command never acts on what it finds.
  if (Date.now() >= deadline) throw new Error(`composer element not ready: ${selector}`);
  const { root } = (await cdp("DOM.getDocument", { depth: 0 })) as { root: { nodeId: number } };
  const { nodeIds } = (await cdp("DOM.querySelectorAll", { nodeId: root.nodeId, selector })) as {
    nodeIds: Array<number>;
  };
  const nodeId = nodeIds.at(-1);
  if (nodeId !== undefined && ready(await attributes(cdp, nodeId))) return nodeId;
  await sleep(POLL_MS);
  return waitForNode(cdp, selector, deadline, ready);
}

async function click(cdp: Cdp, nodeId: number): Promise<void> {
  const { model } = (await cdp("DOM.getBoxModel", { nodeId })) as {
    model: { content: Array<number> };
  };
  const [x1, y1, , , x2, y2] = model.content as [number, number, number, number, number, number];
  const x = (x1 + x2) / 2;
  const y = (y1 + y2) / 2;
  const press = (type: string) =>
    cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  await press("mousePressed");
  await press("mouseReleased");
}

const enabled = (attrs: Record<string, string>) =>
  attrs["aria-disabled"] !== "true" && !("disabled" in attrs);

/** Every node matching `selector`, in document order. */
async function query(cdp: Cdp, selector: string): Promise<Array<number>> {
  const { root } = (await cdp("DOM.getDocument", { depth: 0 })) as { root: { nodeId: number } };
  const { nodeIds } = (await cdp("DOM.querySelectorAll", { nodeId: root.nodeId, selector })) as {
    nodeIds: Array<number>;
  };
  return nodeIds;
}

/** Text with its whitespace runs as one space: how the page's text and what it must say compare. */
const normal = (text: string) => text.replace(/[\s\u200b]+/g, " ").trim();
/** A node's text as the page reads it, entities decoded ("&", not "&amp;"). */
const textOf = async (cdp: Cdp, nodeId: number) =>
  normal(String(await callOn(cdp, nodeId, "function () { return this.textContent; }")));

/**
 * Like `waitForNode`, for rows X marks only by their text: the last match whose text is `text`, or
 * that `text` accepts.
 */
async function waitForText(
  cdp: Cdp,
  selector: string,
  text: string | ((shown: string) => boolean),
  deadline: number,
): Promise<number> {
  if (Date.now() >= deadline) throw new Error(`composer element not ready: ${selector}`);
  // Exact: "Accounts you follow" is also the start of another row.
  const matches = typeof text === "string" ? (shown: string) => shown === text : text;
  for (const nodeId of (await query(cdp, selector)).toReversed())
    if (matches(await textOf(cdp, nodeId))) return nodeId;
  await sleep(POLL_MS);
  return waitForText(cdp, selector, text, deadline);
}

/** Resolves once nothing matches `selector`; fails at `deadline` (now: a single check). */
async function waitForGone(cdp: Cdp, selector: string, deadline: number): Promise<void> {
  if ((await query(cdp, selector)).length === 0) return;
  if (Date.now() >= deadline) throw new Error(`composer element still there: ${selector}`);
  await sleep(POLL_MS);
  return waitForGone(cdp, selector, deadline);
}

// React keeps a select's value itself: the native setter plus a change event is what a pick does.
const PICK = `function (value) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(this, value);
  this.dispatchEvent(new Event("change", { bubbles: true }));
  return this.value === value;
}`;

// React keeps an input's value too: the native setter plus an input event is what typing does.
const FILL = `function (value) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(this, value);
  this.dispatchEvent(new Event("input", { bubbles: true }));
  return this.value === value;
}`;
const BACKGROUND = `function () { return getComputedStyle(this).backgroundImage; }`;

const objectOf = async (cdp: Cdp, nodeId: number) =>
  ((await cdp("DOM.resolveNode", { nodeId })) as { object: { objectId: string } }).object.objectId;

/** What `declaration` returns, run on the node with `value`. */
async function callOn(cdp: Cdp, nodeId: number, declaration: string, value?: string) {
  const { result } = (await cdp("Runtime.callFunctionOn", {
    objectId: await objectOf(cdp, nodeId),
    functionDeclaration: declaration,
    arguments: [{ value }],
    returnByValue: true,
  })) as { result: { value: unknown } };
  return result.value;
}

const NEAREST_BACK = `function () {
  for (let n = this.parentElement; n !== null; n = n.parentElement) {
    const back = n.querySelector(${JSON.stringify(X_COMPOSER.gifBack)});
    if (back !== null) return back;
  }
  return null;
}`;

// Where X's GIF search is: its URL and query while X is on its route, else null.
const GIF_WHERE = `location.pathname === ${JSON.stringify(X_COMPOSER.gifRoute)} ? location.href + "\\n" + (document.querySelector(${JSON.stringify(X_COMPOSER.gifSearch)})?.value ?? "") : null`;
// Enough Backs for the queries X's search holds, each a history entry of its own.
const GIF_BACKS = 20;

const gifWhere = async (cdp: Cdp) => {
  const { result } = (await cdp("Runtime.evaluate", {
    expression: GIF_WHERE,
    returnByValue: true,
  })) as { result: { value: unknown } };
  return typeof result.value === "string" ? result.value : null;
};

/**
 * Leaves X's GIF search with its own Back, one history entry at a time: only while X is on the
 * search's route, and each press only once X took the one before (its URL or query moved).
 */
async function leaveGifSearch(cdp: Cdp): Promise<void> {
  for (let press = 0; press < GIF_BACKS; press++) {
    const at = await gifWhere(cdp);
    if (at === null) return;
    const [field] = (await query(cdp, X_COMPOSER.gifSearch)).toReversed();
    if (field === undefined) throw new Error("x.com's GIF search has no field");
    await click(cdp, await gifBack(cdp, field));
    const deadline = Date.now() + CONTROL_TIMEOUT_MS;
    while ((await gifWhere(cdp)) === at) {
      if (Date.now() >= deadline) throw new Error("x.com did not take its GIF search's Back");
      await sleep(POLL_MS);
    }
  }
  if ((await gifWhere(cdp)) !== null) throw new Error("x.com's GIF search stayed open");
}

/** X's Back for its GIF search, found from the search's field (see `X_COMPOSER.gifBack`). */
async function gifBack(cdp: Cdp, field: number): Promise<number> {
  const { result } = (await cdp("Runtime.callFunctionOn", {
    objectId: await objectOf(cdp, field),
    functionDeclaration: NEAREST_BACK,
    returnByValue: false,
  })) as { result: { objectId?: string } };
  if (result.objectId === undefined) throw new Error("x.com's GIF search has no Back");
  const { nodeId } = (await cdp("DOM.requestNode", { objectId: result.objectId })) as {
    nodeId: number;
  };
  return nodeId;
}

/** Picks `value` in a select; false when it has no such option. */
const pick = async (cdp: Cdp, nodeId: number, value: string) =>
  (await callOn(cdp, nodeId, PICK, value)) === true;

const TEXTBOX = 'div[data-testid="tweetTextarea_0"]';
// X's composer as a page of its own; a reply opens on X's intent, which may keep its own path.
const COMPOSER_ROUTE = /^\/(?:compose|intent)\/post$/;
// X leaves its composer as soon as it has the post; a composer left open (a failed post) stays.
const LEAVE_MS = 3_000;

const missing = (what: string) =>
  new NotAttempted(`x.com's composer has no ${what}; nothing was posted`);

/** A composer control, or the refusal that names it once CONTROL_TIMEOUT_MS (or `deadline`) passes. */
const control = (cdp: Cdp, selector: string, what: string, deadline = Infinity) =>
  waitForNode(cdp, selector, Math.min(Date.now() + CONTROL_TIMEOUT_MS, deadline)).catch(() => {
    throw missing(what);
  });

/**
 * Picks `row` in X's reply popover opened from `button`, waits for X to name it `label`, and
 * closes the popover, which stays open after a pick, by pressing into the text box.
 */
async function pickReply(
  cdp: Cdp,
  { button, row, label }: { button: string; row: string; label: string },
  deadline: number,
  picked: () => void = () => {},
): Promise<void> {
  await click(cdp, await control(cdp, button, "reply setting", deadline));
  const rowNode = await waitForText(
    cdp,
    X_COMPOSER.replyRow,
    row,
    Math.min(Date.now() + CONTROL_TIMEOUT_MS, deadline),
  ).catch(() => {
    throw missing(`"${row}" row`);
  });
  picked();
  await click(cdp, rowNode);
  // X names the setting on its button once it took; any other name and the post must not go.
  await control(cdp, X_COMPOSER.replyButtonFor(label), `"${label}"`, deadline);
  await click(cdp, await control(cdp, TEXTBOX, "text box", deadline));
  await waitForGone(
    cdp,
    X_COMPOSER.replyPopover,
    Math.min(Date.now() + CONTROL_TIMEOUT_MS, deadline),
  ).catch(() => {
    throw new NotAttempted("x.com's reply settings stayed open; nothing was posted");
  });
}

/** Fills X's poll: its choices, then its length as days, hours and minutes. */
async function fillPoll(
  cdp: Cdp,
  poll: NonNullable<Extract<DesktopCommand, { type: "sessionPost" }>["poll"]>,
  deadline: number,
  added: () => void,
): Promise<void> {
  await click(cdp, await control(cdp, X_COMPOSER.addPoll, "Add poll", deadline));
  added();
  for (const [i, option] of poll.options.entries()) {
    if (i >= 2)
      await click(cdp, await control(cdp, X_COMPOSER.addChoice, "Add a choice", deadline));
    await click(
      cdp,
      await control(cdp, X_COMPOSER.choice(i + 1), `poll choice ${i + 1}`, deadline),
    );
    await cdp("Input.insertText", { text: option });
  }
  const m = poll.durationMinutes;
  const length = [
    [X_COMPOSER.pollDays, Math.floor(m / 1440), "days"],
    [X_COMPOSER.pollHours, Math.floor((m % 1440) / 60), "hours"],
    [X_COMPOSER.pollMinutes, m % 60, "minutes"],
  ] as const;
  for (const [selector, value, unit] of length)
    if (!(await pick(cdp, await control(cdp, selector, `poll ${unit}`, deadline), String(value))))
      throw missing(`${value} poll ${unit}`);
}

/** X's GIF tile whose picture's URL holds `path`; scrolling X's list on makes X load its next page. */
async function findTile(cdp: Cdp, path: string, deadline: number): Promise<number> {
  if (Date.now() >= deadline) throw new Error(`no GIF tile ${path}`);
  const tiles = await query(cdp, X_COMPOSER.gifTile);
  for (const tile of tiles)
    if (String(await callOn(cdp, tile, BACKGROUND)).includes(path)) return tile;
  const last = tiles.at(-1);
  if (last !== undefined) await cdp("DOM.scrollIntoViewIfNeeded", { nodeId: last });
  await sleep(POLL_MS);
  return findTile(cdp, path, deadline);
}

/**
 * Attaches the GIF the user picked as X's own picker does: X's GIF search opened from the
 * composer, the query typed, the tile with the same id pressed, and X back in the composer with it.
 */
async function pickGif(
  cdp: Cdp,
  gif: PickedGif,
  deadline: number,
  picked: () => void,
): Promise<void> {
  await click(cdp, await control(cdp, X_COMPOSER.gifButton, "Add a GIF", deadline));
  const field = await control(cdp, X_COMPOSER.gifSearch, "GIF search", deadline);
  if ((await callOn(cdp, field, FILL, gif.query)) !== true) throw missing("GIF search field");
  // X's id is the provider's behind X's prefix (giphy_<id>), and the preview's URL holds it.
  const path = `/${gif.id.replace(/^[a-z]+_/, "")}/`;
  const tile = await findTile(
    cdp,
    path,
    Math.min(Date.now() + COMPOSER_TIMEOUT_MS, deadline),
  ).catch(() => {
    throw missing(`GIF "${gif.id}" in its search for "${gif.query}"`);
  });
  await cdp("DOM.scrollIntoViewIfNeeded", { nodeId: tile });
  picked();
  await click(cdp, tile);
  // Without the GIF in the composer, Post would send the text alone.
  await control(cdp, X_COMPOSER.removeMedia, "picked GIF", deadline);
  await waitForGone(
    cdp,
    X_COMPOSER.gifSearch,
    Math.min(Date.now() + CONTROL_TIMEOUT_MS, deadline),
  ).catch(() => {
    throw new NotAttempted("x.com's GIF search stayed open; nothing was posted");
  });
}

/** The value of an input or textarea as the page holds it. */
const VALUE = "function () { return this.value; }";

/**
 * Describes each attached image as X's own flow does: the image's "Edit", X's "ALT" tab, the alt
 * typed into its Description, Save, and X's editor closed again. An empty alt is skipped.
 */
async function describeMedia(
  cdp: Cdp,
  alts: ReadonlyArray<string>,
  deadline: number,
  editing: (open: boolean) => void,
): Promise<void> {
  for (const [i, alt] of alts.entries()) {
    if (alt === "") continue;
    const soon = () => Math.min(Date.now() + CONTROL_TIMEOUT_MS, deadline);
    // X draws each image's Edit once its file is in; the nth Edit is the nth file's.
    const by = Math.min(Date.now() + COMPOSER_TIMEOUT_MS, deadline);
    let edit: number | undefined;
    for (;;) {
      const edits: Array<number> = [];
      for (const node of await query(cdp, X_COMPOSER.mediaEdit))
        if ((await textOf(cdp, node)) === "Edit") edits.push(node);
      edit = edits[i];
      if (edit !== undefined) break;
      if (Date.now() >= by) throw missing(`Edit on image ${i + 1}`);
      await sleep(POLL_MS);
    }
    editing(true);
    await click(cdp, edit);
    const tab = await waitForText(cdp, X_COMPOSER.altTab, "ALT", soon()).catch(() => {
      throw missing(`ALT tab for image ${i + 1}`);
    });
    await click(cdp, tab);
    const box = await control(cdp, X_COMPOSER.altText, `description for image ${i + 1}`, deadline);
    await click(cdp, box);
    await cdp("Input.insertText", { text: alt });
    if ((await callOn(cdp, box, VALUE)) !== alt)
      throw new Error(`x.com's description for image ${i + 1} did not take its alt text`);
    await click(cdp, await waitForText(cdp, X_COMPOSER.altSave, "Save", soon()));
    await waitForGone(cdp, X_COMPOSER.altText, soon()).catch(() => {
      throw new Error(`x.com's media editor stayed open on image ${i + 1}`);
    });
    editing(false);
  }
}

// X's composer (Draft.js) reads ⌘ as the command key when its user agent says Mac, Ctrl elsewhere.
const ON_MAC = "/Mac OS X/.test(navigator.userAgent)";
const STYLE_KEYS = { Bold: ["b", "KeyB", 66], Italic: ["i", "KeyI", 73] } as const;
// X's editor as drawn: its text without line breaks and, per character, "1" where X draws it
// bold (or italic), read from each text's own leaf (X's styled span).
const EDITOR_TEXT = `function () {
  let text = "", Bold = "", Italic = "";
  const walk = document.createTreeWalker(this, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n !== null; n = walk.nextNode()) {
    // An editable page keeps a typed space before a run as a no-break space; it reads the same.
    const t = n.textContent.replace(/[\\r\\n]/g, "").replace(/\\u00a0/g, " ");
    const style = getComputedStyle(n.parentElement.closest("[data-offset-key]") ?? n.parentElement);
    text += t;
    Bold += (Number(style.fontWeight) >= 600 ? "1" : "0").repeat(t.length);
    Italic += (style.fontStyle === "italic" ? "1" : "0").repeat(t.length);
  }
  return JSON.stringify({ text, Bold, Italic });
}`;
/**
 * What X's editor must show for `text`: its text without line breaks, a no-break space read as a
 * space as the editor's side is, and each style's marks. Every requested character counts.
 */
function expectedEditor(text: string, styles: ReadonlyArray<TextStyle>) {
  const want = { text: "", Bold: "", Italic: "" };
  // UTF-16 units, as the runs and X's editor count them.
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n" || text[i] === "\r") continue;
    want.text += text[i] === "\u00a0" ? " " : text[i];
    for (const style of ["Bold", "Italic"] as const)
      want[style] += styles.some((s) => s.style === style && s.start <= i && i < s.end) ? "1" : "0";
  }
  return want;
}

/**
 * Types the text into X's text box `box` as its user formats it: X's own ⌘B and ⌘I pressed where
 * a run of bold or italic starts and ends. X applies them only for an account it lets format, so
 * the post is refused unless X's editor shows the text styled exactly as asked.
 */
async function typeText(
  cdp: Cdp,
  box: number,
  text: string,
  styles: ReadonlyArray<TextStyle>,
): Promise<void> {
  if (styles.length === 0) return void (await cdp("Input.insertText", { text }));
  const { result } = (await cdp("Runtime.evaluate", {
    expression: ON_MAC,
    returnByValue: true,
  })) as { result: { value: unknown } };
  const modifiers = result.value === true ? 4 : 2;
  const cuts = [...new Set([0, text.length, ...styles.flatMap((s) => [s.start, s.end])])]
    .filter((i) => i <= text.length)
    .toSorted((a, b) => a - b);
  const on = { Bold: false, Italic: false };
  for (const [k, end] of cuts.slice(1).entries()) {
    const start = cuts[k]!;
    for (const style of ["Bold", "Italic"] as const) {
      const wanted = styles.some((s) => s.style === style && s.start <= start && s.end >= end);
      if (wanted === on[style]) continue;
      on[style] = wanted;
      const [key, code, windowsVirtualKeyCode] = STYLE_KEYS[style];
      for (const type of ["rawKeyDown", "keyUp"] as const)
        await cdp("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode, modifiers });
    }
    await cdp("Input.insertText", { text: text.slice(start, end) });
  }
  // Every run and every plain gap, as asked: a toggle X missed would post the wrong words styled.
  const shown = JSON.parse(String(await callOn(cdp, box, EDITOR_TEXT))) as Record<string, string>;
  const want = expectedEditor(text, styles);
  if (shown.text !== want.text || shown.Bold !== want.Bold || shown.Italic !== want.Italic)
    throw new Error("x.com's composer did not format the text as asked");
}

/** X's audience button's own text, once it says `name`; false when it never did by the deadline. */
async function audienceShows(cdp: Cdp, name: string, deadline: number): Promise<boolean> {
  for (;;) {
    const [button] = (await query(cdp, X_COMPOSER.audienceButton)).toReversed();
    if (button !== undefined && (await textOf(cdp, button)) === normal(name)) return true;
    if (Date.now() >= deadline) return false;
    await sleep(POLL_MS);
  }
}

// Whether X's "Also share with followers" is on: "true", "false", or null while X draws none.
const SHARE_STATE = `(() => { const label = [...document.querySelectorAll("label")].find((l) => l.textContent.trim() === ${JSON.stringify(X_COMPOSER.shareLabel)}); const box = label?.querySelector('input[type="checkbox"], [role="checkbox"]'); return box ? String(box.checked ?? box.getAttribute("aria-checked") === "true") : null; })()`;
const shareState = async (cdp: Cdp) =>
  (
    (await cdp("Runtime.evaluate", { expression: SHARE_STATE, returnByValue: true })) as {
      result: { value: unknown };
    }
  ).result.value;

/**
 * Picks the post's audience in X's own "Choose audience" card, as the user would: the card, the
 * row of their Community by its name (a row reads "<name><N> Members"), X's button then naming
 * it, and X's "Also share with followers" set as asked. Picking is a composer setting, not a write.
 */
async function pickAudience(
  cdp: Cdp,
  community: PostCommunity,
  deadline: number,
  picked: () => void,
): Promise<void> {
  const soon = () => Math.min(Date.now() + CONTROL_TIMEOUT_MS, deadline);
  await click(cdp, await control(cdp, X_COMPOSER.audienceButton, "Choose audience", deadline));
  const name = normal(community.name);
  const isNamed = (shown: string) =>
    shown === name ||
    (shown.startsWith(name) && /^ ?[\d.,]+[KMB]? Members?$/.test(shown.slice(name.length)));
  const rowsBy = soon();
  // X draws its rows over a moment: read them once their count holds, so a late second row of
  // the same name is seen before one is picked.
  let named: Array<number> = [];
  for (let seen = -1, since = Date.now(); ; await sleep(POLL_MS)) {
    const rows = await query(cdp, X_COMPOSER.audienceRow);
    if (rows.length !== seen) [seen, since] = [rows.length, Date.now()];
    if (Date.now() - since >= ROWS_SETTLE_MS || Date.now() >= rowsBy) {
      named = [];
      for (const id of rows) if (isNamed(await textOf(cdp, id))) named.push(id);
      if (named.length > 0 || Date.now() >= rowsBy) break;
    }
  }
  if (named.length === 0) throw missing(`"${community.name}" in its audiences`);
  // X's rows name no Community id (a banner, the name, "<N> Members"): two of one name are not
  // told apart, so neither is guessed.
  const [row] = named;
  if (row === undefined || named.length > 1)
    throw new NotAttempted(
      `x.com's card lists more than one "${community.name}" and does not tell which; nothing was posted`,
    );
  picked();
  await click(cdp, row);
  if (!(await audienceShows(cdp, community.name, soon())))
    throw missing(`"${community.name}" as the audience`);
  // A card X leaves open would take the presses that follow.
  if ((await query(cdp, X_COMPOSER.audienceCard)).length > 0) {
    await click(cdp, await control(cdp, TEXTBOX, "text box", deadline));
    await waitForGone(cdp, X_COMPOSER.audienceCard, soon()).catch(() => {
      throw new NotAttempted("x.com's audience card stayed open; nothing was posted");
    });
  }
  // X's toggle must show its state either way: unseen, whether followers see the post is unknown.
  const want = String(community.shareWithFollowers);
  const toggleBy = soon();
  let now = await shareState(cdp);
  while (now === null && Date.now() < toggleBy) {
    await sleep(POLL_MS);
    now = await shareState(cdp);
  }
  if (now === null) throw missing(`"${X_COMPOSER.shareLabel}"`);
  if (now === want) return;
  await click(cdp, await waitForText(cdp, "label", X_COMPOSER.shareLabel, soon()));
  const deadlineShare = soon();
  while ((await shareState(cdp)) !== want)
    if (Date.now() >= deadlineShare) throw missing(`"${X_COMPOSER.shareLabel}" as asked`);
    else await sleep(POLL_MS);
}

/** What the driver put in X's composer, so a refusal before Post can take it back out. */
interface Touched {
  audience: boolean;
  reply: boolean;
  poll: boolean;
  media: boolean;
  text: boolean;
  /** X's media editor open over the composer, mid-description. */
  editor: boolean;
}

/**
 * Takes back out of X's composer what the driver put in, after a failure before Post: X's GIF
 * search left, the reply setting back to Everyone, the poll and media removed, the text cleared. Never presses
 * Post or a draft dialog. The refusal names what may still be there.
 */
async function takeBack(cdp: Cdp, touched: Touched, error: unknown): Promise<NotAttempted> {
  const left: Array<string> = [];
  const undo = (what: string, run: () => Promise<unknown>) =>
    run().catch(() => void left.push(what));
  const soon = () => Date.now() + CONTROL_TIMEOUT_MS;
  // An open popover would take the presses below.
  await undo("an open reply popover", async () => {
    if ((await query(cdp, X_COMPOSER.replyPopover)).length === 0) return;
    await click(cdp, await control(cdp, TEXTBOX, "text box"));
    await waitForGone(cdp, X_COMPOSER.replyPopover, soon());
  });
  // Left open: its own close is unconfirmed, and a wrong press there could keep a description.
  if (touched.editor) left.push("X's media editor");
  // So would X's GIF search, open over the composer, and X's audience card.
  await undo("X's GIF search", () => leaveGifSearch(cdp));
  await undo("an open audience card", async () => {
    if ((await query(cdp, X_COMPOSER.audienceCard)).length === 0) return;
    await click(cdp, await control(cdp, TEXTBOX, "text box"));
    await waitForGone(cdp, X_COMPOSER.audienceCard, soon());
  });
  if (touched.audience)
    await undo("the audience", async () => {
      await click(cdp, await control(cdp, X_COMPOSER.audienceButton, "Choose audience"));
      await click(cdp, await waitForText(cdp, X_COMPOSER.audienceRow, "Everyone", soon()));
      if (!(await audienceShows(cdp, "Everyone", soon()))) throw new Error("audience left");
    });
  if (touched.reply)
    await undo("the reply setting", () =>
      pickReply(
        cdp,
        {
          button: X_COMPOSER.anyReplyButton,
          row: "Everyone",
          label: "Everyone can reply",
        },
        Infinity,
      ),
    );
  if (touched.poll)
    await undo("the poll", async () => {
      await click(cdp, await control(cdp, X_COMPOSER.removePoll, "Remove poll"));
      await waitForGone(cdp, X_COMPOSER.choice(1), soon());
    });
  if (touched.media)
    await undo("the media", async () => {
      // One press per attachment, at most four of them.
      for (let i = 0; i < 4; i++) {
        const [last] = (await query(cdp, X_COMPOSER.removeMedia)).toReversed();
        if (last === undefined) break;
        await click(cdp, last);
      }
      await waitForGone(cdp, X_COMPOSER.removeMedia, soon());
    });
  if (touched.text)
    await undo("the text", async () => {
      const box = await control(cdp, TEXTBOX, "text box");
      await click(cdp, box);
      // Chromium's own selectAll command, so no platform chord; then one Backspace clears it.
      for (const [key, code, keyCode, commands] of [
        ["a", "KeyA", 65, ["selectAll"]],
        ["Backspace", "Backspace", 8, []],
      ] as const) {
        await cdp("Input.dispatchKeyEvent", {
          type: "rawKeyDown",
          key,
          code,
          windowsVirtualKeyCode: keyCode,
          commands,
        });
        await cdp("Input.dispatchKeyEvent", {
          type: "keyUp",
          key,
          code,
          windowsVirtualKeyCode: keyCode,
        });
      }
      if ((await textOf(cdp, box)) !== "") throw new Error("text left");
    });
  // Post was never pressed: nothing went to X, whatever stopped it.
  const said = error instanceof Error ? error.message : String(error);
  const message = said.endsWith("nothing was posted") ? said : `${said}; nothing was posted`;
  return new NotAttempted(
    left.length === 0 ? message : `${message}; X's composer may still hold ${left.join(", ")}`,
  );
}

/**
 * Uses x.com's own composer as a user would. The id is X's answer to the one create request that
 * is this post (`creates`), never a late answer to an earlier one. Every step ends by `deadline`;
 * a failure before Post takes back out what was put in.
 */
export async function postThroughComposer(
  contents: Pick<Electron.WebContents, "loadURL">,
  cdp: Cdp,
  command: Extract<DesktopCommand, { type: "sessionPost" }>,
  creates: CreateRequests,
  deadline: number,
): Promise<string> {
  const step = (ms: number) => Math.min(Date.now() + ms, deadline);
  // X's composer leaves by itself after a post (a thread's last one). Loaded before it has gone,
  // X's navigation aborts the load or settles it early; typed then, a reply could land in Home's box.
  const onComposer = async () => COMPOSER_ROUTE.test(await pathname(cdp).catch(() => ""));
  const leaving = step(LEAVE_MS);
  while (Date.now() < leaving && (await onComposer())) await sleep(POLL_MS);
  // Until the first keystroke a failure leaves nothing that could become a post.
  await until(
    contents.loadURL(
      command.replyToPostId === undefined
        ? "https://x.com/compose/post"
        : `https://x.com/intent/post?in_reply_to=${command.replyToPostId}`,
    ),
    deadline,
    "x.com's composer did not load",
  )
    // Settled early, the page may still be the last one, or swap documents under a lookup.
    .then(async () => {
      const by = step(COMPOSER_TIMEOUT_MS);
      for (;;) {
        const opened = await onComposer();
        if (opened && (await query(cdp, TEXTBOX).catch(() => [])).length > 0) return;
        if (Date.now() >= by)
          throw opened
            ? new Error(`composer element not ready: ${TEXTBOX}`)
            : new NotAttempted("x.com did not open its composer; nothing was posted");
        await sleep(POLL_MS);
      }
    })
    .catch((error: unknown) => {
      throw untouched(error);
    });
  const touched: Touched = {
    audience: false,
    reply: false,
    poll: false,
    media: false,
    text: false,
    editor: false,
  };
  const { replySettings, poll } = command;
  const reply =
    replySettings === undefined || replySettings === "everyone"
      ? null
      : { button: X_COMPOSER.replyButton, ...X_REPLY_ROWS[replySettings] };
  const ready = async () => {
    // The audience before anything else: X's Community post has no who-can-reply of its own.
    if (command.community !== undefined)
      await pickAudience(cdp, command.community, deadline, () => (touched.audience = true));
    // Who can reply first: a control X no longer draws then refuses before anything is filled.
    if (reply !== null) await pickReply(cdp, reply, deadline, () => (touched.reply = true));
    if (poll !== undefined) await fillPoll(cdp, poll, deadline, () => (touched.poll = true));
    if (command.gif !== undefined)
      await pickGif(cdp, command.gif, deadline, () => (touched.media = true));
    // Found again: adding a poll redraws the composer around its text box.
    const box = await waitForNode(cdp, TEXTBOX, step(COMPOSER_TIMEOUT_MS));
    await click(cdp, box);
    touched.text = command.text !== "";
    await typeText(cdp, box, command.text, command.styles ?? []);
    if (command.mediaPaths.length > 0) {
      const input = await waitForNode(
        cdp,
        'input[data-testid="fileInput"]',
        step(COMPOSER_TIMEOUT_MS),
      );
      touched.media = true;
      await cdp("DOM.setFileInputFiles", { nodeId: input, files: command.mediaPaths });
      await describeMedia(cdp, command.alts ?? [], deadline, (open) => (touched.editor = open));
    }
    const post = 'button[data-testid="tweetButton"]';
    await waitForNode(cdp, post, deadline, enabled);
    // Checked again at the press: still closed, and X still names the user's setting.
    await waitForGone(cdp, X_COMPOSER.replyPopover, Date.now()).catch(() => {
      throw new NotAttempted("x.com's reply settings opened again; nothing was posted");
    });
    if (reply !== null)
      await control(cdp, X_COMPOSER.replyButtonFor(reply.label), `"${reply.label}"`, deadline);
    // Found last: each lookup above drops the node ids Chromium handed out before it.
    return waitForNode(cdp, post, deadline, enabled);
  };
  const button = await ready().catch(async (error: unknown) => {
    throw await takeBack(cdp, touched, error);
  });
  // X's create requests from the press on; only the one that is this post counts.
  const stop = creates.listen();
  try {
    await click(cdp, button);
    const confirmBy = step(CREATED_TIMEOUT_MS);
    const mine = postOf(command.text, command.replyToPostId);
    for (;;) {
      const outcome = creates.outcome(mine);
      if (outcome === "uncertain")
        throw new Error(
          "x.com's answers could not be told apart as this post's; it may have gone through",
        );
      if (outcome !== null) return outcome.postId;
      if (Date.now() >= confirmBy) throw new Error("x.com did not confirm the post");
      await sleep(POLL_MS);
    }
  } finally {
    stop();
  }
}

/**
 * Likes a post as the user would: opens its page and presses X's own like on that post, then
 * waits for X to show it as liked. A post already liked is left alone. The post's own article is
 * the one whose timestamp links to it; a thread's parents above it link elsewhere.
 */
export async function likeOnPage(
  contents: Pick<Electron.WebContents, "loadURL">,
  cdp: Cdp,
  postId: string,
  deadline: number,
): Promise<void> {
  const step = (ms: number) => Math.min(Date.now() + ms, deadline);
  const article = `article:has(a[href$="/status/${postId}"] time)`;
  const button = await until(
    contents.loadURL(`https://x.com/i/web/status/${postId}`),
    deadline,
    "x.com did not load the post",
  )
    .then(() =>
      waitForNode(
        cdp,
        `${article} button[data-testid="like"], ${article} button[data-testid="unlike"]`,
        step(COMPOSER_TIMEOUT_MS),
      ),
    )
    .catch((error: unknown) => {
      throw untouched(error);
    });
  if ((await attributes(cdp, button))["data-testid"] === "unlike") return;
  await click(cdp, button);
  await waitForNode(cdp, `${article} button[data-testid="unlike"]`, step(CREATED_TIMEOUT_MS)).catch(
    () => {
      throw new Error("x.com did not show the post as liked");
    },
  );
}

// Xtend's engine scripts open X's menus one at a time behind this queue in X's page (state/x.ts
// xMenuRun). An edit holds it throughout, so none of them opens another menu or presses a row.
const HOLD_MENUS = `(async () => {
  const previous = window.__xtendMenuQueue;
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  window.__xtendMenuQueue = held;
  window.__xtendEditRelease = () => { release(); if (window.__xtendMenuQueue === held) delete window.__xtendMenuQueue; };
  if (previous) await previous;
  return true;
})()`;
const RELEASE_MENUS = "window.__xtendEditRelease?.(), true";

// X's Edit post row in the menu X's caret (`this`) opened, found as Xtend's engine scripts find a
// caret's menu (state/x.ts menuFor): the one its aria-controls names, else the only one open.
// "none" when that menu has rows but no Edit post; null until X has drawn it.
const OWN_EDIT_ROW = `function (row) {
  if (this.getAttribute("aria-expanded") !== "true") return null;
  const controlled = (this.getAttribute("aria-controls") ?? "").split(" ").map((id) => document.getElementById(id)?.closest('[role="menu"]')).find(Boolean);
  const menus = document.querySelectorAll('[role="menu"]');
  const menu = controlled ?? (menus.length === 1 ? menus[0] : null);
  if (!menu?.querySelector('[role="menuitem"]')) return null;
  return menu.querySelector(row) ?? "none";
}`;

// The post X's composer edits: X's Edit post row opens /compose/post with it in the route's state
// ({ previousTweetId }, which X's history keeps under `state`), and X's Update sends that id.
const EDITING = `location.pathname === "/compose/post" ? (history.state?.state?.previousTweetId ?? null) : null`;

/** X's Edit post row in the menu `caret` (a page object) opened; fails at `deadline`. */
async function ownEditRow(cdp: Cdp, caret: string, deadline: number): Promise<number> {
  const { result } = (await cdp("Runtime.callFunctionOn", {
    objectId: caret,
    functionDeclaration: OWN_EDIT_ROW,
    arguments: [{ value: X_EDIT.row }],
    returnByValue: false,
  })) as { result: { objectId?: string; value?: unknown } };
  if (result.objectId !== undefined)
    return ((await cdp("DOM.requestNode", { objectId: result.objectId })) as { nodeId: number })
      .nodeId;
  if (result.value === "none" || Date.now() >= deadline)
    throw new Error("X offers no Edit post on it now (an hour after posting, 5 edits)");
  await sleep(POLL_MS);
  return ownEditRow(cdp, caret, deadline);
}

// On the node just before a press: still in X's page, and its control (the button around it) is
// what a press at (x, y) lands on, not a layer over it.
const LANDS_ON = `function (x, y) {
  const control = this.closest('button, [role="button"], [role="menuitem"]') ?? this;
  return this.isConnected && control.contains(document.elementFromPoint(x, y));
}`;

/**
 * Where the edit presses X's Update or its confirm: refused untouched unless the node is what a
 * press at its middle lands on. `cdp` is the edit's own, which ends every call by its deadline.
 */
async function aimEdit(cdp: Cdp, nodeId: number): Promise<{ x: number; y: number }> {
  try {
    const { model } = (await cdp("DOM.getBoxModel", { nodeId })) as {
      model: { content: Array<number> };
    };
    const [x1, y1, , , x2, y2] = model.content as [number, number, number, number, number, number];
    const at = { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
    const { result } = (await cdp("Runtime.callFunctionOn", {
      objectId: await objectOf(cdp, nodeId),
      functionDeclaration: LANDS_ON,
      arguments: [{ value: at.x }, { value: at.y }],
      returnByValue: true,
    })) as { result: { value: unknown } };
    if (result.value !== true) throw new Error("x.com's control was covered or gone at the press");
    return at;
  } catch (error) {
    throw untouched(error);
  }
}

/** Empties X's text box for the edit and resolves with it; fails when X's editor still holds text. */
async function clearForEdit(cdp: Cdp, deadline: number): Promise<number> {
  const box = await control(cdp, TEXTBOX, "text box", deadline);
  await click(cdp, box);
  // Chromium's own selectAll command, so no platform chord; then one Backspace clears it.
  for (const [key, code, keyCode, commands] of [
    ["a", "KeyA", 65, ["selectAll"]],
    ["Backspace", "Backspace", 8, []],
  ] as const) {
    await cdp("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key,
      code,
      windowsVirtualKeyCode: keyCode,
      commands,
    });
    await cdp("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      windowsVirtualKeyCode: keyCode,
    });
  }
  if ((await textOf(cdp, box)) !== "") throw new Error("text left");
  return box;
}

// A text as X's composer sends it, to compare: whitespace as one space, a t.co link by its shape.
const asSent = (text: string) =>
  text
    .normalize("NFC")
    .replace(/https:\/\/t\.co\/\w+/g, "https://t.co/")
    .replace(/\s+/g, " ")
    .trim();
const field = (value: unknown, key: string) =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

/** Whether a create request's variables carry `text` whole, as X's composer sends it. */
const sends = (variables: object, text: string) => {
  const typed = field(variables, "tweet_text");
  return typeof typed === "string" && asSent(typed) === asSent(text);
};
/** The id a create request names under `key`, as X sends it absent or null when there is none. */
const named = (variables: object, key: "edit_options" | "reply") =>
  field(field(variables, key), key === "reply" ? "in_reply_to_tweet_id" : "previous_tweet_id") ??
  undefined;
/** The create request of an edit of `previous` to `text`. */
export const editOf = (previous: string, text: string) => (variables: object) =>
  named(variables, "edit_options") === previous && sends(variables, text);
/** The create request of a new post of `text`, a reply to `replyTo` or to nothing. */
export const postOf = (text: string, replyTo: string | undefined) => (variables: object) =>
  named(variables, "edit_options") === undefined &&
  named(variables, "reply") === replyTo &&
  sends(variables, text);

/**
 * X's create requests (CreateTweet, CreateNoteTweet) and their answers while a post or an edit
 * listens, by DevTools request id: each request's body as it is read (null when the capture could
 * not) and X's answer to it.
 */
export function createRequests() {
  let open: Map<string, { body?: string | null; postId?: string }> | null = null;
  return {
    /** Listens from now; the function it answers stops and forgets. */
    listen: () => {
      const mine = new Map<string, { body?: string | null; postId?: string }>();
      open = mine;
      return () => {
        if (open === mine) open = null;
      };
    },
    request: (id: string, body: Promise<string | undefined>) => {
      if (open === null) return;
      const entry: { body?: string | null; postId?: string } = {};
      open.set(id, entry);
      void body.then(
        (read) => void (entry.body = read ?? null),
        () => void (entry.body = null),
      );
    },
    answered: (id: string, postId: string) => {
      const entry = open?.get(id);
      if (entry !== undefined) entry.postId = postId;
    },
    /**
     * The new id once X answered the one request since `listen` that `isMine` (`editOf`,
     * `postOf`). Uncertain when a body could not be read or two requests are mine; null while a
     * body is read or X has not answered.
     */
    outcome: (
      isMine: (variables: object) => boolean,
    ): { readonly postId: string } | "uncertain" | null => {
      let mine = 0;
      let postId: string | undefined;
      for (const entry of open?.values() ?? []) {
        if (entry.body === undefined) return null;
        let variables: unknown;
        try {
          variables = entry.body === null ? undefined : field(JSON.parse(entry.body), "variables");
        } catch {
          variables = undefined;
        }
        if (typeof variables !== "object" || variables === null) return "uncertain";
        if (isMine(variables)) {
          mine++;
          postId = entry.postId;
        }
      }
      if (mine > 1) return "uncertain";
      return postId === undefined ? null : { postId };
    },
  };
}
type CreateRequests = ReturnType<typeof createRequests>;

/**
 * Edits the user's own post as they would: X's "..." on its page, the Edit post row of the menu
 * that press opened, X's text replaced in X's composer (styles as sessionPost types them), Update,
 * and X's confirm before the last edit. Each press first checks the time, the setting (`allowed`)
 * and that X's composer edits this post; before Update a failure changes nothing.
 */
export async function editThroughComposer(
  contents: Pick<Electron.WebContents, "loadURL">,
  raw: Cdp,
  command: Extract<DesktopCommand, { type: "sessionEditPost" }>,
  creates: CreateRequests,
  deadline: number,
  allowed: () => Promise<boolean>,
): Promise<string> {
  const step = (ms: number) => Math.min(Date.now() + ms, deadline);
  const id = command.postId;
  const page = `https://x.com/i/web/status/${id}`;
  const late = "the edit ran out of its time";
  // The edit's DevTools: every call ends by the deadline, and none starts or goes on after it, so
  // a late answer never lets the next input go. Whether a press is still down, to let it go.
  let down = false;
  const cdp: Cdp = async (method, params) => {
    if (Date.now() >= deadline) throw new Error(late);
    if (method === "Input.dispatchMouseEvent" && params?.type === "mousePressed") down = true;
    const answer = await until(raw(method, params), deadline, late);
    if (method === "Input.dispatchMouseEvent" && params?.type === "mouseReleased") down = false;
    if (Date.now() >= deadline) throw new Error(late);
    return answer;
  };
  // Once true, X's Update (or its confirm) may have reached X.
  let pressed = false;
  const press = async (at: { x: number; y: number }) => {
    pressed = true;
    for (const type of ["mousePressed", "mouseReleased"])
      await cdp("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  };
  const evaluate = async (expression: string, awaitPromise = false) =>
    (
      (await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise })) as {
        result: { value: unknown };
      }
    ).result.value;
  const editingIt = async () => {
    if ((await evaluate(EDITING)) !== id)
      throw new Error("x.com's composer is not editing this post");
  };
  // Bounded by the deadline: an answer that comes after it must not let a press through.
  const mayPress = async () => {
    if (Date.now() >= deadline) throw new Error(late);
    if (!(await until(allowed(), deadline, late)))
      throw new Error("session posting is off in Settings");
    await until(editingIt(), deadline, late);
  };
  const unchanged = (error: unknown) =>
    new NotAttempted(
      `${error instanceof Error ? error.message : String(error)}; the post was not changed`,
    );
  // The post's own article: its time links to it (to its history once edited). A post quoting it
  // links there too, but comes after it on the post's page, so the first match is the post.
  const caret = `article:has(a[href$="/status/${id}"] time, a[href$="/status/${id}/history"] time) ${X_EDIT.caret}`;
  const ready = async () => {
    await until(contents.loadURL(page), deadline, "x.com did not load the post");
    await until(evaluate(HOLD_MENUS, true), deadline, "Xtend kept X's menus busy");
    const shownBy = step(COMPOSER_TIMEOUT_MS);
    let own = (await query(cdp, caret))[0];
    while (own === undefined) {
      if (Date.now() >= shownBy) throw new Error("x.com did not show the post");
      await sleep(POLL_MS);
      own = (await query(cdp, caret))[0];
    }
    const ownObject = await objectOf(cdp, own);
    await click(cdp, own);
    const row = await ownEditRow(cdp, ownObject, step(CONTROL_TIMEOUT_MS)).catch(async (error) => {
      // X's menu, left open, would take the engine's next press.
      for (const type of ["rawKeyDown", "keyUp"] as const)
        await cdp("Input.dispatchKeyEvent", {
          type,
          key: "Escape",
          code: "Escape",
          windowsVirtualKeyCode: 27,
        });
      throw error;
    });
    await click(cdp, row);
    await waitForText(cdp, X_EDIT.button, X_EDIT.word, step(COMPOSER_TIMEOUT_MS)).catch(() => {
      throw new Error("x.com's composer did not open the post to edit");
    });
    await editingIt();
    const box = await clearForEdit(cdp, deadline);
    await typeText(cdp, box, command.text, command.styles ?? []);
    // Checked with no styles too: text typed after what X left would update the post with both.
    const shown = JSON.parse(String(await callOn(cdp, box, EDITOR_TEXT))) as { text: string };
    if (shown.text !== expectedEditor(command.text, []).text)
      throw new Error("x.com's composer did not take the new text");
    const button = await waitForNode(cdp, X_EDIT.button, step(CONTROL_TIMEOUT_MS), enabled).catch(
      () => {
        throw new Error("x.com kept Update off");
      },
    );
    if ((await textOf(cdp, button)) !== X_EDIT.word)
      throw new Error("x.com's composer left edit mode");
    await mayPress();
    return button;
  };
  let stop = () => {};
  try {
    const button = await ready().catch((error: unknown) => {
      throw unchanged(error);
    });
    // X's create requests from the press on; only the one that is this edit counts.
    stop = creates.listen();
    await press(await aimEdit(cdp, button));
    const confirmBy = step(CREATED_TIMEOUT_MS);
    let confirmed = false;
    for (;;) {
      const outcome = creates.outcome(editOf(id, command.text));
      if (outcome === "uncertain")
        throw new Error(
          "x.com's answers could not be told apart as this edit's; it may have gone through",
        );
      if (outcome !== null) return outcome.postId;
      if (Date.now() >= confirmBy) throw new Error("x.com did not confirm the edit");
      const [sheet] = confirmed ? [] : await query(cdp, X_EDIT.lastEditConfirm);
      if (sheet !== undefined && (await textOf(cdp, sheet)) === X_EDIT.word) {
        // X sends a last edit only from this confirm, so a refusal here changes nothing.
        await mayPress().catch((error: unknown) => {
          throw unchanged(error);
        });
        await press(await aimEdit(cdp, sheet));
        confirmed = true;
      }
      await sleep(POLL_MS);
    }
  } catch (error) {
    // No press stays down, whatever stopped the edit: let go off the control, at the page's
    // corner (X's backdrop there), so the press never completes into a click on it. Both go back
    // to back, as DevTools orders input; each wait is bounded, and the release goes regardless.
    const soon = Date.now() + CONTROL_TIMEOUT_MS;
    if (down) {
      const corner = { x: 0, y: 0, button: "left", clickCount: 1 };
      await Promise.allSettled(
        (["mouseMoved", "mouseReleased"] as const).map((type) =>
          until(
            Promise.resolve().then(() => raw("Input.dispatchMouseEvent", { type, ...corner })),
            soon,
            late,
          ),
        ),
      );
    }
    if (Date.now() < deadline) throw error;
    // Past the deadline: X's page loads again before the command settles, so the next starts clean,
    // unless X answers with a page that is not the edit's own (the post's, or the composer it
    // opened): the user moved it. A page that does not answer is taken as stuck on the edit's.
    const where = await until(
      raw("Runtime.evaluate", { expression: "location.pathname", returnByValue: true }),
      soon,
      late,
    ).then(
      (answer) => String((answer as { result: { value: unknown } }).result.value),
      () => "",
    );
    if (
      where === "" ||
      where === "/compose/post" ||
      new RegExp(`^/(?:i/web|[^/]+)/status/${id}(?:/history)?$`).test(where)
    )
      await until(contents.loadURL(page), soon, late).catch(() => {});
    if (pressed)
      throw new Error(`${late} after its press; it may have gone through`, { cause: error });
    throw error instanceof NotAttempted ? error : unchanged(error);
  } finally {
    stop();
    // Sent even late, the wait bounded: a page that no longer answers must not hold the queue.
    await until(
      raw("Runtime.evaluate", { expression: RELEASE_MENUS, returnByValue: true }),
      deadline,
      late,
    ).catch(() => {});
  }
}

/**
 * Sends a DM as the user would: opens X's message composer for the recipient, types and presses
 * Send, then waits for X to clear the composer, which it does once the message is sent and which
 * shows as Send turning disabled again.
 */
export async function dmThroughComposer(
  contents: Pick<Electron.WebContents, "loadURL">,
  cdp: Cdp,
  command: Extract<DesktopCommand, { type: "sessionDm" }>,
  deadline: number,
): Promise<void> {
  const step = (ms: number) => Math.min(Date.now() + ms, deadline);
  const send = 'button[data-testid="dmComposerSendButton"]';
  const input = await until(
    contents.loadURL(`https://x.com/messages/compose?recipient_id=${command.userId}`),
    deadline,
    "x.com's message composer did not load",
  )
    .then(() => waitForNode(cdp, '[data-testid="dmComposerTextInput"]', step(COMPOSER_TIMEOUT_MS)))
    .catch((error: unknown) => {
      throw untouched(error);
    });
  await click(cdp, input);
  await cdp("Input.insertText", { text: command.text });
  await click(cdp, await waitForNode(cdp, send, step(COMPOSER_TIMEOUT_MS), enabled));
  await waitForNode(cdp, send, step(CREATED_TIMEOUT_MS), (attrs) => !enabled(attrs)).catch(() => {
    throw new Error("x.com did not confirm the message");
  });
}

const PATHNAME = "location.pathname";
const pathname = async (cdp: Cdp) =>
  String(
    (
      (await cdp("Runtime.evaluate", { expression: PATHNAME, returnByValue: true })) as {
        result: { value: unknown };
      }
    ).result.value,
  );

/** Resolves with the first match of `route` on the page's path; fails at `deadline`. */
async function waitForRoute(cdp: Cdp, route: RegExp, deadline: number): Promise<string> {
  const match = route.exec(await pathname(cdp));
  if (match !== null) return match[1]!;
  if (Date.now() >= deadline) throw new Error(`x.com did not open ${route.source}`);
  await sleep(POLL_MS);
  return waitForRoute(cdp, route, deadline);
}

/** The button under `where` that says `word`, once X turns it on; fails at `deadline`. */
async function enabledText(
  cdp: Cdp,
  where: string,
  word: string,
  deadline: number,
): Promise<number> {
  const button = await waitForText(
    cdp,
    `${where} [role="button"], ${where} button`,
    word,
    deadline,
  );
  if (enabled(await attributes(cdp, button))) return button;
  if (Date.now() >= deadline) throw new Error(`x.com kept ${word} off`);
  await sleep(POLL_MS);
  return enabledText(cdp, where, word, deadline);
}

// The sheet's own Publish, run on its caption field, or null. Only inside a sheet found for
// certain: its dialog, or in the compact layout the caption's biggest container that holds X's
// reply select and none of X's editor (its composer, its title field); never `opener` (the
// editor's Publish pressed first). Without such a sheet nothing is pressed.
const SHEET_PUBLISH = `function (opener, word) {
  const editor = (n) => n.querySelector('[data-testid="composer"]') !== null ||
    [...n.querySelectorAll("textarea")].some((t) => t.name !== "articleTweetText") ||
    (opener.isConnected && n.contains(opener));
  let box = this.closest('[role="dialog"]');
  if (box === null)
    for (let n = this.parentElement; n !== null && !editor(n); n = n.parentElement)
      if (n.querySelector('select[data-testid="convoControl"]') !== null) box = n;
  if (box === null || editor(box)) return null;
  return [...box.querySelectorAll('[role="button"], button')].find((b) => b.textContent.trim() === word) ?? null;
}`;

/**
 * X's Publish sheet's own Publish, once X draws it and turns it on, never `opener` (the editor's
 * Publish, as a page object: node ids do not outlive the lookups after it); fails at `deadline`.
 */
async function sheetPublish(cdp: Cdp, opener: string, deadline: number): Promise<number> {
  const caption = await waitForNode(cdp, X_ARTICLE.caption, deadline);
  const { result } = (await cdp("Runtime.callFunctionOn", {
    objectId: await objectOf(cdp, caption),
    functionDeclaration: SHEET_PUBLISH,
    arguments: [{ objectId: opener }, { value: X_ARTICLE.publishWord }],
    returnByValue: false,
  })) as { result: { objectId?: string } };
  if (result.objectId !== undefined) {
    const { nodeId } = (await cdp("DOM.requestNode", { objectId: result.objectId })) as {
      nodeId: number;
    };
    if (enabled(await attributes(cdp, nodeId))) return nodeId;
  }
  if (Date.now() >= deadline)
    throw new Error("x.com's Publish sheet showed no Publish of its own to press");
  await sleep(POLL_MS);
  return sheetPublish(cdp, opener, deadline);
}

// X's editor is Draft.js: a paste event with HTML on its clipboard is what pasting does, and X's
// own paste handler turns it into X's blocks.
const PASTE = `function (html) {
  const text = document.createElement("div");
  text.innerHTML = html;
  const data = new DataTransfer();
  data.setData("text/html", html);
  data.setData("text/plain", text.innerText);
  this.focus();
  this.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  return this.textContent.trim() !== "";
}`;

/** The last match of `selector` once there are more than `count`; fails at `deadline`. */
async function moreThan(
  cdp: Cdp,
  selector: string,
  count: number,
  deadline: number,
): Promise<number> {
  const nodes = await query(cdp, selector);
  if (nodes.length > count) return nodes.at(-1)!;
  if (Date.now() >= deadline) throw new Error(`x.com drew nothing new for ${selector}`);
  await sleep(POLL_MS);
  return moreThan(cdp, selector, count, deadline);
}

const FOCUS = "function () { this.focus(); return true; }";

/**
 * The caret at the end of X's Article body, moved by the browser's own command as the End key
 * moves it, so X's editor (Draft.js) reads it from the page's selection as it does a user's.
 */
async function caretToEnd(cdp: Cdp, body: number): Promise<void> {
  await callOn(cdp, body, FOCUS);
  for (const type of ["rawKeyDown", "keyUp"] as const)
    await cdp("Input.dispatchKeyEvent", {
      type,
      key: "End",
      code: "End",
      windowsVirtualKeyCode: 35,
      commands: type === "rawKeyDown" ? ["moveToEndOfDocument"] : [],
    });
}

/**
 * Places a photo set (or video) or a GIF at the end of X's Article body as X's own Insert menu
 * does: Insert, then Media with the files in the file input its dialog opens, or GIF with the
 * query typed in X's GIF search and the same tile pressed; then X's caption under it.
 */
async function insertArticleMedia(
  cdp: Cdp,
  part: Exclude<ArticlePart, { readonly kind: "paste" }>,
  deadline: number,
): Promise<void> {
  const step = (ms: number) => Math.min(Date.now() + ms, deadline);
  await caretToEnd(cdp, await waitForNode(cdp, X_ARTICLE.body, step(CONTROL_TIMEOUT_MS)));
  const placed = (await query(cdp, X_ARTICLE.bodyMedia)).length;
  const inputs = (await query(cdp, X_ARTICLE.fileInput)).length;
  await click(
    cdp,
    await waitForText(
      cdp,
      'button, [role="button"]',
      X_ARTICLE.insertWord,
      step(CONTROL_TIMEOUT_MS),
    ),
  );
  const word = part.kind === "media" ? X_ARTICLE.mediaWord : X_ARTICLE.gifWord;
  await click(cdp, await waitForText(cdp, X_ARTICLE.insertRow, word, step(CONTROL_TIMEOUT_MS)));
  if (part.kind === "media") {
    const input = await moreThan(cdp, X_ARTICLE.fileInput, inputs, step(COMPOSER_TIMEOUT_MS));
    await cdp("DOM.setFileInputFiles", { nodeId: input, files: [...part.paths] });
  } else {
    const field = await waitForNode(cdp, X_COMPOSER.gifSearch, step(COMPOSER_TIMEOUT_MS));
    if ((await callOn(cdp, field, FILL, part.gif.query)) !== true)
      throw new Error("x.com's GIF search did not take the query");
    // X's id is the provider's behind X's prefix (giphy_<id>), and the preview's URL holds it.
    const path = `/${part.gif.id.replace(/^[a-z]+_/, "")}/`;
    const tile = await findTile(cdp, path, step(COMPOSER_TIMEOUT_MS)).catch(() => {
      throw new Error(`x.com's GIF search showed no "${part.gif.id}" for "${part.gif.query}"`);
    });
    await cdp("DOM.scrollIntoViewIfNeeded", { nodeId: tile });
    await click(cdp, tile);
    await waitForGone(cdp, X_COMPOSER.gifSearch, step(CONTROL_TIMEOUT_MS));
  }
  // The upload may take what is left.
  await moreThan(cdp, X_ARTICLE.bodyMedia, placed, deadline);
  if (part.caption.trim() === "") return;
  // Blocks go in from the top, so the last caption is this one's.
  await click(cdp, await waitForNode(cdp, X_ARTICLE.blockCaption, step(CONTROL_TIMEOUT_MS)));
  await cdp("Input.insertText", { text: part.caption });
}

/**
 * Publishes an Article through X's own editor, as the user would: X's create, the title, the cover
 * through X's file input and crop step, the body's parts in order, then X's Publish and its sheet's.
 * Before that last press a failure has published nothing, though X keeps the draft it made.
 */
async function articleThroughEditor(
  contents: Pick<Electron.WebContents, "loadURL">,
  cdp: Cdp,
  command: Extract<DesktopCommand, { type: "sessionArticle" }>,
  deadline: number,
): Promise<string> {
  const step = (ms: number) => Math.min(Date.now() + ms, deadline);
  const create = await until(
    contents.loadURL(X_ARTICLE.home),
    deadline,
    "x.com's Articles did not load",
  )
    .then(() => waitForNode(cdp, X_ARTICLE.create, step(COMPOSER_TIMEOUT_MS)))
    .catch(() => {
      throw new NotAttempted(
        "X shows no Articles for this account (Premium on X); nothing was published",
      );
    });
  const kept = (error: unknown) =>
    new NotAttempted(
      `${error instanceof Error ? error.message : String(error)}; nothing was published, and X keeps the draft it made in its Articles`,
    );
  const ready = async () => {
    await click(cdp, create);
    await waitForRoute(cdp, X_ARTICLE.editRoute, step(COMPOSER_TIMEOUT_MS));
    await click(cdp, await waitForNode(cdp, X_ARTICLE.title, step(COMPOSER_TIMEOUT_MS)));
    await cdp("Input.insertText", { text: command.title });
    if (command.coverPath !== undefined) {
      const input = await waitForNode(cdp, X_ARTICLE.coverInput, step(CONTROL_TIMEOUT_MS));
      await cdp("DOM.setFileInputFiles", { nodeId: input, files: [command.coverPath] });
      await click(
        cdp,
        await waitForNode(cdp, X_ARTICLE.coverApply, step(COMPOSER_TIMEOUT_MS), enabled),
      );
      // The upload may take what is left.
      await waitForNode(cdp, X_ARTICLE.coverSaved, deadline);
    }
    for (const part of command.parts) {
      if (part.kind !== "paste") {
        await insertArticleMedia(cdp, part, deadline);
        continue;
      }
      const body = await waitForNode(cdp, X_ARTICLE.body, step(CONTROL_TIMEOUT_MS));
      await caretToEnd(cdp, body);
      if ((await callOn(cdp, body, PASTE, part.html)) !== true)
        throw new Error("x.com's editor did not take the paste");
    }
    // X saves the content a few seconds after the paste; Publish stays off until it has.
    // Found in the whole page, wherever X's layout puts the editor's app bar.
    const opener = await enabledText(cdp, "body", X_ARTICLE.publishWord, deadline);
    const openerObject = await objectOf(cdp, opener);
    await click(cdp, opener);
    // X's Publish sheet is a dialog on a wide window and the whole route in its compact layout
    // (the engine's usual width), so its fields are found by their own names, in either.
    await waitForNode(cdp, X_ARTICLE.caption, step(COMPOSER_TIMEOUT_MS));
    const reply = command.replySettings;
    if (reply !== undefined && reply !== "everyone") {
      const select = await waitForNode(cdp, X_ARTICLE.replyControl, step(CONTROL_TIMEOUT_MS));
      if ((await pick(cdp, select, X_ARTICLE_REPLIES[reply])) !== true)
        throw new Error("x.com's Publish dialog did not take who can reply");
    }
    if (command.caption !== undefined) {
      await click(cdp, await waitForNode(cdp, X_ARTICLE.caption, step(CONTROL_TIMEOUT_MS)));
      await cdp("Input.insertText", { text: command.caption });
    }
    return sheetPublish(cdp, openerObject, step(CONTROL_TIMEOUT_MS));
  };
  const confirm = await ready().catch((error: unknown) => {
    throw kept(error);
  });
  await click(cdp, confirm);
  return waitForRoute(cdp, X_ARTICLE.publishedRoute, step(CREATED_TIMEOUT_MS)).catch(() => {
    throw new Error("x.com did not confirm the Article");
  });
}
