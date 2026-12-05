import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import type { EngineBatch, GrokCapture, ObservationBatch, ObservedPost } from "@xtend/contracts";
import type * as Electron from "electron";

import {
  isCreateTweetOperation,
  isGraphqlUrl,
  isViewerOperation,
  normalizeGraphqlResponse,
  readCreatedPostId,
  readViewerHandle,
  sourceFromOperation,
} from "./normalizeGraphql.ts";
import {
  hasEngineContent,
  isAccountSettingsUrl,
  isKnownFollowersUrl,
  isProfileSaveUrl,
  isSpaceCaptionsUrl,
  rateLimitBatch,
  renderAccountSettings,
  renderEngineBatch,
  renderKnownFollowers,
  renderProfileSave,
  renderSpaceCaptions,
  requestVariables,
} from "./engineBatch.ts";

const REATTACH_MS = 2_000;
const DRAIN_MS = 30_000;
const BADGE_COUNTS_PATH = /\/i\/api\/graphql\/[^/]+\/ViewerBadgeCounts(?:\?|$)/;
/** Responses that never finish (a stream, a body cut off) would otherwise stay in `pending` for good. */
const MAX_PENDING = 200;
/** A service away for days must not fill the disk; the oldest observations are worth least. */
const MAX_QUEUED = 1_000;

/**
 * Reads GraphQL responses the session view already received and forwards the
 * posts in them to the service. Chrome DevTools Protocol, not a page script:
 * x.com's own JavaScript is never touched, and nothing is sent back to X.
 */
export interface SessionCaptureOptions {
  readonly serviceUrl: string;
  /** Bearer token for the service's observations route. */
  readonly serviceToken: string;
  /** The account whose session partition this view is; every batch is filed under it. */
  readonly accountId: number;
  /** Batches the service did not acknowledge wait here until it is back. */
  readonly queueDir: string;
  readonly log: (message: string, detail?: unknown) => void;
  /** Every batch the normalizer recognized, before it is sent; the overlay feeds on it. */
  readonly onPosts?: (posts: ReadonlyArray<ObservedPost>, viewerHandle: string | null) => void;
  /** Every response's posts as Xtend's own X screens draw them, tagged with X's operation. */
  readonly onRender?: (batch: EngineBatch) => void;
  /** The id x.com returned for a post the session just created (CreateTweet), and its request's. */
  readonly onCreatedPost?: (postId: string, requestId: string) => void;
  /**
   * X's create request as it goes, by its DevTools id, with its body as it is read (undefined when
   * it cannot be): an edit tells its own request apart by it.
   */
  readonly onCreateRequest?: (requestId: string, body: Promise<string | undefined>) => void;
  /**
   * X's older Grok client's GraphQL answers and streamed answer lines, for the window only: they
   * never reach the service, a log or an observation.
   */
  readonly onGrok?: (capture: GrokCapture) => void;
  /** The signed-in handle from X's nav, for sessions that never make the Viewer call. */
  readonly fallbackViewer?: () => string | null;
}

