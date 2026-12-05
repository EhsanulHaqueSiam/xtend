// @effect-diagnostics globalFetch:off -- Response is only the fake treg's answer object; nothing is fetched.
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as TestClock from "effect/testing/TestClock";
import { XApiError } from "@xtend/contracts";

import * as Budget from "../budget/Budget.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as SettingsStore from "../settings/SettingsStore.ts";
import * as TokenCipher from "../settings/TokenCipher.ts";
import * as Treg from "./Treg.ts";
import * as XClient from "./XClient.ts";

// A treg stub that answers the search endpoint with one anyapi-shaped row.
const tregStub = Layer.succeed(Treg.Treg)({
  isCached: () => Effect.succeed(false),
  call: (input) =>
    Effect.succeed({
      status: 200,
      cached: false,
      costUsd: 0.0004,
      body:
        input.endpoint === "anyapi.x.search.posts"
          ? {
              output: {
                data: {
                  items: [
                    {
                      id: "2112103712584090069",
                      url: "https://x.com/i/web/status/2112103712584090069",
                      text: "Save this https://t.co/abc",
                      createdUtc: 1792399740,
                      lang: "ja",
                      isReply: false,
                      authorId: "2042103180478001153",
                      authorUsername: "studio_dev",
                      authorName: "Studio",
                      authorFollowers: 42713,
                      authorVerified: true,
                      media: [{ type: "video" }],
                      likeCount: 2025,
                      retweetCount: 207,
                      replyCount: 12,
                      quoteCount: 18,
                      bookmarkCount: 2775,
                      viewCount: 161377,
                    },
                  ],
                  nextCursor: "cur_1",
                },
              },
            }
          : {},
    }),
});

const layer = Layer.effect(XClient.XClient, XClient.make).pipe(Layer.provide(tregStub));

/** An XClient over a treg that answers each endpoint with a fixed body. */
const answering = (bodies: Record<string, unknown>) =>
  Layer.effect(XClient.XClient, XClient.make).pipe(
    Layer.provide(
      Layer.succeed(Treg.Treg)({
        isCached: () => Effect.succeed(false),
        call: (input) =>
          Effect.succeed({ status: 200, cached: false, costUsd: 0, body: bodies[input.endpoint] }),
      }),
    ),
  );

/** An XClient over a treg that records each call and answers it with an empty body. */
const recording = (calls: Array<Treg.TregCall>) =>
  Layer.effect(XClient.XClient, XClient.make).pipe(
    Layer.provide(
      Layer.succeed(Treg.Treg)({
        isCached: () => Effect.succeed(false),
        call: (input) =>
          Effect.sync(() => {
            calls.push(input);
            return { status: 200, cached: false, costUsd: 0, body: {} };
          }),
      }),
    ),
  );

const row = (id: string, extra: Record<string, unknown>) => ({
  id,
  text: "hello",
  createdUtc: 1792399740,
  authorId: "10",
  authorUsername: "studio_dev",
  ...extra,
});

