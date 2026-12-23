import type {
  EngineAbout,
  EngineAccountAnalytics,
  EngineActiveFollowers,
  EngineActiveHour,
  EngineAnalyticsPost,
  EngineAudienceRow,
  EngineMetrics,
  EngineRealtime,
  EngineVideoStats,
  EngineArticle,
  EngineBatch,
  EngineBookmarkFolder,
  EngineCommunity,
  EngineCommunityAdmin,
  EngineJoinRequest,
  EngineReportCase,
  EngineConference,
  EngineExploreTab,
  EngineGame,
  EngineGameTeam,
  EngineGif,
  EngineHomeTab,
  EngineLeaders,
  EngineList,
  EngineModule,
  EngineNbaMatchup,
  EngineNotification,
  EnginePeopleSection,
  EnginePost,
  EngineProfileSave,
  EnginePrompt,
  EngineRadarConfig,
  EngineRadarCount,
  EngineReplyMore,
  EngineXArticle,
  EngineRadarQuery,
  EngineSpace,
  EngineSpaceCaption,
  EngineSpaceRow,
  EngineSpaceStats,
  EngineBroadcastRow,
  EngineBroadcastStats,
  EngineStory,
  EngineTombstone,
  EngineTrend,
  EngineUser,
  EngineViewer,
  XPost,
} from "@xtend/contracts";
import * as Atom from "effect/reactivity/Atom";

import { isElectron } from "../env";

/**
 * What the X engine (the off-screen x.com webview) has shown, for Xtend's own X screens: every
 * post and person by id, and per surface what X listed there in X's order. Fed by the desktop's
 * capture, one GraphQL response at a time; nothing here calls X.
 */

/**
 * Pages with one list per account. "search", "post" and the "profile" ones also mirror the last
 * search, post or profile the engine fetched, for screens that reset them before each visit;
 * screens that move the engine with `xGo` read the keyed surfaces below instead.
 */
export type Surface =
  | "forYou"
  | "following"
  | "following:popular"
  | "search"
  | "post"
  | "bookmarks"
  | "likes"
  | "profile"
  | "profile:replies"
  | "profile:media"
  | "profile:reposts"
  | "profile:articles"
  | "profile:highlights"
  | "profile:subs"
  | "notifications"
  | "notifications:mentions"
  | "notifications:verified"
  | "lists"
  | CommunitiesTab;
/**
 * X's Communities hub: Home (posts from the user's Communities), Explore, and "mine", the user's
 * Communities as X's carousel lists them.
 */
export type CommunitiesTab = "communities:home" | "communities:explore" | "communities:mine";

/** @public A profile's tabs, as X names its pages (`/<handle>/with_replies` is "replies"). */
export type ProfileTab =
  | "posts"
  | "replies"
  | "media"
  | "reposts"
  | "articles"
  | "highlights"
  | "subs";
/** @public X's search tabs, by the product name X's request carries. */
export type SearchProduct = "Top" | "Latest" | "LatestRelevant" | "People" | "Media" | "Lists";

/**
 * Pages keyed by what they show, so a page X serves again from its own cache (no fetch) still has
 * its posts: a pinned Home tab, a List, a Community, an Explore tab, one search, one post's
 * thread, one profile tab.
 */
type KeyedSurface =
  | EngineHomeTab["id"]
  | `explore:${string}`
  | `search:${SearchProduct}:${string}`
  | `post:${string}`
  | `hidden:${string}`
  | `reposters:${string}`
  | `likers:${string}`
  | `listMembers:${string}`
  | `listFollowers:${string}`
  | `${FollowersTab}:${string}`
  | ConnectTab
  | `communityMedia:${string}`
  | `communityAbout:${string}`
  | `communitySearch:${string}`
  | `history:${string}`
  | `inspiration:${string}`
  | `communitiesSearch:${string}`
  | `communityPostsSearch:${"Top" | "Latest"}:${string}`
  | `profile:${ProfileTab}:${string}`
  | `sportsGame:${GameTab}:${string}`
  | `gifs:${string}`
  | `bookmarkFolder:${string}`
  | `radar:${string}`;
/** X's Follow page's tabs (Who to follow, Creators for you), as the capture keys them. */
export type ConnectTab = "connect:who" | "connect:creators";
export type AnySurface = Surface | KeyedSurface;

/** @public The keyed surfaces screens read, named the way the capture keys them. */
export const searchSurface = (product: SearchProduct, query: string) =>
  `search:${product}:${query}` as const;
/** X's reply orders for a thread, as TweetDetail's `rankingMode` names them; Relevance is X's default. */
export const REPLY_SORTS = ["Relevance", "Recency", "Likes"] as const;
export type ReplySort = (typeof REPLY_SORTS)[number];
/** X's sorts of Home's Following, as its menu names them; each has its own list. */
export const FOLLOWING_SORTS = ["Popular", "Recent"] as const;
export type FollowingSort = (typeof FOLLOWING_SORTS)[number];
/** X's sorts of a search's Latest tab, as its menu names them; X asks for each as its own product. */
export const LATEST_SORTS = ["Relevant", "Most recent"] as const;
export type LatestSort = (typeof LATEST_SORTS)[number];
/** @public A thread's list per reply order: X sends each order's replies afresh, in its own order. */
export const postSurface = (postId: string, sort: ReplySort = "Relevance") =>
  sort === "Relevance" ? (`post:${postId}` as const) : (`post:${postId}:${sort}` as const);
/** @public A post's replies its author hid, as X's Hidden replies page lists them. */
export const hiddenSurface = (postId: string) => `hidden:${postId}` as const;
/** @public Who reposted and who liked a post, as X's Post activity lists them. */
export const postPeopleSurface = (kind: "reposters" | "likers", postId: string) =>
  `${kind}:${postId}` as const;
/** @public A List's members and followers, as X's List members and followers pages list them. */
export const listPeopleSurface = (kind: "listMembers" | "listFollowers", listId: string) =>
  `${kind}:${listId}` as const;
/** @public Marks X's answer for a post's Edit History page, which names its latest version. */
export const historySurface = (postId: string) => `history:${postId}` as const;
/** A profile's people pages, as X names their paths (x.com/<handle>/followers_you_follow). */
export type FollowersTab =
  | "verified_followers"
  | "followers_you_follow"
  | "followers"
  | "following";
/** One profile's people page, under the person's id as X's request names them. */
export const followersSurface = (tab: FollowersTab, userId: string) => `${tab}:${userId}` as const;
const FOLLOWERS_OPS: Readonly<Record<string, FollowersTab>> = {
  BlueVerifiedFollowers: "verified_followers",
  FollowersYouKnow: "followers_you_follow",
  Followers: "followers",
  Following: "following",
};
/**
 * The search X's Post activity runs for a post's quotes, as its Quotes tab sends it; the results
 * sit under that search's own surface.
 */
export const quotesQuery = (postId: string) =>
  `quoted_tweet_id:${postId} OR url:"status/${postId}/video" OR url:"status/${postId}/photo"`;
/** A Community's tabs, as X names them. */
export type CommunityTab = "Top" | "Latest" | "Media" | "About";
/**
 * Where a Community's tab lands: Top shares `community:<id>` with Home's pinned tab, Latest is its
 * posts by Recency, About lists its moderators.
 */
export const communitySurface = (id: string, tab: CommunityTab) =>
  tab === "Top"
    ? (`community:${id}` as const)
    : tab === "Latest"
      ? (`community:${id}:Recency` as const)
      : tab === "Media"
        ? (`communityMedia:${id}` as const)
        : (`communityAbout:${id}` as const);
/**
 * X's two orders for a search inside a Community, by the `timelineRankingMode` each tab sends:
 * Top is by likes, Latest by time.
 */
export type CommunitySearchMode = "Likes" | "Recency";
/** A search inside a Community, as X's search page there lists it for the order and query. */
export const communitySearchSurface = (id: string, mode: CommunitySearchMode, query: string) =>
  `communitySearch:${id}:${mode}:${query}` as const;
/** A bookmark folder's posts, as X's folder page lists them. */
export const bookmarkFolderSurface = (folderId: string) => `bookmarkFolder:${folderId}` as const;
/** X's claim (GetUserClaims) that the account has bookmark folders, which X keeps to Premium. */
export const FOLDERS_CLAIM = "subscriptions_feature_1002";
/** X's claim for bold and italic in its composer (GetUserClaims). */
const FORMAT_CLAIM = "subscriptions_feature_1014";
/** What X's GIF search lists for a query; X's picker opens on the empty one. */
export const gifSurface = (query: string) => `gifs:${query}` as const;
/** X's search of Communities, from the hub: the Communities it finds for the query. */
export const communitiesSearchSurface = (query: string) => `communitiesSearch:${query}` as const;
/** The same search's posts from Communities, in X's Top or Latest order (each its own tab). */
export const communityPostsSearchSurface = (order: "Top" | "Latest", query: string) =>
  `communityPostsSearch:${order}:${query}` as const;
/** @public */
export const profileSurface = (tab: ProfileTab, userId: string) =>
  `profile:${tab}:${userId}` as const;
/** A game page's post tabs: X switches them in place, each its own call. */
export type GameTab = "Top" | "Latest";
export const gameSurface = (gameId: string, tab: GameTab) => `sportsGame:${tab}:${gameId}` as const;
export const gameKey = (gameId: string, league?: EngineGame["league"]) =>
  league === undefined ? gameId : `${league}:${gameId}`;
/** X's Inspiration filters, as its timelineId names them: Likes, Daily, and en or DEU ("" for all). */
export interface Inspiration {
  readonly engagement: string;
  readonly period: string;
  readonly language: string;
  readonly country: string;
}
/** X's Inspiration posts for one set of filters, as the capture keys them. */
export const inspirationSurface = (f: Inspiration) =>
  `inspiration:${f.engagement}:${f.period}:${f.language}${f.country === "" ? "" : `:${f.country}`}` as const;
const inspirationOf = ({ op, key }: Pick<EngineBatch, "op" | "key">): Inspiration | null => {
  const m = /^inspiration:([^:]+):([^:]+):([^:]*)(?::([^:]+))?$/.exec(key ?? "");
  return op !== "GenericTimelineById" || m === null
    ? null
    : { engagement: m[1]!, period: m[2]!, language: m[3]!, country: m[4] ?? "" };
};

const PROFILE_OPS: Readonly<Record<string, ProfileTab>> = {
  // X has used each pair of names for a profile's tabs.
  UserTweets: "posts",
  UserOriginalsTimeline: "posts",
  UserTweetsAndReplies: "replies",
  UserRepliesTimeline: "replies",
  UserMedia: "media",
  UserVideoTimeline: "media",
  UserRepostsTimeline: "reposts",
  UserArticlesTweets: "articles",
  UserHighlightsTweets: "highlights",
  UserSuperFollowTweets: "subs",
};

const COMMUNITIES_OPS: Readonly<Record<string, CommunitiesTab>> = {
  CommunitiesRankedTimeline: "communities:home",
  CommunitiesExploreTimeline: "communities:explore",
  CarouselQuery: "communities:mine",
  CommunitiesMembershipsSlice: "communities:mine",
};

const SEARCH_PRODUCTS: ReadonlyArray<string> = [
  "Top",
  "Latest",
  "LatestRelevant",
  "People",
  "Media",
  "Lists",
] satisfies ReadonlyArray<SearchProduct>;
const isProduct = (p: string): p is SearchProduct => SEARCH_PRODUCTS.includes(p);

/** The sort of Latest a search's answer is in; null for any other answer. */
const latestSortOf = ({ op, key }: Pick<EngineBatch, "op" | "key">): LatestSort | null =>
  op !== "SearchTimeline"
    ? null
    : key?.startsWith("LatestRelevant:") === true
      ? "Relevant"
      : key?.startsWith("Latest:") === true
        ? "Most recent"
        : null;

/** The capture's key for a Home tab, a Community or a List, typed as the surface it names. */
const tabKey = <P extends "tag" | "community" | "communitySearch" | "list">(
  key: string | null,
  prefix: P,
) => (key?.startsWith(`${prefix}:`) === true ? (key as `${P}:${string}`) : undefined);

/** A Radar query's posts on X's tab (Top, Latest) from `since`, as the capture keys them. */
export const radarSurface = (query: string, tab: string, since: string) =>
  `radar:${tab}:${since}:${query}` as const;

