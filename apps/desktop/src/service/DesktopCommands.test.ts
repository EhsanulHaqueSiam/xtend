import { DESKTOP_COMMAND_LIMIT_MS } from "@xtend/contracts";
import { afterEach, expect, it, vi } from "vite-plus/test";

import type { XPost } from "@xtend/contracts";
import type { OverlaySave } from "../ipc/channels.ts";
import {
  commandRunner,
  dmThroughComposer,
  editOf,
  createRequests,
  likeOnPage,
  overlaySaver,
  postOf,
  postThroughComposer,
} from "./DesktopCommands.ts";

// Every test runs on fake timers from here: deadlines are this plus the command's budget.
const T0 = Date.parse("2026-10-31T12:00:00.000Z");

// x.com's DOM over CDP: the home page's inline composer first, the compose modal after it in
// X's layers root, with the same test ids. Node ids: 1x inline, 2x modal.
const MATCHES: Record<string, Array<number>> = {
  'div[data-testid="tweetTextarea_0"]': [11, 21],
  'input[data-testid="fileInput"]': [12, 22],
  'button[data-testid="tweetButton"]': [23],
};
/** Content quads, clockwise from the top-left corner. */
const BOXES: Record<number, Array<number>> = {
  11: [600, 280, 800, 280, 800, 320, 600, 320],
  21: [100, 50, 300, 50, 300, 90, 100, 90],
  23: [500, 200, 560, 200, 560, 236, 500, 236],
};

it("types into the compose modal, not the inline composer behind it, and presses Post once uploads finish", async () => {
  vi.useFakeTimers({ now: T0 });
  const log: Array<string> = [];
  const loaded: Array<string> = [];
  let buttonPolls = 0;
  const cdp = async (method: string, params: Record<string, unknown> = {}) => {
    switch (method) {
      case "DOM.getDocument":
        return { root: { nodeId: 1 } };
      case "DOM.querySelectorAll":
        return { nodeIds: MATCHES[String(params.selector)] ?? [] };
      case "DOM.getAttributes":
        // Post stays disabled while the media uploads.
        if (params.nodeId === 23 && buttonPolls++ === 0) {
          log.push("button disabled");
          return { attributes: ["aria-disabled", "true"] };
        }
        return { attributes: [] };
      case "DOM.getBoxModel":
        return { model: { content: BOXES[Number(params.nodeId)] } };
      case "Input.dispatchMouseEvent":
        if (params.type === "mousePressed") log.push(`press ${params.x},${params.y}`);
        return {};
      case "Input.insertText":
        log.push(`type ${params.text}`);
        return {};
      case "DOM.setFileInputFiles":
        log.push(`files ${params.nodeId} ${String(params.files)}`);
        return {};
      case "Runtime.evaluate":
        return { result: { value: loaded.length > 0 ? "/compose/post" : "/home" } };
      default:
        throw new Error(`unexpected ${method}`);
    }
  };

  const creates = createRequests();
  const posting = postThroughComposer(
    { loadURL: async (url) => void loaded.push(url) },
    answering(cdp, creates, () => "777", "42"),
    { type: "sessionPost", text: "hello", mediaPaths: ["/tmp/a.png"], replyToPostId: "42" },
    creates,
    T0 + 60_000,
  );
  await vi.runAllTimersAsync();
  const postId = await posting;

  expect(postId).toBe("777");
  expect(loaded).toEqual(["https://x.com/intent/post?in_reply_to=42"]);
  expect(log).toEqual([
    "press 200,70",
    "type hello",
    "files 22 /tmp/a.png",
    "button disabled",
    "press 530,218",
  ]);
});

afterEach(() => {
  vi.useRealTimers();
});

type Cdp = (method: string, params?: Record<string, unknown>) => Promise<unknown>;
let sent = 0;
/**
 * X behind `cdp`: a press of Post (530 is the middle of its box) sends a create request for the
 * text typed since the last press, a reply to `replyTo`, as the capture hands it to `creates`;
 * X answers it with `id()`, unless that is undefined.
 */
