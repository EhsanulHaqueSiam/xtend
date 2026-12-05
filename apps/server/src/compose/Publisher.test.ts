import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { describe, expect, it } from "@effect/vitest";
import {
  type ArticleUpload,
  type DesktopCommand,
  DesktopUnavailableError,
  type DraftPatch,
  XApiError,
} from "@xtend/contracts";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as Events from "../events/Events.ts";
import * as Sqlite from "../persistence/Sqlite.ts";
import * as SettingsStore from "../settings/SettingsStore.ts";
import * as TokenCipher from "../settings/TokenCipher.ts";
import { xClientStub } from "../testing/xClientStub.ts";
import type * as XClient from "../x/XClient.ts";
import * as Articles from "./Articles.ts";
import * as DraftStore from "./DraftStore.ts";
import * as Publisher from "./Publisher.ts";
import * as SessionPosting from "./SessionPosting.ts";
import { desktopStub } from "./testStubs.ts";

// Records every post X accepted. Text with "boom" is refused by X, "noid" is accepted without an
// id, "lost" times out and "garbled" gets an unreadable 200 (either may be on X), and "crash" dies
// while `crash.on` is set, as a bug in the client would. The desktop answers per `desktop.answer`.
const calls: Array<{
  readonly text: string;
  readonly replyToPostId: string | undefined;
  readonly mediaIds?: ReadonlyArray<string>;
}> = [];
// Files X's API was sent, bytes left out; each gets the media id `u<n>`. Any file reads as a few
// bytes except `/m/big.png`, which is over the API's 5 MB for an image.
const uploads: Array<Omit<XClient.UploadMediaInput, "bytes">> = [];
const crash = { on: false };
const desktop = { answer: "ok" as "ok" | DesktopUnavailableError["reason"] };
const desktopCalls: Array<DesktopCommand> = [];
const unsure = { lost: "http", garbled: "decode" } as const;
// How an article publish answers through the API: its failure, or what X published (counted);
// with neither it dies, so a test that reaches it unasked fails.
const article = {
  failure: null as XApiError | null,
  published: null as { readonly articleId: string; readonly postId: string } | null,
  calls: 0,
  cover: undefined as ArticleUpload | undefined,
  sets: undefined as ReadonlyMap<number, ReadonlyArray<ArticleUpload>> | undefined,
};
// Completed by the next post X accepts, and by the next draft marked posted: a test whose caller
// leaves mid-thread waits on these instead of on time.
const next = {
  post: null as Deferred.Deferred<void> | null,
  posted: null as Deferred.Deferred<void> | null,
};
const draftsWatched = Layer.effect(
  DraftStore.DraftStore,
  Effect.gen(function* () {
    const drafts = yield* DraftStore.DraftStore;
    return DraftStore.DraftStore.of({
      ...drafts,
      setOutcome: (id, outcome) =>
        drafts
          .setOutcome(id, outcome)
          .pipe(
            Effect.tap(() =>
              outcome.status === "posted" && next.posted !== null
                ? Deferred.succeed(next.posted, undefined)
                : Effect.void,
            ),
          ),
    });
  }),
).pipe(Layer.provide(DraftStore.layer));
const articlesFake = Layer.succeed(Articles.Articles)({
  publish: (_draft, _purpose, cover, sets) =>
    Effect.suspend(() => {
      article.calls++;
      article.cover = cover;
      article.sets = sets;
      return article.failure !== null
        ? Effect.fail(article.failure)
        : article.published !== null
          ? Effect.succeed(article.published)
          : Effect.die("articles not stubbed for this test");
    }),
  generateCover: () => Effect.die("articles not stubbed for this test"),
  quote: { articleUsd: 0, coverUsd: 0, coverModel: "stub" },
});
const layerTest = Publisher.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(draftsWatched, SessionPosting.layer, articlesFake)),
  Layer.provideMerge(SettingsStore.layer),
  Layer.provideMerge(
    Layer.mergeAll(
      Sqlite.layerMemory,
      NodeCrypto.layer,
      TokenCipher.layerTest,
      Events.layer,
      FileSystem.layerNoop({
        readFile: (path) =>
          Effect.succeed(new Uint8Array(path === "/m/big.png" ? 5 * 1024 * 1024 + 1 : 3)),
      }),
      desktopStub(desktopCalls, (command) =>
        desktop.answer === "ok"
          ? (Effect.succeed(
              command.type === "sessionPost" || command.type === "sessionArticle"
                ? { type: command.type, postId: `${desktopCalls.length}0` }
                : { type: command.type },
            ) as never)
          : Effect.fail(new DesktopUnavailableError({ reason: desktop.answer, detail: "test" })),
      ),
      xClientStub({
        createPost: (input) =>
          Effect.gen(function* () {
            // Lets a racing publisher run between posts.
            yield* Effect.yieldNow;
            if (crash.on && input.text.includes("crash")) return yield* Effect.die("client bug");
            if (input.text.includes("boom"))
              return yield* new XApiError({
                endpoint: "x/2/tweets",
                reason: "provider",
                status: 403,
                detail: "Your post is too long",
              });
            for (const [word, reason] of Object.entries(unsure))
              if (input.text.includes(word))
                return yield* new XApiError({
                  endpoint: "x/2/tweets",
                  reason,
                  status: null,
                  detail: word,
                });
            calls.push({
              text: input.text,
              replyToPostId: input.replyToPostId,
              ...(input.mediaIds === undefined ? {} : { mediaIds: input.mediaIds }),
            });
            if (next.post !== null) yield* Deferred.succeed(next.post, undefined);
            return { postId: input.text.includes("noid") ? "" : String(calls.length), costUsd: 0 };
          }),
        uploadMedia: ({ bytes: _bytes, ...input }) =>
          Effect.sync(() => {
            uploads.push(input);
            return {
              mediaId: `u${uploads.length}`,
              category: input.kind === "video" ? "tweet_video" : "tweet_image",
            };
          }),
      }),
    ),
  ),
);