export function attachSessionCapture(
  contents: Electron.WebContents,
  options: SessionCaptureOptions,
): () => void {
  const pending = new Map<string, string>();
  // X's streamed Grok answers in flight, by request.
  const streams = new Map<string, GrokStream>();
  const streamBytes = (id: string, stream: GrokStream, base64: string, last = false) => {
    const text = stream.decoder.decode(Buffer.from(base64, "base64"), { stream: !last });
    const lines = (stream.rest + text + (last ? "\n" : "")).split("\n");
    stream.rest = lines.pop() ?? "";
    for (const line of lines)
      if (line.trim() !== "") options.onGrok?.({ kind: "chunk", stream: id, line });
  };
  const endStream = (id: string, stream: GrokStream) => {
    streams.delete(id);
    streamBytes(id, stream, "", true);
    options.onGrok?.({ kind: "end", stream: id });
  };
  // DevTools let go of the view, or the capture stopped: X's answers in flight will never finish.
  const dropStreams = () => {
    for (const id of streams.keys()) options.onGrok?.({ kind: "end", stream: id });
    streams.clear();
  };
  // A POST's body (X sends HomeTimeline as one) holds the variables that say which Home tab it is for.
  const postData = new Map<string, string>();
  // X uses the same operation for other signed-in accounts. Keep only reads whose request we saw.
  const ownBadgeRequests = new Set<string>();
  // The conversation each of X's Grok asks names, by request, until its answer starts.
  const streamChats = new Map<string, string | null>();
  const debug = contents.debugger;
  // Learned from x.com's own Viewer call; null until the session has loaded once.
  let viewerHandle: string | null = null;
  let stopped = false;
  let reattachTimer: ReturnType<typeof setTimeout> | undefined;

  // A long post's body may come in parts (postDataEntries) or not at all, then only on request.
  const createBody = async (requestId: string, request: Record<string, unknown> | undefined) => {
    if (typeof request?.postData === "string") return request.postData;
    const parts = Array.isArray(request?.postDataEntries) ? request.postDataEntries : [];
    if (parts.length > 0)
      return parts
        .map((p) =>
          isRecord(p) && typeof p.bytes === "string"
            ? Buffer.from(p.bytes, "base64").toString("utf8")
            : "",
        )
        .join("");
    return debug
      .sendCommand("Network.getRequestPostData", { requestId })
      .then((r: { postData?: unknown }) =>
        typeof r.postData === "string" ? r.postData : undefined,
      )
      .catch(() => undefined);
  };

  const onMessage = (_event: Electron.Event, method: string, params: unknown) => {
    if (!isRecord(params) || typeof params.requestId !== "string") return;
    if (method === "Network.requestWillBeSent") {
      const request = isRecord(params.request) ? params.request : undefined;
      const url = String(request?.url);
      if (
        BADGE_COUNTS_PATH.test(url) &&
        isRecord(request?.headers) &&
        !Object.keys(request.headers).some(
          (key) => key.toLowerCase() === "x-web-auth-multi-user-id",
        )
      ) {
        ownBadgeRequests.add(params.requestId);
        if (ownBadgeRequests.size > MAX_PENDING)
          ownBadgeRequests.delete(ownBadgeRequests.values().next().value!);
      }
      if (typeof request?.postData === "string" && isGraphqlUrl(url)) {
        postData.set(params.requestId, request.postData);
        if (postData.size > MAX_PENDING) postData.delete(postData.keys().next().value!);
      }
      if (isCreateTweetOperation(url))
        options.onCreateRequest?.(params.requestId, createBody(params.requestId, request));
      if (isGrokStreamUrl(url)) {
        streamChats.set(params.requestId, grokConversation(url, request?.postData));
        if (streamChats.size > MAX_PENDING) streamChats.delete(streamChats.keys().next().value!);
      }
      return;
    }
    // X's streamed Grok answer: each chunk as it arrives, through DevTools' own streaming read.
    const stream = streams.get(params.requestId);
    if (method === "Network.dataReceived" && stream !== undefined) {
      if (typeof params.data === "string") {
        if (stream.held === null) streamBytes(params.requestId, stream, params.data);
        else stream.held.push(params.data);
      }
      return;
    }
    if (method === "Network.responseReceived") {
      const response = isRecord(params.response) ? params.response : undefined;
      const url = typeof response?.url === "string" ? response.url : "";
      if (BADGE_COUNTS_PATH.test(url) && !ownBadgeRequests.has(params.requestId)) return;
      if (options.onGrok !== undefined && isGrokStreamUrl(url)) {
        const id = params.requestId;
        const started: GrokStream = {
          decoder: new TextDecoder(),
          rest: "",
          held: [],
          finished: false,
        };
        streams.set(id, started);
        options.onGrok({ kind: "start", stream: id, conversation: streamChats.get(id) ?? null });
        streamChats.delete(id);
        // What X sent before the read began comes first, then the chunks held meanwhile.
        const ready = (buffered: string | undefined) => {
          if (streams.get(id) !== started) return;
          const held = started.held ?? [];
          started.held = null;
          for (const data of buffered ? [buffered, ...held] : held) streamBytes(id, started, data);
          if (started.finished) endStream(id, started);
        };
        void debug
          .sendCommand("Network.streamResourceContent", { requestId: id })
          .then((result: { bufferedData?: string }) => ready(result.bufferedData))
          .catch(() => ready(undefined));
        return;
      }
      // The rest of X's Grok traffic is the user's chats too, and no screen reads it.
      if (isGrokUrl(url) && !GROK_OPS.has(grokOp(url) ?? "")) return;
      if (response?.status === 429 && isGraphqlUrl(url)) {
        const op = new URL(url).pathname.split("/").at(-1) ?? "";
        options.onRender?.(rateLimitBatch(op, isRecord(response.headers) ? response.headers : {}));
        return;
      }
      const mime = typeof response?.mimeType === "string" ? response.mimeType : "";
      // GraphQL, and X's REST answers the screens use: its count of followers you know, the
      // user's profile as X's own Edit profile saved it, the account's settings (its sensitive
      // media one), and a Space recording's chat (captions, JSON lines under whatever type X sends).
      if (
        !isSpaceCaptionsUrl(url) &&
        (!(
          isGraphqlUrl(url) ||
          isKnownFollowersUrl(url) ||
          isProfileSaveUrl(url) ||
          isAccountSettingsUrl(url)
        ) ||
          !mime.includes("json"))
      )
        return;
      pending.set(params.requestId, url);
      // Maps iterate in insertion order, so the first key is the oldest request.
      if (pending.size > MAX_PENDING) pending.delete(pending.keys().next().value!);
      return;
    }
    if (
      (method === "Network.loadingFinished" || method === "Network.loadingFailed") &&
      stream !== undefined
    ) {
      if (stream.held === null) endStream(params.requestId, stream);
      else stream.finished = true;
      return;
    }
    if (method === "Network.loadingFailed") {
      pending.delete(params.requestId);
      postData.delete(params.requestId);
      ownBadgeRequests.delete(params.requestId);
      return;
    }
    if (method === "Network.loadingFinished") {
      ownBadgeRequests.delete(params.requestId);
      const url = pending.get(params.requestId);
      if (url === undefined) return;
      pending.delete(params.requestId);
      const sent = postData.get(params.requestId);
      postData.delete(params.requestId);
      void captureBody(params.requestId, url, sent);
    }
  };

  const captureBody = async (requestId: string, url: string, sent: string | undefined) => {
    // /i/api/graphql/<queryId>/<Operation>?variables=...
    const op = new URL(url).pathname.split("/").at(-1) ?? "";
    // X's older Grok client's answers are the user's chats: the window's only, never an observation
    // or a log (a parse error can quote the body).
    if (isGrokUrl(url)) {
      try {
        const result = (await debug.sendCommand("Network.getResponseBody", { requestId })) as {
          body: string;
          base64Encoded: boolean;
        };
        const text = result.base64Encoded
          ? Buffer.from(result.body, "base64").toString("utf8")
          : result.body;
        options.onGrok?.({
          kind: "graphql",
          op,
          variables: requestVariables(url, sent),
          body: JSON.parse(text),
        });
      } catch {
        options.log("grok response unavailable");
      }
      return;
    }
    let body: unknown;
    try {
      const result = (await debug.sendCommand("Network.getResponseBody", { requestId })) as {
        body: string;
        base64Encoded: boolean;
      };
      const text = result.base64Encoded
        ? Buffer.from(result.body, "base64").toString("utf8")
        : result.body;
      if (isSpaceCaptionsUrl(url)) {
        const batch = renderSpaceCaptions(url, text);
        if (batch !== null) options.onRender?.(batch);
        return;
      }
      body = JSON.parse(text);
    } catch (error) {
      // Bodies for aborted or evicted requests are gone; nothing to record.
      if (isAccountSettingsUrl(url)) options.log("account settings response unavailable");
      else options.log("response body unavailable", { url, error: String(error) });
      return;
    }
    if (isKnownFollowersUrl(url)) {
      const batch = renderKnownFollowers(url, body);
      if (batch !== null) options.onRender?.(batch);
      return;
    }
    if (isProfileSaveUrl(url)) {
      const batch = renderProfileSave(url, body);
      if (batch !== null) options.onRender?.(batch);
      return;
    }
    if (isAccountSettingsUrl(url)) {
      const batch = renderAccountSettings(body);
      if (batch !== null) options.onRender?.(batch);
      return;
    }
    if (options.onRender !== undefined) {
      const batch = renderEngineBatch(op, requestVariables(url, sent), body);
      if (hasEngineContent(batch)) options.onRender(batch);
    }
    if (isViewerOperation(url)) {
      viewerHandle = readViewerHandle(body) ?? viewerHandle;
      return;
    }
    const posts = normalizeGraphqlResponse(body);
    if (isCreateTweetOperation(url)) {
      const created = readCreatedPostId(body) ?? posts[0]?.postId;
      if (created !== undefined) options.onCreatedPost?.(created, requestId);
    }
    if (posts.length === 0) return;
    const viewer = viewerHandle ?? options.fallbackViewer?.() ?? null;
    options.onPosts?.(posts, viewer);
    await send({
      viewerHandle: viewer,
      accountId: options.accountId,
      source: sourceFromOperation(url),
      observedAt: new Date().toISOString(),
      posts,
    });
  };

  /**
   * Throws when the service is unreachable or failed on its side (5xx, a proxy's 502), so the
   * batch stays queued; a batch it refused (4xx) is logged and dropped, as resending would fail the same way.
   */
  const post = async (batch: ObservationBatch): Promise<void> => {
    const response = await fetch(new URL("/api/observations", options.serviceUrl), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${options.serviceToken}`,
      },
      body: JSON.stringify(batch),
    });
    if (response.status >= 500) throw new Error(`service answered ${response.status}`);
    if (!response.ok) options.log("service rejected batch", { status: response.status });
  };

  const send = async (batch: ObservationBatch) => {
    try {
      await post(batch);
      await drainQueue();
    } catch (error) {
      options.log("service unreachable, queued batch", { error: String(error) });
      enqueue(batch);
    }
  };

  const enqueue = (batch: ObservationBatch) => {
    try {
      NodeFS.mkdirSync(options.queueDir, { recursive: true });
      const name = `${batch.observedAt.replaceAll(":", "-")}-${Math.random().toString(36).slice(2, 8)}.json`;
      NodeFS.writeFileSync(NodePath.join(options.queueDir, name), JSON.stringify(batch));
      const queued = NodeFS.readdirSync(options.queueDir).filter((n) => n.endsWith(".json"));
      for (const old of queued.sort().slice(0, -MAX_QUEUED))
        NodeFS.rmSync(NodePath.join(options.queueDir, old), { force: true });
    } catch (error) {
      options.log("could not queue batch", { error: String(error) });
    }
  };

  let draining = false;
  const drainQueue = async () => {
    if (draining || !NodeFS.existsSync(options.queueDir)) return;
    draining = true;
    try {
      // Oldest first; file names start with the observation time.
      for (const name of NodeFS.readdirSync(options.queueDir).sort()) {
        if (!name.endsWith(".json")) continue;
        const file = NodePath.join(options.queueDir, name);
        let batch: ObservationBatch;
        try {
          batch = JSON.parse(NodeFS.readFileSync(file, "utf8")) as ObservationBatch;
        } catch (error) {
          // A file cut short by a crash mid-write sorts first forever and would hold back every batch after it.
          options.log("dropped unreadable queued batch", { name, error: String(error) });
          NodeFS.rmSync(file, { force: true });
          continue;
        }
        await post(batch);
        NodeFS.rmSync(file, { force: true });
      }
    } catch {
      // Still down; the next successful send tries again.
    } finally {
      draining = false;
    }
  };
  const drainTimer = setInterval(() => void drainQueue(), DRAIN_MS);

  let attachFailing = false;
  const attach = () => {
    if (stopped) return;
    try {
      debug.attach("1.3");
    } catch (error) {
      // DevTools opened on the window holds the debugger; keep trying until it lets go.
      if (!attachFailing) options.log("debugger attach failed, retrying", { error: String(error) });
      attachFailing = true;
      reattachTimer = setTimeout(attach, REATTACH_MS);
      return;
    }
    attachFailing = false;
    void debug.sendCommand("Network.enable").catch((error: unknown) => {
      options.log("Network.enable failed", { error: String(error) });
    });
  };

  // DevTools opening on the view, or a renderer crash, detaches us; come back once it settles.
  const onDetach = (_event: Electron.Event, reason: string) => {
    pending.clear();
    postData.clear();
    ownBadgeRequests.clear();
    dropStreams();
    if (stopped) return;
    options.log("debugger detached, reattaching", { reason });
    reattachTimer = setTimeout(attach, REATTACH_MS);
  };

  debug.on("message", onMessage);
  debug.on("detach", onDetach);
  attach();

  return () => {
    stopped = true;
    clearTimeout(reattachTimer);
    clearInterval(drainTimer);
    debug.off("message", onMessage);
    debug.off("detach", onDetach);
    if (debug.isAttached()) debug.detach();
    pending.clear();
    ownBadgeRequests.clear();
    dropStreams();
  };
}

/** One of X's streamed Grok answers as the capture reads it. */
interface GrokStream {
  /** One decoder for the whole answer, so a character X split across chunks stays whole. */
  readonly decoder: TextDecoder;
  /** The part of a line not yet ended. */
  rest: string;
  /** Chunks that came before DevTools' streaming read answered; null once it has. */
  held: Array<string> | null;
  /** X's answer finished before that read answered. */
  finished: boolean;
}

/**
 * X's older Grok client's GraphQL operations the window reads: its history, pins, a conversation's
 * items and the id X creates for a new chat.
 */
const GROK_OPS = new Set([
  "GrokHistory",
  "GrokPinnedConversations",
  "GrokConversationItemsByRestId",
  "CreateGrokConversation",
]);

/** Any of X's Grok traffic, by its URL alone: a GraphQL operation naming Grok, or X's /2/grok/ API. */
const isGrokUrl = (url: string) =>
  /\/graphql\/[^/?]+\/[^/?]*Grok[^/?]*(?:\?|$)|\/2\/grok\//.test(url);
const grokOp = (url: string) => /\/graphql\/[^/?]+\/([^/?]*Grok[^/?]*)(?:\?|$)/.exec(url)?.[1];

/** The conversation one of X's Grok asks is for: in its JSON body, or its query when X resumes one. */
const grokConversation = (url: string, body: unknown) => {
  let named: unknown = null;
  try {
    named =
      typeof body === "string"
        ? (JSON.parse(body) as { conversationId?: unknown }).conversationId
        : null;
  } catch {
    // The user's own words: never logged.
  }
  named = typeof named === "string" ? named : new URL(url).searchParams.get("conversationId");
  return typeof named === "string" && named !== "" ? named : null;
};

/** X's streamed Grok answer, on x.com's API or X's Grok host. */
const isGrokStreamUrl = (url: string) =>
  /^https:\/\/(?:x\.com\/i\/api|grok\.x\.com)\/2\/grok\/add_response\.json(?:\?|$)/.test(url);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;