describe("XClient", () => {
  it.effect("normalizes an anyapi search row into an XPost", () =>
    Effect.gen(function* () {
      const x = yield* XClient.XClient;
      const page = yield* x.searchPosts("graph tools", { purpose: "test" });
      expect(page.nextCursor).toBe("cur_1");
      expect(page.items).toHaveLength(1);
      const post = page.items[0]!;
      expect(post.author.handle).toBe("studio_dev");
      expect(post.hasMedia).toBe(true);
      expect(post.hasLink).toBe(true);
      expect(post.metrics).toEqual({
        views: 161377,
        likes: 2025,
        reposts: 207,
        replies: 12,
        quotes: 18,
        bookmarks: 2775,
      });
      expect(post.createdAt).toBe("2026-10-19T08:49:00.000Z");
    }).pipe(Effect.provide(layer)),
  );

  it.effect("drops provider rows that miss the contract instead of failing the whole page", () =>
    Effect.gen(function* () {
      const x = yield* XClient.XClient;
      const page = yield* x.searchPosts("q", { purpose: "test" });
      expect(page.items.map((p) => p.postId)).toEqual(["1"]);
      // Found, but without an id the profile cannot be stored or sent: same as not found.
      expect(yield* x.profile("ghost", "test")).toBeNull();
      const followers = yield* x.followers("levelsio", { purpose: "test" });
      expect(followers.items.map((f) => f.handle)).toEqual(["kept"]);
    }).pipe(
      Effect.provide(
        answering({
          "anyapi.x.search.posts": {
            output: {
              data: {
                items: [
                  row("1", {}),
                  row("2", { authorId: undefined }),
                  row("3", { authorFollowers: 1.5 }),
                  row("4", { createdUtc: 1e20 }),
                ],
              },
            },
          },
          "anyapi.x.user.profile": { output: { found: true, data: { handle: "ghost" } } },
          "tikhub.x.twitter-web-fetch-user-followers": {
            data: {
              followers: [
                { rest_id: "5", screen_name: "kept", followers_count: 1 },
                { screen_name: "noid" },
              ],
            },
          },
        }),
      ),
    ),
  );

  it.effect("reads no X connection from a refusal, but not from a rate limit or an outage", () =>
    Effect.gen(function* () {
      const meWhenTreg = (status: number) =>
        Effect.flatMap(XClient.XClient, (x) => x.me("test")).pipe(
          Effect.provide(
            Layer.effect(XClient.XClient, XClient.make).pipe(
              Layer.provide(
                Layer.succeed(Treg.Treg)({
                  isCached: () => Effect.succeed(false),
                  call: (input) =>
                    new XApiError({
                      endpoint: input.endpoint,
                      reason: "provider",
                      status,
                      detail: "",
                    }),
                }),
              ),
            ),
          ),
        );
      expect(yield* meWhenTreg(404)).toBeNull();
      expect((yield* Effect.flip(meWhenTreg(429))).status).toBe(429);
      expect((yield* Effect.flip(meWhenTreg(502))).status).toBe(502);
    }),
  );

  it.effect("sends a DM into the recipient's conversation with the text as the message", () => {
    const calls: Array<Treg.TregCall> = [];
    return Effect.gen(function* () {
      const x = yield* XClient.XClient;
      yield* x.sendDm("123", "private message", "test");
      expect(calls).toMatchObject([
        {
          endpoint: "x/2/dm_conversations/with/123/messages",
          method: "POST",
          body: { text: "private message" },
        },
      ]);
    }).pipe(Effect.provide(recording(calls)));
  });

  it.effect("reserves X's $0.015 DM rate for a DM", () => {
    const calls: Array<Treg.TregCall> = [];
    return Effect.gen(function* () {
      const x = yield* XClient.XClient;
      yield* x.sendDm("123", "hi", "test");
      expect(calls.map((c) => c.expectedCostUsd)).toEqual([0.015]);
    }).pipe(Effect.provide(recording(calls)));
  });

  it.effect(
    "uploads an image in one priced request with its alt text, and a video in parts, waiting while X processes it",
    () => {
      const calls: Array<Treg.TregCall> = [];
      // X answers the finalize with the video still processing, then the check with it done.
      const answers: Record<string, unknown> = {
        "x/2/media/upload": { data: { id: "7" } },
        "x/2/media/upload/initialize": { data: { id: "8" } },
        "x/2/media/upload/8/finalize": {
          data: { id: "8", processing_info: { state: "pending", check_after_secs: 3 } },
        },
        "GET x/2/media/upload": { data: { processing_info: { state: "succeeded" } } },
      };
      const treg = Layer.succeed(Treg.Treg)({
        isCached: () => Effect.succeed(false),
        call: (input) =>
          Effect.sync(() => {
            calls.push(input);
            const key = input.method === undefined ? `GET ${input.endpoint}` : input.endpoint;
            return { status: 200, cached: false, costUsd: 0, body: answers[key] ?? {} };
          }),
      });
      return Effect.gen(function* () {
        const x = yield* XClient.XClient;
        const image = yield* x.uploadMedia({
          bytes: new Uint8Array([1, 2, 3]),
          kind: "image",
          ext: "PNG",
          alt: "our desk",
          purpose: "plan.scheduler",
        });
        expect(image).toEqual({ mediaId: "7", category: "tweet_image" });
        expect(calls).toMatchObject([
          {
            endpoint: "x/2/media/upload",
            body: { media: "AQID", media_category: "tweet_image" },
            expectedCostUsd: 0.015,
          },
          {
            endpoint: "x/2/media/metadata",
            body: { id: "7", metadata: { alt_text: { text: "our desk" } } },
            expectedCostUsd: 0.005,
          },
        ]);
        calls.length = 0;

        const video = yield* x
          .uploadMedia({
            bytes: new Uint8Array(4 * 1024 * 1024 + 1),
            kind: "video",
            ext: "mp4",
            purpose: "plan.scheduler",
          })
          .pipe(Effect.forkChild);
        yield* TestClock.adjust("3 seconds");
        expect(yield* Fiber.join(video)).toEqual({ mediaId: "8", category: "tweet_video" });
        expect(
          calls.map((c) => [
            c.endpoint,
            c.expectedCostUsd,
            (c.body as { segment_index?: number })?.segment_index,
          ]),
        ).toEqual([
          ["x/2/media/upload/initialize", 0.015, undefined],
          ["x/2/media/upload/8/append", 0.015, 0],
          ["x/2/media/upload/8/append", 0.015, 1],
          ["x/2/media/upload/8/finalize", 0.015, undefined],
          ["x/2/media/upload", 0.005, undefined],
        ]);
        expect(calls[0]?.body).toEqual({
          media_type: "video/mp4",
          media_category: "tweet_video",
          total_bytes: 4 * 1024 * 1024 + 1,
        });
        expect(calls[4]?.query).toEqual({ media_id: "8", command: "STATUS" });
      }).pipe(
        Effect.provide(Layer.effect(XClient.XClient, XClient.make).pipe(Layer.provide(treg))),
      );
    },
  );

  it.effect("bills a search to the screen that asked for it", () => {
    const calls: Array<Treg.TregCall> = [];
    return Effect.gen(function* () {
      const x = yield* XClient.XClient;
      yield* x.searchPosts("rust", { purpose: "leads.agent.Rustaceans" });
      expect(calls.map((c) => c.purpose)).toEqual(["leads.agent.Rustaceans"]);
    }).pipe(Effect.provide(recording(calls)));
  });

  it("prices a post with a link at X's URL rate, but not one that merely names Node.js", () => {
    expect(XClient.postCostUsd("plain text")).toBe(0.015);
    expect(XClient.postCostUsd("see xtend.app")).toBe(0.2);
    expect(XClient.postCostUsd("https://x.com/a")).toBe(0.2);
    expect(XClient.postCostUsd("I ship Node.js and React.tsx things")).toBe(0.015);
  });
});