const answering =
  (
    cdp: Cdp,
    creates: ReturnType<typeof createRequests>,
    id: () => string | Promise<string> | undefined,
    replyTo?: string,
  ): Cdp =>
  async (method, params = {}) => {
    const answer = await cdp(method, params);
    if (method === "Input.insertText") typed += String(params.text);
    if (
      method === "Input.dispatchMouseEvent" &&
      params.type === "mousePressed" &&
      params.x === 530
    ) {
      const request = `r${++sent}`;
      const reply = replyTo === undefined ? undefined : { in_reply_to_tweet_id: replyTo };
      creates.request(
        request,
        Promise.resolve(JSON.stringify({ variables: { tweet_text: typed, reply } })),
      );
      typed = "";
      const postId = id();
      if (postId !== undefined)
        void Promise.resolve(postId).then((p) => creates.answered(request, p));
    }
    return answer;
  };
let typed = "";

/** The compose modal over CDP; Post stays disabled until `uploadedAt`. Logs what a user would see happen. */
const composer = (log: Array<string>, uploadedAt = 0) => ({
  contents: {
    loadURL: async (url: string) => void log.push(`load ${url}`),
  },
  cdp: async (method: string, params: Record<string, unknown> = {}) => {
    switch (method) {
      case "DOM.getDocument":
        return { root: { nodeId: 1 } };
      case "DOM.querySelectorAll":
        return { nodeIds: MATCHES[String(params.selector)] ?? [] };
      case "DOM.getAttributes":
        return {
          attributes:
            params.nodeId === 23 && (vi.getMockedSystemTime()?.getTime() ?? 0) < uploadedAt
              ? ["aria-disabled", "true"]
              : [],
        };
      case "DOM.getBoxModel":
        return { model: { content: BOXES[Number(params.nodeId)] } };
      case "Input.dispatchMouseEvent":
        // 530 is the middle of the Post button's box.
        if (params.type === "mousePressed" && params.x === 530) log.push("press Post");
        return {};
      case "Input.insertText":
        log.push(`type ${params.text}`);
        return {};
      case "DOM.setFileInputFiles":
        return {};
      // X's composer as a page of its own once loaded, Home again once it has the post.
      case "Runtime.evaluate":
        return {
          result: {
            value: log
              .findLast((l) => l.startsWith("load ") || l === "press Post")
              ?.startsWith("load ")
              ? "/compose/post"
              : "/home",
          },
        };
      default:
        throw new Error(`unexpected ${method}`);
    }
  },
});

const post = (text: string, mediaPaths: Array<string> = []) =>
  ({ type: "sessionPost", text, mediaPaths }) as const;

it("waits for a long video upload, past the 15s the composer itself gets", async () => {
  vi.useFakeTimers({ now: T0 });
  const log: Array<string> = [];
  const page = composer(log, T0 + 90_000);
  const creates = createRequests();
  const run = commandRunner({
    ...page,
    // X answers a second after Post, on the faked clock.
    cdp: answering(page.cdp, creates, () => {
      const created = Promise.withResolvers<string>();
      setTimeout(() => created.resolve("9"), 1_000);
      return created.promise;
    }),
    navigate: () => {},
    creates,
    sessionPostingEnabled: async () => true,
  });
  const result = run(post("clip", ["/tmp/clip.mp4"]));
  await vi.advanceTimersByTimeAsync(92_000);
  await expect(result).resolves.toEqual({ type: "sessionPost", postId: "9" });
  expect(log.filter((l) => l === "press Post")).toHaveLength(1);
});

