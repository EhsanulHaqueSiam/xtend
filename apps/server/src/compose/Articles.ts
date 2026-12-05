import {
  type ArticleUpload,
  ComposeError,
  type Draft,
  type XApiError,
  isComposeError,
  toContentState,
} from "@xtend/contracts";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as Layer from "effect/Layer";

import * as Treg from "../x/Treg.ts";
import * as DraftStore from "./DraftStore.ts";
import * as Media from "./Media.ts";

/**
 * X Articles through treg: $0.005 per request on X's content row. The shapes are X's documented
 * ones (docs.x.com/x-api/articles), not yet seen on a live call.
 */
const ARTICLE = {
  createDraft: "x/2/articles/draft",
  publish: (articleId: string) => `x/2/articles/${articleId}/publish`,
  usd: 0.005,
} as const;

/** Cheapest image model in treg's catalog with a verified success rate; one webp per call. */
export const COVER = {
  model: "replicate.image-gen.flux-schnell",
  poll: "replicate.predictions.get",
  usd: 0.003,
} as const;

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (typeof v === "object" && v !== null ? (v as Json) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export class Articles extends Context.Service<
  Articles,
  {
    /**
     * Creates X's draft (once; retries reuse `draft.articleId`) and publishes it. Returns the
     * article's post id. X's own errors pass through, so a publish that may be live is told apart.
     * `cover` and each photo set's images (`sets`, by set) are already uploaded with
     * `XClient.uploadMedia`.
     */
    readonly publish: (
      draft: Draft,
      purpose: string,
      cover?: ArticleUpload,
      sets?: ReadonlyMap<number, ReadonlyArray<ArticleUpload>>,
    ) => Effect.Effect<
      { readonly articleId: string; readonly postId: string },
      ComposeError | XApiError
    >;
    /** Paid: one image from COVER.model, stored as the article's cover (media on block 0). */
    readonly generateCover: (
      draftId: string,
      prompt: string,
      purpose: string,
    ) => Effect.Effect<Draft, ComposeError>;
    readonly quote: {
      readonly articleUsd: number;
      readonly coverUsd: number;
      readonly coverModel: string;
    };
  }
>()("xtend/compose/Articles") {}

const make = Effect.gen(function* () {
  const treg = yield* Treg.Treg;
  const media = yield* Media.Media;
  const drafts = yield* DraftStore.DraftStore;
  const http = yield* HttpClient.HttpClient;
  const fail = (operation: string) => (cause: { readonly message: string }) =>
    isComposeError(cause)
      ? cause
      : new ComposeError({ operation, detail: cause.message.slice(0, 300) });

  const publish = Effect.fn("Articles.publish")(
    function* (
      draft: Draft,
      purpose: string,
      cover?: ArticleUpload,
      sets?: ReadonlyMap<number, ReadonlyArray<ArticleUpload>>,
    ) {
      const articleId =
        draft.articleId ??
        str(
          obj(
            obj(
              (yield* treg
                .call({
                  endpoint: ARTICLE.createDraft,
                  method: "POST",
                  body: {
                    title: draft.title,
                    content_state: toContentState(draft.body, sets),
                    ...(cover === undefined
                      ? {}
                      : {
                          cover_media: { media_category: cover.category, media_id: cover.mediaId },
                        }),
                  },
                  purpose,
                  expectedCostUsd: ARTICLE.usd,
                })
                // Only the publish call below can leave the article live; a draft that failed is retried.
                .pipe(Effect.mapError(fail("articlePublish")))).body,
            ).data,
          ).id,
        );
      if (articleId === "")
        return yield* new ComposeError({
          operation: "articlePublish",
          detail: "X returned no article id for the draft",
        });
      // Kept before publishing, so a retry after a failed publish reuses it instead of paying for a second X draft.
      if (draft.articleId === null) yield* drafts.setOutcome(draft.id, { articleId });
      const published = yield* treg.call({
        endpoint: ARTICLE.publish(articleId),
        method: "POST",
        body: {},
        purpose,
        expectedCostUsd: ARTICLE.usd,
      });
      // X answers with the post it made for the Article; none leaves the publish unconfirmed.
      return { articleId, postId: str(obj(obj(published.body).data).post_id) };
    },
    Effect.mapError((e) => (e._tag === "XApiError" ? e : fail("articlePublish")(e))),
  );

  const generateCover = Effect.fn("Articles.generateCover")(
    function* (draftId: string, prompt: string, purpose: string) {
      // Refused before paying: a cover that cannot be attached is money for nothing.
      const blocked = Media.roomFor(yield* drafts.get(draftId), 0, "image");
      if (blocked !== null)
        return yield* new ComposeError({ operation: "generateCover", detail: blocked });
      const started = yield* treg.call({
        endpoint: COVER.model,
        method: "POST",
        // The model's widest ratio near the 5:2 X recommends for a cover; X crops the rest.
        body: { input: { prompt, num_outputs: 1, aspect_ratio: "21:9", output_format: "webp" } },
        purpose,
        expectedCostUsd: COVER.usd,
      });
      const taskId = str(obj(started.body).id);
      // Replicate answers at once; the image is ready a few seconds later.
      let finished: Json | null = null;
      for (let i = 0; i < 45 && finished === null; i++) {
        yield* Effect.sleep(Duration.seconds(2));
        const r = yield* treg.call({
          endpoint: COVER.poll,
          query: { id: taskId },
          purpose,
          expectedCostUsd: 0,
        });
        const status = str(obj(r.body).status);
        if (status === "succeeded") finished = obj(r.body);
        else if (status === "failed" || status === "canceled")
          return yield* new ComposeError({
            operation: "generateCover",
            detail: `cover generation ${status}: ${str(obj(r.body).error)}`,
          });
      }
      if (finished === null)
        return yield* new ComposeError({
          operation: "generateCover",
          detail: "cover generation timed out",
        });
      const output = finished.output;
      const url = Array.isArray(output) ? str(output[0]) : str(output);
      if (url === "")
        return yield* new ComposeError({
          operation: "generateCover",
          detail: "no image in the result",
        });
      // A public, expiring CDN link with no credential; the only download outside x/Treg.ts.
      // An expired link answers with an error page, which must not be stored as the cover.
      const bytes = yield* http.get(url).pipe(
        Effect.flatMap(HttpClientResponse.filterStatusOk),
        Effect.flatMap((r) => r.arrayBuffer),
        Effect.map((b) => new Uint8Array(b)),
        Effect.scoped,
      );
      return yield* media.add({
        draftId,
        blockIndex: 0,
        kind: "image",
        ext: "webp",
        bytes,
        alt: prompt,
      });
    },
    Effect.mapError(fail("generateCover")),
  );

  return Articles.of({
    publish,
    generateCover,
    quote: { articleUsd: ARTICLE.usd, coverUsd: COVER.usd, coverModel: COVER.model },
  });
});

export const layer = Layer.effect(Articles, make);
