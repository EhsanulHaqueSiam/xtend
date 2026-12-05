import * as NodeEvents from "node:events";
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";

import { clientScript, shell } from "./client.ts";
import {
  askToJoinDialog,
  leaveCommunitySheet,
  menuRows,
  opHash,
  subscribeDialog,
  unfollowSheet,
} from "./menus.ts";
import { pollMarkup, postsOf, route, spaceRequest } from "./pages.ts";
import { accountSettings, saveAccount, settingWrite, writeSetting } from "./settings.ts";
import { createMockState, type GraphqlRequest, type Json, type MockOptions } from "./state.ts";

/**
 * Mock X over HTTP on 127.0.0.1: every x.com page path answers with mock X's document, and
 * `/i/api/graphql/<hash>/<Op>` and `/i/api/1.1/...` answer as X does, from the mock's state.
 * `/__mock/*` is the page script's own plumbing and the press log. It calls nothing outside itself.
 */

/** X's writes among its GraphQL operations; every other operation is a read. */
const WRITES = new Set([
  "FavoriteTweet",
  "UnfavoriteTweet",
  "CreateRetweet",
  "DeleteRetweet",
  "CreateBookmark",
  "DeleteBookmark",
  "CreateTweet",
  "CreateNoteTweet",
  "DeleteTweet",
  "PinTweet",
  "MuteConversation",
  "UnmuteConversation",
  "JoinCommunity",
  "RequestToJoinCommunity",
  "LeaveCommunity",
  "CommunityEditName",
  "CommunityEditPurpose",
  "CommunityEditQuestion",
  "SettingsUpdateAdultContentMutation",
  "CreateCommunity",
  "DeleteCommunityMutation",
  "CommunityUpdateRole",
  "actions_approveMemberRequest_Mutation",
  "actions_denyMemberRequest_Mutation",
  "CommunityModerationKeepTweet",
  "PinTimeline",
  "UnpinTimeline",
  "CreateList",
  "UpdateList",
  "DeleteList",
  "ListSubscribe",
  "ListUnsubscribe",
  "createBookmarkFolder",
  "EditBookmarkFolder",
  "DeleteBookmarkFolder",
  "bookmarkTweetToFolder",
  "RemoveTweetFromBookmarkFolder",
  "createInsightInputMutation",
  "deleteInsightButtonMutation",
  "insightProviderUpdateMutation",
  "toggleAlertNotificationMutation",
  "ArticleEntityDraftCreate",
  "ArticleEntityUpdateTitle",
  "ArticleEntityUpdateContent",
  "ArticleEntityUpdateCoverMedia",
  "ArticleEntityPublish",
]);
/** X sends Home's timelines as POSTs, its other reads as GETs. */
const POSTED = new Set(["HomeTimeline", "HomeLatestTimeline"]);
const FEATURES = JSON.stringify({ responsive_web_graphql_timeline_navigation_enabled: true });

/** A GraphQL call as the page makes it: the URL, and for a POST its body. */
const httpRequest = (r: GraphqlRequest) => {
  const path = `/i/api/graphql/${opHash(r.op)}/${r.op}`;
  return POSTED.has(r.op)
    ? {
        url: path,
        body: JSON.stringify({
          variables: r.variables,
          features: JSON.parse(FEATURES),
          queryId: opHash(r.op),
        }),
      }
    : {
        url: `${path}?${new URLSearchParams({ variables: JSON.stringify(r.variables), features: FEATURES })}`,
      };
};

const readBody = async (req: NodeHttp.IncomingMessage): Promise<Json> => {
  const chunks: Array<Buffer> = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (raw === "") return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? (parsed as Json) : {};
  } catch {
    // X's REST writes send a form.
    return Object.fromEntries(new URLSearchParams(raw));
  }
};

/**
 * Starts mock X on `port` (0 picks one). `latencyMs` holds each GraphQL read that long, as X's
 * network does; the screens' tests leave it at 0. `close` stops it.
 */