/**
 * The first day (UTC, `YYYY-MM-DD`) X's Radar page searches for a range of `days` ending today:
 * as X computes it, the local day's end less `days - 1` days, read in UTC.
 */
export const radarSince = (days: number, now = new Date()) => {
  const from = new Date(now);
  from.setHours(23, 59, 59, 999);
  from.setDate(from.getDate() - (days - 1));
  return from.toISOString().slice(0, 10);
};

/**
 * Which surfaces a response feeds, its own first; none for the many X calls no screen lists.
 */
export function surfacesOf(batch: Pick<EngineBatch, "op" | "key">): ReadonlyArray<AnySurface> {
  const { op, key } = batch;
  const tab = PROFILE_OPS[op];
  if (tab !== undefined) {
    const legacy = tab === "posts" ? "profile" : (`profile:${tab}` as const);
    return key === null ? [legacy] : [profileSurface(tab, key), legacy];
  }
  if (op === "SearchTimeline") {
    const product = key?.slice(0, key.indexOf(":")) ?? "";
    return isProduct(product) && key !== null
      ? [searchSurface(product, key.slice(product.length + 1)), "search"]
      : ["search"];
  }
  // The capture keys a sorted thread `<id>:<rankingMode>`, which is that sort's own surface.
  if (op === "TweetDetail") return key === null ? ["post"] : [`post:${key}`, "post"];
  if (op === "HomeTimeline") return [tabKey(key, "tag") ?? "forYou"];
  if (op === "HomeLatestTimeline") return [key === "popular" ? "following:popular" : "following"];
  if (op === "Bookmarks") return ["bookmarks"];
  if (key !== null && op === "ModeratedTimeline") return [hiddenSurface(key)];
  if (key !== null && op === "Retweeters") return [postPeopleSurface("reposters", key)];
  if (key !== null && op === "Favoriters") return [postPeopleSurface("likers", key)];
  // The capture keys a profile's people pages by the person's id.
  const followers = FOLLOWERS_OPS[op];
  if (key !== null && followers !== undefined) return [followersSurface(followers, key)];
  // The signed-in account's likes, under X's History beside Bookmarks.
  if (op === "Likes") return ["likes"];
  if (key !== null && op === "TweetEditHistory") return [historySurface(key)];
  if (op === "ListsManagementPageTimeline") return ["lists"];
  const hub = COMMUNITIES_OPS[op];
  if (hub !== undefined) return [hub];
  // The capture keys every Community call `community:<id>`, its Latest `community:<id>:Recency`.
  const communityId = tabKey(key, "community")?.slice("community:".length);
  if (communityId !== undefined && op === "CommunityMediaTimeline")
    return [communitySurface(communityId, "Media")];
  if (communityId !== undefined && op === "CommunityAboutTimeline")
    return [communitySurface(communityId, "About")];
  if (op === "CommunityTweetSearchModuleQuery") {
    const search = tabKey(key, "communitySearch");
    return search === undefined ? [] : [search];
  }
  if (op === "postListQuery" && key?.startsWith("radar:") === true)
    return [key as `radar:${string}`];
  if (op === "GifSearch" && key?.startsWith("gifs:") === true)
    return [gifSurface(key.slice("gifs:".length))];
  // The capture keys a search of Communities by its query; the operation is the tab.
  if (key !== null && op === "CommunitiesSearchQuery") return [communitiesSearchSurface(key)];
  if (key !== null && op === "GlobalCommunitiesPostSearchTimeline")
    return [communityPostsSearchSurface("Top", key)];
  if (key !== null && op === "GlobalCommunitiesLatestPostSearchTimeline")
    return [communityPostsSearchSurface("Latest", key)];
  if (op === "ConnectTabTimeline" && (key === "connect:who" || key === "connect:creators"))
    return [key];
  // The capture keys a game's posts by the game.
  if (key !== null && op === "SportsGameTopTimeline") return [gameSurface(key, "Top")];
  if (key !== null && op === "SportsGameLatestTimeline") return [gameSurface(key, "Latest")];
  // The capture keys a folder's posts by the folder.
  if (key !== null && op === "BookmarkFolderTimeline") return [bookmarkFolderSurface(key)];
  const inspiration = inspirationOf(batch);
  if (inspiration !== null) return [inspirationSurface(inspiration)];
  // The capture keys every List call `list:<id>`.
  const listId = tabKey(key, "list")?.slice("list:".length);
  if (listId !== undefined && op === "ListMembers")
    return [listPeopleSurface("listMembers", listId)];
  if (listId !== undefined && op === "ListSubscribers")
    return [listPeopleSurface("listFollowers", listId)];
  const keyed =
    op === "CommunityTweetsTimeline"
      ? tabKey(key, "community")
      : op === "ListLatestTweetsTimeline"
        ? tabKey(key, "list")
        : (op === "ExplorePage" || op === "GenericTimelineById") && key !== null
          ? (`explore:${key}` as const)
          : undefined;
  if (keyed !== undefined) return [keyed];
  if (op === "NotificationsTimeline")
    return [
      key === "Mentions"
        ? "notifications:mentions"
        : key === "Verified"
          ? "notifications:verified"
          : "notifications",
    ];
  return [];
}

type PerSurface<A> = Readonly<Record<Surface, ReadonlyArray<A>>> &
  Readonly<Partial<Record<KeyedSurface, ReadonlyArray<A>>>>;

// Empty arrays fit every element type, so one value serves every per-surface field.
const NONE: PerSurface<never> = {
  forYou: [],
  following: [],
  "following:popular": [],
  search: [],
  post: [],
  bookmarks: [],
  likes: [],
  profile: [],
  "profile:replies": [],
  "profile:media": [],
  "profile:reposts": [],
  "profile:articles": [],
  "profile:highlights": [],
  "profile:subs": [],
  notifications: [],
  "notifications:mentions": [],
  "notifications:verified": [],
  lists: [],
  "communities:home": [],
  "communities:explore": [],
  "communities:mine": [],
};

/**
 * What a post is on one page only: the line above it there, its place in a thread there, and
 * whether X served it there as an ad.
 */
type PostEntry = Pick<EnginePost, "context" | "conversation" | "isPromoted">;

export interface EngineState {
  /** Every post by id, as last sent; read a list's posts with `postOn`. */
  readonly posts: ReadonlyMap<string, EnginePost>;
  /**
   * Per surface, each listed post's own context, thread place and ad mark: a repost on Home keeps
   * "Theo reposted" after its thread page sent the same post without it.
   */
  readonly entries: Readonly<Partial<Record<AnySurface, ReadonlyMap<string, PostEntry>>>>;
  /** Everyone the engine has seen (authors, people X listed, profile headers), by user id. */
  readonly users: ReadonlyMap<string, EngineUser>;
  /**
   * Follows and unfollows X took for the user's click, per person, until a capture of that person
   * agrees: a page X answered before the click would otherwise turn the button back.
   */
  readonly asked: ReadonlyMap<string, boolean>;
  /**
   * The role X took for the user's join, ask or leave, per Community, until a capture of it agrees:
   * X's page shows its own state from its cache and fetches nothing to say so.
   */
  readonly membership: ReadonlyMap<string, CommunityRole>;
  /**
   * Pins and unpins X took for the user's click, per Community, until X's pinned tabs agree: X sends
   * them only when its Home loads, and Home's tab row draws only what X sent.
   */
  readonly pinned: ReadonlyMap<string, boolean>;
  /**
   * Follows and pins X took for the user's click, per List, until an answer of X's for that List
   * agrees: X's page shows its own state from its cache and fetches nothing to say so.
   */
  readonly listFollows: ReadonlyMap<string, boolean>;
  readonly listPins: ReadonlyMap<string, boolean>;
  /**
   * The Lists pinned to Home as X's own store keeps them: Home's pinned tabs from an answer naming
   * each one, then X's pin, unpin, unfollow and delete answers since; null until such an answer.
   */
  readonly pinnedLists: ReadonlySet<string> | null;
  /** X's people modules (Who to follow) by id; a list names one where X put it among the posts. */
  readonly modules: ReadonlyMap<string, EngineModule>;
  /**
   * X's rows in a post's place by id. A list names one where X put it.
   */
  readonly tombstones: ReadonlyMap<string, EngineTombstone>;
  /** The viewer's own X setting that shows sensitive media uncovered; null until X's page reads it. */
  readonly showSensitive: boolean | null;
  /** The newest version X answered for each earlier one of an edited post (see `newestVersions`). */
  readonly latest: ReadonlyMap<string, string>;
  /** Post and module ids per surface, in X's order. */
  readonly lists: PerSurface<string>;
  /** Newer posts X fetched for a list's top; they wait behind a pill instead of shifting the list. */
  readonly waiting: PerSurface<string>;
  /**
   * X's own order for the list's top once the waiting posts show: the newer page as X sent it,
   * posts already listed included, so the list matches X's page again and X's buttons are at hand.
   */
  readonly nextTop: PerSurface<string>;
  /** User ids per surface. */
  readonly people: PerSurface<string>;
  /** X's titled boxes of people per surface (a Community's Moderators and Members). */
  readonly sections: PerSurface<EnginePeopleSection>;
  readonly trends: PerSurface<EngineTrend>;
  /**
   * Trend names hidden for the user's click until a fresh capture of that tab omits them.
   */
  readonly hiddenTrends: PerSurface<string>;
  readonly notifications: PerSurface<EngineNotification>;
  /** X's GIF search per query (`gifSurface`), in X's order, pages joined. */
  readonly gifs: PerSurface<EngineGif>;
  /** X Lists by id: the Lists page's rows and each List's own header. */
  readonly xLists: ReadonlyMap<string, EngineList>;
  /** List ids per surface, in X's order (the Lists page's sections follow it). */
  readonly listIds: PerSurface<string>;
  /** Communities by id, each the sum of what X's responses said of it (see `EngineCommunity`). */
  readonly communities: ReadonlyMap<string, EngineCommunity>;
  /** Community ids per surface, in X's order (the user's Communities). */
  readonly communityIds: PerSurface<string>;
  /** What X told each Community's moderators, by id, each the sum of X's answers since. */
  readonly communityAdmin: ReadonlyMap<string, EngineCommunityAdmin>;
  /** X's Create a new Community for this account (see `EngineBatch.communityCreate`); undefined until X said. */
  readonly communityCreate: "create" | "verify" | null | undefined;
  /** Each Community's requests to join in X's order, as X's Member requests last listed them. */
  readonly joinRequests: ReadonlyMap<string, ReadonlyArray<EngineJoinRequest>>;
  /** Each Community's Reported posts in X's order, as X last listed them. */
  readonly reportCases: ReadonlyMap<string, ReadonlyArray<EngineReportCase>>;
  /**
   * What X decided for the user's press in a queue (see `decisionKey`): "Approved", "Denied",
   * "Kept", "Hidden" or "Banned". X draws its decision in the row's place and fetches nothing.
   */
  readonly decided: ReadonlyMap<string, string>;
  /** Whether X has a next page of a Community's queue, by `<request|post>:<community>`. */
  readonly queueMore: ReadonlyMap<string, boolean>;
  /**
   * The decided rows not yet in X's own waiting count, by `<request|post>:<community>`: X's
   * answer to a press carries no count. X's next count has them all.
   */
  readonly discounted: ReadonlyMap<string, ReadonlySet<string>>;
  /** NBA games by id, each the sum of what X's responses said of it (see `EngineGame`). */
  readonly games: ReadonlyMap<string, EngineGame>;
  readonly nbaMatchups: ReadonlyMap<string, EngineNbaMatchup>;
  /** A team's schedule by the team's user id, in X's order: its profile's carousel. */
  readonly schedules: ReadonlyMap<string, ReadonlyArray<string>>;
  /** Per game, the games of its day in X's order: the score strip atop its page. */
  readonly gameDays: ReadonlyMap<string, ReadonlyArray<string>>;
  /** X's prompt per surface, listed where posts would be: the Subs tab's subscribe prompt. */
  readonly prompts: ReadonlyMap<AnySurface, EnginePrompt>;
  /**
   * Article bodies by the post that carries them. Apart from `posts`: a timeline sends the same
   * post again with its card only, and X's cached reader page sends nothing.
   */
  readonly articles: ReadonlyMap<string, EngineArticle>;
  /** Home's pinned tabs after For you and Following, as X named them. */
  readonly homeTabs: ReadonlyArray<EngineHomeTab>;
  /** How X sorts Following now, as its latest Following answer said; null until X sent one. */
  readonly followingSort: FollowingSort | null;
  /** The sort X's search shows its Latest tab in, by its latest answer or a pick X took. */
  readonly latestSort: LatestSort | null;
  readonly exploreTabs: ReadonlyArray<EngineExploreTab>;
  /** X's Inspiration filters as its latest answer had them: what X's page shows now. */
  readonly inspiration: Inspiration | null;
  /** The signed-in account (the composer's avatar), once X's page has loaded. */
  readonly viewer: EngineViewer | null;
  readonly chatUnread: number;
  /** Until when X rate-limits the account (an ISO time), from its last 429; null before any. */
  readonly rateLimitedUntil: string | null;
  /** X's Post Analytics per post id, as X last counted them (see `EngineBatch.analytics`). */
  readonly analytics: ReadonlyMap<string, Readonly<Record<string, number>>>;
  /** How many people the viewer follows follow each user, and the first few (see `EngineBatch.knownFollowers`). */
  readonly knownFollowers: ReadonlyMap<
    string,
    { readonly count: number; readonly preview: NonNullable<EngineBatch["knownFollowerPreview"]> }
  >;
  /** X's About this account by lowercased handle; null where X has no such account. */
  readonly abouts: ReadonlyMap<string, EngineAbout | null>;
  readonly accountAnalytics: AccountAnalytics;
  /** X's news stories by trend id (see `EngineBatch.story`). */
  readonly stories: ReadonlyMap<string, EngineStory>;
  /** X's NBA standings and stat leaders, as X last sent them. */
  readonly standings: ReadonlyArray<EngineConference>;
  readonly leaders: ReadonlyArray<EngineLeaders>;
  /** The games of the day X's NBA schedule last showed, in X's order; null until X has answered. */
  readonly nbaDay: ReadonlyArray<string> | null;
  /** Whether X's composer lets the account format, as X's page last drew it; null until it has. */
  readonly formatting: boolean | null;
  readonly radar: Radar;
  readonly xArticles: XArticles;
  /** The page cursors X last answered per surface, to tell a fetch of newer posts from the next page. */
  readonly cursors: Readonly<
    Partial<Record<AnySurface, { readonly top: string | null; readonly bottom: string | null }>>
  >;
  /** X's buttons under each thread's replies, as its latest page of them left them (see `mergeInto`). */
  readonly replyMore: Readonly<Partial<Record<AnySurface, ReadonlyArray<EngineReplyMore>>>>;
  /** What X's latest GetUserClaims says the account holds (`FOLDERS_CLAIM`, `FORMAT_CLAIM`); null until (if) it says. */
  readonly claims: ReadonlySet<string> | null;
  /** The user's bookmark folders in X's order; null until X listed them, which it does for Premium. */
  readonly bookmarkFolders: ReadonlyArray<EngineBookmarkFolder> | null;
  /** X's Spaces by id, as X last described each (AudioSpaceById). */
  readonly spaces: ReadonlyMap<string, EngineSpace>;
  /** Each Space recording's captions X fetched so far, in time order (see `mergeCaptions`). */
  readonly spaceCaptions: ReadonlyMap<string, ReadonlyArray<EngineSpaceCaption>>;
  /**
   * X's Space analytics: the user's Spaces once X listed them, its pages so far, whether X has
   * more, and each Space's numbers.
   */
  readonly spaceList: ReadonlyArray<EngineSpaceRow> | null;
  readonly spaceMore: boolean;
  readonly spaceStats: ReadonlyMap<string, EngineSpaceStats>;
  /** Spaces X answered with no Space (see `EngineBatch.spaceUnavailable`), until X sends one. */
  readonly spacesUnavailable: ReadonlySet<string>;
  /**
   * X's Live analytics: the user's broadcasts once X listed them (its pages so far), whether X
   * has more, each broadcast's numbers (null for one X no longer has), and its hours per range
   * by `<broadcastId>:<days>`.
   */
  readonly broadcastList: ReadonlyArray<EngineBroadcastRow> | null;
  readonly broadcastMore: boolean;
  readonly broadcastStats: ReadonlyMap<string, EngineBroadcastStats | null>;
  readonly broadcastHours: ReadonlyMap<string, BroadcastHours>;
  /** Each video's own page of X's analytics as X last sent it, and the posts X says carry it. */
  readonly videoStats: ReadonlyMap<string, EngineVideoStats>;
  readonly videoPosts: ReadonlyMap<string, ReadonlyArray<EngineAnalyticsPost>>;
  /** Each post's page of X's account analytics, what X has sent of it (see `EngineBatch.postAnalytics`). */
  readonly postStats: ReadonlyMap<string, PostStats>;
}

