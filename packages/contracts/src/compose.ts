import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";

import { IsoDateTime, NonNegativeInt, ReplyTone, XId } from "./baseSchemas.ts";
import { LINK_PATTERN, type RateCard } from "./costs.ts";

/** Compose screen contracts: drafts, assist calls and the RPC group. Owned by the compose area. */

/** `posting` is a claim: whoever sets it (scheduler or Post now) is the only publisher of that draft. */
export const DraftStatus = Schema.Literals([
  "draft",
  "queued",
  "posting",
  "posted",
  "failed",
  "suggested",
]);
export type DraftStatus = typeof DraftStatus.Type;

export const DraftKind = Schema.Literals(["thread", "article"]);
export type DraftKind = typeof DraftKind.Type;

export const ReplySettings = Schema.Literals([
  "everyone",
  "following",
  "mentionedUsers",
  "verified",
]);
export type ReplySettings = typeof ReplySettings.Type;

/**
 * X's text formatting (Premium only): bold or italic on a run of a post's text, as X's own
 * composer applies it and X's `richtext_tags` carry it. UTF-16 offsets into the text, end exclusive.
 */
export const TextStyle = Schema.Struct({
  start: NonNegativeInt,
  end: NonNegativeInt,
  style: Schema.Literals(["Bold", "Italic"]),
});
export type TextStyle = typeof TextStyle.Type;

/** A block's own reply control wins over the draft's. Formatting only X's composer applies, so only the session posts it. */
export const DraftBlock = Schema.Struct({
  text: Schema.String,
  replySettings: Schema.optional(ReplySettings),
  styles: Schema.optional(Schema.Array(TextStyle)),
});
export type DraftBlock = typeof DraftBlock.Type;

export const MediaKind = Schema.Literals(["image", "video"]);
export type MediaKind = typeof MediaKind.Type;

/** One file under `<baseDir>/media/<draftId>/`, attached to block `blockIndex` at `position`. */
export const DraftMedia = Schema.Struct({
  id: Schema.String,
  blockIndex: NonNegativeInt,
  path: Schema.String,
  kind: MediaKind,
  alt: Schema.String,
  position: NonNegativeInt,
});
export type DraftMedia = typeof DraftMedia.Type;

/** What the editor may change on attached media: where it sits and its alt text. Files come in through mediaAdd. */
export const DraftMediaPatch = Schema.Struct({
  id: Schema.String,
  blockIndex: NonNegativeInt,
  alt: Schema.String,
  position: NonNegativeInt,
});
export type DraftMediaPatch = typeof DraftMediaPatch.Type;

/** 15 MB per file; X refuses larger images anyway. */
export const MEDIA_MAX_BYTES = 15 * 1024 * 1024;
export const MEDIA_MAX_IMAGES = 4;
/** X's API takes an image in one request up to this size; anything larger goes in parts. */
export const MEDIA_UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
/** One part of a chunked upload through the X API. */
export const MEDIA_PART_BYTES = 4 * 1024 * 1024;

/**
 * What one file costs to upload through the X API, quoted before a queued post goes out. An image
 * is one request plus one for its alt text; a video is priced at the largest file Xtend takes
 * (initialize, its parts, finalize) plus one processing check.
 */
export const mediaCostUsd = (
  rates: RateCard,
  media: { readonly kind: MediaKind; readonly alt: string },
) =>
  media.kind === "image"
    ? rates.mediaUpload + (media.alt.trim() === "" ? 0 : rates.mediaAlt)
    : (2 + Math.ceil(MEDIA_MAX_BYTES / MEDIA_PART_BYTES)) * rates.mediaUpload + rates.mediaStatus;

/** X's limit on a post's weighted length (`charCount`). */
export const POST_LIMIT = 280;
/** X's limit for an account with Premium's longer posts. */
export const LONG_POST_LIMIT = 25_000;
/** The limit for an account X does (`true`) or does not let write longer posts. */
export const postLimit = (longPosts: boolean) => (longPosts ? LONG_POST_LIMIT : POST_LIMIT);

// The contract's link rule, so the counter and the price agree with what the service charges.
const LINK = new RegExp(LINK_PATTERN.source, "gi");

// X's weighting (twitter-text v3): code points in these ranges count 1, every other one 2
// (CJK, most symbols), an emoji sequence 2 however many code points it joins, a link 23.
const LIGHT: ReadonlyArray<readonly [number, number]> = [
  [0, 4351],
  [8192, 8205],
  [8208, 8223],
  [8242, 8247],
];
const EMOJI = /\p{Emoji_Presentation}|\uFE0F|\p{Regional_Indicator}|\u20E3/u;
const graphemes = new Intl.Segmenter();