it("runs a post that arrives over a new socket only after the one orphaned by the old socket ends", async () => {
  vi.useFakeTimers({ now: T0 });
  const log: Array<string> = [];
  const page = composer(log);
  let finishFirstLoad = () => {};
  let loads = 0;
  const ids = ["1", "2"];
  const creates = createRequests();
  const run = commandRunner({
    contents: {
      loadURL: (url) => {
        log.push(`load ${url}`);
        // The first post's page is still loading when the socket drops.
        return loads++ === 0
          ? new Promise<void>((resolve) => (finishFirstLoad = resolve))
          : Promise.resolve();
      },
    },
    cdp: answering(page.cdp, creates, () => ids.shift()!),
    navigate: () => {},
    creates,
    sessionPostingEnabled: async () => true,
  });

  const first = run(post("first"));
  const second = run(post("second"));
  await vi.advanceTimersByTimeAsync(10);
  // The second post must not navigate away from the first one's composer.
  expect(log).toEqual(["load https://x.com/compose/post"]);

  finishFirstLoad();
  await expect(first).resolves.toEqual({ type: "sessionPost", postId: "1" });
  await expect(second).resolves.toEqual({ type: "sessionPost", postId: "2" });
  expect(log).toEqual([
    "load https://x.com/compose/post",
    "type first",
    "press Post",
    "load https://x.com/compose/post",
    "type second",
    "press Post",
  ]);
});

it("gives up on a composer that never loads by the limit, and refuses what waited behind it untouched", async () => {
  vi.useFakeTimers();
  const log: Array<string> = [];
  const run = commandRunner({
    contents: {
      loadURL: (url) => {
        log.push(`load ${url}`);
        return new Promise(() => {});
      },
    },
    cdp: composer(log).cdp,
    navigate: (url) => log.push(`navigate ${url}`),
    creates: createRequests(),
    sessionPostingEnabled: async () => true,
  });
  const stuck = run(post("first"));
  const queued = run({ type: "sessionNavigate", url: "https://x.com/i/web/status/1" });
  const outcomes = Promise.allSettled([stuck, queued]);
  await vi.advanceTimersByTimeAsync(DESKTOP_COMMAND_LIMIT_MS.sessionPost);
  const [a, b] = await outcomes;
  // Neither got as far as typing, so the service may safely send them again.
  expect(a).toMatchObject({
    status: "rejected",
    reason: { message: "x.com's composer did not load", notAttempted: true },
  });
  expect(b).toMatchObject({
    status: "rejected",
    reason: {
      message: "sessionNavigate waited out its time behind another command",
      notAttempted: true,
    },
  });
  expect(log).toEqual(["load https://x.com/compose/post"]);
});

it("refuses a post while session posting is off, before touching the page", async () => {
  const log: Array<string> = [];
  const run = commandRunner({
    ...composer(log),
    navigate: () => {},
    creates: createRequests(),
    sessionPostingEnabled: async () => false,
  });
  await expect(run(post("hi"))).rejects.toMatchObject({
    message: "session posting is off in Settings",
    notAttempted: true,
  });
  expect(log).toEqual([]);
});

it("tells a composer that never drew its text box from one that failed after typing", async () => {
  vi.useFakeTimers();
  const log: Array<string> = [];
  const page = composer(log);
  let drawn = false;
  const run = commandRunner({
    contents: page.contents,
    // X's page loaded, but its compose modal only shows up for the second post.
    cdp: (method, params = {}) =>
      method === "DOM.querySelectorAll" && !drawn
        ? Promise.resolve({ nodeIds: [] })
        : page.cdp(method, params),
    navigate: () => {},
    // X never confirms, so the post that was typed and sent may be on X or not.
    creates: createRequests(),
    sessionPostingEnabled: async () => true,
  });

  const blank = run(post("first")).catch((error: unknown) => error);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(await blank).toMatchObject({
    message: 'composer element not ready: div[data-testid="tweetTextarea_0"]',
    notAttempted: true,
  });

  drawn = true;
  const unconfirmed = run(post("second")).catch((error: unknown) => error);
  // The first one's composer is still open: the second waits for it to leave, then takes it.
  await vi.advanceTimersByTimeAsync(18_000);
  const error = await unconfirmed;
  expect(error).toMatchObject({ message: "x.com did not confirm the post" });
  expect(error).not.toHaveProperty("notAttempted");
  expect(log.filter((l) => !l.startsWith("load"))).toEqual(["type second", "press Post"]);
});