/** A post's page of X's account analytics: X's totals, who engaged, and the last hour by the minute. */
interface PostStats {
  readonly totals?: EngineMetrics;
  readonly audience?: ReadonlyArray<EngineAudienceRow>;
  readonly realtime?: EngineRealtime;
}

/** A broadcast's hours over the days X's range asked for. */
export type BroadcastHours = Extract<EngineBatch["liveAnalytics"], { kind: "hours" }>;

/** X's claim for its account analytics (GetUserClaims), Premium. */
export const ANALYTICS_CLAIM = "subscriptions_feature_account_analytics";

/** The kinds of X's account analytics answers that X's page ranges. */
export type AnalyticsRanged = Exclude<EngineAccountAnalytics["kind"], "videos">;

/** X's own account analytics (x.com/i/account_analytics), as the engine read it. */
interface AccountAnalytics {
  /**
   * Whether this account has X's analytics (Premium): X's claims when X sends them, else what X's
   * page showed (its upsell, or its analytics); null until either says.
   */
  readonly access: boolean | null;
  /** X's answers by `<kind>:<days>` (see `EngineBatch.accountAnalytics`). */
  readonly answers: ReadonlyMap<string, EngineAccountAnalytics>;
  /** Per kind, the range X's page shows, as last read from X's selected range button. */
  readonly shown: Readonly<Partial<Record<AnalyticsRanged, number>>>;
  /** Per kind, a range the user picked whose press is still on its way to X's page. */
  readonly picking: Readonly<Partial<Record<AnalyticsRanged, number>>>;
  /**
   * X's Active times by the metric X's page asked them for, the last X sent for each: always the
   * last 28 days, so no range's. X's page serves a metric it already asked for from its store.
   */
  readonly heatmaps: ReadonlyMap<string, ReadonlyArray<EngineActiveHour>>;
  /** X's active followers by the window X's tile asked about; the overview's are the last 24 hours. */
  readonly activeFollowers: ReadonlyMap<string, EngineActiveFollowers>;
}

const without = <K extends string, A>(record: Readonly<Partial<Record<K, A>>>, key: K) =>
  Object.fromEntries(Object.entries(record).filter(([k]) => k !== key)) as Partial<Record<K, A>>;

/** The range to draw for `kind`: a pick on its way to X's page, else the range X's page shows. */
export const analyticsRange = (a: AccountAnalytics, kind: AnalyticsRanged) =>
  a.picking[kind] ?? a.shown[kind];

const showing = (a: AccountAnalytics, kind: AnalyticsRanged, days: number): AccountAnalytics => ({
  ...a,
  shown: { ...a.shown, [kind]: days },
});

// Answers fill the data for their own range only; which range shows is X's page's to say.
const mergeAccountAnalytics = (prior: AccountAnalytics, b: EngineBatch): AccountAnalytics => {
  // A dev fixture's replay says what X's page shows, as the page's own read would.
  const a =
    b.analyticsShown === undefined
      ? prior
      : showing(prior, b.analyticsShown.kind, b.analyticsShown.days);
  // X's claims, when X sends them, say it outright.
  const access = b.claims === undefined ? a.access : b.claims.includes(ANALYTICS_CLAIM);
  const answer = b.accountAnalytics;
  const day = answer?.kind === "overview" ? answer.activeFollowers : null;
  const activeFollowers =
    b.activeFollowers !== undefined
      ? new Map(a.activeFollowers).set(b.activeFollowers.window, b.activeFollowers)
      : day !== null
        ? new Map(a.activeFollowers).set("OneDay", day)
        : a.activeFollowers;
  if (answer === undefined || b.key === null)
    return access === a.access && activeFollowers === a.activeFollowers
      ? a
      : { ...a, access, activeFollowers };
  return {
    ...a,
    access,
    activeFollowers,
    answers: new Map(a.answers).set(b.key, answer),
    heatmaps:
      answer.kind === "audience" && answer.activeMetric !== null
        ? new Map(a.heatmaps).set(answer.activeMetric, answer.active)
        : a.heatmaps,
  };
};

const withAnalytics = (s: EngineState, change: Partial<AccountAnalytics>): EngineState => ({
  ...s,
  accountAnalytics: { ...s.accountAnalytics, ...change },
});

/** X's page shows `days` for `kind`: its selected range button, read from X's page. */
export const sawAnalyticsRange = (s: EngineState, kind: AnalyticsRanged, days: number) => ({
  ...s,
  accountAnalytics: showing(s.accountAnalytics, kind, days),
});

/** The user picked `days` for `kind`; it shows until its press has reached X's page or failed. */
export const pickAnalyticsRange = (s: EngineState, kind: AnalyticsRanged, days: number) =>
  withAnalytics(s, { picking: { ...s.accountAnalytics.picking, [kind]: days } });

/** The press for `days` is over; a newer pick still on its way keeps showing. */
export const endAnalyticsPick = (s: EngineState, kind: AnalyticsRanged, days: number) =>
  s.accountAnalytics.picking[kind] !== days
    ? s
    : withAnalytics(s, { picking: without(s.accountAnalytics.picking, kind) });

/**
 * What X's analytics page showed when X sent no claims: its upsell (no access) or its analytics.
 * Claims, when they come, still say it outright.
 */
export const sawAnalyticsPage = (s: EngineState, upsell: boolean) =>
  s.accountAnalytics.access !== null ? s : withAnalytics(s, { access: !upsell });

export const emptyEngine: EngineState = {
  posts: new Map(),
  entries: {},
  users: new Map(),
  asked: new Map(),
  membership: new Map(),
  pinned: new Map(),
  listFollows: new Map(),
  listPins: new Map(),
  pinnedLists: null,
  modules: new Map(),
  tombstones: new Map(),
  showSensitive: null,
  latest: new Map(),
  lists: NONE,
  waiting: NONE,
  nextTop: NONE,
  people: NONE,
  sections: NONE,
  trends: NONE,
  hiddenTrends: NONE,
  notifications: NONE,
  gifs: NONE,
  xLists: new Map(),
  listIds: NONE,
  communities: new Map(),
  communityIds: NONE,
  communityAdmin: new Map(),
  communityCreate: undefined,
  joinRequests: new Map(),
  reportCases: new Map(),
  decided: new Map(),
  queueMore: new Map(),
  discounted: new Map(),
  games: new Map(),
  schedules: new Map(),
  gameDays: new Map(),
  prompts: new Map(),
  articles: new Map(),
  homeTabs: [],
  followingSort: null,
  latestSort: null,
  exploreTabs: [],
  inspiration: null,
  viewer: null,
  chatUnread: 0,
  rateLimitedUntil: null,
  analytics: new Map(),
  knownFollowers: new Map(),
  abouts: new Map(),
  accountAnalytics: {
    access: null,
    answers: new Map(),
    shown: {},
    picking: {},
    heatmaps: new Map(),
    activeFollowers: new Map(),
  },
  stories: new Map(),
  standings: [],
  leaders: [],
  nbaDay: null,
  nbaMatchups: new Map(),
  formatting: null,
  radar: { list: null, queries: new Map(), limit: null, config: null, counts: new Map() },
  xArticles: { byId: new Map(), Draft: null, Published: null },
  cursors: {},
  replyMore: {},
  claims: null,
  bookmarkFolders: null,
  spaces: new Map(),
  spaceCaptions: new Map(),
  spaceList: null,
  spaceMore: false,
  spaceStats: new Map(),
  spacesUnavailable: new Set(),
  broadcastList: null,
  broadcastMore: false,
  broadcastStats: new Map(),
  broadcastHours: new Map(),
  videoStats: new Map(),
  videoPosts: new Map(),
  postStats: new Map(),
};

