import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";

import { XId } from "./baseSchemas.ts";
import {
  DraftPoll,
  PickedGif,
  PostCommunity,
  PostEdit,
  ReplySettings,
  TextStyle,
} from "./compose.ts";
import type { ObservedPost } from "./observation.ts";

/**
 * Desktop contracts. The service cannot touch the x.com session itself, so it
 * asks the connected desktop over a command stream and waits for the answer.
 * Owned by the desktop area.
 */

/**
 * One step of filling X's Article editor (`toSessionParts`): text blocks as one paste of HTML, or
 * a photo set (or video) or a GIF placed through X's own Insert menu, with X's caption.
 */
export const ArticlePart = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("paste"), html: Schema.String }),
  Schema.Struct({
    kind: Schema.Literal("media"),
    paths: Schema.Array(Schema.String),
    caption: Schema.String,
  }),
  Schema.Struct({ kind: Schema.Literal("gif"), gif: PickedGif, caption: Schema.String }),
]);
export type ArticlePart = typeof ArticlePart.Type;

export const DesktopCommand = Schema.Union([
  Schema.Struct({ type: Schema.Literal("sessionScreenshot") }),
  /** Drives x.com's own composer in the session view; honoured only when settings.sessionPostingEnabled. */
  Schema.Struct({
    type: Schema.Literal("sessionPost"),
    text: Schema.String,
    mediaPaths: Schema.Array(Schema.String),
    /** Each file's alt text, in mediaPaths' order, typed in X's own image description; "" skips one. */
    alts: Schema.optional(Schema.Array(Schema.String)),
    replyToPostId: Schema.optional(XId),
    /** Set in X's own composer before Post; absent means X's default, everyone. */
    replySettings: Schema.optional(ReplySettings),
    poll: Schema.optional(DraftPoll),
    /** Picked in X's own GIF search from the composer, before the text. */
    gif: Schema.optional(PickedGif),
    /** Bold and italic, typed with X's own ⌘B and ⌘I as the text goes in. */
    styles: Schema.optional(Schema.Array(TextStyle)),
    /** Picked in X's own "Choose audience" card, before anything else. */
    community: Schema.optional(PostCommunity),
  }),
  /**
   * Edits the user's own post through X's own Edit post (same setting as sessionPost): X's "..." on
   * its page, X's Edit row, the text replaced in X's composer, X's Update.
   */
  Schema.Struct({
    type: Schema.Literal("sessionEditPost"),
    ...PostEdit.fields,
    /** When the service stops waiting (epoch ms): the edit never starts or presses after it. */
    deadline: Schema.Number,
  }),
  Schema.Struct({ type: Schema.Literal("sessionNavigate"), url: Schema.String }),
  /** Clicks X's own like on the post's page in the session view; same setting as sessionPost. */
  Schema.Struct({ type: Schema.Literal("sessionLike"), postId: XId }),
  /** Sends a DM through X's own message composer in the session view; same setting as sessionPost. */
  Schema.Struct({ type: Schema.Literal("sessionDm"), userId: XId, text: Schema.String }),
  /**
   * Publishes an Article through X's own editor (same setting as sessionPost): X's create, the
   * title typed, the cover through X's own upload, the body's parts in order, then X's Publish and
   * its dialog's, with who can reply and the caption set there.
   */
  Schema.Struct({
    type: Schema.Literal("sessionArticle"),
    title: Schema.String,
    parts: Schema.Array(ArticlePart),
    coverPath: Schema.optional(Schema.String),
    replySettings: Schema.optional(ReplySettings),
    caption: Schema.optional(Schema.String),
  }),
]);
export type DesktopCommand = typeof DesktopCommand.Type;

/**
 * How long the desktop may spend on a command, counted from when it receives it. It gives up by
 * then and says why; the service waits a little longer for that answer. A session post loads X's
 * composer, uploads its media (a video can take minutes) and waits for X to confirm.
 */
export const DESKTOP_COMMAND_LIMIT_MS = {
  sessionScreenshot: 20_000,
  sessionNavigate: 20_000,
  sessionPost: 180_000,
  // The post's page, X's menu, X's composer and X's create: no upload.
  sessionEditPost: 60_000,
  sessionLike: 30_000,
  sessionDm: 45_000,
  // X saves an Article's content a few seconds after the last change; the cover and every photo
  // set or video in the body upload through X's editor first.
  sessionArticle: 600_000,
} satisfies Record<DesktopCommand["type"], number>;

export const DesktopCommandResult = Schema.Union([
  Schema.Struct({ type: Schema.Literal("sessionScreenshot"), pngBase64: Schema.String }),
  Schema.Struct({ type: Schema.Literal("sessionPost"), postId: XId }),
  /** The new version's id; X keeps the earlier one as its history. */
  Schema.Struct({ type: Schema.Literal("sessionEditPost"), postId: XId }),
  Schema.Struct({ type: Schema.Literal("sessionNavigate") }),
  Schema.Struct({ type: Schema.Literal("sessionLike") }),
  Schema.Struct({ type: Schema.Literal("sessionDm") }),
  Schema.Struct({ type: Schema.Literal("sessionArticle"), postId: XId }),
]);
export type DesktopCommandResult = typeof DesktopCommandResult.Type;

/** The result the desktop answers for a command of the same `type`. */
export type DesktopCommandResultFor<C extends DesktopCommand> = Extract<
  DesktopCommandResult,
  { type: C["type"] }
>;

export const DesktopCommandRequest = Schema.Struct({
  id: Schema.String,
  command: DesktopCommand,
});
export type DesktopCommandRequest = typeof DesktopCommandRequest.Type;

export const DesktopCommandCompletion = Schema.Struct({
  id: Schema.String,
  result: Schema.NullOr(DesktopCommandResult),
  /** Why the desktop could not run the command; set only when `result` is null. */
  error: Schema.NullOr(Schema.String),
  /** The desktop refused before X's own Post or action button, so nothing went to X and sending it again is safe. */
  notAttempted: Schema.optional(Schema.Boolean),
});
export type DesktopCommandCompletion = typeof DesktopCommandCompletion.Type;

export class DesktopUnavailableError extends Schema.TaggedError<DesktopUnavailableError>()(
  "DesktopUnavailableError",
  {
    reason: Schema.Literals(["no_desktop", "timeout", "failed", "not_attempted"]),
    detail: Schema.String,
  },
) {
  override get message(): string {
    return `Desktop ${this.reason}: ${this.detail}`;
  }
}

export const Desktop_METHODS = {
  subscribeCommands: "desktop.subscribeCommands",
  completeCommand: "desktop.completeCommand",
} as const;

export const DesktopRpcGroup = RpcGroup.make(
  Rpc.make(Desktop_METHODS.subscribeCommands, {
    payload: Schema.Struct({}),
    success: DesktopCommandRequest,
    stream: true,
  }),
  Rpc.make(Desktop_METHODS.completeCommand, {
    payload: DesktopCommandCompletion,
    success: Schema.Void,
  }),
);

/** A photo, video or GIF on a post, as X serves it; `videoUrl` is its best mp4. */
export interface EngineMedia {
  readonly kind: "photo" | "video" | "gif";
  readonly url: string;
  readonly videoUrl: string | null;
  readonly width: number;
  readonly height: number;
  /** A video's length, for the badge X draws on it. */
  readonly durationMs: number | null;
  /** The description the author wrote for a photo or GIF. */
  readonly altText: string | null;
}

/** The preview X draws for a post's link (a summary card or a unified card) or its X Article. */
export interface EngineCard {
  readonly kind: "link" | "article";
  /** Where a click goes: the expanded link, or the article on x.com. */
  readonly url: string;
  readonly title: string;
  readonly domain: string | null;
  readonly description: string | null;
  readonly imageUrl: string | null;
}