it("acknowledges saving and success, and permits retry after a disconnected or failed save", async () => {
  const post: XPost = {
    postId: "20",
    url: "https://x.com/jack/status/20",
    text: "hello",
    createdAt: "2026-10-23T00:00:00Z",
    lang: "en",
    isReply: false,
    isRepost: false,
    hasMedia: false,
    hasLink: false,
    author: {
      userId: "1",
      handle: "jack",
      name: "Jack",
      followers: 500,
      verified: false,
      avatarUrl: null,
    },
    metrics: { views: 1000, likes: 2, reposts: 0, replies: 0, quotes: 0, bookmarks: 0 },
  };
  const statuses: Array<OverlaySave> = [];
  let finish = () => {};
  let connected = false;
  const write = vi.fn(async () => {
    if (!connected) throw new Error("Service not connected");
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
  });
  const save = overlaySaver({ save: write, acknowledge: (status) => statuses.push(status) });
  save(post);
  await expect.poll(() => statuses.at(-1)?.state).toBe("failed");
  connected = true;
  save(post);
  save(post);
  expect(write).toHaveBeenCalledTimes(2);
  expect(statuses.at(-1)?.state).toBe("saving");
  finish();
  await expect.poll(() => statuses.at(-1)?.state).toBe("saved");
  expect(statuses.map((status) => status.state)).toEqual(["saving", "failed", "saving", "saved"]);
  expect(statuses.every((status) => status.postId === "20")).toBe(true);
});

it("likes the post's own article on its page, waits for X to show it liked, and skips a liked one", async () => {
  vi.useFakeTimers({ now: T0 });
  const article = 'article:has(a[href$="/status/9"] time)';
  const either = `${article} button[data-testid="like"], ${article} button[data-testid="unlike"]`;
  const presses: Array<string> = [];
  const page = (likedAlready: boolean) => {
    let liked = likedAlready;
    return async (method: string, params: Record<string, unknown> = {}) => {
      switch (method) {
        case "DOM.getDocument":
          return { root: { nodeId: 1 } };
        case "DOM.querySelectorAll":
          if (params.selector === either) return { nodeIds: [5] };
          if (params.selector === `${article} button[data-testid="unlike"]`)
            return { nodeIds: liked ? [5] : [] };
          throw new Error(`unexpected selector ${String(params.selector)}`);
        case "DOM.getAttributes":
          return { attributes: ["data-testid", liked ? "unlike" : "like"] };
        case "DOM.getBoxModel":
          return { model: { content: [0, 0, 20, 0, 20, 20, 0, 20] } };
        case "Input.dispatchMouseEvent":
          if (params.type === "mouseReleased") {
            presses.push("like");
            liked = true;
          }
          return {};
        default:
          throw new Error(`unexpected ${method}`);
      }
    };
  };
  const loaded: Array<string> = [];
  const contents = { loadURL: async (url: string) => void loaded.push(url) };

  for (const liked of [false, true]) {
    // Running the first like out moved the clock to its deadline; each like gets its own budget.
    vi.setSystemTime(T0);
    const liking = likeOnPage(contents, page(liked), "9", T0 + 5_000);
    await vi.runAllTimersAsync();
    await liking;
  }
  expect(loaded).toEqual(["https://x.com/i/web/status/9", "https://x.com/i/web/status/9"]);
  expect(presses).toEqual(["like"]);
});

it("DMs through X's message composer, presses Send once it enables, and waits for X to clear it", async () => {
  vi.useFakeTimers({ now: T0 });
  const log: Array<string> = [];
  // Send is disabled while the composer is empty: before typing and again once X sent the message.
  let typed = "";
  const cdp = async (method: string, params: Record<string, unknown> = {}) => {
    switch (method) {
      case "DOM.getDocument":
        return { root: { nodeId: 1 } };
      case "DOM.querySelectorAll":
        if (params.selector === '[data-testid="dmComposerTextInput"]') return { nodeIds: [31] };
        if (params.selector === 'button[data-testid="dmComposerSendButton"]')
          return { nodeIds: [32] };
        throw new Error(`unexpected selector ${String(params.selector)}`);
      case "DOM.getAttributes":
        return {
          attributes: params.nodeId === 32 && typed === "" ? ["aria-disabled", "true"] : [],
        };
      case "DOM.getBoxModel":
        return {
          model: {
            content:
              params.nodeId === 32 ? [50, 0, 70, 0, 70, 20, 50, 20] : [0, 0, 20, 0, 20, 20, 0, 20],
          },
        };
      case "Input.dispatchMouseEvent":
        if (params.type === "mouseReleased") {
          // 60 is the middle of Send's box; X clears the composer once the message is sent.
          log.push(params.x === 60 ? "press Send" : "focus");
          if (params.x === 60) typed = "";
        }
        return {};
      case "Input.insertText":
        typed = String(params.text);
        log.push(`type ${typed}`);
        return {};
      default:
        throw new Error(`unexpected ${method}`);
    }
  };
  const sending = dmThroughComposer(
    { loadURL: async (url) => void log.push(`load ${url}`) },
    cdp,
    { type: "sessionDm", userId: "42", text: "hey" },
    T0 + 5_000,
  );
  await vi.runAllTimersAsync();
  await sending;
  expect(log).toEqual([
    "load https://x.com/messages/compose?recipient_id=42",
    "focus",
    "type hey",
    "press Send",
  ]);
});