/** Whether X id `a` came after `b`: X's ids are numbers that grow with time, too long for a float. */
const later = (a: string, b: string) => a.length > b.length || (a.length === b.length && a > b);

/**
 * `known` with each edited post's versions (its history, else the chain an earlier answer put it
 * in) pointing at the newest one the store `has`; one it lacks waits on that until it comes, then
 * drops its alias. A late copy never moves one back; `known` itself when nothing changed.
 */
function newestVersions(
  known: ReadonlyMap<string, string>,
  posts: ReadonlyArray<EnginePost>,
  has: ReadonlyMap<string, EnginePost>,
): ReadonlyMap<string, string> {
  let copy: Map<string, string> | null = null;
  for (const p of posts) {
    const now = copy ?? known;
    if (p.edits.length < 2 && !now.has(p.postId)) continue;
    const chain = new Set([p.postId, ...p.edits]);
    for (const id of chain) chain.add(now.get(id) ?? id);
    for (const [id, target] of now) if (chain.has(target)) chain.add(id);
    const newest = [...chain].filter((id) => has.has(id)).reduce((a, b) => (later(b, a) ? b : a));
    for (const id of chain)
      if (id === newest ? now.has(id) : now.get(id) !== newest) {
        copy ??= new Map(known);
        if (id === newest) copy.delete(id);
        else copy.set(id, newest);
      }
  }
  return copy ?? known;
}

/**
 * The store with post `oldId`'s new version `newId` in its place, once, as X shows an edited post:
 * in every list, with its place there (a self-thread's connector, a repost's context), and as the
 * owner of its open thread in every reply order. Later answers naming `oldId` go by `latest`.
 */
function swapVersion(state: EngineState, oldId: string, newId: string): EngineState {
  const swapIn = (per: PerSurface<string>) =>
    (Object.keys(per) as ReadonlyArray<AnySurface>).reduce(
      (out, s) =>
        at(per, s).includes(oldId)
          ? set(out, s, unique(at(per, s).map((id) => (id === oldId ? newId : id))))
          : out,
      per,
    );
  const placed = (entries: ReadonlyMap<string, PostEntry> | undefined) => {
    const place = entries?.get(oldId);
    if (entries === undefined || place === undefined) return entries;
    const moved = new Map(entries);
    moved.delete(oldId);
    if (!moved.has(newId)) moved.set(newId, place);
    return moved;
  };
  let next: EngineState = {
    ...state,
    lists: swapIn(state.lists),
    waiting: swapIn(state.waiting),
    nextTop: swapIn(state.nextTop),
    entries: Object.fromEntries(
      Object.entries(state.entries).map(([s, entries]) => [s, placed(entries)]),
    ) as EngineState["entries"],
  };
  // Its open thread, for every reply order: joined to the new version's, the old rows after it.
  let { lists, waiting, nextTop } = next;
  const cursors: { -readonly [S in AnySurface]?: EngineState["cursors"][S] } = { ...next.cursors };
  const replyMore: { -readonly [S in AnySurface]?: EngineState["replyMore"][S] } = {
    ...next.replyMore,
  };
  const entries: { -readonly [S in AnySurface]?: EngineState["entries"][S] } = { ...next.entries };
  for (const sort of REPLY_SORTS) {
    const from = postSurface(oldId, sort);
    const to = postSurface(newId, sort);
    if (at(lists, from).length === 0) continue;
    const join = (per: PerSurface<string>) =>
      set(set(per, to, unique([...at(per, to), ...at(per, from)])), from, []);
    lists = join(lists);
    waiting = join(waiting);
    nextTop = join(nextTop);
    cursors[to] ??= cursors[from];
    delete cursors[from];
    replyMore[to] ??= replyMore[from];
    delete replyMore[from];
    entries[to] = new Map([...(entries[from] ?? []), ...(entries[to] ?? [])]);
    delete entries[from];
  }
  // A version shown in a list no longer waits behind its pill there.
  const shown = lists;
  waiting = (Object.keys(waiting) as ReadonlyArray<AnySurface>).reduce(
    (out, s) =>
      at(out, s).some((id) => at(shown, s).includes(id))
        ? set(
            out,
            s,
            at(out, s).filter((id) => !at(shown, s).includes(id)),
          )
        : out,
    waiting,
  );
  next = { ...next, lists, waiting, nextTop, cursors, replyMore, entries };
  return next;
}

/** A thread X sent for an earlier version of a post is its newest version's (see `swapVersion`). */
const newestThread = (surface: AnySurface, latest: ReadonlyMap<string, string>): AnySurface => {
  const [, id, sort] = /^post:(\d+)(?::(\w+))?$/.exec(surface) ?? [];
  const newest = id === undefined ? undefined : latest.get(id);
  return newest === undefined ? surface : postSurface(newest, (sort ?? "Relevance") as ReplySort);
};

/** A surface's entries; a tab X has not sent yet has none. */
export const at = <A>(per: PerSurface<A>, surface: AnySurface): ReadonlyArray<A> =>
  (per as Partial<Record<AnySurface, ReadonlyArray<A>>>)[surface] ?? [];

const set = <A>(
  per: PerSurface<A>,
  surface: AnySurface,
  value: ReadonlyArray<A>,
): PerSurface<A> => ({
  ...per,
  [surface]: value,
});

/** Joins `fresh` after or before `list`, skipping what it already holds. */
function join<A>(
  list: ReadonlyArray<A>,
  fresh: ReadonlyArray<A>,
  id: (a: A) => string,
  first = false,
) {
  const known = new Set(list.map(id));
  const added = fresh.filter((a) => !known.has(id(a)));
  return first ? [...added, ...list] : [...list, ...added];
}

/**
 * Folds one response into the store. Posts that appear only as a quote inside another stay out
 * of the list. A fetch of newer posts waits behind the pill: X asked with the list's top cursor,
 * or reloaded the page's first page while the list already shows posts, or (when the cursor is one
 * this store never saw) every new post is newer than the list's top.
 */
export function mergeBatch(state: EngineState, batch: EngineBatch): EngineState {
  if (batch.profileSaved !== undefined) return saveProfile(state, batch.profileSaved);
  if (batch.rateLimitedUntil !== undefined)
    return { ...state, rateLimitedUntil: batch.rateLimitedUntil };
  const posts = new Map(state.posts);
  const tombstones = new Map(state.tombstones);
  for (const post of batch.posts) {
    // X's Radar sends a post without its media, quote or the viewer's own state: a fuller copy stays.
    if (batch.op === "postListQuery" && (posts.has(post.postId) || tombstones.has(post.postId)))
      continue;
    posts.set(post.postId, post);
    tombstones.delete(post.postId);
  }
  for (const row of batch.tombstones ?? []) {
    tombstones.set(row.id, row);
    if (row.reveal === null) posts.delete(row.id);
  }
  let users = state.users;
  let asked = state.asked;
  if (batch.users.length > 0) {
    const next = new Map(users);
    for (const user of batch.users) {
      // Timeline responses can omit fields X already sent about this person.
      next.set(user.userId, { ...next.get(user.userId), ...user });
    }
    users = next;
    const agreed = batch.users.filter((u) => asked.get(u.userId) === u.youFollow);
    if (agreed.length > 0) {
      const left = new Map(asked);
      for (const u of agreed) left.delete(u.userId);
      asked = left;
    }
  }
  let xLists = state.xLists;
  if (batch.lists.length > 0) {
    const next = new Map(xLists);
    for (const list of batch.lists) {
      // A List's own page and X's writes name no section or row button: an earlier answer's stay.
      const known = next.get(list.listId);
      next.set(
        list.listId,
        known === undefined ? list : { ...known, ...list, group: list.group ?? known.group },
      );
    }
    xLists = next;
  }
  // X's own pinned Lists, as its store keeps them (see `pinnedLists`).
  const toggled =
    batch.op === "PinTimeline" || batch.op === "UnpinTimeline" ? batch.lists[0] : undefined;
  const pinnedLists =
    batch.pinnedLists !== undefined
      ? new Set(batch.pinnedLists)
      : state.pinnedLists === null || toggled?.pinned === undefined
        ? state.pinnedLists
        : toggled.pinned
          ? new Set(state.pinnedLists).add(toggled.listId)
          : new Set([...state.pinnedLists].filter((id) => id !== toggled.listId));
  const said = (id: string) => batch.lists.find((l) => l.listId === id);
  let communities = state.communities;
  if (batch.communities.length > 0) {
    const next = new Map(communities);
    for (const c of batch.communities) {
      const known = next.get(c.communityId);
      // A field this response left out (null) keeps what an earlier one said.
      next.set(
        c.communityId,
        known === undefined
          ? c
          : {
              ...c,
              description: c.description ?? known.description,
              bannerUrl: c.bannerUrl ?? known.bannerUrl,
              members: c.members ?? known.members,
              topic: c.topic ?? known.topic,
              rules: c.rules ?? known.rules,
              joinPolicy: c.joinPolicy ?? known.joinPolicy,
              role: c.role ?? known.role,
            },
      );
    }
    communities = next;
  }
  // X agrees once it sends the role taken; a request stands until X makes them a member.
  const agreed = batch.communities.filter((c) => {
    const taken = state.membership.get(c.communityId);
    return (
      taken !== undefined &&
      (c.role === taken || (taken === "Requested" && c.role !== null && c.role !== "NonMember"))
    );
  });
  const membership =
    agreed.length === 0
      ? state.membership
      : new Map([...state.membership].filter(([id]) => !agreed.some((c) => c.communityId === id)));
  const homeTabs = batch.homeTabs;
  const pinned =
    homeTabs === null
      ? state.pinned
      : new Map(
          [...state.pinned].filter(
            ([id, on]) => homeTabs.some((t) => t.id === `community:${id}`) !== on,
          ),
        );
  // An edit takes its earlier versions' place in every list, whichever of X's answers names it.
  const latest = newestVersions(state.latest, batch.posts, posts);
  const merged: EngineState = {
    ...state,
    posts,
    latest,
    modules:
      batch.modules.length === 0
        ? state.modules
        : new Map([...state.modules, ...batch.modules.map((m) => [m.id, m] as const)]),
    tombstones,
    showSensitive: batch.showSensitive ?? state.showSensitive,
    users,
    asked,
    membership,
    pinned,
    listFollows: stillAsked(state.listFollows, (id) => said(id)?.following),
    listPins: stillAsked(state.listPins, (id) =>
      xPinned({ pinnedLists, homeTabs: homeTabs ?? state.homeTabs }, id, xLists.get(id)),
    ),
    pinnedLists,
    xLists,
    communities,
    communityAdmin: mergeAdmin(state.communityAdmin, batch),
    ...mergeQueues(state, batch),
    communityCreate:
      batch.communityCreate === undefined ? state.communityCreate : batch.communityCreate,
    prompts: promptsOf(state, batch),
    homeTabs: batch.homeTabs ?? pinTabs(state.homeTabs, toggled),
    followingSort:
      batch.op !== "HomeLatestTimeline"
        ? state.followingSort
        : batch.key === "popular"
          ? "Popular"
          : "Recent",
    latestSort: latestSortOf(batch) ?? state.latestSort,
    exploreTabs: batch.exploreTabs ?? state.exploreTabs,
    articles:
      batch.articles === undefined
        ? state.articles
        : new Map([...state.articles, ...batch.articles.map((a) => [a.postId, a] as const)]),
    inspiration: inspirationOf(batch) ?? state.inspiration,
    // X's nav names no user id; keep the one X's Viewer call gave for the same account.
    viewer:
      batch.viewer === null
        ? state.viewer
        : {
            ...batch.viewer,
            userId:
              batch.viewer.userId ??
              (state.viewer?.handle === batch.viewer.handle ? state.viewer.userId : null),
          },
    chatUnread:
      batch.chatUnread ??
      (batch.viewer !== null &&
      state.viewer !== null &&
      batch.viewer.handle.toLowerCase() !== state.viewer.handle.toLowerCase()
        ? 0
        : state.chatUnread),
    analytics:
      batch.analytics === undefined || batch.key === null
        ? state.analytics
        : new Map(state.analytics).set(batch.key, batch.analytics),
    knownFollowers:
      batch.knownFollowers === undefined || batch.key === null
        ? state.knownFollowers
        : new Map(state.knownFollowers).set(batch.key, {
            count: batch.knownFollowers,
            preview: batch.knownFollowerPreview ?? [],
          }),
    abouts:
      batch.about === undefined || batch.key === null
        ? state.abouts
        : new Map(state.abouts).set(batch.key, batch.about),
    accountAnalytics: mergeAccountAnalytics(state.accountAnalytics, batch),
    stories:
      batch.story === undefined || batch.key === null
        ? state.stories
        : new Map(state.stories).set(batch.key, batch.story),
    standings: batch.standings ?? state.standings,
    leaders: batch.leaders ?? state.leaders,
    claims: batch.claims === undefined ? state.claims : new Set(batch.claims),
    formatting: batch.formatting ?? state.formatting,
    bookmarkFolders: foldersOf(state.bookmarkFolders, batch),
    ...folderPost(state, batch),
    radar: mergeRadar(state.radar, batch),
    spaces:
      batch.spaces === undefined || batch.spaces.length === 0
        ? state.spaces
        : new Map([...state.spaces, ...batch.spaces.map((sp) => [sp.spaceId, sp] as const)]),
    spaceCaptions:
      batch.spaceCaptions === undefined || batch.key === null
        ? state.spaceCaptions
        : new Map(state.spaceCaptions).set(
            batch.key,
            mergeCaptions(state.spaceCaptions.get(batch.key) ?? [], batch.spaceCaptions),
          ),
    ...mergeSpaceList(state, batch),
    spaceStats:
      batch.spaceAnalytics?.kind === "space"
        ? new Map(state.spaceStats).set(
            batch.spaceAnalytics.space.spaceId,
            batch.spaceAnalytics.space,
          )
        : state.spaceStats,
    spacesUnavailable:
      batch.spaceUnavailable !== undefined
        ? new Set(state.spacesUnavailable).add(batch.spaceUnavailable)
        : batch.spaces?.some((sp) => state.spacesUnavailable.has(sp.spaceId)) === true
          ? new Set(
              [...state.spacesUnavailable].filter(
                (id) => !batch.spaces!.some((sp) => sp.spaceId === id),
              ),
            )
          : state.spacesUnavailable,
    xArticles: mergeXArticles(state.xArticles, batch),
    ...mergeLive(state, batch),
    ...mergeVideoAndPostStats(state, batch),
  };
  // Each version this answer made newest takes its earlier one's place, once.
  const swapped =
    latest === state.latest
      ? merged
      : [...latest]
          .filter(([oldId, newId]) => state.latest.get(oldId) !== newId)
          .reduce((s, [oldId, newId]) => swapVersion(s, oldId, newId), merged);
  const listed = surfacesOf(batch)
    .map((surface) => newestThread(surface, latest))
    .reduce(
      (state, surface) =>
        mergeInto(
          // Explore's, Inspiration's and Radar's first page is X's whole list again, so it replaces
          // ours; Home's waits behind a pill, which none of them draws.
          (surface.startsWith("explore:") ||
            surface.startsWith("inspiration:") ||
            surface.startsWith("radar:")) &&
            batch.cursor === null
            ? resetSurface(state, surface)
            : state,
          batch,
          surface,
        ),
      mergeGames(listWrite(swapped, batch), batch),
    );
  if (!/^Create(Note)?Tweet$/.test(batch.op)) return listed;
  // The response also carries the post it quotes, which stays where it was.
  const created = batch.posts.filter((p) => !batch.posts.some((q) => q.quotedId === p.postId));
  return created.reduce(placeCreated, listed);
}