/** The length X checks against POST_LIMIT; the editor's counter and the publisher's refusal. */
export const charCount = (text: string) => {
  let count = 0;
  for (const { segment } of graphemes.segment(
    text.normalize("NFC").replace(LINK, "x".repeat(23)),
  )) {
    if (EMOJI.test(segment)) count += 2;
    else
      for (const ch of segment) {
        const cp = ch.codePointAt(0) ?? 0;
        count += LIGHT.some(([from, to]) => cp >= from && cp <= to) ? 1 : 2;
      }
  }
  return count;
};

export const DraftPoll = Schema.Struct({
  options: Schema.Array(Schema.String).check(Schema.isMinLength(2), Schema.isMaxLength(4)),
  durationMinutes: Schema.Int.check(Schema.isBetween({ minimum: 5, maximum: 10080 })),
});
export type DraftPoll = typeof DraftPoll.Type;

/**
 * A GIF picked from X's own GIF search (`EngineGif`): the search the desktop runs again in X's
 * composer, and X's id for the tile it presses there. It rides on the click that posts it.
 */
export const PickedGif = Schema.Struct({ query: Schema.String, id: Schema.String });
export type PickedGif = typeof PickedGif.Type;

/**
 * A Community of the user's picked as the post's audience in X's own composer (its "Choose
 * audience" card names it), and whether X's "Also share with followers" is on. Rides on the click.
 */
export const PostCommunity = Schema.Struct({
  id: XId,
  name: Schema.String,
  shareWithFollowers: Schema.Boolean,
});
export type PostCommunity = typeof PostCommunity.Type;

/**
 * The user's own post as their click on Update leaves it: X Premium's Edit post replaces its text
 * (and bold and italic) through X's own composer, within X's hour and five edits.
 */
export const PostEdit = Schema.Struct({
  postId: XId,
  text: Schema.String,
  styles: Schema.optional(Schema.Array(TextStyle)),
});
export type PostEdit = typeof PostEdit.Type;

/** What the editor can change. Everything else on a Draft is owned by the service. */
export const DraftPatch = Schema.Struct({
  kind: Schema.optional(DraftKind),
  /** Queued, posting, posted and failed are the service's to set: through Plan and the publisher. */
  status: Schema.optional(Schema.Literals(["draft", "suggested"])),
  title: Schema.optional(Schema.String),
  body: Schema.optional(Schema.String),
  blocks: Schema.optional(Schema.Array(DraftBlock)),
  replySettings: Schema.optional(ReplySettings),
  poll: Schema.optional(Schema.NullOr(DraftPoll)),
  hideLinkPreviews: Schema.optional(Schema.Boolean),
  threadDelaySeconds: Schema.optional(NonNegativeInt),
  /** URL of the post that inspired a suggested draft. */
  source: Schema.optional(Schema.NullOr(Schema.String)),
  /** x.com status link appended to the first post; a real quote once treg exposes quote_tweet_id. */
  quoteUrl: Schema.optional(Schema.NullOr(Schema.String)),
  /** The first post goes out as a reply to this post. */
  replyToPostId: Schema.optional(Schema.NullOr(XId)),
  media: Schema.optional(Schema.Array(DraftMediaPatch)),
});
export type DraftPatch = typeof DraftPatch.Type;

export const Draft = Schema.Struct({
  id: Schema.String,
  kind: DraftKind,
  status: DraftStatus,
  /** Article title; threads leave it empty. */
  title: Schema.String,
  /** Article markdown body; threads leave it empty. */
  body: Schema.String,
  blocks: Schema.Array(DraftBlock),
  replySettings: ReplySettings,
  poll: Schema.NullOr(DraftPoll),
  /** Not applied yet: X's API has no switch for it and nothing removes the card after posting. */
  hideLinkPreviews: Schema.Boolean,
  /** What happened to the hide request at publish time. */
  linkPreviewNote: Schema.NullOr(Schema.String),
  threadDelaySeconds: NonNegativeInt,
  source: Schema.NullOr(Schema.String),
  quoteUrl: Schema.NullOr(Schema.String),
  replyToPostId: Schema.NullOr(XId),
  /** X's article draft id once created; publish retries reuse it. */
  articleId: Schema.NullOr(Schema.String),
  media: Schema.Array(DraftMedia),
  /** When the scheduler should post it. Set by queue, schedule and retry backoff. */
  scheduledAt: Schema.NullOr(IsoDateTime),
  /** The posts already on X, in block order. A retry resumes after them; editing what they say starts over. */
  postIds: Schema.Array(XId),
  /** Last X error detail, kept across retries so the UI can show why. */
  error: Schema.NullOr(Schema.String),
  attempts: NonNegativeInt,
  postedAt: Schema.NullOr(IsoDateTime),
  createdAt: IsoDateTime,
  updatedAt: IsoDateTime,
});
export type Draft = typeof Draft.Type;