/**
 * One paragraph of an X Article as X's editor saved it (a Draft.js block), its entities resolved.
 * Offsets count code points, as Draft.js does, not UTF-16 units.
 */
export interface EngineArticleBlock {
  /** X's editor's id for the block. */
  readonly key: string;
  /** X's block type: unstyled, header-one/two/three, blockquote, (un)ordered-list-item, code-block, atomic. */
  readonly type: string;
  readonly text: string;
  /** Bold, Italic and the like, as X names them. */
  readonly styles: ReadonlyArray<{
    readonly offset: number;
    readonly length: number;
    readonly style: string;
  }>;
  readonly links: ReadonlyArray<{
    readonly offset: number;
    readonly length: number;
    readonly url: string;
  }>;
  /** An atomic block's images, from the Article's own media. */
  readonly images: ReadonlyArray<Pick<EngineMedia, "url" | "width" | "height">>;
  /** An atomic block's Markdown: a fenced code block or a table. */
  readonly markdown: string | null;
}

/** An X Article's body, sent on its own page only; `postId` is the post that carries it. */
export interface EngineArticle {
  readonly postId: string;
  readonly blocks: ReadonlyArray<EngineArticleBlock>;
}

export interface EnginePoll {
  readonly choices: ReadonlyArray<{ readonly label: string; readonly votes: number }>;
  readonly endsAt: string | null;
  /** X stopped counting: the poll is over. */
  readonly final: boolean;
  /** The 1-based choice the viewer voted for, when they did. */
  readonly voted: number | null;
}

/** Where an entity sits in the post's shown `text`: UTF-16 offsets, end exclusive. */
export type EngineRange = readonly [start: number, end: number];

/**
 * A link in a post's text: X sends t.co and shows `display`, which opens `expanded`. `indices` is
 * null for a link X draws as the media, quote or card instead of in the text.
 */
export interface EngineLink {
  readonly url: string;
  readonly expanded: string;
  readonly display: string;
  readonly indices: EngineRange | null;
}

/** What makes a post's text live: its links, @mentions, #hashtags and $cashtags, in text order. */
export interface EngineEntities {
  readonly urls: ReadonlyArray<EngineLink>;
  readonly mentions: ReadonlyArray<{ readonly handle: string; readonly indices: EngineRange }>;
  readonly hashtags: ReadonlyArray<{ readonly tag: string; readonly indices: EngineRange }>;
  readonly cashtags: ReadonlyArray<{ readonly tag: string; readonly indices: EngineRange }>;
}

/**
 * The line X draws above a post: "Pinned", "Theo reposted", "Theo liked". `type` is X's own
 * context type (Pin, Retweet, Like, Follow, ...); `handle` is the person named, when there is one.
 */
export interface EngineContext {
  readonly type: string;
  readonly text: string;
  readonly handle: string | null;
}

/**
 * A post as Xtend's own X screens draw it: the observed post plus what drawing needs. It goes
 * from the desktop to the app page only, never to the service or the pool.
 */
export interface EnginePost extends ObservedPost {
  readonly avatarUrl: string | null;
  readonly media: ReadonlyArray<EngineMedia>;
  readonly quotedId: string | null;
  readonly replyToId: string | null;
  /** "Replying to @a @b": the handles X moved out of the text. */
  readonly replyingTo: ReadonlyArray<string>;
  readonly entities: EngineEntities;
  readonly card: EngineCard | null;
  readonly poll: EnginePoll | null;
  /** A Community Note's text ("Readers added context"). */
  readonly note: string | null;
  readonly context: EngineContext | null;
  /** The viewer's own state on X, as X draws its buttons. */
  readonly liked: boolean;
  readonly reposted: boolean;
  readonly bookmarked: boolean;
  /**
   * The post's place in a conversation X groups on a timeline (a self-thread, a reply under its
   * parent): the module's id, this post's index and the module's size, for the thread line.
   */
  readonly conversation: {
    readonly id: string;
    readonly index: number;
    readonly size: number;
  } | null;
  /** Every version of the post, oldest first: more than one means "Last edited". */
  readonly edits: ReadonlyArray<string>;
  readonly editsRemaining: number | null;
  readonly editableUntil: string | null;
  /**
   * The text X's Edit post opens its composer with, where it differs from `text` and its `styles`
   * (a link expanded, a trailing card link kept); absent while X allows no edit.
   */
  readonly edit?: { readonly text: string; readonly styles: ReadonlyArray<TextStyle> };
  /** X's "Made with AI" label: the media was declared or detected as AI-generated. */
  readonly aiGenerated: boolean;
  /** The bold and italic X draws on the shown `text` (a long post's `richtext_tags`); absent when none. */
  readonly styles?: ReadonlyArray<TextStyle>;
  /**
   * X's own translation into the viewer's language, which X draws in place of the text with
   * "Translated from <language>" and "Show original". `from` is the source language's code.
   */
  readonly translation: {
    readonly text: string;
    readonly entities: EngineEntities;
    readonly from: string;
  } | null;
  /** The X Space the post's card is (X's `audiospace` card), by its id; absent for none. */
  readonly spaceId?: string;
  /** X's cover over the post's media until the viewer presses Show; absent when X draws none. */
  readonly sensitive?: EngineSensitive;
  /** X's response in place of the post quoted here. */
  readonly quotedUnavailable?: Pick<EngineTombstone, "text" | "link">;
}

/**
 * X's sensitive media warning, in X's words: the categories the author flagged, X's own
 * interstitial, or X's `possibly_sensitive` flag. X skips it when the viewer's own X setting
 * shows sensitive media (`EngineBatch.showSensitive`).
 */
export interface EngineSensitive {
  readonly title: string;
  readonly text: string;
}

/**
 * A row X draws in a post's place with only its words: a deleted, withheld or otherwise
 * unavailable post (X's TweetTombstone, TweetUnavailable, a timeline's TimelineTombstone). With
 * `reveal` it is X's notice over a post X lets the viewer see, and the post sits under it.
 */
export interface EngineTombstone {
  /** The post's id, or X's entry id where X names no post. */
  readonly id: string;
  readonly text: string;
  /** X's "Learn more" in the text: where it sits and where it goes. */
  readonly link: { readonly range: EngineRange; readonly url: string } | null;
  /** X's button that shows the post under the notice ("View"); null when there is none. */
  readonly reveal: string | null;
}

/** Someone in an X Space, as X's AudioSpaceById lists them. */
export interface EngineSpacePerson {
  /** Their X user id; null where X names only their Periscope account. */
  readonly userId: string | null;
  readonly handle: string;
  readonly name: string;
  readonly avatarUrl: string | null;
  readonly verified: boolean;
  /** X's first admin is the host, its other admins co-hosts. */
  readonly role: "host" | "cohost" | "speaker" | "listener";
  /** A speaker's mic as X draws it, off by themselves or by the host; false for a listener. */
  readonly muted: boolean;
  /** Their Periscope account, which names the speaker of each of X's captions. */
  readonly periscopeId?: string;
}

/** One line of X's captions for a Space's recording: who said it (their Periscope id) and when. */
export interface EngineSpaceCaption {
  readonly periscopeId: string;
  readonly text: string;
  readonly at: string;
}

/** A Space the user hosted, as X's Space analytics list it (spacesOverviewProviderQuery). */
export interface EngineSpaceRow {
  readonly spaceId: string;
  readonly title: string;
  /** X's word for it on the list: "Running", "Ended", or "Scheduled" for any other. */
  readonly state: string;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  readonly scheduledStart: string | null;
  readonly listening: number | null;
  readonly replays: number | null;
  readonly recorded: boolean;
  readonly speakers: number;
}