/**
 * A recording's captions with a page X fetched: X pages them by playback time, around wherever the
 * user plays or seeks, so pages overlap and come in any order. One line per speaker and moment.
 */
function mergeCaptions(
  known: ReadonlyArray<EngineSpaceCaption>,
  page: ReadonlyArray<EngineSpaceCaption>,
): ReadonlyArray<EngineSpaceCaption> {
  const lines = new Map(known.map((c) => [`${c.at} ${c.periscopeId}`, c] as const));
  for (const c of page) lines.set(`${c.at} ${c.periscopeId}`, c);
  return [...lines.values()].toSorted((a, b) => a.at.localeCompare(b.at));
}

/**
 * What X told each Community's moderators, with this answer's: its fields over the last ones, and
 * the role X now gives the viewer wherever this answer names the Community.
 */
function mergeAdmin(
  admin: EngineState["communityAdmin"],
  batch: EngineBatch,
): EngineState["communityAdmin"] {
  const roles = batch.communities.filter((c) => c.role !== null && admin.has(c.communityId));
  if (batch.communityAdmin === undefined && roles.length === 0) return admin;
  const next = new Map(admin);
  for (const c of roles) next.set(c.communityId, { ...next.get(c.communityId)!, role: c.role! });
  for (const a of batch.communityAdmin ?? [])
    next.set(a.communityId, { ...next.get(a.communityId), ...a });
  return next;
}

/**
 * A Community's queues with this answer's: a first page of requests or cases is X's list now,
 * a later page joins it, and a decided request takes its place in the list.
 */
function mergeQueues(
  state: EngineState,
  batch: EngineBatch,
): Pick<EngineState, "joinRequests" | "reportCases" | "decided" | "queueMore" | "discounted"> {
  const page = <A>(
    known: ReadonlyArray<A> | undefined,
    fresh: ReadonlyArray<A>,
    id: (a: A) => string,
  ) => (batch.cursor === null || known === undefined ? fresh : join(known, fresh, id));
  const asked = batch.joinRequests;
  const cases = batch.reportCases;
  const known = asked === undefined ? undefined : state.joinRequests.get(asked.communityId);
  // Any page of X's list is X's word on what waits: one X lists as waiting again is undecided.
  const waiting = [
    ...(asked?.page === true
      ? asked.requests
          .filter((r) => r.state === "Pending")
          .map((r) => decisionKey(asked.communityId, "request", r.userId))
      : []),
    ...(cases !== undefined
      ? cases.cases.map((c) => decisionKey(cases.communityId, "post", c.postId))
      : []),
  ].filter((key) => state.decided.has(key));
  const more = [
    ...(asked?.page === true
      ? [[`request:${asked.communityId}`, asked.next !== null] as const]
      : []),
    ...(cases === undefined ? [] : [[`post:${cases.communityId}`, cases.next !== null] as const]),
  ];
  // X's own count, fresh, has every decision in it; a row X lists as waiting again counts again.
  const counted = (batch.communityAdmin ?? []).flatMap((a) => [
    ...(a.reported === undefined ? [] : [`post:${a.communityId}`]),
    ...(a.requests === undefined ? [] : [`request:${a.communityId}`]),
  ]);
  const discounted =
    counted.length === 0 && waiting.length === 0
      ? state.discounted
      : new Map(
          [...state.discounted]
            .filter(([group]) => !counted.includes(group))
            .map(([group, keys]) => [
              group,
              new Set([...keys].filter((k) => !waiting.includes(k))),
            ]),
        );
  return {
    discounted,
    queueMore: more.length === 0 ? state.queueMore : new Map([...state.queueMore, ...more]),
    decided:
      waiting.length === 0
        ? state.decided
        : new Map([...state.decided].filter(([key]) => !waiting.includes(key))),
    joinRequests:
      asked === undefined
        ? state.joinRequests
        : new Map(state.joinRequests).set(
            asked.communityId,
            asked.page
              ? page(known, asked.requests, (r) => r.userId)
              : (known ?? []).map((r) => asked.requests.find((d) => d.userId === r.userId) ?? r),
          ),
    reportCases:
      cases === undefined
        ? state.reportCases
        : new Map(state.reportCases).set(
            cases.communityId,
            page(state.reportCases.get(cases.communityId), cases.cases, (c) => c.postId),
          ),
  };
}

/** The user's Spaces with this page of X's: a first page starts the list, a later one adds to it. */
function mergeSpaceList(
  state: EngineState,
  batch: EngineBatch,
): Pick<EngineState, "spaceList" | "spaceMore"> {
  const { spaceList, spaceMore } = state;
  const page = batch.spaceAnalytics;
  if (page?.kind !== "list") return { spaceList, spaceMore };
  const before = page.first ? [] : (spaceList ?? []);
  // X lists a Space once, where it first listed it.
  const seen = new Set(before.map((s) => s.spaceId));
  return {
    spaceList: [...before, ...page.spaces.filter((s) => !seen.has(s.spaceId))],
    spaceMore: page.more,
  };
}

/** X's broadcasts with this answer's: X's first page starts the list, a later one adds to it. */
function mergeLive(
  state: EngineState,
  batch: EngineBatch,
): Pick<EngineState, "broadcastList" | "broadcastMore" | "broadcastStats" | "broadcastHours"> {
  const { broadcastList, broadcastMore, broadcastStats, broadcastHours } = state;
  const live = batch.liveAnalytics;
  const kept = { broadcastList, broadcastMore, broadcastStats, broadcastHours };
  if (live === undefined) return kept;
  if (live.kind === "list") {
    const before = live.first ? [] : (broadcastList ?? []);
    // X lists a broadcast once, where it first listed it.
    const seen = new Set(before.map((b) => b.broadcastId));
    return {
      ...kept,
      broadcastList: [...before, ...live.broadcasts.filter((b) => !seen.has(b.broadcastId))],
      broadcastMore: live.more,
    };
  }
  if (live.kind === "hours")
    return {
      ...kept,
      broadcastHours: new Map(broadcastHours).set(`${live.broadcastId}:${live.days}`, live),
    };
  return {
    ...kept,
    broadcastStats: new Map(broadcastStats).set(
      live.kind === "broadcast" ? live.broadcast.broadcastId : live.broadcastId,
      live.kind === "broadcast" ? live.broadcast : null,
    ),
  };
}

/** A video's or a post's page of X's analytics with this answer's part of it. */
function mergeVideoAndPostStats(
  state: EngineState,
  batch: EngineBatch,
): Pick<EngineState, "videoStats" | "videoPosts" | "postStats"> {
  const { videoStats, videoPosts, postStats } = state;
  const video = batch.videoAnalytics;
  const post = batch.postAnalytics;
  const stats = post === undefined ? undefined : postStats.get(post.postId);
  return {
    videoStats:
      video?.kind === "video"
        ? new Map(videoStats).set(video.video.mediaKey, video.video)
        : videoStats,
    videoPosts:
      video?.kind === "posts" ? new Map(videoPosts).set(video.mediaKey, video.posts) : videoPosts,
    postStats:
      post === undefined
        ? postStats
        : new Map(postStats).set(post.postId, {
            ...stats,
            ...(post.kind === "totals"
              ? { totals: post.metrics }
              : post.kind === "audience"
                ? { audience: post.rows }
                : { realtime: post.realtime }),
          }),
  };
}

/** What the user asked X for, per List, less what X's answer (`said`) now agrees with. */
function stillAsked(
  asked: ReadonlyMap<string, boolean>,
  said: (listId: string) => boolean | undefined,
): ReadonlyMap<string, boolean> {
  const left = [...asked].filter(([id, on]) => said(id) !== on);
  return left.length === asked.size ? asked : new Map(left);
}

/**
 * What the user's List writes change, which X's page shows from its own store and fetches nothing
 * for: a List made or followed goes first under Your Lists with its Pin; one unfollowed leaves Your
 * Lists, one deleted the Lists page, and either leaves Home's tabs, a pin still held with it.
 */
function listWrite(state: EngineState, batch: EngineBatch): EngineState {
  const written = batch.lists[0];
  if ((batch.op === "CreateList" || batch.op === "ListSubscribe") && written !== undefined) {
    const mine = {
      ...(state.xLists.get(written.listId) ?? written),
      group: "Your Lists",
      button: "pin" as const,
    };
    const ids = at(state.listIds, "lists").filter((id) => id !== mine.listId);
    const first = ids.findIndex((id) => state.xLists.get(id)?.group === "Your Lists");
    return {
      ...state,
      xLists: new Map(state.xLists).set(mine.listId, mine),
      listIds: set(
        state.listIds,
        "lists",
        ids.toSpliced(first === -1 ? ids.length : first, 0, mine.listId),
      ),
    };
  }
  const gone = batch.listDeleted ?? (batch.op === "ListUnsubscribe" ? written?.listId : undefined);
  if (gone === undefined) return state;
  const deleted = batch.listDeleted !== undefined;
  const xLists = new Map(state.xLists);
  if (deleted) xLists.delete(gone);
  // X keeps a List it suggests under Discover new Lists there.
  const off = deleted || state.xLists.get(gone)?.group === "Your Lists";
  const others = (held: ReadonlyMap<string, boolean>) =>
    new Map([...held].filter(([id]) => id !== gone));
  return {
    ...state,
    homeTabs: state.homeTabs.filter((t) => t.id !== `list:${gone}`),
    pinnedLists:
      state.pinnedLists === null
        ? null
        : new Set([...state.pinnedLists].filter((id) => id !== gone)),
    listPins: others(state.listPins),
    listFollows: deleted ? others(state.listFollows) : state.listFollows,
    xLists,
    listIds: off
      ? set(
          state.listIds,
          "lists",
          at(state.listIds, "lists").filter((id) => id !== gone),
        )
      : state.listIds,
  };
}