export const DraftList = Schema.Struct({ drafts: Schema.Array(Draft) });
export type DraftList = typeof DraftList.Type;

export const HookAlternatives = Schema.Struct({
  alternatives: Schema.Array(Schema.Struct({ text: Schema.String, reason: Schema.String })),
});
export type HookAlternatives = typeof HookAlternatives.Type;

export const RewriteVariants = Schema.Struct({ variants: Schema.Array(Schema.String) });
export type RewriteVariants = typeof RewriteVariants.Type;

export const ThreadIdeas = Schema.Struct({
  outlines: Schema.Array(
    Schema.Struct({ hook: Schema.String, beats: Schema.Array(Schema.String) }),
  ),
});
export type ThreadIdeas = typeof ThreadIdeas.Type;

/** Options for the next posts of a thread, each a run of posts to append. */
export const ContinuedBlocks = Schema.Struct({
  options: Schema.Array(Schema.Struct({ blocks: Schema.Array(Schema.String) })),
});
export type ContinuedBlocks = typeof ContinuedBlocks.Type;

/** Seen posts of the user's own that make a voice sample without reading X. */
export const VOICE_MIN_SEEN = 5;

export const VoiceMatch = Schema.Struct({
  score: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
  note: Schema.String,
  /** How many of the user's recent posts the comparison saw. */
  samples: NonNegativeInt,
});
export type VoiceMatch = typeof VoiceMatch.Type;

/**
 * The article editor's assist: Rewrite and Tighten work on the selected text, Titles and Share
 * post (the caption X adds to the Article's post) on the whole draft.
 */
export const ArticleAssistMode = Schema.Literals(["rewrite", "tighten", "titles", "sharePost"]);
export type ArticleAssistMode = typeof ArticleAssistMode.Type;

export const ArticleAssistOptions = Schema.Struct({ options: Schema.Array(Schema.String) });
export type ArticleAssistOptions = typeof ArticleAssistOptions.Type;

/** Prices the service pays for things outside the X rate card: X Articles and the cover model. */
export const ComposeQuote = Schema.Struct({
  articleUsd: Schema.Number,
  coverUsd: Schema.Number,
  coverModel: Schema.String,
});
export type ComposeQuote = typeof ComposeQuote.Type;

/** What the assist panel shows beside a draft: where it would land and whether the desktop can post media. */
export const ComposeContext = Schema.Struct({
  nextSlot: Schema.NullOr(IsoDateTime),
  bestHours: Schema.Array(Schema.Struct({ weekday: Schema.Int, hour: Schema.Int })),
  desktopConnected: Schema.Boolean,
});
export type ComposeContext = typeof ComposeContext.Type;

export class ComposeError extends Schema.TaggedError<ComposeError>()("ComposeError", {
  operation: Schema.String,
  detail: Schema.String,
}) {
  override get message(): string {
    return `Compose ${this.operation} failed: ${this.detail}`;
  }
}

export const isComposeError = Schema.is(ComposeError);

export const Compose_METHODS = {
  draftsList: "compose.draftsList",
  draftCreate: "compose.draftCreate",
  draftUpdate: "compose.draftUpdate",
  draftDelete: "compose.draftDelete",
  postNow: "compose.postNow",
  editPost: "compose.editPost",
  assistHook: "compose.assistHook",
  assistRewrite: "compose.assistRewrite",
  assistThreadIdeas: "compose.assistThreadIdeas",
  assistContinue: "compose.assistContinue",
  assistVoiceMatch: "compose.assistVoiceMatch",
  assistArticle: "compose.assistArticle",
  mediaAdd: "compose.mediaAdd",
  mediaRemove: "compose.mediaRemove",
  generateCover: "compose.generateCover",
  quote: "compose.quote",
  context: "compose.context",
} as const;

const DraftId = Schema.Struct({ id: Schema.String });
const Blocks = Schema.Struct({ blocks: Schema.Array(Schema.String) });
const tone = Schema.optional(ReplyTone);
const ToneBlocks = Schema.Struct({ blocks: Schema.Array(Schema.String), tone });