export async function startMockX(
  options: MockOptions & { readonly port?: number; readonly latencyMs?: number } = {},
) {
  const state = createMockState(options);
  const latency = () =>
    options.latencyMs ? new Promise((r) => setTimeout(r, options.latencyMs)) : undefined;
  /** Every GraphQL read the page made, with its variables, in order. */
  const reads: Array<GraphqlRequest> = [];
  /** Every page X's page script drew afresh (not its next pages), in order. */
  const views: Array<string> = [];
  // X's composer asks its audience card's list itself, as a GET read.
  const ops = [...WRITES, ...POSTED, "CommunitiesMembershipsSlice"];
  const hashes = Object.fromEntries(ops.map((op) => [op, opHash(op)]));

  const handle = async (req: NodeHttp.IncomingMessage, res: NodeHttp.ServerResponse) => {
    const url = new URL(req.url ?? "/", "https://x.com");
    const from = (() => {
      try {
        const referer = new URL(req.headers.referer ?? "");
        return referer.pathname + referer.search;
      } catch {
        return url.pathname;
      }
    })();
    const send = (status: number, body: string, type: string) => {
      res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
      res.end(body);
    };
    const json = (body: unknown) =>
      send(200, JSON.stringify(body), "application/json; charset=utf-8");

    // X's settings pages save each change on its own (settings.ts).
    const setting = req.method === "POST" ? settingWrite(url.pathname) : undefined;
    if (setting !== undefined) {
      state.presses.push({ kind: "write", name: setting, target: null, path: from });
      return json(writeSetting(state.settings, setting, await readBody(req)));
    }
    const graphql = /^\/i\/api\/graphql\/[^/]+\/([A-Za-z_]+)$/.exec(url.pathname);
    if (graphql !== null) {
      const op = graphql[1]!;
      if (req.method === "POST") {
        const body = await readBody(req);
        const variables = (
          typeof body.variables === "object" && body.variables !== null ? body.variables : {}
        ) as Json;
        if (WRITES.has(op)) return json(state.write(op, variables, from));
        reads.push({ op, variables });
        await latency();
        return json(state.respond(op, variables));
      }
      let variables: Json = {};
      try {
        variables = JSON.parse(url.searchParams.get("variables") ?? "{}") as Json;
      } catch {}
      reads.push({ op, variables });
      await latency();
      return json(state.respond(op, variables));
    }
    if (url.pathname === "/i/api/1.1/account/settings.json" && req.method === "GET")
      return json(accountSettings(state.settings));
    if (url.pathname === "/i/api/1.1/friends/following/list.json" && req.method === "GET") {
      const userId = url.searchParams.get("user_id") ?? "";
      reads.push({ op: "friends/following/list", variables: { user_id: userId } });
      return json(state.knownFollowers(userId));
    }
    // X's typeahead for its search box, which X's page asks as the user types.
    if (url.pathname === "/i/api/1.1/search/typeahead.json" && req.method === "GET") {
      const q = url.searchParams.get("q") ?? "";
      reads.push({ op: "search/typeahead", variables: { q } });
      return json(state.typeahead(q));
    }
    const restWrite = /^\/i\/api\/1\.1\/(.+)\.json$/.exec(url.pathname);
    if (restWrite !== null && req.method === "POST")
      return json(state.write(restWrite[1]!, await readBody(req), from));

    switch (url.pathname) {
      case "/__mock/client.js":
        return send(200, clientScript(), "text/javascript; charset=utf-8");
      case "/__mock/view": {
        const path = url.searchParams.get("path") ?? "/home";
        const cursor = url.searchParams.get("cursor");
        if (cursor === null) views.push(path);
        const r = route(
          state,
          path,
          url.searchParams.get("tab") ?? "forYou",
          Number(url.searchParams.get("width") ?? "1280"),
        );
        if (cursor !== null) {
          const paged = r.paged === undefined ? undefined : r.requests[r.paged];
          if (paged === undefined)
            return json({ graphql: [], html: "", next: null, title: r.title });
          const next = {
            ...paged,
            variables: {
              ...paged.variables,
              cursor: r.cursor === undefined ? cursor : r.cursor(cursor),
            },
          };
          const batch = state.batchFor(next.op, next.variables);
          return json({
            graphql: [httpRequest(next)],
            html: r.more?.(batch) ?? postsOf(batch, state),
            next: batch?.bottom ?? null,
            title: r.title,
          });
        }
        const batches = r.requests.map((q) => state.batchFor(q.op, q.variables));
        // X's first calls on a full load: who is signed in, what their plan gives them, and the
        // account's settings; a signed-out page asks for none of them. Some accounts' pages never send
        // their claims (live, 2026-11-03): `sendsClaims: false`.
        const booting = url.searchParams.get("boot") === "1" && !state.signedOut;
        const boot = booting
          ? [
              { op: "Viewer", variables: {} },
              { op: "ViewerBadgeCounts", variables: {} },
              ...(state.sendsClaims ? [{ op: "GetUserClaims", variables: {} }] : []),
            ]
          : [];
        return json({
          graphql: [
            ...[...boot, ...r.requests].map(httpRequest),
            ...(booting ? [{ url: "/i/api/1.1/account/settings.json" }] : []),
            ...(r.rest ?? []).map((url) => ({ url })),
          ],
          html: r.render(batches),
          next: r.paged === undefined ? null : (batches[r.paged]?.bottom ?? null),
          title: r.title,
          redirect: r.redirect ?? null,
        });
      }
      case "/__mock/trend": {
        const body = await readBody(req);
        state.setTrendHidden(String(body.path), String(body.name), body.hidden === true);
        return json({ ok: true });
      }
      // X's checklist rows mark themselves done in X's own page; the mock keeps them here.
      case "/__mock/checklist": {
        const body = await readBody(req);
        state.pressChecklist(String(body.communityId), String(body.flag));
        return json({ ok: true });
      }
      // X's Hide post and Ban flows send no GraphQL call; the mock notes what the rule pick did.
      case "/__mock/moderate": {
        const body = await readBody(req);
        state.moderate(body.kind === "ban" ? "ban" : "hide", String(body.postId));
        return json({ ok: true });
      }
      case "/__mock/menu":
        return json(menuRows(state, url.searchParams.get("spec") ?? ""));
      case "/__mock/dialog": {
        const [kind, userId = ""] = (url.searchParams.get("spec") ?? "").split(":");
        if (kind === "join" || kind === "leave") {
          const c = state.community(userId);
          if (c === undefined) return send(404, "{}", "application/json");
          return json(kind === "join" ? askToJoinDialog(c) : leaveCommunitySheet(c));
        }
        const u = state.user(userId);
        if (u === undefined) return send(404, "{}", "application/json");
        return json(
          kind === "unfollow" ? unfollowSheet(u.userId, u.handle) : subscribeDialog(u.handle),
        );
      }
      case "/__mock/poll": {
        const p = state.post(url.searchParams.get("id") ?? "");
        return p?.poll == null
          ? send(404, "", "text/html")
          : send(200, pollMarkup(p), "text/html; charset=utf-8");
      }
      // A save on one of X's typing pages (settings.ts), recorded as a write.
      case "/__mock/account": {
        const body = await readBody(req);
        const name = String(body.name ?? "");
        state.presses.push({ kind: "write", name: `account:${name}`, target: null, path: from });
        const fields =
          typeof body.fields === "object" && body.fields !== null
            ? (body.fields as Record<string, unknown>)
            : {};
        return json(saveAccount(state.account, name, fields, state.viewer.handle));
      }
      case "/__mock/press": {
        const body = await readBody(req);
        state.presses.push({
          kind: "press",
          name: String(body.name ?? ""),
          target: typeof body.target === "string" ? body.target : null,
          path: String(body.path ?? from),
        });
        return json({ ok: true });
      }
      // The recent searches X keeps on the device, which its search box shows while empty.
      case "/__mock/recent-searches":
        return json(state.recentSearches());
      case "/__mock/presses":
        return json(state.presses);
      // X's Space controls: each press X would send to its Spaces services, then X's dock as it is.
      case "/__mock/space": {
        const body = await readBody(req);
        const ok = state.spaces.write(body);
        if (ok)
          state.presses.push({
            kind: "write",
            name: `space:${String(body.kind)}`,
            target:
              typeof body.emoji === "string"
                ? body.emoji
                : typeof body.handle === "string"
                  ? `${String(body.row ?? body.answer)} @${body.handle}`
                  : String(body.id ?? body.title ?? ""),
            path: from,
          });
        return json({ ok });
      }
      // X's Space cards poll AudioSpaceById for their Spaces (every 15 s on X, faster here).
      case "/__mock/space-poll":
        return json(
          (url.searchParams.get("ids") ?? "")
            .split(",")
            .filter((id) => id !== "")
            .map((id) => httpRequest(spaceRequest(id))),
        );
      // X's dock, and the AudioSpaceById it polls for the Space in it.
      case "/__mock/space-dock": {
        const dock = state.spaces.dock;
        return json({
          html: state.spaces.dockHtml(),
          graphql: dock === null ? [] : [httpRequest(spaceRequest(dock.spaceId))],
          replayChat:
            dock?.role === "replay" && dock.captions
              ? `/live-chat?broadcastId=${dock.spaceId}&sessionId=s1&replay=1&cursor=${dock.at}`
              : null,
        });
      }
      // X's recording chat for a Space: its captions as JSON lines.
      case "/live-chat": {
        const id = url.searchParams.get("broadcastId") ?? "";
        reads.push({
          op: "live-chat",
          variables: { broadcastId: id, replay: url.searchParams.get("replay") },
        });
        return send(200, state.spaces.replayChat(id), "text/plain; charset=utf-8");
      }
      // The user's own Log in on X's sign-in page.
      case "/__mock/sign-in":
        state.signIn();
        return json({ ok: true });
      case "/__mock/chat-unlock":
        state.chat.unlock((await readBody(req)).created === true);
        return json({ ok: true });
      case "/__mock/chat":
        return json({ ok: state.chat.write(await readBody(req)) });
      case "/__mock/grok":
        return json(state.grok.write(await readBody(req)));
      case "/__mock/imagine":
        return json(state.imagine.write(await readBody(req)));
      case "/favicon.ico":
        return send(204, "", "image/x-icon");
    }
    // X's older Grok client's answer: one JSON line per chunk, a moment apart, as X streams it.
    if (req.method === "POST" && url.pathname === "/i/api/2/grok/add_response.json") {
      // X's ask: `{ responses: [{ message, sender: 1, ... }], conversationId, ... }`.
      const asked = await readBody(req);
      const [first] = Array.isArray(asked.responses) ? asked.responses : [];
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      for (const line of state.grok.streamFor(String(first?.message ?? ""))) {
        res.write(`${JSON.stringify(line)}\n`);
        await new Promise((r) => setTimeout(r, state.grok.chunkMs));
      }
      return void res.end();
    }
    if (req.method !== "GET" || url.pathname.startsWith("/i/api/"))
      return send(404, "{}", "application/json");
    return send(200, shell(state, hashes), "text/html; charset=utf-8");
  };

  const server = NodeHttp.createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end(String(error));
    });
  });
  server.listen(options.port ?? 0, "127.0.0.1");
  await NodeEvents.EventEmitter.once(server, "listening");
  const { port } = server.address() as NodeNet.AddressInfo;
  return {
    /** Where mock X answers; the desktop serves https://x.com from it (XTEND_MOCK_X). */
    url: `http://127.0.0.1:${port}`,
    state,
    reads,
    views,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        // The webview keeps its connections open; they would hold the close for good.
        server.closeAllConnections();
      }),
  };
}