/**
 * Home's tabs after X's answer to a List pin or unpin: X adds a pinned List's tab last and drops an
 * unpinned one's, so a Home X serves from its cache shows the change before X sends its tabs again.
 */
function pinTabs(
  tabs: EngineState["homeTabs"],
  toggled: EngineList | undefined,
): EngineState["homeTabs"] {
  if (toggled?.pinned === undefined) return tabs;
  const id = `list:${toggled.listId}` as const;
  const rest = tabs.filter((t) => t.id !== id);
  return toggled.pinned ? [...rest, { id, label: toggled.name }] : rest;
}

/**
 * The user's profile after one of X's own saves: their header, the signed-in account and their
 * posts take what X saved, so every face and name of theirs follows before X sends them again.
 */
function saveProfile(
  state: EngineState,
  { userId, handle, ...saved }: EngineProfileSave,
): EngineState {
  const known = state.users.get(userId);
  const viewer = state.viewer;
  const posts = new Map(state.posts);
  for (const [id, p] of state.posts)
    if (p.author.userId === userId)
      posts.set(id, {
        ...p,
        avatarUrl: saved.avatarUrl ?? p.avatarUrl,
        author: { ...p.author, name: saved.name ?? p.author.name },
      });
  return {
    ...state,
    users:
      known === undefined ? state.users : new Map(state.users).set(userId, { ...known, ...saved }),
    viewer:
      viewer !== null &&
      (viewer.userId === userId || viewer.handle.toLowerCase() === handle.toLowerCase())
        ? {
            ...viewer,
            name: saved.name ?? viewer.name,
            avatarUrl: saved.avatarUrl ?? viewer.avatarUrl,
          }
        : viewer,
    posts,
    xLists: new Map(
      [...state.xLists].map(([id, l]) => [
        id,
        l.owner?.userId === userId
          ? {
              ...l,
              owner: {
                ...l.owner,
                name: saved.name ?? l.owner.name,
                avatarUrl: saved.avatarUrl ?? l.owner.avatarUrl,
              },
            }
          : l,
      ]),
    ),
  };
}

/**
 * The user's bookmark folders after what a response says of them. X's slice lists a folder it
 * just created, renamed, or put a post in or took one out of first; its first page is its whole
 * list again. Unknown stays unknown: a change alone never makes a partial list.
 */
function foldersOf(
  folders: EngineState["bookmarkFolders"],
  batch: EngineBatch,
): EngineState["bookmarkFolders"] {
  const change = batch.bookmarkFolders;
  if (change === undefined) return folders;
  if (change.kind === "list")
    return batch.cursor === null
      ? change.folders
      : join(folders ?? [], change.folders, (f) => f.folderId);
  if (folders === null) return null;
  if (change.kind === "deleted") return folders.filter((f) => f.folderId !== change.folderId);
  const id = change.kind === "saved" ? change.folder.folderId : change.folderId;
  const known = folders.find((f) => f.folderId === id);
  // A rename keeps the folder's picture, which X's answer need not repeat.
  const first =
    change.kind === "saved"
      ? { ...change.folder, imageUrl: change.folder.imageUrl ?? known?.imageUrl ?? null }
      : known;
  return first === undefined
    ? folders
    : [first, ...folders.filter((f) => f.folderId !== first.folderId)];
}

/**
 * A post X put in or took out of a folder: off that folder's list, or on top of it once X answered
 * for the folder (X adds it to the page it holds and fetches nothing). A folder X never answered
 * for waits for X's own first page of it.
 */
function folderPost(
  state: EngineState,
  batch: EngineBatch,
): Partial<Pick<EngineState, "lists" | "waiting">> {
  const change = batch.bookmarkFolders;
  if (change?.kind !== "post") return {};
  const surface = bookmarkFolderSurface(change.folderId);
  const list = at(state.lists, surface).filter((id) => id !== change.postId);
  return {
    lists: set(
      state.lists,
      surface,
      change.added && state.cursors[surface] !== undefined && state.posts.has(change.postId)
        ? [change.postId, ...list]
        : list,
    ),
    waiting: set(
      state.waiting,
      surface,
      at(state.waiting, surface).filter((id) => id !== change.postId),
    ),
  };
}

/** X's Radar as the engine read it (see `EngineBatch.radarQueries`). */
interface Radar {
  /** The queries' ids in X's order, once X listed them. */
  readonly list: ReadonlyArray<string> | null;
  readonly queries: ReadonlyMap<string, EngineRadarQuery>;
  /** How many queries X lets the account keep, once X said. */
  readonly limit: number | null;
  /** X's ranges and Radar Alerts for the account, once X said. */
  readonly config: EngineRadarConfig | null;
  /** Per query, X's daily post counts, oldest first. */
  readonly counts: ReadonlyMap<string, ReadonlyArray<EngineRadarCount>>;
}

/**
 * A response's Radar into the store. A query's days join what X sent before, as X asks again for
 * days it was still counting; an answer that names a newer day starts the days afresh.
 */
function mergeRadar(radar: Radar, batch: EngineBatch): Radar {
  const { key, radarQueries, radarCounts } = batch;
  if (
    radarQueries === undefined &&
    radarCounts === undefined &&
    batch.radarLimit === undefined &&
    batch.radarDeleted === undefined &&
    batch.radarUpdated === undefined
  )
    return radar;
  const queries = new Map(radar.queries);
  for (const q of radarQueries ?? []) queries.set(q.id, q);
  const updated = batch.radarUpdated;
  const known = updated === undefined ? undefined : queries.get(updated.id);
  if (updated !== undefined && known !== undefined) queries.set(known.id, { ...known, ...updated });
  let counts = radar.counts;
  if (radarCounts !== undefined && key !== null) {
    const known = radar.counts.get(key) ?? [];
    const last = known.at(-1)?.at ?? "";
    const days = new Map(radarCounts.some((d) => d.at > last) ? [] : known.map((d) => [d.at, d]));
    for (const d of radarCounts) if (d.count !== null || !days.has(d.at)) days.set(d.at, d);
    counts = new Map(counts).set(
      key,
      [...days.values()].toSorted((a, b) => a.at.localeCompare(b.at)),
    );
  }
  return {
    // X takes a deleted query off its list without asking for the list again.
    list:
      key === "radar" && radarQueries !== undefined
        ? radarQueries.map((q) => q.id)
        : (radar.list?.filter((id) => id !== batch.radarDeleted) ?? null),
    queries,
    limit: batch.radarLimit ?? radar.limit,
    config: batch.radarConfig ?? radar.config,
    counts,
  };
}

/** The user's own Articles on x.com, as X's Articles page listed and previewed them. */
interface XArticles {
  readonly byId: ReadonlyMap<string, EngineXArticle>;
  /** Each list's ids in X's order, once X listed it. */
  readonly Draft: ReadonlyArray<string> | null;
  readonly Published: ReadonlyArray<string> | null;
}

/** X's list replaces the one it names; a body X sent once stays when the list row comes without it. */
function mergeXArticles(known: XArticles, batch: EngineBatch): XArticles {
  const { xArticles, key } = batch;
  if (xArticles === undefined) return known;
  const byId = new Map(known.byId);
  for (const a of xArticles)
    byId.set(a.id, a.blocks === null ? { ...a, blocks: known.byId.get(a.id)?.blocks ?? null } : a);
  const ids = xArticles.map((a) => a.id);
  return {
    byId,
    Draft: key === "articles:Draft" ? ids : known.Draft,
    Published: key === "articles:Published" ? ids : known.Published,
  };
}

const keepTeam = (older: EngineGameTeam, newer: EngineGameTeam): EngineGameTeam => ({
  ...older,
  ...newer,
  ...(newer.teamId !== undefined
    ? { teamId: newer.teamId }
    : older.teamId !== undefined
      ? { teamId: older.teamId }
      : {}),
  abbreviation: newer.abbreviation ?? older.abbreviation,
  name: newer.name ?? older.name,
  points: newer.points ?? older.points,
  timeouts: newer.timeouts ?? older.timeouts,
  bonus: newer.bonus ?? older.bonus,
});

const STATUS_ORDER: Readonly<Record<string, number>> = {
  SCHEDULED: 0,
  IN_PROGRESS: 1,
  COMPLETED: 2,
};

/** Seconds into a period on a clock X counts down ("04:20" left), so later is larger. */
const countdown = (clock: string | null) => {
  const parts = /^(\d+):(\d+(?:\.\d+)?)$/.exec(clock ?? "");
  return parts === null ? null : -(Number(parts[1]) * 60 + Number(parts[2]));
};

/**
 * Where a game stands as one answer tells it, most significant first: its period, then the
 * half-inning and outs, or the clock. Null where the answer says nothing. A soccer minute runs on
 * across halves, so it needs no period. Only answers measured the same way compare.
 */
function gameProgress(g: EngineGame) {
  const mlb = g.mlbSituation;
  if (mlb !== undefined)
    return {
      by: "inning",
      at: [g.period, mlb.half === "TOP" ? 0 : 1, mlb.halfOver ? 3 : mlb.outs],
    } as const;
  if (g.soccerClock != null)
    return { by: "minute", at: [g.soccerClock.minute, g.soccerClock.stoppage ?? 0] } as const;
  return { by: "clock", at: [g.period, countdown(g.clock)] } as const;
}

/**
 * Whether X's answer `fresh` tells of an earlier moment than what the store holds. The first
 * part either side leaves out ends the comparison: an answer that cannot be placed counts as new.
 */
function isBehind(fresh: EngineGame, known: EngineGame) {
  const rank = (status: string | null) => (status === null ? undefined : STATUS_ORDER[status]);
  const [freshRank, knownRank] = [rank(fresh.status), rank(known.status)];
  if (freshRank !== undefined && knownRank !== undefined && freshRank !== knownRank)
    return freshRank < knownRank;
  const [a, b] = [gameProgress(fresh), gameProgress(known)];
  if (a.by !== b.by) return false;
  for (const [i, x] of a.at.entries()) {
    const y = b.at[i];
    if (x == null || y == null) return false;
    if (x !== y) return x < y;
  }
  return false;
}

export function nbaPregame(state: EngineState, game: EngineGame, now = Date.now()) {
  if (game.away.teamId === undefined || game.home.teamId === undefined) return null;
  const teams = `${game.away.teamId}:${game.home.teamId}`;
  const day = new Date(game.startsAt ?? now).toLocaleDateString("en-CA");
  const recent = state.nbaMatchups.get(`${teams}:${day}`);
  if (recent?.kind !== "recent") return null;
  if (recent.hasSeasonData) return recent;
  const season = state.nbaMatchups.get(`${teams}:${new Date(now).getFullYear() - 1}`);
  if (season?.kind !== "season") return recent;
  return {
    ...recent,
    away: { ...recent.away, seasonStats: season.away ?? recent.away.seasonStats },
    home: { ...recent.home, seasonStats: season.home ?? recent.home.seasonStats },
  };
}

/**
 * A response's games into the store, each field X left out (null) keeping what another answer
 * said: a live re-poll names only the score. An answer from earlier in the game only fills gaps.
 * A team's profile lists its schedule; X's scoreboard names each of its games' day.
 */