export const ComposeRpcGroup = RpcGroup.make(
  Rpc.make(Compose_METHODS.draftsList, {
    payload: Schema.Struct({}),
    success: DraftList,
    error: ComposeError,
  }),
  Rpc.make(Compose_METHODS.draftCreate, {
    payload: DraftPatch,
    success: Draft,
    error: ComposeError,
  }),
  Rpc.make(Compose_METHODS.draftUpdate, {
    payload: Schema.Struct({ ...DraftId.fields, patch: DraftPatch }),
    success: Draft,
    error: ComposeError,
  }),
  Rpc.make(Compose_METHODS.draftDelete, {
    payload: DraftId,
    success: Schema.Void,
    error: ComposeError,
  }),
  /** Posts the thread right away. The returned draft is posted or failed with the X error detail. */
  Rpc.make(Compose_METHODS.postNow, {
    payload: Schema.Struct({
      ...DraftId.fields,
      /** Only through the user's session: refused, never sent through the paid API. */
      sessionOnly: Schema.optional(Schema.Boolean),
      /** On the first post, picked in X's own composer: only the session can post one. */
      gif: Schema.optional(PickedGif),
      /** The first post's audience, set in X's own composer: only the session can post to one. */
      community: Schema.optional(PostCommunity),
      /** An Article's caption, typed into X's own Publish dialog: X adds the link after it. */
      caption: Schema.optional(Schema.String),
    }),
    success: Draft,
    error: ComposeError,
  }),
  /**
   * Free, through the user's session only. Answers the id X gives the new version, or null when
   * X's Update was pressed but X's answer never came: X may have saved it. An error changed nothing.
   */
  Rpc.make(Compose_METHODS.editPost, {
    payload: PostEdit,
    success: Schema.Struct({ postId: Schema.NullOr(XId) }),
    error: ComposeError,
  }),
  Rpc.make(Compose_METHODS.assistHook, {
    payload: ToneBlocks,
    success: HookAlternatives,
    error: ComposeError,
  }),
  Rpc.make(Compose_METHODS.assistRewrite, {
    payload: Schema.Struct({ text: Schema.String, tone }),
    success: RewriteVariants,
    error: ComposeError,
  }),
  Rpc.make(Compose_METHODS.assistThreadIdeas, {
    payload: Schema.Struct({ topic: Schema.String, tone }),
    success: ThreadIdeas,
    error: ComposeError,
  }),
  Rpc.make(Compose_METHODS.assistContinue, {
    payload: ToneBlocks,
    success: ContinuedBlocks,
    error: ComposeError,
  }),
  Rpc.make(Compose_METHODS.assistVoiceMatch, {
    payload: Blocks,
    success: VoiceMatch,
    error: ComposeError,
  }),
  Rpc.make(Compose_METHODS.assistArticle, {
    payload: Schema.Struct({
      mode: ArticleAssistMode,
      title: Schema.String,
      body: Schema.String,
      /** The selected text Rewrite and Tighten work on. */
      text: Schema.optional(Schema.String),
    }),
    success: ArticleAssistOptions,
    error: ComposeError,
  }),
  /** Stores one file (base64, at most MEDIA_MAX_BYTES) under the base dir and returns the draft with it attached. */
  Rpc.make(Compose_METHODS.mediaAdd, {
    payload: Schema.Struct({
      draftId: Schema.String,
      blockIndex: NonNegativeInt,
      kind: MediaKind,
      /** Original file name; only its extension is kept. */
      name: Schema.String,
      base64: Schema.String,
      alt: Schema.optional(Schema.String),
    }),
    success: Draft,
    error: ComposeError,
  }),
  Rpc.make(Compose_METHODS.mediaRemove, {
    payload: Schema.Struct({ draftId: Schema.String, id: Schema.String }),
    success: Draft,
    error: ComposeError,
  }),
  /** Paid: one image from the cover model in `compose.quote`, attached to the article as its cover. */
  Rpc.make(Compose_METHODS.generateCover, {
    payload: Schema.Struct({ draftId: Schema.String, prompt: Schema.String }),
    success: Draft,
    error: ComposeError,
  }),
  Rpc.make(Compose_METHODS.quote, {
    payload: Schema.Struct({}),
    success: ComposeQuote,
    error: ComposeError,
  }),
  Rpc.make(Compose_METHODS.context, {
    payload: Schema.Struct({}),
    success: ComposeContext,
    error: ComposeError,
  }),
);