// The real Treg and its read cache over a fake treg, so a probe is checked against the key and
// age the call itself writes.
delete process.env["XTEND_TREG_TOKEN"];
const httpPaths: Array<string> = [];
const layerCache = Layer.effect(XClient.XClient, XClient.make).pipe(
  Layer.provideMerge(Treg.layer),
  Layer.provideMerge(Budget.layer),
  Layer.provideMerge(SettingsStore.layer),
  Layer.provideMerge(
    Layer.mergeAll(
      Sqlite.layerMemory,
      TokenCipher.layerTest,
      Layer.succeed(HttpClient.HttpClient)(
        HttpClient.make((request) => {
          const path = new URL(request.url).pathname;
          httpPaths.push(path);
          const body = path.endsWith("/2/users/me")
            ? { data: { id: "77", username: "siam", name: "Siam" } }
            : path.includes("followers")
              ? { data: { followers: [] } }
              : { data: [] };
          return Effect.succeed(
            HttpClientResponse.fromWeb(request, new Response(JSON.stringify(body))),
          );
        }),
      ),
      FileSystem.layerNoop({}),
      Path.layer,
    ),
  ),
);
const connect = Effect.flatMap(SettingsStore.SettingsStore, (s) =>
  s.update({ tregToken: "trg_a", monthlyBudgetUsd: 1 }),
);

describe("XClient cache probes", () => {
  it.effect("probe the mentions page a refresh after that id reads, not the first page", () =>
    Effect.gen(function* () {
      yield* connect;
      const x = yield* XClient.XClient;
      yield* x.mentions({ purpose: "test", sinceId: "12" });
      expect(yield* x.cached.mentions("12")).toBe(true);
      expect(yield* x.cached.mentions()).toBe(false);
      expect(yield* x.cached.mentions("15")).toBe(false);
    }).pipe(Effect.provide(layerCache)),
  );

  it.effect(
    "let a new-follower check read X again within minutes; a score run keeps 12 hours",
    () =>
      Effect.gen(function* () {
        yield* connect;
        const x = yield* XClient.XClient;
        yield* x.followers("Siam", { purpose: "test", fresh: true });
        yield* TestClock.adjust("11 minutes");
        expect(yield* x.cached.followers("siam", true)).toBe(false);
        expect(yield* x.cached.followers("siam")).toBe(true);

        httpPaths.length = 0;
        expect((yield* x.followers("siam", { purpose: "test" })).fromCache).toBe(true);
        expect((yield* x.followers("siam", { purpose: "test", fresh: true })).fromCache).toBe(
          false,
        );
        expect(httpPaths).toHaveLength(1);
        // A second click straight after is served from what the first one paid for.
        expect((yield* x.followers("siam", { purpose: "test", fresh: true })).fromCache).toBe(true);
      }).pipe(Effect.provide(layerCache)),
  );
});

describe("XClient posting under the budget", () => {
  it.effect("refuses a post the budget cannot cover at its real price, before calling treg", () =>
    Effect.gen(function* () {
      const settings = yield* SettingsStore.SettingsStore;
      const x = yield* XClient.XClient;
      const refusal = (text: string, monthlyBudgetUsd: number) =>
        Effect.andThen(
          settings.update({ tregToken: "trg_a", monthlyBudgetUsd }),
          Effect.flip(x.createPost({ text, purpose: "test" })),
        );
      httpPaths.length = 0;
      // Under X's $0.015 post rate; then over it but under the $0.20 link rate.
      expect((yield* refusal("plain words", 0.01)).reason).toBe("budget");
      expect((yield* refusal("read https://xtend.app", 0.1)).reason).toBe("budget");
      expect(httpPaths).toEqual([]);
    }).pipe(Effect.provide(layerCache)),
  );
});