function mergeGames(state: EngineState, batch: EngineBatch): EngineState {
  const matchup = batch.nbaMatchup;
  if (matchup !== undefined && batch.key !== null) {
    const window = matchup.kind === "recent" ? matchup.day : matchup.year;
    return {
      ...state,
      nbaMatchups: new Map(state.nbaMatchups).set(`${batch.key}:${window}`, matchup),
    };
  }
  const fresh = batch.games ?? [];
  // X's schedule for a day without games: the day X shows is empty.
  if (fresh.length === 0)
    return batch.op === "NBASchedule" && batch.games !== undefined
      ? { ...state, nbaDay: [] }
      : state;
  const games = new Map(state.games);
  for (const g of fresh) {
    const key = gameKey(g.gameId, g.league);
    const known = games.get(key);
    if (known === undefined) {
      games.set(key, g);
      continue;
    }
    // X asks for a game's starting data and its live update at once; either can land last.
    const [older, newer] = isBehind(g, known) ? [g, known] : [known, g];
    games.set(key, {
      ...older,
      status: newer.status ?? older.status,
      startsAt: newer.startsAt ?? older.startsAt,
      away: keepTeam(older.away, newer.away),
      home: keepTeam(older.home, newer.home),
      period: newer.period ?? older.period,
      periodType: newer.periodType ?? older.periodType,
      clock: newer.clock ?? older.clock,
      halftime: newer.halftime ?? older.halftime,
      lastPlay: newer.lastPlay ?? older.lastPlay,
      lineScore: newer.lineScore ?? older.lineScore,
      boxScore: newer.boxScore ?? older.boxScore,
      ...(newer.mlbBoxScore === undefined ? {} : { mlbBoxScore: newer.mlbBoxScore }),
      ...(newer.mlbSituation === undefined ? {} : { mlbSituation: newer.mlbSituation }),
      ...(newer.mlbDecisions === undefined ? {} : { mlbDecisions: newer.mlbDecisions }),
      ...(newer.soccer === undefined ? {} : { soccer: newer.soccer }),
      ...(newer.soccerClock === undefined ? {} : { soccerClock: newer.soccerClock }),
      ...(newer.matchweek === undefined ? {} : { matchweek: newer.matchweek }),
      ...(newer.football === undefined ? {} : { football: newer.football }),
      ...(newer.footballSituation === undefined
        ? {}
        : { footballSituation: newer.footballSituation }),
      ...(newer.footballWeek === undefined ? {} : { footballWeek: newer.footballWeek }),
      venue: newer.venue ?? older.venue,
      broadcasts: newer.broadcasts ?? older.broadcasts,
      watchUrl: newer.watchUrl ?? older.watchUrl,
      odds: newer.odds ?? older.odds,
    });
  }
  const ids = fresh.map((g) => gameKey(g.gameId, g.league));
  // X's football strip is the game's season week, from every schedule window X fetched.
  const weekOf = (g: EngineGame) =>
    g.footballWeek === undefined
      ? null
      : `${g.league}:${g.footballWeek.season}:${g.footballWeek.week}`;
  const footballWeeks = new Set(
    batch.op === "NFLSchedule" || batch.op === "NCAAFBSchedule" ? fresh.map(weekOf) : [],
  );
  footballWeeks.delete(null);
  const weekGames = [...games.values()]
    .filter((g) => footballWeeks.has(weekOf(g)))
    // ISO starts sort as text; a game with no start goes last.
    .toSorted((a, b) => (a.startsAt ?? "~").localeCompare(b.startsAt ?? "~"));
  // X's soccer strip is the match's matchweek, not its day.
  const days =
    footballWeeks.size > 0
      ? weekGames.map(
          (g) =>
            [
              gameKey(g.gameId, g.league),
              weekGames
                .filter((w) => weekOf(w) === weekOf(g))
                .map((w) => gameKey(w.gameId, w.league)),
            ] as const,
        )
      : batch.op === "SoccerMatchweeks"
        ? fresh.map((g) => {
            const week = fresh.filter((other) => other.matchweek === g.matchweek);
            return [
              gameKey(g.gameId, g.league),
              week.map((w) => gameKey(w.gameId, w.league)),
            ] as const;
          })
        : batch.op === "NBASchedule" || batch.op === "NHLSchedule" || batch.op === "MLBSchedule"
          ? ids.map((id) => [id, ids] as const)
          : [];
  return {
    ...state,
    games,
    schedules:
      batch.op === "UserSportsProfile" && batch.key !== null
        ? new Map(state.schedules).set(batch.key, ids)
        : state.schedules,
    gameDays: days.length === 0 ? state.gameDays : new Map([...state.gameDays, ...days]),
    nbaDay: batch.op === "NBASchedule" ? ids : state.nbaDay,
  };
}

/**
 * X's prompt on each surface a response feeds: its first page sets it, or clears it once X lists
 * posts instead (the user subscribed). Later pages leave it.
 */
function promptsOf(state: EngineState, batch: EngineBatch): EngineState["prompts"] {
  if (batch.cursor !== null) return state.prompts;
  const surfaces = surfacesOf(batch).filter(
    (s) => batch.prompt !== undefined || state.prompts.has(s),
  );
  if (surfaces.length === 0) return state.prompts;
  const prompts = new Map(state.prompts);
  for (const s of surfaces)
    if (batch.prompt === undefined) prompts.delete(s);
    else prompts.set(s, batch.prompt);
  return prompts;
}

/**
 * The user's own new post, from X's composer response, where X shows it at once: a reply right
 * under the post it answers, whose reply count goes up by one; any other post on top of Home and
 * the user's profile. X's next page of those lists already holds it, so it never shows twice. An
 * edit already took its earlier versions' place (`newestVersions`).
 */
function placeCreated(state: EngineState, post: EnginePost): EngineState {
  if (post.edits.length > 1) return state;
  // A reply to an earlier version goes under the newest one.
  const parentId =
    post.replyToId === null ? null : (state.latest.get(post.replyToId) ?? post.replyToId);
  if (parentId === null) {
    const surfaces: ReadonlyArray<AnySurface> = [
      "forYou",
      "following",
      "following:popular",
      profileSurface("posts", post.author.userId),
    ];
    return {
      ...state,
      lists: surfaces.reduce(
        (lists, s) => set(lists, s, unique([post.postId, ...at(lists, s)])),
        state.lists,
      ),
      // Still on top once the pill shows what waited behind it.
      nextTop: surfaces.reduce(
        (next, s) =>
          at(next, s).length === 0 ? next : set(next, s, unique([post.postId, ...at(next, s)])),
        state.nextTop,
      ),
    };
  }
  const parent = state.posts.get(parentId);
  const posts =
    parent === undefined
      ? state.posts
      : new Map(state.posts).set(parentId, {
          ...parent,
          metrics: { ...parent.metrics, replies: parent.metrics.replies + 1 },
        });
  return {
    ...state,
    posts,
    // X shows it under the post whatever the reply order. A thread never opened here has nothing
    // to join; X's page brings the reply when it opens.
    lists: REPLY_SORTS.reduce((lists, sort) => {
      const surface = postSurface(parentId, sort);
      const list = at(lists, surface).filter((id) => id !== post.postId);
      const under = list.indexOf(parentId) + 1;
      return under === 0
        ? lists
        : set(lists, surface, [...list.slice(0, under), post.postId, ...list.slice(under)]);
    }, state.lists),
  };
}

/** One response into one surface's lists, by which page of it X fetched. */
function mergeInto(state: EngineState, batch: EngineBatch, surface: AnySurface): EngineState {
  const posts = state.posts;

  const seen = state.cursors[surface];
  const page =
    batch.cursor === null
      ? "first"
      : batch.cursor === seen?.top
        ? "top"
        : batch.cursor === seen?.bottom
          ? "bottom"
          : "unknown";
  const cursors = {
    ...state.cursors,
    [surface]: {
      top: page === "bottom" ? (seen?.top ?? null) : (batch.top ?? seen?.top ?? null),
      bottom: page === "top" ? (seen?.bottom ?? null) : (batch.bottom ?? seen?.bottom ?? null),
    },
  };

  const list = at(state.lists, surface);
  // X's own entry order; failing that, every post but the ones only quoted inside another.
  const quoted = new Set(batch.posts.flatMap((p) => (p.quotedId === null ? [] : [p.quotedId])));
  const sent = new Set([
    ...batch.posts.map((p) => p.postId),
    ...batch.modules.map((m) => m.id),
    ...(batch.tombstones ?? []).map((t) => t.id),
  ]);
  const known = new Set([...list, ...at(state.waiting, surface)]);
  // An edit takes its earlier versions' place: an answer still listing one (sent before the edit,
  // or from X's cache) lists the newest instead.
  const order = unique(
    (batch.order.length > 0
      ? batch.order.filter((id) => sent.has(id))
      : batch.posts.map((p) => p.postId).filter((id) => !quoted.has(id))
    ).map((id) => (state.tombstones.has(id) ? id : (state.latest.get(id) ?? id))),
  );
  const fresh = order.filter((id) => !known.has(id));
  const freshPosts = fresh.filter((id) => posts.has(id));
  const top = list.map((id) => posts.get(id)).find((p) => p !== undefined);
  const again = top !== undefined && (page === "top" || page === "first");
  // Modules only, while posts wait behind the pill: they wait too, placed among what will show.
  const staged =
    again && fresh.length > 0 && freshPosts.length === 0 && at(state.waiting, surface).length > 0;
  const newer =
    // A thread's newer replies join it at once, as X shows them.
    surface !== "post" &&
    !surface.startsWith("post:") &&
    top !== undefined &&
    ((freshPosts.length > 0 &&
      (again ||
        (page === "unknown" &&
          freshPosts.every((id) => posts.get(id)!.createdAt > top.createdAt)))) ||
      staged);

  // People, trends and notifications: a first page replaces, a newer page goes on top.
  const userIds = batch.people;
  // A profile's people page: X's first page replaces it even with nobody on it, as X lists it now.
  const people =
    userIds.length === 0 && !(page === "first" && FOLLOWERS_OPS[batch.op] !== undefined)
      ? state.people
      : set(
          state.people,
          surface,
          page === "first" ? userIds : join(at(state.people, surface), userIds, String),
        );
  const trends =
    batch.trends.length === 0 && !(surface.startsWith("explore:") && page === "first")
      ? state.trends
      : set(
          state.trends,
          surface,
          page === "first" ? batch.trends : [...at(state.trends, surface), ...batch.trends],
        );
  const listIdsNow = batch.lists.map((l) => l.listId);
  const listIds =
    listIdsNow.length === 0
      ? state.listIds
      : set(
          state.listIds,
          surface,
          page === "first" ? listIdsNow : join(at(state.listIds, surface), listIdsNow, String),
        );
  const communityIdsNow = batch.communities.map((c) => c.communityId);
  // The user's Communities replace the list on X's first page, even with none left.
  const communityIds =
    communityIdsNow.length === 0 && !(surface === "communities:mine" && page === "first")
      ? state.communityIds
      : set(
          state.communityIds,
          surface,
          page === "first"
            ? communityIdsNow
            : join(at(state.communityIds, surface), communityIdsNow, String),
        );
  const sections =
    batch.sections.length === 0
      ? state.sections
      : set(
          state.sections,
          surface,
          page === "first" ? batch.sections : [...at(state.sections, surface), ...batch.sections],
        );
  const notifications =
    batch.notifications.length === 0
      ? state.notifications
      : set(
          state.notifications,
          surface,
          page === "first"
            ? batch.notifications
            : join(
                at(state.notifications, surface),
                batch.notifications,
                (n) => n.id,
                page === "top",
              ),
        );

  const gifs =
    batch.gifs === undefined
      ? state.gifs
      : set(
          state.gifs,
          surface,
          page === "first" ? batch.gifs : join(at(state.gifs, surface), batch.gifs, (g) => g.id),
        );

  const entries = new Map(state.entries[surface] ?? []);
  const byId = new Map(batch.posts.map((p) => [p.postId, p]));
  for (const id of order) {
    const p = byId.get(id);
    if (p !== undefined)
      entries.set(id, {
        context: p.context,
        conversation: p.conversation,
        isPromoted: p.isPromoted,
      });
  }

  return {
    ...state,
    entries: { ...state.entries, [surface]: entries },
    cursors,
    // A page of newer replies on top leaves them; any other page of the thread says what X shows now.
    replyMore:
      batch.op !== "TweetDetail" || page === "top"
        ? state.replyMore
        : { ...state.replyMore, [surface]: batch.replyMore ?? [] },
    people,
    sections,
    listIds,
    communityIds,
    trends,
    // A stale capture may still list a dismissed trend; release it only once X agrees.
    hiddenTrends:
      surface.startsWith("explore:") && page === "first"
        ? set(
            state.hiddenTrends,
            surface,
            at(state.hiddenTrends, surface).filter((name) =>
              batch.trends.some((t) => t.name === name),
            ),
          )
        : state.hiddenTrends,
    notifications,
    gifs,
    lists: newer
      ? state.lists
      : set(
          state.lists,
          surface,
          again ? besideNeighbors(list, order, fresh) : [...list, ...fresh],
        ),
    waiting: newer
      ? set(state.waiting, surface, [...fresh, ...at(state.waiting, surface)])
      : state.waiting,
    nextTop: !newer
      ? state.nextTop
      : set(
          state.nextTop,
          surface,
          staged
            ? besideNeighbors(unique([...at(state.nextTop, surface), ...list]), order, fresh)
            : unique([...order, ...at(state.nextTop, surface)]),
        ),
  };
}