/** X's analytics for one Space the user hosted (spacesDetailsProviderQuery). */
export interface EngineSpaceStats {
  readonly spaceId: string;
  readonly title: string;
  readonly state: string;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  readonly recorded: boolean;
  /** X's Total Participants (`total_participated`). */
  readonly participants: number | null;
  readonly replays: number | null;
  /** Listeners at each second of the Space (`view_count_graph`); X's peak is its largest. */
  readonly concurrent: ReadonlyArray<number>;
  readonly speakers: ReadonlyArray<Pick<EngineSpacePerson, "handle" | "name" | "avatarUrl">>;
}

/** One of the user's broadcasts, as X's Live analytics list it (liveOverviewProviderQuery). */
export interface EngineBroadcastRow {
  readonly broadcastId: string;
  /** X's title for it (its `status`); empty when it has none. */
  readonly title: string;
  /** X's own state: "Running", "NotStarted", "Ended", "Canceled", "PrePublished", "TimedOut". */
  readonly state: string;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  readonly scheduledStart: string | null;
  readonly imageUrl: string | null;
  readonly views: number;
  /** X's unique viewers. */
  readonly viewers: number;
  readonly minutesWatched: number;
}

/** A broadcast's counts in one of X's columns (Live, Replay); a row's own counts are X's Total. */
export interface EngineBroadcastCounts {
  readonly views: number;
  readonly viewers: number;
  readonly minutesWatched: number;
}

/** Views from one country (X's code for it) or one device (X's own name for it). */
export interface EngineBroadcastViews {
  readonly key: string;
  readonly views: number;
}

/** X's numbers for one of the user's broadcasts (liveDetailsQuery). */
export interface EngineBroadcastStats extends EngineBroadcastRow {
  /** Viewers at each minute of the broadcast (`concurrent_viewers_time_series`); X's peak is its largest. */
  readonly concurrent: ReadonlyArray<number>;
  readonly live: EngineBroadcastCounts;
  readonly replay: EngineBroadcastCounts;
  /** X's views by country and by device (`total_demographic_counts`), as X sends them. */
  readonly countries: ReadonlyArray<EngineBroadcastViews>;
  readonly devices: ReadonlyArray<EngineBroadcastViews>;
}

/** One hour of a broadcast's views and minutes watched (liveDetailsTimeSeriesQuery). */
export interface EngineBroadcastHour {
  readonly at: string;
  readonly views: number;
  readonly minutesWatched: number;
}

/** One X Space as X's AudioSpaceById answers: live, scheduled, ended or recorded. */
export interface EngineSpace {
  readonly spaceId: string;
  /** X's own state: "NotStarted" (scheduled), "Running" (live), "Ended", "Canceled", "TimedOut". */
  readonly state: string;
  readonly title: string;
  readonly scheduledStart: string | null;
  readonly startedAt: string | null;
  readonly endedAt: string | null;
  /** X's count of who listens now (`total_live_listeners`). */
  readonly listening: number | null;
  /** X's count of replays (`total_replay_watched`). */
  readonly replays: number | null;
  /** X keeps a recording to play (`is_space_available_for_replay`). */
  readonly recorded: boolean;
  /** The Community it is in, when X names one. */
  readonly community: { readonly communityId: string; readonly name: string } | null;
  /** Hosts, speakers and the listeners X lists, in X's order. */
  readonly people: ReadonlyArray<EngineSpacePerson>;
  /** Everyone in it by X's count (`participants.total`); more than X lists in a big Space. */
  readonly total: number | null;
}

/** The profile's birthday, with separate visibility for the day and year. */
export interface EngineBirthday {
  readonly month: number;
  readonly day: number;
  readonly year: number | null;
  readonly visibility: string | null;
  readonly yearVisibility: string | null;
}

/** A person as X lists them (search People, Who to follow, a profile's header). */
export interface EngineUser {
  readonly userId: string;
  readonly handle: string;
  readonly name: string;
  readonly avatarUrl: string | null;
  readonly bannerUrl: string | null;
  readonly bio: string;
  readonly location: string | null;
  readonly website: { readonly url: string; readonly display: string } | null;
  readonly joinedAt: string | null;
  readonly followers: number | null;
  readonly following: number | null;
  readonly posts: number | null;
  readonly verified: boolean;
  readonly isProtected: boolean;
  readonly youFollow: boolean;
  readonly followsYou: boolean;
  readonly pinnedPostId: string | null;
  /** X's kind of check: "Business" (gold), "Government" (grey); null for the blue one or none. */
  readonly verifiedType: string | null;
  /** "Circle", or "Square" for an organisation, as X shapes the avatar. */
  readonly avatarShape: string;
  /** The organisation badge X draws after the name (an affiliate's company). */
  readonly affiliate: {
    readonly name: string;
    readonly badgeUrl: string | null;
    readonly url: string | null;
  } | null;
  /** A creator who offers Subscriptions (X's Subs tab); absent when the response did not say. */
  readonly offersSubscriptions?: boolean;
  readonly subscribed?: boolean;
  readonly canMessage?: boolean;
  /** Only from the user's profile response. Timelines can carry less detail. */
  readonly profileDetails?: {
    readonly category: string | null;
    readonly birthday: EngineBirthday | null;
  };
}

/**
 * X's About this account for one person (AboutAccountQuery, x.com/<handle>/about): the rows X's
 * page draws, each null or absent when X sent nothing for it. An `…Accurate` false is X's "May
 * not be accurate".
 */
export interface EngineAbout {
  readonly userId: string;
  readonly handle: string;
  readonly name: string;
  readonly avatarUrl: string | null;
  readonly avatarShape: string;
  readonly verified: boolean;
  readonly verifiedType: string | null;
  readonly joinedAt: string | null;
  /** The country X says the account was made in. */
  readonly joinedIn: string | null;
  readonly joinedInAccurate: boolean;
  readonly basedIn: string | null;
  readonly basedInAccurate: boolean;
  readonly verifiedSince: string | null;
  readonly idVerified: boolean;
  /** The organisation this account is an affiliate of, by its handle, with X's badge for it. */
  readonly affiliate: { readonly handle: string; readonly badgeUrl: string | null } | null;
  /** Only when X counts at least one change. */
  readonly usernameChanges: { readonly count: number; readonly lastAt: string } | null;
  /** Where the account connects from, in X's words ("United States App Store"). */
  readonly connectedVia: string | null;
}

/** A row on Explore; `url` is the x.com page it opens. */
export interface EngineTrend {
  /** X's event row (TimelineEventSummary): it opens X's event page and has no "..." menu. */
  readonly kind?: "event";
  readonly name: string;
  /** "Trending in Bangladesh", "18 hours ago · News · 24K posts". */
  readonly context: string | null;
  readonly url: string;
  readonly images: ReadonlyArray<string>;
  /** The section X put it under ("Today's News"), when it has one. */
  readonly group: string | null;
}

/**
 * One row of X's notifications: an event ("Theo liked your post", "X followed you") with the
 * people and posts it names, or a post itself (a reply or a mention), where `postIds` is that post.
 */
export interface EngineNotification {
  readonly id: string;
  readonly kind: "event" | "post";
  /** X's icon name: heart_icon, person_icon, retweet_icon, bell_icon, ... */
  readonly icon: string;
  readonly text: string;
  readonly at: string | null;
  readonly users: ReadonlyArray<Pick<EngineUser, "userId" | "handle" | "name" | "avatarUrl">>;
  readonly postIds: ReadonlyArray<string>;
}