it("refuses a DM untouched when X's message composer never draws", async () => {
  vi.useFakeTimers();
  const log: Array<string> = [];
  const run = commandRunner({
    contents: { loadURL: async (url) => void log.push(`load ${url}`) },
    cdp: async (method) =>
      method === "DOM.getDocument" ? { root: { nodeId: 1 } } : { nodeIds: [] },
    navigate: () => {},
    creates: createRequests(),
    sessionPostingEnabled: async () => true,
  });
  const result = run({ type: "sessionDm", userId: "42", text: "hey" }).catch((e: unknown) => e);
  await vi.advanceTimersByTimeAsync(15_000);
  expect(await result).toMatchObject({ notAttempted: true });
  expect(log).toEqual(["load https://x.com/messages/compose?recipient_id=42"]);
});

it("takes as an edit's answer only X's answer to the one request that is that edit", async () => {
  const body = (text: string, previous: string) =>
    Promise.resolve(
      JSON.stringify({
        variables: { tweet_text: text, edit_options: { previous_tweet_id: previous } },
      }),
    );
  const outcome = async (
    requests: ReadonlyArray<readonly [string, Promise<string | undefined>]>,
  ) => {
    const creates = createRequests();
    // A request sent before the press is never one of its own.
    creates.request("r0", body("Fixed the typo", "701"));
    const stop = creates.listen();
    for (const [id, sent] of requests) creates.request(id, sent);
    await Promise.resolve();
    for (const [id] of requests) creates.answered(id, `9${id.slice(1)}`);
    creates.answered("r0", "900");
    const result = creates.outcome(editOf("701", "Fixed  the\ntypo"));
    stop();
    return result;
  };
  // Its whole text (whitespace as X sends it) and its edit target, nothing less.
  expect(
    await outcome([
      ["r1", body("Fixed the typo and more", "701")],
      ["r2", body("Fixed the typo", "702")],
      ["r3", body("Fixed the typo", "701")],
    ]),
  ).toEqual({ postId: "93" });
  // A body the capture could not read, or two requests that are this edit: uncertain.
  expect(
    await outcome([
      ["r1", Promise.resolve(undefined)],
      ["r3", body("Fixed the typo", "701")],
    ]),
  ).toBe("uncertain");
  expect(
    await outcome([
      ["r1", body("Fixed the typo", "701")],
      ["r3", body("Fixed the typo", "701")],
    ]),
  ).toBe("uncertain");
  // A body still being read: wait for it.
  expect(await outcome([["r1", new Promise<string>(() => {})]])).toBe(null);
});

it("takes as a post's answer only X's answer to its own create, never a late one for an earlier post", async () => {
  vi.useFakeTimers({ now: T0 });
  const log: Array<string> = [];
  const page = composer(log);
  const creates = createRequests();
  // X answers the first post only 20 s after Post, past its wait: it lands after the second's press.
  const answers = [
    () => {
      const late = Promise.withResolvers<string>();
      setTimeout(() => late.resolve("1"), 20_000);
      return late.promise;
    },
    () => {
      const own = Promise.withResolvers<string>();
      setTimeout(() => own.resolve("2"), 6_000);
      return own.promise;
    },
  ];
  const run = commandRunner({
    ...page,
    cdp: answering(page.cdp, creates, () => answers.shift()!()),
    navigate: () => {},
    creates,
    sessionPostingEnabled: async () => true,
  });
  const first = run(post("first")).catch((e: unknown) => e);
  const second = run(post("second"));
  await vi.advanceTimersByTimeAsync(40_000);
  expect(await first).toMatchObject({ message: "x.com did not confirm the post" });
  await expect(second).resolves.toEqual({ type: "sessionPost", postId: "2" });
});