const unique = (ids: ReadonlyArray<string>) => [...new Set(ids)];

/**
 * X's top again with no new posts: a module it sent with them goes where X put it, before the
 * next listed id in X's order (or after the one before it), not at the list's end.
 */
function besideNeighbors(
  list: ReadonlyArray<string>,
  order: ReadonlyArray<string>,
  fresh: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const out = [...list];
  for (const id of fresh) {
    const i = order.indexOf(id);
    const next = order.slice(i + 1).find((x) => out.includes(x));
    const prev = order.slice(0, i).findLast((x) => out.includes(x));
    if (next !== undefined) out.splice(out.indexOf(next), 0, id);
    else if (prev !== undefined) out.splice(out.indexOf(prev) + 1, 0, id);
    else out.push(id);
  }
  return out;
}

/** Shows what waited behind the pill, on top in X's order. */
export const showWaiting = (state: EngineState, surface: AnySurface): EngineState => ({
  ...state,
  lists: set(
    state.lists,
    surface,
    unique([
      ...at(state.nextTop, surface),
      ...at(state.waiting, surface),
      ...at(state.lists, surface),
    ]),
  ),
  waiting: set(state.waiting, surface, []),
  nextTop: set(state.nextTop, surface, []),
});

/** A surface opened afresh: its order starts again from what X sends next. */
export const resetSurface = (state: EngineState, surface: AnySurface): EngineState => ({
  ...state,
  lists: set(state.lists, surface, []),
  waiting: set(state.waiting, surface, []),
  nextTop: set(state.nextTop, surface, []),
  people: set(state.people, surface, []),
  sections: set(state.sections, surface, []),
  listIds: set(state.listIds, surface, []),
  communityIds: set(state.communityIds, surface, []),
  trends: set(state.trends, surface, []),
  notifications: set(state.notifications, surface, []),
  gifs: set(state.gifs, surface, []),
  cursors: { ...state.cursors, [surface]: undefined },
  entries: { ...state.entries, [surface]: undefined },
});

/** A listed post as `surface` shows it: the shared post with that page's own `PostEntry`. */
export const postOn = (
  state: EngineState,
  surface: AnySurface,
  postId: string,
): EnginePost | undefined => {
  const post = state.posts.get(postId);
  const entry = state.entries[surface]?.get(postId);
  return post === undefined || entry === undefined ? post : { ...post, ...entry };
};

/** The viewer's role in a Community: "Requested" while X waits on its moderators. */
export type CommunityRole = "NonMember" | "Member" | "Moderator" | "Admin" | "Requested";

/** The viewer's role in a Community: what X took for their click, until X's capture agrees. */
export const communityRole = (state: EngineState, c: EngineCommunity) =>
  state.membership.get(c.communityId) ?? c.role;

/**
 * The viewer's role in a Community by id, X's Admin tools included, whose answer names no
 * Community. Null until X said.
 */
export const roleIn = (state: EngineState, communityId: string) =>
  state.membership.get(communityId) ??
  state.communityAdmin.get(communityId)?.role ??
  state.communities.get(communityId)?.role ??
  null;

/** Whether X gives the viewer its Admin tools: a Community's admins and moderators. */
export const moderates = (role: string | null) => role === "Admin" || role === "Moderator";

/** Where `decided` keeps X's decision on a Community's request (by person) or reported post. */
export const decisionKey = (communityId: string, kind: "request" | "post", id: string) =>
  `${kind}:${communityId}:${id}`;

/**
 * Keeps what X decided for the user's press in a queue (see `decided`), its row off X's count of
 * what waits there until X counts again (see `discounted`).
 */
export const decide = (
  state: EngineState,
  communityId: string,
  kind: "request" | "post",
  id: string,
  decision: string,
): EngineState => {
  const key = decisionKey(communityId, kind, id);
  const group = `${kind}:${communityId}`;
  return {
    ...state,
    decided: new Map(state.decided).set(key, decision),
    discounted: new Map(state.discounted).set(group, new Set(state.discounted.get(group)).add(key)),
  };
};

/** What waits on a Community's mods, by X's count less the rows X has decided since. */
export const waitingIn = (state: EngineState, communityId: string) => {
  const admin = state.communityAdmin.get(communityId);
  const less = (n: number, kind: "request" | "post") =>
    Math.max(0, n - (state.discounted.get(`${kind}:${communityId}`)?.size ?? 0));
  return {
    reported: less(admin?.reported ?? 0, "post"),
    requests: admin?.requests == null ? null : less(admin.requests, "request"),
  };
};

/** Forgets a Community's queues, for a full load of X's pages to list them afresh. */
export const forgetQueues = (state: EngineState, communityId: string): EngineState => {
  const drop = <A>(m: ReadonlyMap<string, A>) => new Map([...m].filter(([k]) => k !== communityId));
  return { ...state, joinRequests: drop(state.joinRequests), reportCases: drop(state.reportCases) };
};

/**
 * A request's state as X shows it: what X decided for the user's press, else X's list. X's
 * own answer to the press (its Approve or Deny) updates the list too.
 */
export const requestState = (state: EngineState, communityId: string, request: EngineJoinRequest) =>
  state.decided.get(decisionKey(communityId, "request", request.userId)) ?? request.state;

/** Keeps the role X took for the user's join, ask or leave (see `membership`). */
export const askMembership = (
  state: EngineState,
  communityId: string,
  role: CommunityRole,
): EngineState => ({ ...state, membership: new Map(state.membership).set(communityId, role) });

/** Whether a Community is pinned to Home: what X took for the user's click, until X's tabs agree. */
export const communityPinned = (state: EngineState, communityId: string) =>
  state.pinned.get(communityId) ?? state.homeTabs.some((t) => t.id === `community:${communityId}`);

/** Keeps a pin or unpin X took for the user's click (see `pinned`). */
export const askPin = (state: EngineState, communityId: string, on: boolean): EngineState => ({
  ...state,
  pinned: new Map(state.pinned).set(communityId, on),
});

/** Whether the user follows a List: what X took for their click, until X's answer agrees. */
export const listFollowing = (state: EngineState, list: EngineList) =>
  state.listFollows.get(list.listId) ?? list.following ?? false;

/**
 * Whether X has a List pinned, as its answers say: its own pinned Lists once known, else what X
 * said of the List, else whether Home's tabs list it.
 */
const xPinned = (
  s: Pick<EngineState, "pinnedLists" | "homeTabs">,
  listId: string,
  list: EngineList | undefined,
) =>
  s.pinnedLists?.has(listId) ?? list?.pinned ?? s.homeTabs.some((t) => t.id === `list:${listId}`);

/** Whether a List is pinned to Home: what X took for the user's click, until X's answer agrees. */
export const listPinned = (state: EngineState, list: EngineList) =>
  state.listPins.get(list.listId) ?? xPinned(state, list.listId, list);

/** Keeps a List follow or pin X took for the user's click (see `listFollows`). */
export const askList = (
  state: EngineState,
  listId: string,
  change: { readonly following: boolean } | { readonly pinned: boolean },
): EngineState =>
  "following" in change
    ? { ...state, listFollows: new Map(state.listFollows).set(listId, change.following) }
    : { ...state, listPins: new Map(state.listPins).set(listId, change.pinned) };

/** Whether the user follows someone: what they asked X for, until X's capture agrees. */
export const youFollow = (state: EngineState, user: EngineUser) =>
  state.asked.get(user.userId) ?? user.youFollow;

/** Keeps a follow or unfollow X took for the user's click (see `asked`); null: X's word again. */
export const askFollow = (
  state: EngineState,
  userId: string,
  following: boolean | null,
): EngineState => {
  const asked = new Map(state.asked);
  if (following === null) asked.delete(userId);
  else asked.set(userId, following);
  return { ...state, asked };
};

/** Hides a trend X took off `surface` for the user's click, or shows it again (X's Undo). */
export const hideTrend = (
  state: EngineState,
  surface: AnySurface,
  trend: EngineTrend,
  hidden: boolean,
  index: number,
): EngineState => {
  const name = trend.name;
  const list = at(state.trends, surface);
  const restore = !hidden && !list.some((t) => t.name === name);
  const names = at(state.hiddenTrends, surface).filter((n) => n !== name);
  return {
    ...state,
    hiddenTrends: set(state.hiddenTrends, surface, hidden ? [...names, name] : names),
    trends: restore
      ? set(state.trends, surface, [...list.slice(0, index), trend, ...list.slice(index)])
      : state.trends,
  };
};

/** The person behind a handle, once X has listed them or opened their profile. */
export const userByHandle = (state: EngineState, handle: string): EngineUser | undefined => {
  const h = handle.toLowerCase();
  for (const user of state.users.values()) if (user.handle === h) return user;
  return undefined;
};

let current = emptyEngine;
export const engineAtom = Atom.make(emptyEngine).pipe(Atom.keepAlive);

/** The account X's page is signed in as, once it has said; a screen re-renders only when it changes. */
export const viewerHandleAtom = Atom.make((get) => get(engineAtom).viewer?.handle ?? null);
export const chatUnreadAtom = Atom.make((get) => get(engineAtom).chatUnread);

/**
 * Whether X lets the account bold and italicize: X's claim for it (`FORMAT_CLAIM`) or X's composer
 * drawing it. Some accounts never get GetUserClaims, so neither yet means not;
 * a wrong yes still posts nothing, as the desktop refuses unless X's editor took the formatting.
 */
export const canFormatAtom = Atom.make((get) => {
  const { claims, formatting } = get(engineAtom);
  return claims?.has(FORMAT_CLAIM) === true || formatting === true;
});

/**
 * Whether X lets the account write longer posts: the same Premium gate as bold and italic, one
 * upsell for both on X. Null until X's claims or composer said.
 */
export const longPostsAtom = Atom.make((get): boolean | null => {
  const { claims, formatting } = get(engineAtom);
  if (claims?.has(FORMAT_CLAIM) === true || formatting === true) return true;
  return formatting === false || claims !== null ? false : null;
});

/** Engine fixtures dev replayed into the store, in a browser with no desktop (DevEngineReplay). */
export const engineReplayAtom = Atom.make<ReadonlyArray<string>>([]).pipe(Atom.keepAlive);

/** Applies a change to the one store and returns it, for `useAtomSet(engineAtom)`. */
export const updateEngine = (change: (state: EngineState) => EngineState) =>
  (current = change(current));

// The engine benchmark (apps/desktop/scripts/engine-bench.mjs) reads the store through DevTools,
// and empties a surface first so a check sees what X sends now, not what an earlier run left. In the
// desktop always: nightlies are benched as installed.
if (typeof window !== "undefined" && (import.meta.env.DEV || isElectron)) {
  Reflect.set(window, "__xtendEngine", () => current);
  Reflect.set(window, "__xtendEngineReset", (surface: AnySurface) =>
    updateEngine((s) => resetSurface(s, surface)),
  );
}

/** The engine's post in the shape the reply and save calls take. */
export const toXPost = (p: EnginePost): XPost => ({
  postId: p.postId,
  url: `https://x.com/${p.author.handle}/status/${p.postId}`,
  text: p.text,
  createdAt: p.createdAt,
  lang: null,
  isReply: p.isReply,
  isRepost: p.isRepost,
  hasMedia: p.hasMedia,
  hasLink: p.hasLink,
  author: {
    userId: p.author.userId,
    handle: p.author.handle,
    name: p.author.name,
    followers: p.author.followers,
    verified: p.author.verified,
    avatarUrl: p.avatarUrl,
  },
  metrics: p.metrics,
});