/** A List as X's Lists page shows it. */
export interface EngineList {
  readonly listId: string;
  readonly name: string;
  readonly description: string;
  readonly members: number | null;
  readonly followers: number | null;
  readonly isPrivate: boolean;
  readonly bannerUrl: string | null;
  readonly owner: Pick<EngineUser, "userId" | "handle" | "name" | "avatarUrl"> | null;
  /** "Your Lists", "Discover new Lists". */
  readonly group: string | null;
  /** Whether the viewer follows it (X's `following`); absent where X's answer did not say. */
  readonly following?: boolean;
  /** Whether it is pinned to Home (X's `pinning`); absent where X's answer did not say. */
  readonly pinned?: boolean;
  /** The button X draws on its row: Pin on Your Lists, a round Follow on Discover new Lists. */
  readonly button?: "pin" | "follow";
}

/**
 * People X draws together in one titled box, and where its "Show more" goes: a Community's
 * Moderators and Members on its About.
 */
export interface EnginePeopleSection {
  readonly title: string;
  readonly userIds: ReadonlyArray<string>;
  /** The x.com page X's footer opens, when it has one. */
  readonly link: string | null;
}

/**
 * A Community as X's Communities pages show it. X sends a Community in pieces (a carousel tile
 * names it and its banner, its own page the rest), so a field X left out of one response is null
 * and the store keeps what an earlier one said.
 */
export interface EngineCommunity {
  readonly communityId: string;
  readonly name: string;
  readonly description: string | null;
  readonly bannerUrl: string | null;
  readonly members: number | null;
  /** The topic X files it under. */
  readonly topic: string | null;
  /** Its rules in X's order, as About and X's join dialog number them. */
  readonly rules: ReadonlyArray<{ readonly name: string; readonly description: string }> | null;
  /** "Open", or a policy that asks moderators first (X's "Ask to join"). */
  readonly joinPolicy: string | null;
  /** The viewer's role in it: "NonMember", "Member", "Moderator", "Admin". */
  readonly role: string | null;
}

/**
 * What a Community's moderators see of it, in pieces from X's calls (its page, X's Admin tools,
 * its settings): a field a response left out is absent, and the store keeps an earlier one's.
 */
export interface EngineCommunityAdmin {
  readonly communityId: string;
  /** The viewer's role, from X's Admin tools, whose answer names no Community. */
  readonly role?: string;
  /** Reported posts waiting on its moderators (X's `tweet_case_count`). */
  readonly reported?: number;
  /** Requests to join waiting; null when it takes none, so X lists no Member requests. */
  readonly requests?: number | null;
  /**
   * Where X's "Spotlight your Community" goes: X's Profile Spotlight, or for a personal account
   * X's switch to a professional profile. Null when X offers no such row.
   */
  readonly spotlight?: string | null;
  /** The question X asks people who ask to join; null when it asks none. */
  readonly question?: string | null;
  readonly searchTags?: ReadonlyArray<string>;
  /** X's Adult Content (NSFW) setting. */
  readonly nsfw?: boolean;
  /** Whether X offers the viewer Delete Community (X's `delete_action_result`). */
  readonly deletable?: boolean;
}

/** A request to join a Community, as X's Member requests lists it; its person is in `users`. */
export interface EngineJoinRequest {
  readonly userId: string;
  /** Their answer to the Community's approval question. */
  readonly answer: string | null;
  readonly at: string | null;
  /** "Pending", or what a moderator decided: "Approved", "Denied". */
  readonly state: string;
  /** X's warnings on the row: the viewer blocked or muted them. */
  readonly blocking: boolean;
  readonly muting: boolean;
}

/** A reported post waiting on a Community's moderators (X's Reported posts); the post is in `posts`. */
export interface EngineReportCase {
  readonly postId: string;
  readonly reports: number;
  /** When the latest report came. */
  readonly at: string | null;
  /** X itself reported it (Auto Report by X). */
  readonly byX: boolean;
  /** The rule each report named, in X's order. */
  readonly rules: ReadonlyArray<string>;
}

/**
 * A tab the user pinned to X's Home after For you and Following: a topic, a Community or a List.
 * `id` is the surface its posts land in (`tag:<id>`, `community:<id>`, `list:<id>`); `label` is
 * the tab's text on X, which is how the engine picks it.
 */
export interface EngineHomeTab {
  readonly id: `tag:${string}` | `community:${string}` | `list:${string}`;
  readonly label: string;
}

/** A tab on X's Explore; its trends and posts land in `explore:<timelineId>`. */
export interface EngineExploreTab {
  readonly id: string;
  readonly label: string;
  readonly timelineId: string;
}

/**
 * The user's profile as one of X's own saves left it (X's REST account/update_profile, or its
 * picture and banner calls): whose, and only the fields that call saved.
 */
export type EngineProfileSave = Pick<EngineUser, "userId" | "handle"> &
  Partial<Pick<EngineUser, "name" | "bio" | "location" | "website" | "avatarUrl" | "bannerUrl">>;

/** The signed-in account. X's nav names no user id; X's Viewer call, when X makes it, does. */
export interface EngineViewer {
  readonly userId: string | null;
  readonly handle: string;
  readonly name: string | null;
  readonly avatarUrl: string | null;
}

/**
 * A prompt X lists in a timeline where posts would be: the Subs tab's "Unlock more with
 * Subscriptions" for someone who does not subscribe.
 */
export interface EnginePrompt {
  readonly header: string;
  readonly body: string;
  /** X's button and the x.com page it opens. */
  readonly button: { readonly text: string; readonly url: string } | null;
}

/**
 * A module X lists among a timeline's posts: a people module (Who to follow) with its header and
 * people, or on Explore a titled box of posts (Posts For You), whose posts follow it in `order`.
 */
export interface EngineModule {
  /** X's entry id for the module (`who-to-follow-…`), which `order` names where X put it. */
  readonly id: string;
  readonly title: string;
  /** The people X suggests, in X's order; none for a box of posts. */
  readonly userIds: ReadonlyArray<string>;
}

/** One side of a game as X's scoreboard draws it; null where this response did not say. */
export interface EngineGameTeam {
  readonly teamId?: string;
  readonly abbreviation: string | null;
  readonly name: string | null;
  readonly points: number | null;
  readonly shots?: number;
  readonly hits?: number;
  readonly errors?: number;
  /** X's "N of 7 timeouts remaining". */
  readonly timeouts: number | null;
  /** X's "Bonus". */
  readonly bonus: boolean | null;
}

/** One period of X's line score: X's number and type for it, and each side's points in it. */
export interface EngineGamePeriod {
  readonly period: number;
  /** X's period type: "QUARTER", "OVERTIME". */
  readonly periodType: string | null;
  readonly away: number | null;
  readonly home: number | null;
}

/** A stat line as X sends it, by X's own names: `points`, `field_goals_made`, `minutes`. */
export type EngineStatLine = Readonly<Record<string, number | string>>;

export interface EngineNbaSeasonStats {
  readonly team: EngineStatLine | null;
  readonly opponent: EngineStatLine | null;
}

export interface EngineNbaMatchupSide {
  readonly seasonStats: EngineNbaSeasonStats | null;
  readonly injuries: ReadonlyArray<{
    readonly playerId: string;
    readonly name: string;
    readonly position: string | null;
    readonly injury: string | null;
    readonly status: string | null;
  }>;
  readonly recent: ReadonlyArray<{
    readonly gameId: string;
    readonly startsAt: string;
    readonly opponent: string;
    readonly points: number;
    readonly opponentPoints: number;
  }>;
}

/** X keys pregame reads by the two team ids and the day, or by season for its fallback. */
export type EngineNbaMatchup =
  | {
      readonly kind: "recent";
      readonly day: string;
      readonly hasSeasonData: boolean;
      readonly away: EngineNbaMatchupSide;
      readonly home: EngineNbaMatchupSide;
    }
  | {
      readonly kind: "season";
      readonly year: number;
      readonly away: EngineNbaSeasonStats | null;
      readonly home: EngineNbaSeasonStats | null;
    };