const reset = () => {
  calls.length = 0;
  uploads.length = 0;
  desktopCalls.length = 0;
  crash.on = false;
  desktop.answer = "ok";
  article.failure = null;
  article.published = null;
  article.calls = 0;
  article.cover = undefined;
  article.sets = undefined;
  next.post = null;
  next.posted = null;
};

/** What the Compose editor sends on every autosave: every field, changed or not. */
const editorPatch = (blocks: ReadonlyArray<string>): DraftPatch => ({
  kind: "thread",
  blocks: blocks.map((text) => ({ text })),
  title: "",
  body: "",
  replySettings: "everyone",
  poll: null,
  hideLinkPreviews: false,
  threadDelaySeconds: 0,
  quoteUrl: null,
  replyToPostId: null,
  media: [],
});

const postNow = { purpose: "compose.postNow", retry: false } as const;
const scheduled = { purpose: "plan.scheduler", retry: true } as const;

describe("Publisher", () => {
  it.effect("posts a draft once however many publishers race for it", () =>
    Effect.gen(function* () {
      reset();
      const drafts = yield* DraftStore.DraftStore;
      const publisher = yield* Publisher.Publisher;
      const d = yield* drafts.create({ blocks: [{ text: "one" }, { text: "two" }] });
      // Post now and the scheduler, at the same instant.
      const results = yield* Effect.all(
        [
          Effect.result(publisher.post(d.id, postNow)),
          Effect.result(publisher.post(d.id, { purpose: "plan.scheduler", retry: true })),
        ],
        { concurrency: "unbounded" },
      );
      expect(results.filter((r) => r._tag === "Success")).toHaveLength(1);
      expect(calls.map((c) => c.text)).toEqual(["one", "two"]);
      const posted = yield* drafts.get(d.id);
      expect(posted.status).toBe("posted");
      // Posted is final: the editor is locked and a third attempt is refused.
      expect((yield* Effect.result(drafts.update(d.id, { blocks: [{ text: "x" }] })))._tag).toBe(
        "Failure",
      );
      expect(
        (yield* Effect.result(publisher.post(d.id, { purpose: "plan.runNow", retry: true })))._tag,
      ).toBe("Failure");
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("fixing the post that failed resumes the thread instead of reposting it", () =>
    Effect.gen(function* () {
      reset();
      const drafts = yield* DraftStore.DraftStore;
      const publisher = yield* Publisher.Publisher;
      const d = yield* drafts.create(editorPatch(["one", "two", "boom"]));
      const failed = yield* publisher.post(d.id, postNow);
      expect(failed.status).toBe("failed");
      expect(failed.postIds).toEqual(["1", "2"]);

      // An autosave that changes nothing keeps the failure on screen.
      const same = yield* drafts.update(d.id, editorPatch(["one", "two", "boom"]));
      expect(same.error).toContain("too long");
      expect(same.attempts).toBe(1);

      const fixed = yield* drafts.update(d.id, editorPatch(["one", "two", "three"]));
      expect(fixed.postIds).toEqual(["1", "2"]);
      expect(fixed.error).toBeNull();
      const done = yield* publisher.post(d.id, postNow);
      expect(done.status).toBe("posted");
      expect(done.postIds).toEqual(["1", "2", "3"]);
      expect(calls).toEqual([
        { text: "one", replyToPostId: undefined },
        { text: "two", replyToPostId: "1" },
        { text: "three", replyToPostId: "2" },
      ]);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("editing a post that is already on X starts the thread over", () =>
    Effect.gen(function* () {
      reset();
      const drafts = yield* DraftStore.DraftStore;
      const publisher = yield* Publisher.Publisher;
      const d = yield* drafts.create(editorPatch(["one", "boom"]));
      yield* publisher.post(d.id, postNow);
      const rewritten = yield* drafts.update(d.id, editorPatch(["one, rewritten", "two"]));
      expect(rewritten.postIds).toEqual([]);
      expect(rewritten.attempts).toBe(0);
      const done = yield* publisher.post(d.id, postNow);
      expect(done.postIds).toEqual(["2", "3"]);
      expect(calls.slice(1).map((c) => c.replyToPostId)).toEqual([undefined, "2"]);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("a thread keeps posting after the caller goes away", () =>
    Effect.gen(function* () {
      reset();
      const drafts = yield* DraftStore.DraftStore;
      const publisher = yield* Publisher.Publisher;
      const d = yield* drafts.create({ blocks: [{ text: "a" }, { text: "b" }, { text: "c" }] });
      const firstPost = yield* Deferred.make<void>();
      const allPosted = yield* Deferred.make<void>();
      next.post = firstPost;
      next.posted = allPosted;
      // The tab closes once the first post is out.
      const caller = yield* Effect.forkChild(publisher.post(d.id, postNow));
      yield* Deferred.await(firstPost);
      next.post = null;
      yield* Fiber.interrupt(caller);
      yield* Deferred.await(allPosted);
      const after = yield* drafts.get(d.id);
      expect(after.status).toBe("posted");
      expect(calls.map((c) => c.text)).toEqual(["a", "b", "c"]);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("a crash mid-thread leaves it failed with what went out, and a retry resumes", () =>
    Effect.gen(function* () {
      reset();
      crash.on = true;
      const drafts = yield* DraftStore.DraftStore;
      const publisher = yield* Publisher.Publisher;
      const d = yield* drafts.create({ blocks: [{ text: "one" }, { text: "crash" }] });
      expect(Exit.isFailure(yield* Effect.exit(publisher.post(d.id, postNow)))).toBe(true);
      const stuck = yield* drafts.get(d.id);
      expect(stuck.status).toBe("failed");
      expect(stuck.postIds).toEqual(["1"]);
      expect(stuck.error).toContain("client bug");

      crash.on = false;
      const done = yield* publisher.post(d.id, postNow);
      expect(done.status).toBe("posted");
      expect(calls.map((c) => c.text)).toEqual(["one", "crash"]);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("a post that may be on X stops the thread and is never retried on its own", () =>
    Effect.gen(function* () {
      reset();
      const drafts = yield* DraftStore.DraftStore;
      const publisher = yield* Publisher.Publisher;
      // A timeout, an unreadable 200 and a 200 without an id: each was paid for and may be on X.
      for (const second of ["lost", "garbled", "noid"]) {
        const d = yield* drafts.create({
          blocks: [{ text: "one" }, { text: second }, { text: "three" }],
        });
        const out = yield* publisher.post(d.id, scheduled);
        expect(out.status).toBe("failed");
        expect(out.error).toContain("Post 2 may already be on X");
        expect(out.postIds).toHaveLength(1);
      }
      expect(calls.map((c) => c.text)).not.toContain("three");
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect(
    "a session post the desktop never got or refused untouched is retried; one it went quiet or failed on is not",
    () =>
      Effect.gen(function* () {
        reset();
        const drafts = yield* DraftStore.DraftStore;
        const publisher = yield* Publisher.Publisher;
        const settings = yield* SettingsStore.SettingsStore;
        yield* settings.update({ sessionPostingEnabled: true });
        const mediaDraft = Effect.gen(function* () {
          const d = yield* drafts.create({ blocks: [{ text: "look" }] });
          yield* drafts.mediaInsert(d.id, {
            id: `m-${d.id}`,
            blockIndex: 0,
            path: "/m/a.png",
            kind: "image",
            alt: "",
          });
          return d;
        });

        // Plan's Post now: a media post goes out only on a click, with the scheduler's retries.
        const clicked = { ...scheduled, clicked: true };
        const d = yield* mediaDraft;
        desktop.answer = "no_desktop";
        const asleep = yield* publisher.post(d.id, clicked);
        expect(asleep.status).toBe("queued");
        // Session posting off on the desktop, or its time ran out in the desktop's queue.
        desktop.answer = "not_attempted";
        const refused = yield* publisher.post(d.id, clicked);
        expect([refused.status, refused.attempts]).toEqual(["queued", 2]);
        expect(refused.error).not.toContain("may already be on X");

        for (const answer of ["timeout", "failed"] as const) {
          desktop.answer = answer;
          const touched = yield* publisher.post((yield* mediaDraft).id, clicked);
          expect([touched.status, touched.attempts]).toEqual(["failed", 1]);
          expect(touched.error).toContain("Post 1 may already be on X");
        }
      }).pipe(Effect.provide(layerTest)),
  );

  it.effect("says a link card it was asked to hide was kept, and touches no session for it", () =>
    Effect.gen(function* () {
      reset();
      const drafts = yield* DraftStore.DraftStore;
      const publisher = yield* Publisher.Publisher;
      const settings = yield* SettingsStore.SettingsStore;
      yield* settings.update({ sessionPostingEnabled: true });
      const link = { blocks: [{ text: "read https://example.com/a" }], hideLinkPreviews: true };

      const out = yield* publisher.post((yield* drafts.create(link)).id, postNow);
      expect(out.status).toBe("posted");
      expect(out.linkPreviewNote).toBe("Link preview kept: Xtend cannot hide it yet");
      expect(desktopCalls).toHaveLength(0);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("refuses a draft X would reject partway before anything goes to X", () =>
    Effect.gen(function* () {
      reset();
      const drafts = yield* DraftStore.DraftStore;
      const publisher = yield* Publisher.Publisher;
      const refused = (patch: DraftPatch) =>
        Effect.gen(function* () {
          const d = yield* drafts.create(patch);
          const out = yield* publisher.post(d.id, postNow);
          expect(out.status).toBe("failed");
          return out.error;
        });

      expect(
        yield* refused({
          blocks: [{ text: "vote" }],
          poll: { options: ["yes", " "], durationMinutes: 60 },
        }),
      ).toContain("blank option");
      expect(yield* refused({ blocks: [{ text: "one" }, { text: "  " }, { text: "three" }] })).toBe(
        "Post 2 is empty",
      );
      expect(yield* refused({ blocks: [{ text: "" }] })).toBe("Nothing to post");
      // X's weighting: the CJK second post is 141 characters counted 2 each.
      expect(yield* refused({ blocks: [{ text: "fits" }, { text: "語".repeat(141) }] })).toBe(
        "Post 2 is over 280 characters",
      );
      // Premium's longer posts, as X's composer showed them: X's own limit, 25,000.
      const settings = yield* SettingsStore.SettingsStore;
      yield* settings.update({ longPosts: true });
      expect(yield* refused({ blocks: [{ text: "fits" }, { text: "x".repeat(25_001) }] })).toBe(
        "Post 2 is over 25,000 characters",
      );
      const long = yield* drafts.create({ blocks: [{ text: "x".repeat(290) }] });
      expect((yield* publisher.post(long.id, postNow)).status).toBe("posted");
      yield* settings.update({ longPosts: false });
      calls.length = 0;

      const withImage = yield* drafts.create({
        blocks: [{ text: "vote" }],
        poll: { options: ["yes", "no"], durationMinutes: 60 },
      });
      yield* drafts.mediaInsert(withImage.id, {
        id: "img",
        blockIndex: 0,
        path: "/m/a.png",
        kind: "image",
        alt: "",
      });
      const out = yield* publisher.post(withImage.id, postNow);
      expect(out.error).toContain("poll cannot share");
      expect(calls).toHaveLength(0);
      expect(desktopCalls).toHaveLength(0);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect("an article already published by a failed attempt is not published again", () =>
    Effect.gen(function* () {
      reset();
      const drafts = yield* DraftStore.DraftStore;
      const publisher = yield* Publisher.Publisher;
      const d = yield* drafts.create({ kind: "article", title: "T", body: "b" });
      // The publish went out, then the attempt failed before it was marked posted.
      yield* drafts.setOutcome(d.id, { status: "failed", articleId: "5", postIds: ["77"] });
      // The articles fake dies on publish here, so reaching it fails the test.
      const out = yield* publisher.post(d.id, postNow);
      expect(out.status).toBe("posted");
      expect(out.postIds).toEqual(["77"]);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect(
    "an article publish that timed out may be live, so the scheduler never retries it",
    () =>
      Effect.gen(function* () {
        reset();
        const drafts = yield* DraftStore.DraftStore;
        const publisher = yield* Publisher.Publisher;
        const d = yield* drafts.create({ kind: "article", title: "T", body: "b" });
        article.failure = new XApiError({
          endpoint: "x/articles/publish",
          reason: "http",
          status: null,
          detail: "no answer",
        });
        const out = yield* publisher.post(d.id, scheduled);
        expect(out.status).toBe("failed");
        expect(out.error).toContain("Post 1 may already be on X");
      }).pipe(Effect.provide(layerTest)),
  );

  it.effect(
    "a clicked article goes through X's own editor as one paste, its caption with it, and never pays the API",
    () =>
      Effect.gen(function* () {
        reset();
        const drafts = yield* DraftStore.DraftStore;
        const publisher = yield* Publisher.Publisher;
        const d = yield* drafts.create({
          kind: "article",
          title: "Two plans",
          body: "# Why\n\nIt **worked**",
          replySettings: "following",
        });
        // The articles fake dies on publish, so the API lane would fail the test.
        const out = yield* publisher.post(d.id, { ...postNow, clicked: true, caption: "Read it" });
        expect(out.status).toBe("posted");
        expect(out.postIds).toEqual(["10"]);
        expect(desktopCalls).toEqual([
          {
            type: "sessionArticle",
            title: "Two plans",
            parts: [{ kind: "paste", html: "<h1>Why</h1><p>It <strong>worked</strong></p>" }],
            replySettings: "following",
            caption: "Read it",
          },
        ]);
      }).pipe(Effect.provide(layerTest)),
  );

  it.effect(
    "a clicked article places its photo sets and GIFs at their blocks through X's own editor",
    () =>
      Effect.gen(function* () {
        reset();
        const drafts = yield* DraftStore.DraftStore;
        const publisher = yield* Publisher.Publisher;
        const d = yield* drafts.create({
          kind: "article",
          title: "Desk",
          body: 'Before\n\n![Our desk](media:1)\n\n![](https://media.giphy.com/b.gif "giphy_b cat")\n\nAfter',
        });
        for (const [id, blockIndex, path] of [
          ["cover", 0, "/m/cover.png"],
          ["a", 1, "/m/a.png"],
          ["b", 1, "/m/b.png"],
        ] as const)
          yield* drafts.mediaInsert(d.id, { id, blockIndex, path, kind: "image", alt: "" });
        // The articles fake dies on publish, so the API lane would fail the test.
        const out = yield* publisher.post(d.id, { ...postNow, clicked: true, sessionOnly: true });
        expect([out.status, uploads]).toEqual(["posted", []]);
        expect(desktopCalls).toEqual([
          {
            type: "sessionArticle",
            title: "Desk",
            parts: [
              { kind: "paste", html: "<p>Before</p>" },
              { kind: "media", paths: ["/m/a.png", "/m/b.png"], caption: "Our desk" },
              { kind: "gif", gif: { id: "giphy_b", query: "cat" }, caption: "" },
              { kind: "paste", html: "<p>After</p>" },
            ],
            coverPath: "/m/cover.png",
          },
        ]);
      }).pipe(Effect.provide(layerTest)),
  );

  it.effect(
    "an article refuses, before X or treg sees it, what its lane cannot carry, in X's own words first",
    () =>
      Effect.gen(function* () {
        reset();
        const drafts = yield* DraftStore.DraftStore;
        const publisher = yield* Publisher.Publisher;
        const untitled = yield* drafts.create({ kind: "article", title: "", body: "text" });
        expect((yield* publisher.post(untitled.id, { ...postNow, clicked: true })).error).toBe(
          "Your Article needs a title before publishing.",
        );
        // X's paste drops a divider, so the free Publish now refuses it rather than lose it.
        const divided = yield* drafts.create({ kind: "article", title: "T", body: "a\n\n---" });
        expect(
          (yield* publisher.post(divided.id, { ...postNow, clicked: true, sessionOnly: true }))
            .error,
        ).toContain("Insert menu");
        // X's API has no GIF entity: a GIF goes out only through X's own editor.
        const gif = yield* drafts.create({
          kind: "article",
          title: "T",
          body: 'a\n\n![](https://media.giphy.com/a.gif "giphy_a cat")',
        });
        expect((yield* publisher.post(gif.id, scheduled)).error).toContain(
          "GIFs in the body go out only through Publish now: X's API takes photos",
        );
        expect([desktopCalls, article.calls]).toEqual([[], 0]);
        // X's publish endpoint takes no reply setting.
        const replies = yield* drafts.create({
          kind: "article",
          title: "T",
          body: "a",
          replySettings: "following",
        });
        expect((yield* publisher.post(replies.id, scheduled)).error).toContain(
          "everyone can reply",
        );
      }).pipe(Effect.provide(layerTest)),
  );

  it.effect(
    "a click the session cannot carry takes the X API it was priced for; the free Publish now never pays",
    () =>
      Effect.gen(function* () {
        reset();
        article.published = { articleId: "5", postId: "81" };
        const drafts = yield* DraftStore.DraftStore;
        const publisher = yield* Publisher.Publisher;
        const runNow = { purpose: "plan.runNow", retry: true, clicked: true } as const;
        // Plan's Post now on a queued article whose code block X's paste would drop.
        const coded = yield* drafts.create({
          kind: "article",
          title: "T",
          body: "a\n\n```ts\nx\n```",
        });
        const viaApi = yield* publisher.post(coded.id, runNow);
        expect([viaApi.status, viaApi.postIds, desktopCalls]).toEqual(["posted", ["81"], []]);
        // No desktop: the session refuses before pressing anything, so the API lane.
        desktop.answer = "no_desktop";
        const plain = yield* drafts.create({ kind: "article", title: "T", body: "a" });
        expect((yield* publisher.post(plain.id, runNow)).status).toBe("posted");
        // The editor's free Publish now stays in the session.
        const free = yield* drafts.create({ kind: "article", title: "T", body: "a" });
        const refused = yield* publisher.post(free.id, {
          ...postNow,
          clicked: true,
          sessionOnly: true,
        });
        expect([refused.status, article.calls]).toEqual(["failed", 2]);
      }).pipe(Effect.provide(layerTest)),
  );

  it.effect(
    "a clicked text post goes through the x.com session while the lane is on; a scheduled one takes the API",
    () =>
      Effect.gen(function* () {
        reset();
        const publisher = yield* Publisher.Publisher;
        const drafts = yield* DraftStore.DraftStore;
        const clicked = yield* drafts.create({ blocks: [{ text: "hello" }, { text: "again" }] });
        yield* publisher.post(clicked.id, { ...postNow, clicked: true });
        expect(desktopCalls.map((c) => c.type)).toEqual(["sessionPost", "sessionPost"]);
        expect(calls).toEqual([]);

        const scheduled = yield* drafts.create({ blocks: [{ text: "later" }] });
        yield* publisher.post(scheduled.id, { purpose: "plan.scheduler", retry: false });
        expect(calls.map((c) => c.text)).toEqual(["later"]);

        // The CLI's or an agent's Post now is no click in the app: the API, never the session.
        const scripted = yield* drafts.create({ blocks: [{ text: "from a script" }] });
        yield* publisher
          .post(scripted.id, { ...postNow, clicked: true })
          .pipe(Effect.provideService(SessionPosting.Unattended, true));
        expect(calls.map((c) => c.text)).toEqual(["later", "from a script"]);
        expect(desktopCalls).toHaveLength(2);

        // X's own composer sets a poll and who can reply as part of the click, so both stay free.
        const poll = yield* drafts.create({
          blocks: [{ text: "which?" }],
          poll: { options: ["a", "b"], durationMinutes: 60 },
          replySettings: "following",
        });
        desktopCalls.length = 0;
        yield* publisher.post(poll.id, { ...postNow, clicked: true, sessionOnly: true });
        expect(desktopCalls).toEqual([
          {
            type: "sessionPost",
            text: "which?",
            mediaPaths: [],
            replySettings: "following",
            poll: { options: ["a", "b"], durationMinutes: 60 },
          },
        ]);
        // Unattended, the same draft takes the API with both settings.
        const later = yield* drafts.create({
          blocks: [{ text: "vote later" }],
          poll: { options: ["a", "b"], durationMinutes: 60 },
        });
        yield* publisher.post(later.id, { purpose: "plan.scheduler", retry: false });
        expect(calls.map((c) => c.text)).toEqual(["later", "from a script", "vote later"]);
        expect(desktopCalls).toHaveLength(1);
      }).pipe(Effect.provide(layerTest)),
  );

  it.effect(
    "a session-only post is refused while the session lane is off, never sent through the API",
    () =>
      Effect.gen(function* () {
        reset();
        const publisher = yield* Publisher.Publisher;
        const drafts = yield* DraftStore.DraftStore;
        const settings = yield* SettingsStore.SettingsStore;
        yield* settings.update({ sessionPostingEnabled: false });
        const draft = yield* drafts.create({ blocks: [{ text: "hello" }] });
        const after = yield* publisher.post(draft.id, {
          ...postNow,
          clicked: true,
          sessionOnly: true,
        });
        expect(after.status).toBe("failed");
        expect(calls).toEqual([]);
        expect(desktopCalls).toEqual([]);
      }).pipe(Effect.provide(layerTest)),
  );

  it.effect(
    "a clicked post with media goes through the x.com session while the lane is on, else through the API it was priced for",
    () =>
      Effect.gen(function* () {
        reset();
        const drafts = yield* DraftStore.DraftStore;
        const publisher = yield* Publisher.Publisher;
        // Compose's Post now is a click; only a click may drive the session.
        const click = { ...postNow, clicked: true };
        const settings = yield* SettingsStore.SettingsStore;
        const mediaDraft = Effect.gen(function* () {
          const d = yield* drafts.create({
            blocks: [{ text: "look" }, { text: "plain" }],
            quoteUrl: "https://x.com/levelsio/status/7",
          });
          yield* drafts.mediaInsert(d.id, {
            id: `m-${d.id}`,
            blockIndex: 0,
            path: "/m/a.png",
            kind: "image",
            alt: "",
          });
          return d;
        });

        yield* settings.update({ sessionPostingEnabled: false });
        // A click that showed no price never goes paid.
        const free = yield* publisher.post((yield* mediaDraft).id, { ...click, sessionOnly: true });
        expect(free.error).toContain("Session actions are off");
        expect([desktopCalls, uploads, calls]).toEqual([[], [], []]);
        const paid = yield* publisher.post((yield* mediaDraft).id, click);
        expect(paid.status).toBe("posted");
        expect(uploads).toEqual([{ kind: "image", ext: "png", alt: "", purpose: postNow.purpose }]);
        expect(calls[0]).toMatchObject({ mediaIds: ["u1"] });
        expect(desktopCalls).toHaveLength(0);
        calls.length = 0;

        yield* settings.update({ sessionPostingEnabled: true });
        const d = yield* mediaDraft;
        const on = yield* publisher.post(d.id, click);
        expect(on.status).toBe("posted");
        // The quote link rides on the first post; the clicked thread's second post replies to it, free.
        expect(desktopCalls).toEqual([
          {
            type: "sessionPost",
            text: "look\nhttps://x.com/levelsio/status/7",
            mediaPaths: ["/m/a.png"],
          },
          { type: "sessionPost", text: "plain", mediaPaths: [], replyToPostId: "10" },
        ]);
        expect(calls).toEqual([]);
        expect(on.postIds).toEqual(["10", "20"]);

        // A post may be only its images, each with its alt text for X's composer, and X's composer
        // limits who replies to it.
        const photo = yield* drafts.create({ blocks: [{ text: "" }], replySettings: "verified" });
        for (const [id, alt] of [
          ["p", "A cat asleep on a desk"],
          ["q", ""],
        ] as const)
          yield* drafts.mediaInsert(photo.id, {
            id,
            blockIndex: 0,
            path: `/m/${id}.png`,
            kind: "image",
            alt,
          });
        expect((yield* publisher.post(photo.id, click)).status).toBe("posted");
        expect(desktopCalls.at(-1)).toEqual({
          type: "sessionPost",
          text: "",
          mediaPaths: ["/m/p.png", "/m/q.png"],
          alts: ["A cat asleep on a desk", ""],
          replySettings: "verified",
        });
      }).pipe(Effect.provide(layerTest)),
  );

  it.effect(
    "an unattended post uploads its media through the X API, refusing before the first paid upload what X or the budget would not take",
    () =>
      Effect.gen(function* () {
        reset();
        const drafts = yield* DraftStore.DraftStore;
        const publisher = yield* Publisher.Publisher;
        const settings = yield* SettingsStore.SettingsStore;
        const withMedia = (
          files: ReadonlyArray<readonly [number, string, "image" | "video", string]>,
        ) =>
          Effect.gen(function* () {
            const d = yield* drafts.create({ blocks: [{ text: "look" }, { text: "clip" }] });
            for (const [i, [blockIndex, path, kind, alt]] of files.entries())
              yield* drafts.mediaInsert(d.id, { id: `${d.id}-${i}`, blockIndex, path, kind, alt });
            return d;
          });

        const d = yield* withMedia([
          [0, "/m/a.png", "image", "our desk"],
          [0, "/m/b.jpg", "image", ""],
          [1, "/m/c.mp4", "video", "ignored"],
        ]);
        expect((yield* publisher.post(d.id, scheduled)).status).toBe("posted");
        // Alt text goes with images only; X's metadata route takes none for a video.
        expect(uploads).toEqual([
          { kind: "image", ext: "png", alt: "our desk", purpose: "plan.scheduler" },
          { kind: "image", ext: "jpg", alt: "", purpose: "plan.scheduler" },
          { kind: "video", ext: "mp4", purpose: "plan.scheduler" },
        ]);
        expect(calls).toEqual([
          { text: "look", replyToPostId: undefined, mediaIds: ["u1", "u2"] },
          { text: "clip", replyToPostId: "1", mediaIds: ["u3"] },
        ]);
        expect(desktopCalls).toEqual([]);
        uploads.length = 0;
        calls.length = 0;

        // The small image is never paid for when the big one beside it would be refused.
        const big = yield* withMedia([
          [0, "/m/a.png", "image", ""],
          [0, "/m/big.png", "image", ""],
        ]);
        expect((yield* publisher.post(big.id, scheduled)).error).toContain("images up to 5 MB");
        yield* settings.update({ monthlyBudgetUsd: 0.02 });
        const over = yield* withMedia([[0, "/m/a.png", "image", ""]]);
        const refused = yield* publisher.post(over.id, scheduled);
        expect(refused.status).toBe("queued");
        expect(refused.error).toContain("Its $0.030 with media would go over the monthly budget");
        expect([uploads, calls]).toEqual([[], []]);
      }).pipe(Effect.provide(layerTest)),
  );

  it.effect("an article's cover and photo sets go up through the X API once, with X's draft", () =>
    Effect.gen(function* () {
      reset();
      article.published = { articleId: "5", postId: "81" };
      const drafts = yield* DraftStore.DraftStore;
      const publisher = yield* Publisher.Publisher;
      const covered = Effect.gen(function* () {
        const d = yield* drafts.create({ kind: "article", title: "T", body: "a\n\n![](media:1)" });
        for (const [blockIndex, path] of [
          [0, "/m/cover.webp"],
          [1, "/m/desk.png"],
        ] as const)
          yield* drafts.mediaInsert(d.id, {
            id: `${blockIndex}-${d.id}`,
            blockIndex,
            path,
            kind: "image",
            alt: "",
          });
        return d;
      });
      expect((yield* publisher.post((yield* covered).id, scheduled)).status).toBe("posted");
      expect([uploads, article.cover, article.sets]).toEqual([
        [
          { kind: "image", ext: "webp", alt: "", purpose: "plan.scheduler" },
          { kind: "image", ext: "png", alt: "", purpose: "plan.scheduler" },
        ],
        { mediaId: "u1", category: "tweet_image" },
        new Map([[1, [{ mediaId: "u2", category: "tweet_image" }]]]),
      ]);
      // A retry after X's draft was made reuses it, cover, photos and all.
      const retried = yield* covered;
      yield* drafts.setOutcome(retried.id, { articleId: "5" });
      expect((yield* publisher.post(retried.id, scheduled)).status).toBe("posted");
      expect([uploads.length, article.cover, article.sets]).toEqual([2, undefined, new Map()]);
    }).pipe(Effect.provide(layerTest)),
  );

  it.effect(
    "a clicked GIF goes only through the x.com session, may be the whole post, and never joins a poll",
    () =>
      Effect.gen(function* () {
        reset();
        const drafts = yield* DraftStore.DraftStore;
        const publisher = yield* Publisher.Publisher;
        const settings = yield* SettingsStore.SettingsStore;
        const gif = { query: "cat", id: "giphy_g1" };
        const clicked = { ...postNow, clicked: true, gif };

        const only = yield* drafts.create({ blocks: [{ text: "" }] });
        expect((yield* publisher.post(only.id, clicked)).status).toBe("posted");
        expect(desktopCalls).toEqual([{ type: "sessionPost", text: "", mediaPaths: [], gif }]);

        // X takes a GIF or a poll on a post, not both: refused before X sees either.
        const poll = yield* drafts.create({
          blocks: [{ text: "which?" }],
          poll: { options: ["a", "b"], durationMinutes: 60 },
        });
        const refused = yield* publisher.post(poll.id, clicked);
        expect([refused.status, refused.error]).toEqual([
          "failed",
          "A poll cannot share the first post with media",
        ]);

        // The API cannot post X's GIF: with the session lane off, the click fails unpaid.
        yield* settings.update({ sessionPostingEnabled: false });
        const off = yield* drafts.create({ blocks: [{ text: "look" }] });
        const failed = yield* publisher.post(off.id, clicked);
        expect([failed.status, calls, desktopCalls]).toEqual([
          "failed",
          [],
          [{ type: "sessionPost", text: "", mediaPaths: [], gif }],
        ]);
      }).pipe(Effect.provide(layerTest)),
  );

  it.effect(
    "bold and italic go only through the x.com session, on a click, never through the API",
    () =>
      Effect.gen(function* () {
        reset();
        const drafts = yield* DraftStore.DraftStore;
        const publisher = yield* Publisher.Publisher;
        const settings = yield* SettingsStore.SettingsStore;
        const styles = [{ start: 0, end: 4, style: "Bold" }] as const;
        const create = () => drafts.create({ blocks: [{ text: "bold move", styles }] });

        // Unattended, nothing can apply them: refused, with nothing sent anywhere.
        const unattended = yield* publisher.post((yield* create()).id, postNow);
        expect([unattended.error, calls, desktopCalls]).toEqual([
          "Compose post failed: Posts with formatting need your click: press Post now",
          [],
          [],
        ]);

        // A click with the session lane off fails unpaid rather than post them plain.
        yield* settings.update({ sessionPostingEnabled: false });
        const off = yield* publisher.post((yield* create()).id, { ...postNow, clicked: true });
        expect([off.status, calls, desktopCalls]).toEqual(["failed", [], []]);

        yield* settings.update({ sessionPostingEnabled: true });
        const on = yield* publisher.post((yield* create()).id, { ...postNow, clicked: true });
        expect([on.status, calls, desktopCalls]).toEqual([
          "posted",
          [],
          [{ type: "sessionPost", text: "bold move", mediaPaths: [], styles }],
        ]);
      }).pipe(Effect.provide(layerTest)),
  );

  it.effect(
    "a picked Community goes with the first post only through the x.com session, never to a reply",
    () =>
      Effect.gen(function* () {
        reset();
        const drafts = yield* DraftStore.DraftStore;
        const publisher = yield* Publisher.Publisher;
        const settings = yield* SettingsStore.SettingsStore;
        const community = {
          id: "1500000000000000001",
          name: "Indie Hackers",
          shareWithFollowers: true,
        };
        const clicked = { ...postNow, clicked: true, community };

        const thread = yield* drafts.create({ blocks: [{ text: "hello" }, { text: "more" }] });
        expect((yield* publisher.post(thread.id, clicked)).status).toBe("posted");
        // The thread's next post replies to the first, which is in the Community already.
        expect(desktopCalls).toEqual([
          { type: "sessionPost", text: "hello", mediaPaths: [], community },
          { type: "sessionPost", text: "more", mediaPaths: [], replyToPostId: "10" },
        ]);

        // X's composer has no audience on a reply, and a Community decides who replies.
        const reply = yield* drafts.create({ blocks: [{ text: "yes" }], replyToPostId: "77" });
        const limited = yield* drafts.create({
          blocks: [{ text: "hi" }],
          replySettings: "following",
        });
        expect([
          (yield* publisher.post(reply.id, clicked)).error,
          (yield* publisher.post(limited.id, clicked)).error,
        ]).toEqual([
          "A reply goes where its post is, not to a Community",
          "A Community post's replies are the Community's: keep Everyone can reply",
        ]);

        // The API cannot post to a Community: with the session lane off, the click fails unpaid.
        yield* settings.update({ sessionPostingEnabled: false });
        const off = yield* drafts.create({ blocks: [{ text: "look" }] });
        expect([(yield* publisher.post(off.id, clicked)).status, calls]).toEqual(["failed", []]);
      }).pipe(Effect.provide(layerTest)),
  );
});