it("tells a post's create by its whole text and reply target, and an edit's apart from it", async () => {
  const creates = createRequests();
  const stop = creates.listen();
  const send = (id: string, variables: object) =>
    creates.request(id, Promise.resolve(JSON.stringify({ variables })));
  send("r1", { tweet_text: "gm", reply: { in_reply_to_tweet_id: "8" } });
  send("r2", { tweet_text: "gm", edit_options: { previous_tweet_id: "7" } });
  send("r3", { tweet_text: "gm", reply: null });
  await Promise.resolve();
  for (const id of ["r1", "r2", "r3"]) creates.answered(id, `9${id.slice(1)}`);
  expect([
    creates.outcome(postOf("gm", undefined)),
    creates.outcome(postOf("gm", "8")),
    creates.outcome(postOf("gm", "9")),
    creates.outcome(editOf("7", "gm")),
  ]).toEqual([{ postId: "93" }, { postId: "91" }, null, { postId: "92" }]);
  stop();
});

it("refuses an edit untouched past the service's deadline for it, or when Settings answers only after it", async () => {
  vi.useFakeTimers({ now: T0 });
  const log: Array<string> = [];
  const runner = (enabled: () => Promise<boolean>) =>
    commandRunner({
      ...composer(log),
      navigate: () => {},
      creates: createRequests(),
      sessionPostingEnabled: enabled,
    });
  const edit = (deadline: number) =>
    ({ type: "sessionEditPost", postId: "701", text: "fixed", deadline }) as const;
  // Read late, behind a long command: its own limit is not used up, the service's deadline is.
  await expect(runner(async () => true)(edit(T0 - 1))).rejects.toMatchObject({
    message: "the edit waited out its time behind another command",
    notAttempted: true,
  });
  const lateSettings = () => {
    const answer = Promise.withResolvers<boolean>();
    setTimeout(() => answer.resolve(true), 70_000);
    return answer.promise;
  };
  const slow = runner(lateSettings)(edit(T0 + 60_000)).catch((e) => e);
  await vi.runAllTimersAsync();
  await expect(slow).resolves.toMatchObject({ notAttempted: true });
  expect(log).toEqual([]);
});

it("loads X's composer once X's last one has gone, and types only once X's page is the composer", async () => {
  vi.useFakeTimers({ now: T0 });
  const log: Array<string> = [];
  const page = composer(log);
  // The thread's last post went out: X's composer leaves 2s later, and the load that follows
  // settles while X's page still reads Home for another second.
  const at = () => vi.getMockedSystemTime()!.getTime() - T0;
  const cdp = (method: string, params?: Record<string, unknown>) => {
    const now = at();
    if (method === "Runtime.evaluate" && now < 3_000)
      return Promise.resolve({ result: { value: now < 2_000 ? "/compose/post" : "/home" } });
    if (method === "Input.insertText") log.push(now < 3_000 ? "typing on Home" : "typing");
    return page.cdp(method, params);
  };
  const creates = createRequests();
  const posting = postThroughComposer(
    {
      loadURL: async (url) =>
        void log.push(`load ${url}${at() < 2_000 ? " over X's composer" : ""}`),
    },
    answering(cdp, creates, () => "42", "41"),
    { ...post("second"), replyToPostId: "41" },
    creates,
    T0 + 60_000,
  );
  await vi.runAllTimersAsync();
  await expect(posting).resolves.toBe("42");
  expect(log).toEqual([
    "load https://x.com/intent/post?in_reply_to=41",
    "typing",
    "type second",
    "press Post",
  ]);
});