/** A player's line in X's box score. */
export interface EngineBoxPlayer {
  readonly playerId: string;
  readonly name: string;
  readonly position: string | null;
  readonly jersey: string | null;
  readonly starter: boolean;
  /** False for a player who has not played; X dashes their line. */
  readonly played: boolean;
  readonly stats: EngineStatLine | null;
}

/** One side of X's box score: its players in X's order, and the team's totals. */
export interface EngineBoxSide {
  readonly players: ReadonlyArray<EngineBoxPlayer>;
  readonly goalies?: ReadonlyArray<EngineBoxPlayer>;
  readonly team: EngineStatLine | null;
}

export type EngineMlbBoxPlayer = Pick<EngineBoxPlayer, "playerId" | "name" | "position" | "stats">;

export interface EngineMlbBoxSide {
  readonly batting: ReadonlyArray<EngineMlbBoxPlayer>;
  readonly pitching: ReadonlyArray<EngineMlbBoxPlayer & { readonly decision: string | null }>;
  readonly teamBatting: EngineStatLine | null;
  readonly leftOnBase: number | null;
}

export interface EngineMlbSituation {
  readonly inning: number;
  readonly half: "TOP" | "BOTTOM";
  readonly halfOver: boolean;
  readonly balls: number | null;
  readonly strikes: number | null;
  readonly outs: number | null;
  readonly bases: ReadonlyArray<"first" | "second" | "third">;
  readonly batter: string | null;
  readonly pitcher: string | null;
  readonly pitchCount: number | null;
}

export type EngineMlbDecision = {
  readonly name: string;
  readonly era: number | null;
} & (
  | { readonly kind: "win" | "loss"; readonly wins: number | null; readonly losses: number | null }
  | { readonly kind: "save"; readonly saves: number | null }
);

/** A soccer player in X's Stats tab, in X's lineup order; `stats` by X's keys (`goals_scored`). */
export interface EngineSoccerPlayer {
  readonly playerId: string;
  readonly name: string;
  readonly jersey: string | null;
  /** X's lineup position: "goalkeeper", "defender", "midfielder" or "forward". */
  readonly position: string | null;
  readonly starter: boolean;
  readonly stats: EngineStatLine;
}

/** One side of X's soccer Stats tab: the team's match statistics, its players and manager. */
export interface EngineSoccerSide {
  readonly stats: EngineStatLine | null;
  readonly players: ReadonlyArray<EngineSoccerPlayer>;
  readonly manager: string | null;
}

/** X's soccer clock: the minute it shows, and the stoppage minutes past the half's end. */
export interface EngineSoccerClock {
  readonly minute: number;
  readonly stoppage: number | null;
}

/** The groups of a football player's line, by X's names for them (`kick_returns`). */
export type EngineFootballGroup =
  | "passing"
  | "rushing"
  | "receiving"
  | "kick_returns"
  | "punt_returns"
  | "int_returns"
  | "defense"
  | "field_goals"
  | "extra_points"
  | "punts";

/** A football player in X's box score: each group X sent, by X's stat names (`avg_yards`). */
export interface EngineFootballPlayer {
  readonly playerId: string;
  readonly name: string;
  readonly position: string | null;
  readonly jersey: string | null;
  readonly stats: Readonly<Partial<Record<EngineFootballGroup, EngineStatLine>>>;
}

/** The groups of a football team's `game_stats` X's Team stats read (`thirddown` is X's efficiency). */
export type EngineFootballTeamGroup =
  | "first_downs"
  | "thirddown"
  | "fumbles"
  | "passing"
  | "penalties"
  | "rushing"
  | "summary";

/** One side of X's football Stats tab: its team stats by group, and its players in X's order. */
export interface EngineFootballSide {
  readonly stats: Readonly<Partial<Record<EngineFootballTeamGroup, EngineStatLine>>> | null;
  readonly players: ReadonlyArray<EngineFootballPlayer>;
}

/** X's down and distance while a football game is on: "2nd & 7 at BUF 34", and who has the ball. */
export interface EngineFootballSituation {
  readonly down: number | null;
  readonly yardsToFirst: number | null;
  readonly yardline: number | null;
  /** The abbreviation of the side of the field the ball is on. */
  readonly yardlineTeam: string | null;
  readonly possession: "away" | "home" | null;
}

/** One market in X's odds card: the line and its price as X words them ("-5.5", "-110"). */
export interface EngineOddsMarket {
  readonly title: string | null;
  readonly subTitle: string | null;
}

/** One side's row in X's odds card. */
export interface EngineOddsSide {
  readonly spread: EngineOddsMarket | null;
  readonly total: EngineOddsMarket | null;
  readonly moneyLine: EngineOddsMarket | null;
}

/** X's odds card (its game's own odds call): each side's markets and the sportsbook's page. */
export interface EngineGameOdds {
  readonly away: EngineOddsSide | null;
  readonly home: EngineOddsSide | null;
  /** Soccer's third row. */
  readonly draw?: EngineOddsSide | null;
  readonly url: string | null;
}

/**
 * A game as X's schedule carousel, score strip and game page draw it. X sends a game in
 * pieces (a team's schedule names teams and score, the game's own calls its clock, timeouts,
 * plays, line score and box score, its odds call the odds), so a field this response left out is
 * null and the store keeps what an earlier one said.
 */
export interface EngineGame {
  readonly gameId: string;
  /** Earlier batches and NBA batches omit this. */
  readonly league?: "nhl" | "mlb" | "epl" | "nfl" | "ncaafb";
  /** X's status: "COMPLETED", "IN_PROGRESS", or one before tip-off. */
  readonly status: string | null;
  readonly startsAt: string | null;
  readonly away: EngineGameTeam;
  readonly home: EngineGameTeam;
  /** The quarter X's clock is in, and X's period type ("QUARTER", or overtime). */
  readonly period: number | null;
  readonly periodType: string | null;
  /** The game clock as X shows it: "00:00". */
  readonly clock: string | null;
  readonly halftime: boolean | null;
  /** The newest play X lists: "REBOUND", "Raptors offensive rebound". */
  readonly lastPlay: { readonly kind: string; readonly description: string } | null;
  /** X's line score, a column per period played, in X's order. */
  readonly lineScore: ReadonlyArray<EngineGamePeriod> | null;
  readonly boxScore: { readonly away: EngineBoxSide; readonly home: EngineBoxSide } | null;
  readonly mlbBoxScore?: Readonly<Record<"away" | "home", EngineMlbBoxSide>>;
  readonly mlbSituation?: EngineMlbSituation;
  readonly mlbDecisions?: ReadonlyArray<EngineMlbDecision>;
  readonly soccer?: Readonly<Record<"away" | "home", EngineSoccerSide>>;
  /** Null once X's clock reads "00:00"; absent when the response has no clock. */
  readonly soccerClock?: EngineSoccerClock | null;
  /** The soccer matchweek X lists the game in, which its score strip shows. */
  readonly matchweek?: number;
  readonly football?: Readonly<Record<"away" | "home", EngineFootballSide>>;
  /** Null when X's score names no down; absent when the response has no score. */
  readonly footballSituation?: EngineFootballSituation | null;
  /** The season week X lists a football game in, which its score strip shows. */
  readonly footballWeek?: { readonly season: "pre" | "regular" | "post"; readonly week: number };
  /** Where X says it is played: the arena, then its city. */
  readonly venue: { readonly name: string | null; readonly city: string | null } | null;
  /** The networks X lists under Watch, in X's order. */
  readonly broadcasts: ReadonlyArray<string> | null;
  /** X's "Watch live" link (`watch_link.game_page_url`), which X offers only while it is live. */
  readonly watchUrl: string | null;
  readonly odds: EngineGameOdds | null;
}

/** A GIF X's GIF search lists, as its picker draws the tile. */
export interface EngineGif {
  /** X's id for it, the provider's own behind its prefix (`giphy_<id>`). */
  readonly id: string;
  /** What X names the tile (`<alt> GIF`); null when X sends none. */
  readonly altText: string | null;
  /** The animated preview X's tile shows, and its first frame. */
  readonly url: string;
  readonly stillUrl: string | null;
  readonly width: number;
  readonly height: number;
  /** Who serves it, as X names them ("GIPHY"). */
  readonly provider: string;
}

/** A bookmark folder (Premium) as X's folder menu and its Add to Folder dialog list it. */
export interface EngineBookmarkFolder {
  readonly folderId: string;
  readonly name: string;
  /** The picture X shows beside it; null where X draws its folder icon. */
  readonly imageUrl: string | null;
}

/**
 * What one response says of the user's bookmark folders: X's list of them (a page of
 * BookmarkFoldersSlice), one X created or renamed, one X deleted, or a post X put in or took out
 * of one, each for the user's own click in X's dialog or row.
 */
export type EngineFolderChange =
  | { readonly kind: "list"; readonly folders: ReadonlyArray<EngineBookmarkFolder> }
  | { readonly kind: "saved"; readonly folder: EngineBookmarkFolder }
  | { readonly kind: "deleted"; readonly folderId: string }
  | {
      readonly kind: "post";
      readonly folderId: string;
      readonly postId: string;
      readonly added: boolean;
    };
/** One day of X's Radar post counts; `count` is null for a day X has not finished counting. */
export interface EngineRadarCount {
  readonly at: string;
  readonly count: number | null;
}

/** A query saved in X's Radar (Premium), as its list and its own page name it. */
export interface EngineRadarQuery {
  readonly id: string;
  /** "" when the user left it untitled; X shows "Untitled query". */
  readonly title: string;
  /** What X searches: its raw query, or an older query's tags joined by OR, as X's page does. */
  readonly query: string;
  readonly createdAt: string;
  /** X's daily counts its list draws as the row's sparkline, oldest first; empty when X sent none. */
  readonly preview: ReadonlyArray<EngineRadarCount>;
  /** X's Radar Alerts for it: a notification every Monday on how its trend changed. */
  readonly alerts: boolean;
}

/** What X's Radar lets this account do beyond its query limit (insightsConfigQuery). */
export interface EngineRadarConfig {
  /** How far back X's page may look: its 1D, 7D and 30D up to this (time_range_limit_days). */
  readonly days: number;
  /** Whether X counts by the hour (allow_granularity), which its 1D needs. */
  readonly hourly: boolean;
  /** Whether X offers Radar Alerts on a query (allow_alert_notifications). */
  readonly alerts: boolean;
}

/**
 * One GraphQL response the engine received, by operation (HomeTimeline, TweetDetail, ...). `key`
 * names what the request asked for when one operation serves many pages (a Home tab's tag, a
 * Community, a List, a notifications tab); `cursor` is the page cursor it sent, and `top` and
 * `bottom` the cursors X answered with, so a fetch of newer posts is told from the next page.
 */
/**
 * X's older Grok client's own traffic, from the desktop's capture to the app window only: never the
 * service, a log or an observation. `graphql` is one of its GraphQL answers; `start` a streamed
 * answer (`add_response.json`) beginning, with the conversation X's request named; `chunk` one of
 * its lines as it arrives, `end` once that stream finished.
 */
export type GrokCapture =
  | {
      readonly kind: "graphql";
      readonly op: string;
      readonly variables: Readonly<Record<string, unknown>> | null;
      readonly body: unknown;
    }
  | { readonly kind: "start"; readonly stream: string; readonly conversation: string | null }
  | { readonly kind: "chunk"; readonly stream: string; readonly line: string }
  | { readonly kind: "end"; readonly stream: string };

/** One of X's buttons under a thread's replies: the cursor it fetches with, and X's words for it. */
export interface EngineReplyMore {
  readonly cursor: string;
  readonly label: string;
}

export interface EngineBatch {
  readonly op: string;
  readonly key: string | null;
  readonly cursor: string | null;
  readonly top: string | null;
  readonly bottom: string | null;
  readonly posts: ReadonlyArray<EnginePost>;
  /** Everyone the response names (authors, quoted authors, list owners, a profile's own header). */
  readonly users: ReadonlyArray<EngineUser>;
  /** The user ids X listed as people on this page (search People, Who to follow), in order. */
  readonly people: ReadonlyArray<string>;
  /** X's titled boxes of people on this page, in order; `people` lists them too. */
  readonly sections: ReadonlyArray<EnginePeopleSection>;
  /**
   * The entries X listed, in order: posts by id (a pinned post first, a repost as its original)
   * and `modules` and `tombstones` by theirs. A post that only appears quoted inside another is
   * not one, but the same post listed on its own is.
   */
  readonly order: ReadonlyArray<string>;
  readonly modules: ReadonlyArray<EngineModule>;
  /** X's rows in a post's place (see `EngineTombstone`); `order` names a listed one by its id. */
  readonly tombstones?: ReadonlyArray<EngineTombstone>;
  readonly trends: ReadonlyArray<EngineTrend>;
  readonly notifications: ReadonlyArray<EngineNotification>;
  readonly lists: ReadonlyArray<EngineList>;
  /** Article bodies, only on a response that carries one (X's reader page). */
  readonly articles?: ReadonlyArray<EngineArticle>;
  /** Every Community the response names, in X's order (the user's Communities, a Community's page). */
  readonly communities: ReadonlyArray<EngineCommunity>;
  readonly homeTabs: ReadonlyArray<EngineHomeTab> | null;
  readonly exploreTabs: ReadonlyArray<EngineExploreTab> | null;
  /** The signed-in account, from X's own Viewer call or X's nav. */
  readonly viewer: EngineViewer | null;
  /** Chat's unread count from X's ViewerBadgeCounts, including zero when cleared. */
  readonly chatUnread?: number;
  /** X refused this call with 429 (rate-limited the account) until then, an ISO time. */
  readonly rateLimitedUntil?: string;
  /** NBA games in X's order: a team's schedule, the day's scoreboard, one game's own calls. */
  readonly games?: ReadonlyArray<EngineGame>;
  readonly nbaMatchup?: EngineNbaMatchup;
  /** X's GIF search results, in X's order: only on GifSearch, empty when X found none. */
  readonly gifs?: ReadonlyArray<EngineGif>;
  /** Whether X's composer on the page lets the account format, as X draws it (`composerFormats`). */
  readonly formatting?: boolean;
  /** X's prompt in this timeline, when it lists one (see `EnginePrompt`). */
  readonly prompt?: EnginePrompt;
  /**
   * X's buttons under a thread's replies (TweetDetail's ShowMoreThreads and ShowMoreThreadsPrompt
   * cursors: Show more replies, Show probable spam), in X's order and words.
   */
  readonly replyMore?: ReadonlyArray<EngineReplyMore>;
  /**
   * X's Post Analytics for the post `key` names (TweetActivityQuery, only ever the user's own), by
   * X's metric name: `Impressions`, `Engagements`, `DetailExpands`, `ProfileVisits`, `LinkClicks`,
   * `Follows`. X leaves a zero's value out; it reads 0 here.
   */
  readonly analytics?: Readonly<Record<string, number>>;
  /**
   * How many people the viewer follows follow the user `key` names (`total_count` of X's REST
   * friends/following/list.json, which X calls on each profile load). X shows a profile's Followers
   * you know only when it is above 0.
   */
  readonly knownFollowers?: number;
  /** The first people named by the same response, for the profile header. */
  readonly knownFollowerPreview?: ReadonlyArray<
    Pick<EngineUser, "userId" | "handle" | "name" | "avatarUrl">
  >;
  /**
   * X's About this account for the handle `key` names (lowercased), or null when X has no such
   * account.
   */
  readonly about?: EngineAbout | null;
  /** What one of X's own Edit profile saves just changed on the user's profile. */
  readonly profileSaved?: EngineProfileSave;
  /**
   * One answer of X's own account analytics (x.com/i/account_analytics), read off the Relay
   * query its page made; `key` is `<kind>:<days>` (`videos` for the video list).
   */
  readonly accountAnalytics?: EngineAccountAnalytics;
  /**
   * X's count of the user's followers active on X within `window` (OneHour, ThreeHours, SixHours,
   * OneDay), from the window X's Active followers tile asked about (activeFollowersTileQuery).
   */
  readonly activeFollowers?: EngineActiveFollowers & { readonly window: string };
  /**
   * One of the user's videos on its own page of X's analytics (`key` its media key): its numbers
   * for all time (videoDetailsProviderQuery), or the posts that carry it.
   */
  readonly videoAnalytics?:
    | { readonly kind: "video"; readonly video: EngineVideoStats }
    | {
        readonly kind: "posts";
        readonly mediaKey: string;
        readonly posts: ReadonlyArray<EngineAnalyticsPost>;
      };
  /**
   * One of the user's posts on its page of X's account analytics (`key` its id): X's totals for
   * it, who engaged with it, or its engagements by the minute over the last hour.
   */
  readonly postAnalytics?:
    | { readonly kind: "totals"; readonly postId: string; readonly metrics: EngineMetrics }
    | {
        readonly kind: "audience";
        readonly postId: string;
        readonly rows: ReadonlyArray<EngineAudienceRow>;
      }
    | { readonly kind: "realtime"; readonly postId: string; readonly realtime: EngineRealtime };
  /**
   * The range X's analytics page shows for `kind`, as a dev fixture's replay sets it; the desktop
   * never captures it, since the page reads its own selected range button.
   */
  readonly analyticsShown?: {
    readonly kind: Exclude<EngineAccountAnalytics["kind"], "videos">;
    readonly days: number;
  };
  /** X's news story the trend `key` names (AiTrendByRestId, x.com/i/trending/<id>). */
  readonly story?: EngineStory;
  /** X's NBA standings (NBAStandings), by conference, as X's league page reads them. */
  readonly standings?: ReadonlyArray<EngineConference>;
  /** X's NBA stat leaders (NBALeaders), one list per stat in X's order. */
  readonly leaders?: ReadonlyArray<EngineLeaders>;
  /** The user's bookmark folders as this response changes them (see `EngineFolderChange`). */
  readonly bookmarkFolders?: EngineFolderChange;
  /**
   * The features X's GetUserClaims says the account holds, when X sends it (some accounts' pages
   * never do): `subscriptions_feature_1002` is bookmark folders, `subscriptions_feature_1014` bold
   * and italic in the composer.
   */
  readonly claims?: ReadonlyArray<string>;
  /**
   * The viewer's own X setting "Display media that may contain sensitive content"
   * (`display_sensitive_media` in X's account/settings.json): on, X covers no media.
   */
  readonly showSensitive?: boolean;
  /**
   * X's Radar queries: all of them in X's order (insightsListContextQuery, keyed `radar`), or the
   * one whose page X opened (insightProviderGetQuery, keyed by its id).
   */
  readonly radarQueries?: ReadonlyArray<EngineRadarQuery>;
  /** How many Radar queries X lets this account keep (insightsConfigQuery's saved_query_limit). */
  readonly radarLimit?: number;
  readonly radarConfig?: EngineRadarConfig;
  /** X's daily post counts for the Radar query `key` names (usePostCountQuery), oldest first. */
  readonly radarCounts?: ReadonlyArray<EngineRadarCount>;
  /** The Radar query X deleted for the user's confirm in X's dialog (deleteInsightButtonMutation). */
  readonly radarDeleted?: string;
  /**
   * A query X changed for the user's click in X's page: its new title (insightProviderUpdateMutation)
   * or its alerts (toggleAlertNotificationMutation, which sends no title).
   */
  readonly radarUpdated?: Pick<EngineRadarQuery, "id" | "alerts"> &
    Partial<Pick<EngineRadarQuery, "title">>;
  /** The List X deleted for the user's confirm in X's Edit List (DeleteList). */
  readonly listDeleted?: string;
  /**
   * Every List pinned to Home, when X's pinned tabs answer names each one: no errors, every List
   * tab read. A partial answer has none, so what it leaves out says nothing.
   */
  readonly pinnedLists?: ReadonlyArray<string>;
  /** The X Spaces the response describes (AudioSpaceById). */
  readonly spaces?: ReadonlyArray<EngineSpace>;
  /** X's captions for the Space `key` names, from a page of its recording's chat X fetched. */
  readonly spaceCaptions?: ReadonlyArray<EngineSpaceCaption>;
  /**
   * X's Space analytics: a page of the user's Spaces (`first` replaces the list, a later one adds
   * to it; `more` while X has a next page), or one Space's numbers.
   */
  readonly spaceAnalytics?:
    | {
        readonly kind: "list";
        readonly spaces: ReadonlyArray<EngineSpaceRow>;
        readonly first: boolean;
        readonly more: boolean;
      }
    | { readonly kind: "space"; readonly space: EngineSpaceStats };
  /**
   * X's Live analytics: a page of the user's broadcasts (`first` replaces the list, a later one
   * adds to it; `more` while X has a next page), one broadcast's numbers, one X answered with none
   * (deleted), or a broadcast's hours over the `days` from `from` that X's range asked for.
   */
  readonly liveAnalytics?:
    | {
        readonly kind: "list";
        readonly broadcasts: ReadonlyArray<EngineBroadcastRow>;
        readonly first: boolean;
        readonly more: boolean;
      }
    | { readonly kind: "broadcast"; readonly broadcast: EngineBroadcastStats }
    | { readonly kind: "unavailable"; readonly broadcastId: string }
    | {
        readonly kind: "hours";
        readonly broadcastId: string;
        readonly from: string;
        readonly days: number;
        readonly hours: ReadonlyArray<EngineBroadcastHour>;
      };
  /** The Space X answered AudioSpaceById for with no Space (ended, removed, private, or an error). */
  readonly spaceUnavailable?: string;
  /** What the response told the moderators of each Community it names (`EngineCommunityAdmin`). */
  readonly communityAdmin?: ReadonlyArray<EngineCommunityAdmin>;
  /**
   * X's Create a new Community for this account (CommunitiesCreateButtonQuery): its form, its
   * Premium upsell for an unverified account, or none at all.
   */
  readonly communityCreate?: "create" | "verify" | null;
  /**
   * A Community's requests to join: X's Member requests list (`page` true; a first page replaces
   * the last), or the one request a moderator's Approve or Deny just decided.
   */
  readonly joinRequests?: {
    readonly communityId: string;
    readonly page: boolean;
    readonly requests: ReadonlyArray<EngineJoinRequest>;
    /** X's cursor for its next page of the list; null at its end, or for a decision. */
    readonly next: string | null;
  };
  /** A page of a Community's Reported posts (CommunityModerationTweetCasesSlice), in X's order. */
  readonly reportCases?: {
    readonly communityId: string;
    readonly cases: ReadonlyArray<EngineReportCase>;
    /** X's cursor for its next page; null at its end. */
    readonly next: string | null;
  };
  /**
   * The user's own Articles on x.com (bundle.TwitterArticles): a list X's Articles page asked for
   * (ArticleEntitiesSlice, keyed `articles:Draft` or `articles:Published`), or the one Article its
   * preview loaded (ArticleEntityResultByRestId, with its body).
   */
  readonly xArticles?: ReadonlyArray<EngineXArticle>;
}

/** One of the user's Articles as X's own Articles page lists it; `blocks` only once X sent its body. */
export interface EngineXArticle {
  /** X's id for the Article (its editor's `/compose/articles/edit/<id>`), not the post's. */
  readonly id: string;
  readonly title: string;
  readonly preview: string;
  readonly lifecycle: "Draft" | "Published";
  readonly modifiedAt: string | null;
  /** The post X made when it was published. */
  readonly postId: string | null;
  readonly coverUrl: string | null;
  readonly blocks: ReadonlyArray<EngineArticleBlock> | null;
}

/** Counts by X's metric name (`Impressions`, `Likes`, `Retweets`, `Bookmark`, `Share`...). */
export type EngineMetrics = Readonly<Record<string, number>>;

/** A post of the user's on X's analytics Content page, with X's totals for it. */
export interface EngineAnalyticsPost {
  readonly postId: string;
  readonly text: string;
  readonly createdAt: string;
  readonly reply: boolean;
  readonly community: boolean;
  readonly metrics: EngineMetrics;
}

/** One of the user's videos on X's analytics Video page. */
export interface EngineAnalyticsVideo {
  readonly mediaKey: string;
  readonly name: string;
  readonly views: number;
  readonly durationMs: number;
  readonly previewUrl: string | null;
  readonly createdAt: string;
}

/** One row of X's audience breakdown: a count of one engagement type for one slice. */
export interface EngineAudienceRow {
  /** X's engagement type: `Displayed` (impressions), `Fav`, `Reply`, `Retweet`... */
  readonly type: string;
  readonly count: number;
  readonly age: string | null;
  readonly gender: string | null;
  /** X's client app id, which X names iOS, Android, Web or Other. */
  readonly app: string | null;
  readonly country: string | null;
  /** Whether it came from the user's followers (X's `is_in_network`); null when X's row does not say. */
  readonly inNetwork: boolean | null;
}

/** One hour of X's Active times: its count of the engagement X's page asked about. */
export interface EngineActiveHour {
  readonly at: string;
  readonly count: number;
}

/** X's count of the user's followers active on X lately; `approximate` for a large account. */
export interface EngineActiveFollowers {
  readonly count: number;
  readonly approximate: boolean;
}

/** A post's engagements by the minute over the hour X asked about, which ends at `to`. */
export interface EngineRealtime {
  readonly to: string;
  readonly minutes: ReadonlyArray<EngineRealtimeCount>;
}

/** One minute's count of one engagement on a post, as X's realtime chart reads them. */
export interface EngineRealtimeCount {
  readonly at: string;
  /** X's engagement type: `Displayed` (impressions), `Fav`, `Reply`, `Retweet`... */
  readonly type: string;
  readonly count: number;
}

/** One of the user's videos as its own page of X's analytics counts it, for all time. */
export interface EngineVideoStats {
  readonly mediaKey: string;
  readonly name: string;
  readonly previewUrl: string | null;
  readonly views: number;
  /** X's share of views watched to the end, in percent. */
  readonly completionRate: number;
  readonly averageWatchMs: number;
  /** X's views at each stage of the video (Start, 25%, 50%, 75%, Complete), in X's order. */
  readonly quartiles: ReadonlyArray<{ readonly stage: string; readonly views: number }>;
  /** X's views and watch time per day, organic and promoted together, oldest first. */
  readonly series: ReadonlyArray<{
    readonly at: string;
    readonly views: number;
    readonly watchMs: number;
  }>;
  /** X's shares of the video's views by country and by device, in percent, in X's order. */
  readonly countries: ReadonlyArray<{ readonly name: string; readonly share: number }>;
  readonly devices: ReadonlyArray<{ readonly name: string; readonly share: number }>;
}

export type EngineAccountAnalytics =
  | {
      /** Account overview: `daily[i]` is the UTC day `from` plus i, X's counts for it. */
      readonly kind: "overview";
      readonly days: number;
      readonly from: string;
      readonly daily: ReadonlyArray<EngineMetrics>;
      /**
       * X's counts by the hour from `from`, when X's page asked by the hour (its 48H, or Hourly
       * picked there); null when it asked by the day. `daily` then sums each 24 of them.
       */
      readonly hours: ReadonlyArray<EngineMetrics> | null;
      /** The same counts over the range before, for X's change. */
      readonly previous: EngineMetrics;
      readonly followers: number;
      readonly verifiedFollowers: number | null;
      /** X's followers active in the last 24 hours, when X's answer carries them. */
      readonly activeFollowers: EngineActiveFollowers | null;
    }
  | {
      readonly kind: "content";
      readonly days: number;
      readonly posts: ReadonlyArray<EngineAnalyticsPost>;
    }
  /**
   * Video overview: X's video counts over the range (VideoView, WatchTime, PlaybackStart...), and
   * per day, `daily[i]` the UTC day `from` plus i.
   */
  | {
      readonly kind: "video";
      readonly days: number;
      readonly totals: EngineMetrics;
      readonly from: string;
      readonly daily: ReadonlyArray<EngineMetrics>;
    }
  | { readonly kind: "videos"; readonly videos: ReadonlyArray<EngineAnalyticsVideo> }
  | {
      readonly kind: "audience";
      readonly days: number;
      readonly rows: ReadonlyArray<EngineAudienceRow>;
      /**
       * X's Active times: the last 28 days by the hour, whatever the range, for the one metric X's
       * page asked about (`activeMetric`, X's metric id such as `Likes`).
       */
      readonly activeMetric: string | null;
      readonly active: ReadonlyArray<EngineActiveHour>;
    };
/** A news story X lists in Explore: Grok's summary of it, and X's tabs of posts about it. */
export interface EngineStory {
  readonly title: string;
  readonly summary: string;
  /** When X last updated it; null when X sends no time. */
  readonly updatedAt: string | null;
  /** X's caveat under the summary, when X sends its own. */
  readonly disclaimer: string | null;
  /** X's tabs in X's order: each one's label, and the timeline X lists its posts in. */
  readonly timelines: ReadonlyArray<{ readonly label: string; readonly timelineId: string }>;
}

/** Wins and losses, as X's standings write a record. */
export interface EngineRecord {
  readonly wins: number;
  readonly losses: number;
}

/** One team's row in X's NBA standings. */
export interface EngineStanding {
  readonly teamId: string;
  readonly abbreviation: string;
  readonly name: string;
  readonly wins: number;
  readonly losses: number;
  readonly gamesBack: number | null;
  readonly home: EngineRecord | null;
  readonly road: EngineRecord | null;
  readonly division: EngineRecord | null;
  readonly conference: EngineRecord | null;
  readonly pointsFor: number | null;
  readonly pointsAgainst: number | null;
  readonly pointDiff: number | null;
  readonly streak: string | null;
  readonly lastTen: EngineRecord | null;
}

/** A conference of X's NBA standings: its divisions, each one's teams in X's order. */
export interface EngineConference {
  readonly name: string;
  readonly divisions: ReadonlyArray<{
    readonly name: string;
    readonly teams: ReadonlyArray<EngineStanding>;
  }>;
}

/** One stat's leaders on X's NBA league page, by rank. */
export interface EngineLeaders {
  readonly key: string;
  readonly title: string;
  readonly leaders: ReadonlyArray<{
    readonly rank: number;
    readonly name: string;
    readonly position: string | null;
    readonly value: string;
    readonly headshotUrl: string | null;
  }>;
}
