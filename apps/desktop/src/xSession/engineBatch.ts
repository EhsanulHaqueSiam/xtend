import type {
  EngineAbout,
  EngineAccountAnalytics,
  EngineActiveFollowers,
  EngineAudienceRow,
  EngineArticle,
  EngineArticleBlock,
  EngineXArticle,
  EngineRecord,
  EngineBatch,
  EngineBirthday,
  EngineBookmarkFolder,
  EngineBoxPlayer,
  EngineBoxSide,
  EngineBroadcastCounts,
  EngineBroadcastRow,
  EngineBroadcastViews,
  EngineCard,
  EngineCommunity,
  EngineCommunityAdmin,
  EngineEntities,
  EngineJoinRequest,
  EngineRange,
  EngineExploreTab,
  EngineFolderChange,
  EngineGame,
  EngineGameOdds,
  EngineGameTeam,
  EngineGif,
  EngineHomeTab,
  EngineLink,
  EngineList,
  EngineMedia,
  EngineMlbBoxSide,
  EngineMlbDecision,
  EngineMlbSituation,
  EngineModule,
  EngineNbaMatchup,
  EngineNbaMatchupSide,
  EngineNotification,
  EngineOddsMarket,
  EngineOddsSide,
  EnginePeopleSection,
  EnginePoll,
  EnginePost,
  EnginePrompt,
  EngineReplyMore,
  EngineRadarCount,
  EngineRadarQuery,
  EngineReportCase,
  EngineFootballPlayer,
  EngineFootballSide,
  EngineFootballTeamGroup,
  EngineSoccerPlayer,
  EngineSoccerSide,
  EngineSpace,
  EngineSensitive,
  EngineSpacePerson,
  EngineStatLine,
  EngineTombstone,
  EngineTrend,
  EngineUser,
  EngineViewer,
  TextStyle,
} from "@xtend/contracts";

import {
  asCount,
  asString,
  isRecord,
  type Json,
  readCreatedTweet,
  readPost,
  type WalkContext,
  walkTweets,
  X_HANDLE,
  X_ID,
  xDateToIso,
} from "./normalizeGraphql.ts";

/**
 * Turns one X GraphQL response into what Xtend's own X screens draw: posts with everything X
 * shows on them, and the people, trends, notifications, Lists and tabs around them. Like the
 * observation normalizer, it reads by shape rather than by path and yields nothing for shapes it
 * does not know.
 */

const record = (value: unknown): Json => (isRecord(value) ? value : {});
const asNumber = (value: unknown) => (typeof value === "number" ? value : 0);
const result = (value: unknown) => record(record(value).result);
const arr = (value: unknown): ReadonlyArray<unknown> => (Array.isArray(value) ? value : []);

function readMedia(item: unknown): EngineMedia | undefined {
  if (!isRecord(item)) return undefined;
  const url = asString(item.media_url_https);
  if (url === undefined) return undefined;
  const kind = item.type === "video" ? "video" : item.type === "animated_gif" ? "gif" : "photo";
  const variants = arr(record(item.video_info).variants).filter(isRecord);
  // The highest-bitrate mp4; X also lists an HLS playlist, which a plain <video> cannot play.
  const best = variants
    .filter((v) => v.content_type === "video/mp4")
    .sort((a, b) => asNumber(b.bitrate) - asNumber(a.bitrate))[0];
  const size = record(item.original_info);
  return {
    kind,
    url,
    videoUrl: best === undefined ? null : (asString(best.url) ?? null),
    width: asNumber(size.width),
    height: asNumber(size.height),
    durationMs: asCount(record(item.video_info).duration_millis),
    altText: asString(item.ext_alt_text) ?? null,
  };
}

/** A card's binding values by key: `{ key, value: { string_value | image_value | boolean_value } }`. */
function bindings(card: Json): ReadonlyMap<string, Json> {
  return new Map(
    arr(record(card.legacy).binding_values).flatMap((b) =>
      isRecord(b) && typeof b.key === "string" ? [[b.key, record(b.value)] as const] : [],
    ),
  );
}

const POLL = /^poll\dchoice/;

function readPoll(card: Json): EnginePoll | null {
  if (!POLL.test(asString(record(card.legacy).name) ?? "")) return null;
  const b = bindings(card);
  const choices = [1, 2, 3, 4].flatMap((n) => {
    const label = asString(b.get(`choice${n}_label`)?.string_value);
    return label === undefined
      ? []
      : [{ label, votes: asCount(b.get(`choice${n}_count`)?.string_value) ?? 0 }];
  });
  if (choices.length === 0) return null;
  const voted = asCount(b.get("selected_choice")?.string_value);
  return {
    choices,
    endsAt: xDateToIso(b.get("end_datetime_utc")?.string_value) ?? null,
    final: b.get("counts_are_final")?.boolean_value === true,
    voted: voted === null || voted === 0 ? null : voted,
  };
}

/** X's card for a Space (`<id>:audiospace`); its `id` binding is the Space's. */
const SPACE_CARD = /:audiospace$/;
const SPACE_ID = /^[A-Za-z0-9]{8,20}$/;

function readSpaceCard(tweet: Json): string | undefined {
  const card = record(tweet.card);
  if (!SPACE_CARD.test(asString(record(card.legacy).name) ?? "")) return undefined;
  const id = asString(bindings(card).get("id")?.string_value);
  return id !== undefined && SPACE_ID.test(id) ? id : undefined;
}

const imageOf = (value: Json | undefined) => asString(record(value?.image_value).url) ?? null;

function readCard(
  tweet: Json,
  links: ReadonlyArray<Omit<EngineLink, "indices">>,
): EngineCard | null {
  const article = result(record(tweet.article).article_results);
  const articleId = asString(article.rest_id);
  if (articleId !== undefined && X_ID.test(articleId)) {
    return {
      kind: "article",
      url: `https://x.com/i/article/${articleId}`,
      title: asString(article.title) ?? "",
      domain: null,
      description: asString(article.preview_text) ?? null,
      imageUrl: asString(record(record(article.cover_media).media_info).original_img_url) ?? null,
    };
  }
  const card = record(tweet.card);
  const name = asString(record(card.legacy).name) ?? "";
  if (name === "" || POLL.test(name) || SPACE_CARD.test(name)) return null;
  const b = bindings(card);
  if (name === "unified_card") return readUnifiedCard(b.get("unified_card")?.string_value);
  const title = asString(b.get("title")?.string_value);
  if (title === undefined) return null;
  // card_url is the t.co X put in the text; the post's own entities say where it really goes.
  const short = asString(b.get("card_url")?.string_value) ?? "";
  return {
    kind: "link",
    url: links.find((l) => l.url === short)?.expanded ?? short,
    title,
    domain:
      asString(b.get("vanity_url")?.string_value) ??
      asString(b.get("domain")?.string_value) ??
      null,
    description: asString(b.get("description")?.string_value) ?? null,
    imageUrl:
      imageOf(b.get("photo_image_full_size_large")) ??
      imageOf(b.get("summary_photo_image_large")) ??
      imageOf(b.get("thumbnail_image_large")) ??
      imageOf(b.get("thumbnail_image")),
  };
}

/** X's newer cards: a JSON string of components (details, media) pointing at a destination. */
function readUnifiedCard(raw: unknown): EngineCard | null {
  let card: Json;
  try {
    card = record(JSON.parse(typeof raw === "string" ? raw : ""));
  } catch {
    return null;
  }
  const components = Object.values(record(card.component_objects)).filter(isRecord);
  const details = record(components.find((c) => c.type === "details")?.data);
  const title = asString(record(details.title).content);
  if (title === undefined) return null;
  const destination = record(record(card.destination_objects)[asString(details.destination) ?? ""]);
  const urlData = record(record(destination.data).url_data);
  const media = Object.values(record(card.media_entities)).find(isRecord);
  const url = asString(urlData.url);
  if (url === undefined) return null;
  return {
    kind: "link",
    url,
    title,
    domain: asString(record(details.subtitle).content) ?? asString(urlData.vanity) ?? null,
    description: null,
    imageUrl: asString(media?.media_url_https) ?? null,
  };
}

/**
 * An X Article's body, which X sends only on its reader page: the Draft.js blocks of its
 * `content_state`, each block's entities resolved to links, the Article's own images (by media id)
 * and Markdown. An entity of another kind leaves its block's text as it is.
 */
function readArticle(tweet: Json): EngineArticle | undefined {
  const postId = asString(tweet.rest_id);
  const blocks = readArticleBlocks(result(record(tweet.article).article_results));
  if (postId === undefined || !X_ID.test(postId) || blocks === undefined) return undefined;
  return { postId, blocks };
}

/** An Article's `content_state` as blocks (see `readArticle`); undefined when X sent no body. */
function readArticleBlocks(article: Json): Array<EngineArticleBlock> | undefined {
  const state = record(article.content_state);
  if (!Array.isArray(state.blocks)) return undefined;
  const images = new Map(
    arr(article.media_entities).flatMap((m) => {
      const id = asString(record(m).media_id);
      const info = record(record(m).media_info);
      const url = asString(info.original_img_url);
      return id === undefined || url === undefined
        ? []
        : [
            [
              id,
              {
                url,
                width: asNumber(info.original_img_width),
                height: asNumber(info.original_img_height),
              },
            ] as const,
          ];
    }),
  );
  // X sends the entity map as a list of `{ key, value }`.
  const entities = new Map(
    arr(state.entityMap).flatMap((e) => {
      const key = record(e).key;
      return typeof key === "string" || typeof key === "number"
        ? [[String(key), record(record(e).value)] as const]
        : [];
    }),
  );
  const span = (r: Json) => ({ offset: asNumber(r.offset), length: asNumber(r.length) });
  return state.blocks.filter(isRecord).map((block, i): EngineArticleBlock => {
    const used = arr(block.entityRanges).flatMap((r) => {
      const entity = entities.get(String(record(r).key));
      return entity === undefined ? [] : [{ range: record(r), entity, data: record(entity.data) }];
    });
    return {
      key: asString(block.key) ?? String(i),
      type: asString(block.type) ?? "unstyled",
      text: asString(block.text) ?? "",
      styles: arr(block.inlineStyleRanges).flatMap((r) => {
        const style = asString(record(r).style);
        return style === undefined ? [] : [{ ...span(record(r)), style }];
      }),
      links: used.flatMap(({ range, entity, data }) => {
        const url = asString(data.url);
        return entity.type === "LINK" && url !== undefined && /^https?:\/\//i.test(url)
          ? [{ ...span(range), url }]
          : [];
      }),
      images: used.flatMap(({ entity, data }) =>
        entity.type === "MEDIA"
          ? arr(data.mediaItems).flatMap((i) => images.get(asString(record(i).mediaId) ?? "") ?? [])
          : [],
      ),
      markdown:
        used.flatMap(({ entity, data }) =>
          entity.type === "MARKDOWN" ? (asString(data.markdown) ?? []) : [],
        )[0] ?? null,
    };
  });
}

/**
 * The user's own Articles from X's Articles page (bundle.TwitterArticles): its Drafts or Published
 * list (ArticleEntitiesSlice), or the one Article its preview loads with its body
 * (ArticleEntityResultByRestId).
 */
function readXArticles(op: string, data: Json): { readonly xArticles?: Array<EngineXArticle> } {
  const found =
    op === "ArticleEntitiesSlice"
      ? arr(record(result(data.user).articles_article_mixer_slice).items).map((i) =>
          result(record(i).article_entity_results),
        )
      : op === "ArticleEntityResultByRestId"
        ? [result(data.article_result_by_rest_id)]
        : null;
  if (found === null) return {};
  return {
    xArticles: found.flatMap((a): Array<EngineXArticle> => {
      const id = asString(a.rest_id);
      if (id === undefined || !X_ID.test(id)) return [];
      const lifecycle = record(a.lifecycle_state);
      const modified =
        asNumber(lifecycle.modified_at_secs) || asNumber(record(a.metadata).modified_at_secs);
      const postId = asString(result(record(a.metadata).tweet_results).rest_id);
      return [
        {
          id,
          title: asString(a.title) ?? "",
          preview: asString(a.preview_text) ?? "",
          lifecycle: lifecycle.lifecycle === "Published" ? "Published" : "Draft",
          modifiedAt: modified > 0 ? new Date(modified * 1000).toISOString() : null,
          postId: postId !== undefined && X_ID.test(postId) ? postId : null,
          coverUrl: asString(record(record(a.cover_media).media_info).original_img_url) ?? null,
          blocks: readArticleBlocks(a) ?? null,
        },
      ];
    }),
  };
}

/** A post's entities as X lists them: a long post's live with its full text in note_tweet. */
function entitySource(tweet: Json, legacy: Json): Json {
  const note = result(record(tweet.note_tweet).note_tweet_results);
  return isRecord(note.entity_set) ? note.entity_set : record(legacy.entities);
}

function readLinks(source: Json): ReadonlyArray<Omit<EngineLink, "indices">> {
  return arr(source.urls).flatMap((u) => {
    const url = asString(record(u).url);
    const expanded = asString(record(u).expanded_url);
    const display = asString(record(u).display_url);
    return url === undefined || expanded === undefined
      ? []
      : [{ url, expanded, display: display ?? expanded }];
  });
}

/**
 * Where each entity sits in the shown text, found by its own text in order: X's indices count
 * code points in the raw text, which the shown text has trimmed and unescaped. One the shown text
 * no longer holds (a "Replying to" handle, a link drawn as the card) has no place.
 */
function readEntities(
  source: Json,
  links: ReadonlyArray<Omit<EngineLink, "indices">>,
  text: string,
): EngineEntities {
  const lower = text.toLowerCase();
  const place = (needles: ReadonlyArray<string>) => {
    let from = 0;
    return needles.map((needle): EngineRange | null => {
      const at = lower.indexOf(needle.toLowerCase(), from);
      if (at === -1) return null;
      from = at + needle.length;
      return [at, at + needle.length];
    });
  };
  const found = (items: ReadonlyArray<unknown>, field: string, mark: string) => {
    const names = items.flatMap((i) => asString(record(i)[field]) ?? []);
    const at = place(names.map((n) => mark + n));
    return names.flatMap((name, i) => {
      const indices = at[i];
      return indices === null || indices === undefined ? [] : [{ name, indices }];
    });
  };
  const linkAt = place(links.map((l) => l.url));
  return {
    urls: links.map((l, i) => ({ ...l, indices: linkAt[i] ?? null })),
    mentions: found(arr(source.user_mentions), "screen_name", "@").map(({ name, indices }) => ({
      handle: name.toLowerCase(),
      indices,
    })),
    hashtags: found(arr(source.hashtags), "text", "#").map(({ name, indices }) => ({
      tag: name,
      indices,
    })),
    cashtags: found(arr(source.symbols), "text", "$").map(({ name, indices }) => ({
      tag: name,
      indices,
    })),
  };
}

/** The post's edit history: every version's id, oldest first, and what X still allows. */
function readEdits(tweet: Json) {
  const control = record(tweet.edit_control);
  const chain = isRecord(control.edit_control_initial) ? control.edit_control_initial : control;
  const until = asString(chain.editable_until_msecs);
  return {
    edits: arr(chain.edit_tweet_ids).flatMap((id) =>
      typeof id === "string" && X_ID.test(id) ? [id] : [],
    ),
    editsRemaining: asCount(chain.edits_remaining),
    editableUntil:
      until !== undefined && /^\d+$/.test(until) ? new Date(Number(until)).toISOString() : null,
  };
}

/**
 * The handles X moves out of a reply's text into "Replying to": mentions that start before the
 * displayed range.
 */
function readReplyingTo(legacy: Json): ReadonlyArray<string> {
  const start = asNumber(arr(legacy.display_text_range)[0]);
  return arr(record(legacy.entities).user_mentions).flatMap((m) => {
    const handle = asString(record(m).screen_name);
    const at = asNumber(arr(record(m).indices)[0] ?? Infinity);
    return handle !== undefined && X_HANDLE.test(handle) && at < start
      ? [handle.toLowerCase()]
      : [];
  });
}

/**
 * The text as X shows it: without the leading "@a @b " X draws as "Replying to", and without the
 * trailing t.co links X draws as the media, the quote or the card.
 */
function shownText(text: string, replyingTo: ReadonlyArray<string>, hidden: ReadonlySet<string>) {
  let shown = text;
  if (replyingTo.length > 0) {
    const names = new Set(replyingTo);
    for (;;) {
      const lead = /^@([A-Za-z0-9_]{1,15})\s*/.exec(shown);
      if (lead === null || !names.has(lead[1]!.toLowerCase())) break;
      shown = shown.slice(lead[0].length);
    }
  }
  for (;;) {
    const tail = /\s*(https:\/\/t\.co\/\w+)\s*$/.exec(shown);
    if (tail === null || !hidden.has(tail[1]!)) break;
    shown = shown.slice(0, tail.index);
  }
  return shown;
}

/** X's names for the categories an author flags their media with, in X's order. */
const WARNINGS = [
  ["adult_content", "Nudity"],
  ["graphic_violence", "Violence"],
  ["other", "Sensitive content"],
] as const;

/**
 * X's cover over a post's media (sensitive-media-warnings in X's web client): the categories
 * the author flagged on any of it, else X's own interstitial, else X's `possibly_sensitive`.
 * Only media is covered, so a post without any has none.
 */
function readSensitive(
  tweet: Json,
  legacy: Json,
  media: ReadonlyArray<unknown>,
): EngineSensitive | undefined {
  if (media.length === 0) return undefined;
  const names = WARNINGS.flatMap(([key, name]) =>
    media.some((m) => {
      const warning = record(m).sensitive_media_warning ?? record(m).ext_sensitive_media_warning;
      return record(warning)[key] === true;
    })
      ? [name]
      : [],
  );
  if (names.length > 0)
    return {
      title: `Content warning: ${names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`}`,
      text: "The post author flagged this post as showing sensitive content.",
    };
  const blur = record(record(tweet.mediaVisibilityResults).blurred_image_interstitial);
  const title = asString(record(blur.title).text) ?? asString(blur.title);
  const text = asString(record(blur.text).text) ?? asString(blur.text);
  if (title !== undefined || text !== undefined) return { title: title ?? "", text: text ?? "" };
  return legacy.possibly_sensitive === true
    ? { title: "Content warning:", text: "The following may contain sensitive material" }
    : undefined;
}

/** X's words for a post it answers as TweetUnavailable, by its reason (X's unavailable-message). */
const UNAVAILABLE: Readonly<Record<string, string>> = {
  Bounced: "This post violated the X Rules.",
  BounceDeleted: "This post violated the X Rules.",
  ExclusiveTweet: "This post is only available to Subscribers.",
  NsfwLoggedOut: "Log in to view this post.",
  NsfwViewerHasNoStatedAge: "This post may contain sensitive content.",
  NsfwViewerIsUnderage: "This post may contain sensitive content.",
  PremiumTweet: "This post is only available to Subscribers.",
  Protected: "This post is from a protected account.",
  Suspended: "This post is from a suspended account.",
};
const NOT_AVAILABLE = "This post is unavailable.";

/** A tombstone's words from X's rich text, with its "Learn more" link when X sends one. */
function tombstoneText(
  richText: Json,
  reveal: string | null = null,
  fallback = NOT_AVAILABLE,
): Omit<EngineTombstone, "id"> {
  const text = asString(richText.text) || fallback;
  for (const entity of arr(richText.entities)) {
    const { fromIndex: from, toIndex: to, ref } = record(entity);
    const url = asString(record(ref).url);
    if (
      url?.startsWith("https://") &&
      typeof from === "number" &&
      Number.isInteger(from) &&
      typeof to === "number" &&
      Number.isInteger(to) &&
      from >= 0 &&
      to > from &&
      to <= text.length
    )
      return { text, link: { range: [from, to], url }, reveal };
  }
  return { text, link: null, reveal };
}

/** X's row for a post result it sends in a post's place: a TweetTombstone or a TweetUnavailable. */
function resultTombstone(value: Json): Omit<EngineTombstone, "id"> | undefined {
  if (value.__typename === "TweetTombstone")
    return tombstoneText(record(record(value.tombstone).text));
  if (value.__typename === "TweetUnavailable") {
    const reason = asString(value.reason) ?? "";
    return {
      text: Object.hasOwn(UNAVAILABLE, reason) ? UNAVAILABLE[reason]! : NOT_AVAILABLE,
      link: null,
      reveal: null,
    };
  }
  return undefined;
}

/**
 * X's row for a timeline entry (or a module's item) in a post's place: its result unavailable,
 * X's own TimelineTombstone, or X's notice over the whole post with its View. Named by the post
 * id in X's entry id (`tweet-<id>`, `…-tweet-<id>`), else the entry id.
 */
function entryTombstone(entry: Json): EngineTombstone | undefined {
  const entryId = asString(entry.entryId);
  if (entryId === undefined) return undefined;
  const content = record(record(entry.content).itemContent ?? record(entry.item).itemContent);
  const entryPostId = /(?:^|-)tweet-(\d{1,25})$/.exec(entryId)?.[1] ?? entryId;
  if (content.itemType === "TimelineTombstone") {
    // X draws a NonCompliant one as the post itself.
    if (content.tombstoneDisplayType === "NonCompliant") return undefined;
    const info = record(content.tombstoneInfo);
    const nestedId = listedId(record(content.tombstonedTweet));
    const reveal =
      nestedId === undefined ? null : asString(record(info.richRevealText).text) || null;
    return {
      id: nestedId ?? entryPostId,
      ...tombstoneText(record(info.richText), reveal, asString(info.text) || NOT_AVAILABLE),
    };
  }
  if (content.itemType !== "TimelineTweet") return undefined;
  const value = result(content.tweet_results);
  const gone = resultTombstone(value);
  if (gone !== undefined) return { id: entryPostId, ...gone };
  const notice = record(value.tweetInterstitial);
  const postId = listedId(content);
  if (notice.displayType !== "EntireTweet" || postId === undefined) return undefined;
  return {
    id: postId,
    ...tombstoneText(record(notice.text), asString(record(notice.revealText).text) || null),
  };
}

function directTombstone(op: string, variables: Json, body: Json): EngineTombstone | undefined {
  if (op !== "TweetDetail" && op !== "TweetResultByRestId") return undefined;
  if (variables.cursor) return undefined;
  const id = asString(variables.focalTweetId ?? variables.tweetId);
  if (id === undefined || !X_ID.test(id)) return undefined;
  const gone = resultTombstone(result(record(body.data).tweetResult));
  if (gone !== undefined) return { id, ...gone };
  // StatusNotFound is X's explicit answer for a missing TweetDetail.
  const errors = arr(body.errors);
  return errors.length === 1 && record(errors[0]).code === 144
    ? { id, text: NOT_AVAILABLE, link: null, reveal: null }
    : undefined;
}

function readEnginePost(
  tweet: Json,
  promoted: boolean,
  context: WalkContext | null,
): EnginePost | undefined {
  const legacy = record(tweet.legacy);
  // A repost wrapper is skipped: the original nests inside it and is read in its place.
  if (isRecord(legacy.retweeted_status_result)) return undefined;
  const post = readPost(tweet, promoted);
  if (post === undefined) return undefined;
  const user = result(record(tweet.core).user_results);
  const extended = record(legacy.extended_entities);
  const mediaItems = arr(extended.media);
  const source = entitySource(tweet, legacy);
  const links = readLinks(source);
  const card = readCard(tweet, links);
  const space = readSpaceCard(tweet);
  const replyingTo = readReplyingTo(legacy);
  const hidden = new Set(
    [
      ...mediaItems.map((m) => asString(record(m).url)),
      asString(record(legacy.quoted_status_permalink).url),
      ...(card === null ? [] : links.filter((l) => l.expanded === card.url).map((l) => l.url)),
      asString(bindings(record(tweet.card)).get("card_url")?.string_value),
    ].filter((u) => u !== undefined),
  );
  const text = shownText(post.text, replyingTo, hidden);
  const styles = readStyles(tweet, post.text, text);
  const edits = readEdits(tweet);
  const sensitive = readSensitive(tweet, legacy, mediaItems);
  const quotedGone = resultTombstone(result(tweet.quoted_status_result));
  return {
    ...(styles.length === 0 ? {} : { styles }),
    translation: readTranslation(tweet, replyingTo, hidden),
    ...post,
    text,
    avatarUrl:
      asString(record(user.avatar).image_url) ??
      asString(record(user.legacy).profile_image_url_https) ??
      null,
    media: mediaItems.flatMap((m) => readMedia(m) ?? []),
    quotedId: asString(legacy.quoted_status_id_str) ?? null,
    replyToId: asString(legacy.in_reply_to_status_id_str) ?? null,
    replyingTo,
    entities: readEntities(source, links, text),
    card,
    poll: readPoll(record(tweet.card)),
    note: asString(record(record(tweet.birdwatch_pivot).subtitle).text) ?? null,
    context,
    liked: legacy.favorited === true,
    reposted: legacy.retweeted === true,
    bookmarked: legacy.bookmarked === true,
    // Filled in by the batch, which sees the timeline's modules.
    conversation: null,
    ...edits,
    ...readEditText(tweet, legacy, edits.editsRemaining, { text, styles }),
    aiGenerated:
      record(record(tweet.content_disclosure).ai_generated_disclosure).has_ai_generated_media ===
      true,
    ...(space === undefined ? {} : { spaceId: space }),
    ...(sensitive === undefined ? {} : { sensitive }),
    ...(quotedGone === undefined
      ? {}
      : { quotedUnavailable: { text: quotedGone.text, link: quotedGone.link } }),
  };
}

/**
 * A long post's bold and italic (X's `richtext_tags`), moved onto the shown text: X counts them in
 * UTF-16 units of the whole text, which the shown text may start into ("Replying to" handles).
 */
function readStyles(tweet: Json, full: string, shown: string): ReadonlyArray<TextStyle> {
  const lead = Math.max(0, full.indexOf(shown));
  return arr(
    record(result(record(tweet.note_tweet).note_tweet_results).richtext).richtext_tags,
  ).flatMap((tag) => {
    const from = asNumber(record(tag).from_index) - lead;
    const to = Math.min(asNumber(record(tag).to_index) - lead, shown.length);
    return arr(record(tag).richtext_types).flatMap((style) =>
      (style === "Bold" || style === "Italic") && Math.max(0, from) < to
        ? [{ start: Math.max(0, from), end: to, style }]
        : [],
    );
  });
}

/**
 * What X's Edit post fills its composer with (loader.TweetCurationActionMenu): a long post's whole
 * note, else the text in X's display range, link and media links expanded, bold and italic moved
 * with them. Only while X allows an edit, and only where it differs from the shown text.
 */
function readEditText(
  tweet: Json,
  legacy: Json,
  editsRemaining: number | null,
  shown: { readonly text: string; readonly styles: ReadonlyArray<TextStyle> },
): Pick<EnginePost, "edit"> {
  if (editsRemaining === null || editsRemaining <= 0) return {};
  const note = asString(result(record(tweet.note_tweet).note_tweet_results).text);
  const range = arr(legacy.display_text_range);
  // X's display range counts code points of the text X sent, before it is unescaped.
  let text = (
    note ??
    [...(asString(legacy.full_text) ?? "")]
      .slice(asNumber(range[0]), asNumber(range[1]) || undefined)
      .join("")
  )
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
  let styles = note === undefined ? [] : readStyles(tweet, text, text);
  const media = arr(record(legacy.extended_entities).media);
  for (const link of [...arr(entitySource(tweet, legacy).urls), ...media]) {
    const url = asString(record(link).url);
    const expanded = asString(record(link).expanded_url);
    const at = url === undefined ? -1 : text.indexOf(url);
    if (url === undefined || expanded === undefined || at === -1) continue;
    const end = at + url.length;
    const move = (i: number) => (i >= end ? i + expanded.length - url.length : i);
    text = text.slice(0, at) + expanded + text.slice(end);
    styles = styles.map((s) => ({ ...s, start: move(s.start), end: move(s.end) }));
  }
  const same = text === shown.text && JSON.stringify(styles) === JSON.stringify(shown.styles);
  return same ? {} : { edit: { text, styles } };
}

/** X's Grok translation of a post, trimmed the way the original's text is. */
function readTranslation(
  tweet: Json,
  replyingTo: ReadonlyArray<string>,
  hidden: ReadonlySet<string>,
): EnginePost["translation"] {
  const data = record(record(tweet.grok_translated_post_with_availability).data);
  const translated = asString(data.translation);
  const from = asString(data.source_language);
  if (translated === undefined || translated === "" || from === undefined) return null;
  const source = record(data.entities);
  const text = shownText(translated, replyingTo, hidden);
  return { text, entities: readEntities(source, readLinks(source), text), from };
}

/** Posts as Xtend's own X screens draw them, in the response's order. */
const renderPostsFromGraphql = (body: unknown): ReadonlyArray<EnginePost> =>
  walkTweets(body, readEnginePost);

function readAffiliate(label: Json): EngineUser["affiliate"] {
  const name = asString(label.description);
  if (name === undefined) return null;
  const url = asString(record(label.url).url);
  return {
    name,
    badgeUrl: asString(record(label.badge).url) ?? null,
    url: url?.startsWith("https://") === true ? url : null,
  };
}

/** A person in either of X's user shapes: the older `legacy` block or the 2026 split fields. */
function readUser(value: unknown): EngineUser | undefined {
  const user = record(value);
  const legacy = record(user.legacy);
  const core = record(user.core);
  const userId = asString(user.rest_id);
  const handle = asString(core.screen_name) ?? asString(legacy.screen_name);
  if (userId === undefined || !X_ID.test(userId) || handle === undefined || !X_HANDLE.test(handle))
    return undefined;
  const counts = record(user.relationship_counts);
  const tweets = record(user.tweet_counts);
  const perspective = record(user.relationship_perspectives);
  const bio = record(user.profile_bio);
  const site = [
    ...arr(record(record(bio.entities).url).urls),
    ...arr(record(record(legacy.entities).url).urls),
  ].map(record)[0];
  const siteUrl = asString(site?.expanded_url);
  const pinned = arr(record(user.pinned_items).tweet_ids_str ?? legacy.pinned_tweet_ids_str);
  const privacy = record(user.privacy);
  const flag = (a: unknown, b: unknown) => (typeof a === "boolean" ? a : b === true);
  const canMessage = record(user.dm_permissions).can_dm ?? legacy.can_dm;
  return {
    userId,
    handle: handle.toLowerCase(),
    name: asString(core.name) ?? asString(legacy.name) ?? handle,
    avatarUrl:
      asString(record(user.avatar).image_url) ?? asString(legacy.profile_image_url_https) ?? null,
    bannerUrl:
      asString(record(user.banner).image_url) ?? asString(legacy.profile_banner_url) ?? null,
    bio: asString(bio.description) ?? asString(legacy.description) ?? "",
    location: asString(record(user.location).location) ?? asString(legacy.location) ?? null,
    website:
      siteUrl === undefined
        ? null
        : { url: siteUrl, display: asString(site?.display_url) ?? siteUrl },
    joinedAt: xDateToIso(core.created_at ?? legacy.created_at) ?? null,
    followers: asCount(counts.followers) ?? asCount(legacy.followers_count),
    following: asCount(counts.following) ?? asCount(legacy.friends_count),
    posts: asCount(tweets.tweets) ?? asCount(legacy.statuses_count),
    verified:
      user.is_blue_verified === true ||
      record(user.verification).verified === true ||
      legacy.verified === true,
    isProtected: flag(privacy.protected, legacy.protected),
    youFollow: flag(perspective.following, legacy.following),
    followsYou: flag(perspective.followed_by, legacy.followed_by),
    pinnedPostId: asString(pinned[0]) ?? null,
    verifiedType:
      asString(record(user.verification).verified_type) ?? asString(legacy.verified_type) ?? null,
    avatarShape: asString(user.profile_image_shape) ?? "Circle",
    affiliate: readAffiliate(record(record(user.affiliates_highlighted_label).label)),
    // X's word that the creator offers Subscriptions, only where this response says it.
    ...(typeof user.super_follow_eligible === "boolean"
      ? { offersSubscriptions: user.super_follow_eligible }
      : {}),
    ...(typeof user.super_following === "boolean" ? { subscribed: user.super_following } : {}),
    ...(typeof canMessage === "boolean" ? { canMessage } : {}),
  };
}

function readBirthday(value: unknown): EngineBirthday | null {
  const birthdate = record(value);
  const { day, month, year } = birthdate;
  if (typeof month !== "number" || !Number.isInteger(month) || month < 1 || month > 12) return null;
  const fullYear =
    typeof year === "number" && Number.isInteger(year) && year >= 1000 && year <= 9999
      ? year
      : null;
  const lastDay = new Date(Date.UTC(fullYear ?? 2000, month, 0)).getUTCDate();
  if (typeof day !== "number" || !Number.isInteger(day) || day < 1 || day > lastDay) return null;
  return {
    day,
    month,
    year: fullYear,
    visibility: asString(birthdate.visibility) ?? null,
    yearVisibility: asString(birthdate.year_visibility) ?? null,
  };
}

const miniUser = (value: unknown) => {
  const u = readUser(value);
  return u === undefined
    ? []
    : [{ userId: u.userId, handle: u.handle, name: u.name, avatarUrl: u.avatarUrl }];
};

/** X's app links (twitter://search/?query=...) as the x.com page they open. */
function trendUrl(raw: string | undefined, name: string): string {
  const fallback = `https://x.com/search?q=${encodeURIComponent(name)}`;
  if (raw === undefined) return fallback;
  if (raw.startsWith("https://")) return raw;
  const search = /^twitter:\/\/search\/?\?(.*)$/.exec(raw);
  if (search !== null) {
    const q = new URLSearchParams(search[1]).get("query");
    return q === null
      ? fallback
      : `https://x.com/search?q=${encodeURIComponent(q)}&src=trend_click`;
  }
  const trending = /^twitter:\/\/trending\/(\d{1,25})$/.exec(raw);
  if (trending !== null) return `https://x.com/i/trending/${trending[1]}`;
  const event = /^twitter:\/\/events\/timeline\/(\d{1,25})$/.exec(raw);
  return event === null ? fallback : `https://x.com/i/events/${event[1]}`;
}

function readTrend(item: Json, group: string | null): EngineTrend | undefined {
  const name = asString(item.name);
  if (name === undefined) return undefined;
  const meta = record(item.trend_metadata);
  const social = record(item.social_context);
  return {
    name,
    context: asString(meta.domain_context) ?? asString(social.text) ?? null,
    url: trendUrl(asString(record(item.trend_url).url) ?? asString(record(meta.url).url), name),
    images: arr(social.contextImageUrls).filter((u) => typeof u === "string"),
    group,
  };
}

/** X's event row (TimelineEventSummary): its title, and the event page its link opens. */
function readExploreEvent(item: Json, group: string | null): EngineTrend | undefined {
  const name = asString(item.title);
  if (name === undefined) return undefined;
  return {
    kind: "event",
    name,
    context: asString(item.supporting_text) ?? asString(item.time_string) ?? null,
    url: trendUrl(asString(record(item.url).url), name),
    images: [],
    group,
  };
}

/** The post a timeline entry lists: a repost's original, as the posts walk reads it. */
function listedId(itemContent: Json): string | undefined {
  // A post with limited visibility nests in a wrapper of its own.
  const unwrap = (r: Json) => (isRecord(r.tweet) ? r.tweet : r);
  const tweet = unwrap(result(itemContent.tweet_results));
  const original = unwrap(result(record(tweet.legacy).retweeted_status_result));
  const id = asString(original.rest_id) ?? asString(tweet.rest_id);
  return id !== undefined && X_ID.test(id) ? id : undefined;
}

const tweetId = (value: unknown) => {
  const r = result(record(value).tweet_results);
  const id = asString(r.rest_id) ?? asString(record(r.tweet).rest_id);
  return id !== undefined && X_ID.test(id) ? [id] : [];
};

function readNotification(item: Json): EngineNotification | undefined {
  const id = asString(item.id);
  if (id === undefined) return undefined;
  const template = record(item.template);
  const ts = asString(item.timestamp_ms);
  return {
    id,
    kind: "event",
    icon: asString(item.notification_icon) ?? "",
    text: asString(record(item.rich_message).text) ?? "",
    // X sends the time as an ISO string under a name that promises milliseconds.
    at:
      ts === undefined
        ? null
        : /^\d+$/.test(ts)
          ? new Date(Number(ts)).toISOString()
          : (xDateToIso(ts) ?? null),
    users: arr(template.from_users).flatMap((u) => miniUser(record(record(u).user_results).result)),
    postIds: arr(template.target_objects).flatMap(tweetId),
  };
}

function readList(item: Json, group: string | null): EngineList | undefined {
  // X's Pinned Lists tiles repeat Lists it also lists under Your Lists, each with its Pin.
  if (item.displayType === "ListTile") return undefined;
  const list = record(item.list);
  const listId = asString(list.id_str);
  const name = asString(list.name);
  if (listId === undefined || !X_ID.test(listId) || name === undefined) return undefined;
  const banner = (m: unknown) =>
    asString(record(record(m).media_info).original_img_url) ?? undefined;
  return {
    listId,
    name,
    description: asString(list.description) ?? "",
    members: asCount(list.member_count),
    followers: asCount(list.subscriber_count),
    isPrivate: list.mode === "Private",
    bannerUrl: banner(list.custom_banner_media) ?? banner(list.default_banner_media) ?? null,
    owner: miniUser(record(list.user_results).result)[0] ?? null,
    group,
    ...(typeof list.following === "boolean" ? { following: list.following } : {}),
    ...(typeof list.pinning === "boolean" ? { pinned: list.pinning } : {}),
    // X's row: ListWithPin on Your Lists, ListWithSubscribe on Discover new Lists.
    ...(item.displayType === "ListWithPin"
      ? { button: "pin" as const }
      : item.displayType === "ListWithSubscribe"
        ? { button: "follow" as const }
        : {}),
  };
}

/**
 * The List one of X's List writes answers with (bundle.UserLists' calls), as the write leaves it:
 * X's own code counts a Follow, Unfollow, Pin or Unpin that answered with the List as taken.
 */
function readListWrite(op: string, data: Json): EngineList | undefined {
  switch (op) {
    case "CreateList":
    case "UpdateList":
    case "ListAddMember":
    case "ListRemoveMember":
    case "EditListBanner":
    case "DeleteListBanner":
      return readList({ list: data.list }, null);
    case "ListSubscribe": {
      const list = readList({ list: data.list_subscribe_v3 }, null);
      return list && { ...list, following: true };
    }
    // X takes a List the user unfollows off Home's pinned tabs too.
    case "ListUnsubscribe": {
      const list = readList({ list: data.list }, null);
      return list && { ...list, following: false, pinned: false };
    }
    case "PinTimeline":
    case "UnpinTimeline": {
      const pinned = record(
        record(op === "PinTimeline" ? data.pin_timeline : data.unpin_timeline)
          .updated_pinned_timeline,
      );
      const list =
        pinned.__typename === "ListPinnedTimeline"
          ? readList({ list: pinned.list }, null)
          : undefined;
      return list && { ...list, pinned: op === "PinTimeline" };
    }
    default:
      return undefined;
  }
}

/**
 * A Community in any of X's shapes for it: a carousel tile (name and banner), a card or its own
 * page (counts, rules, the viewer's role). A post's bare community reference names none of it.
 */
function readCommunity(value: Json): EngineCommunity | undefined {
  const communityId = asString(value.id_str) ?? asString(value.rest_id);
  const name = asString(value.name);
  if (communityId === undefined || !X_ID.test(communityId) || name === undefined) return undefined;
  const banner = (m: unknown) => asString(record(record(m).media_info).original_img_url);
  const rules = Array.isArray(value.rules)
    ? value.rules.flatMap((r) => {
        const rule = asString(record(r).name);
        return rule === undefined
          ? []
          : [{ name: rule, description: asString(record(r).description) ?? "" }];
      })
    : null;
  return {
    communityId,
    name,
    description: asString(value.description) ?? null,
    bannerUrl: banner(value.custom_banner_media) ?? banner(value.default_banner_media) ?? null,
    members: asCount(value.member_count),
    topic: asString(record(value.primary_community_topic).topic_name) ?? null,
    rules,
    joinPolicy: asString(value.join_policy) ?? null,
    role: asString(value.role) ?? null,
  };
}

/**
 * What a Community's moderators see of it, from any of X's shapes that carry some: its page
 * (CommunityQuery's counts), X's Admin tools (which alias its id `communityId` and name it not),
 * and X's own fetch of it for its settings. Undefined when the node carries none of it.
 */
function readCommunityAdmin(value: Json): EngineCommunityAdmin | undefined {
  const communityId =
    asString(value.rest_id) ?? asString(value.id_str) ?? asString(value.communityId);
  if (communityId === undefined || !X_ID.test(communityId)) return undefined;
  const moderation = record(value.moderation);
  const requests = record(value.join_requests_result);
  const actions = record(value.actions);
  const spotlight = record(actions.community_spotlight_setup_action_result);
  const deletion = asString(record(actions.delete_action_result).__typename);
  const reported = asCount(moderation.tweet_case_count ?? moderation.count);
  const tags = Array.isArray(value.search_tags) ? value.search_tags : undefined;
  const admin: EngineCommunityAdmin = {
    communityId,
    // Elsewhere the Community itself carries the role (`EngineCommunity.role`).
    ...(typeof value.role === "string" && value.name === undefined ? { role: value.role } : {}),
    ...(reported === null ? {} : { reported }),
    // X lists Member requests only for a Community whose answer is CommunityJoinRequests.
    ...(typeof requests.__typename !== "string"
      ? {}
      : {
          requests:
            requests.__typename === "CommunityJoinRequests"
              ? (asCount(requests.pending_join_request_count) ?? 0)
              : null,
        }),
    // X's own row: a personal account's deeplink is X's switch to a professional profile.
    ...(typeof spotlight.__typename !== "string"
      ? {}
      : {
          spotlight:
            spotlight.__typename !== "CommunitySpotlightSetupActionShow"
              ? null
              : /flow_name=convert_to_professional/.test(asString(spotlight.deeplink) ?? "")
                ? "/i/flow/convert_to_professional"
                : "/settings/professional_profile/profile_spotlight",
        }),
    ...(typeof value.question === "string" || value.question === null
      ? { question: value.question || null }
      : {}),
    ...(tags === undefined
      ? {}
      : { searchTags: tags.filter((t): t is string => typeof t === "string") }),
    ...(typeof value.is_nsfw === "boolean" ? { nsfw: value.is_nsfw } : {}),
    ...(deletion === undefined ? {} : { deletable: deletion === "CommunityDeleteAction" }),
  };
  return Object.keys(admin).length > 1 ? admin : undefined;
}

/** X's Create a new Community (CommunitiesCreateButtonQuery): X draws it for these answers only. */
function readCommunityCreate(op: string, data: Json) {
  if (op !== "CommunitiesCreateButtonQuery") return {};
  const action = record(record(data.viewer ?? data.viewer_v2).create_community_action_result);
  if (typeof action.__typename !== "string") return {};
  return {
    communityCreate:
      action.__typename !== "CommunityCreateActionUnavailable"
        ? ("create" as const)
        : action.reason === "NotVerified"
          ? ("verify" as const)
          : null,
  };
}

/** X's own account, which files X's automatic reports (Auto Report by X) in a Community. */
const X_ACCOUNT = "783214";

/** One of X's CommunityJoinRequests: who asks, their answer, and what was decided. */
function readJoinRequest(item: Json, decided?: string): EngineJoinRequest | undefined {
  const user = result(record(item.user_relationship).user_results);
  const userId = asString(user.rest_id);
  if (userId === undefined || !X_ID.test(userId)) return undefined;
  const seen = record(user.relationship_perspectives);
  return {
    userId,
    answer: asString(item.answer)?.trim() || null,
    at: isoOf(item.created_at) ?? null,
    state: asString(item.state) ?? decided ?? "Pending",
    blocking: seen.blocking === true,
    muting: seen.muting === true,
  };
}

/** One of X's Reported posts: the post, its count, and the rule each report named. */
function readReportCase(item: Json): ReadonlyArray<EngineReportCase> {
  const tweet = result(item.tweet_results);
  const postId =
    asString(item.tweet_id_str) ?? asString(tweet.rest_id) ?? asString(record(tweet.tweet).rest_id);
  if (postId === undefined || !X_ID.test(postId)) return [];
  const reports = arr(record(item.reports_slice).items).filter(isRecord);
  const reporter = (r: Json) =>
    asString(result(record(r.reporter_relationship).user_results).rest_id);
  return [
    {
      postId,
      reports: asCount(item.report_count) ?? reports.length,
      at: isoOf(item.report_created_at_max) ?? null,
      byX: reports.some((r) => reporter(r) === X_ACCOUNT),
      rules: reports.flatMap((r) => asString(record(r.rule).name) ?? []),
    },
  ];
}

/**
 * A Community's moderation queues as X's pages read them (bundle.Communities): Member requests
 * (MemberRequests_Query), the request X's Approve or Deny decided, and Reported posts.
 */
function readModeration(op: string, variables: Json, data: Json) {
  const communityId = asString(variables.communityId);
  if (communityId === undefined || !X_ID.test(communityId)) return {};
  if (op === "MemberRequests_Query") {
    const slice = record(
      record(result(data.communityResults).join_requests_result).pending_join_requests_slice,
    );
    if (!Array.isArray(slice.items)) return {};
    const requests = slice.items.filter(isRecord).flatMap((i) => readJoinRequest(i) ?? []);
    const next = asString(record(slice.slice_info).next_cursor) || null;
    return { joinRequests: { communityId, page: true, requests, next } };
  }
  const decision =
    op === "actions_approveMemberRequest_Mutation"
      ? { answer: data.community_join_request_approve, state: "Approved" }
      : op === "actions_denyMemberRequest_Mutation"
        ? { answer: data.community_join_request_deny, state: "Denied" }
        : undefined;
  if (decision !== undefined) {
    const answer = record(decision.answer);
    const request =
      answer.__typename === "CommunityJoinRequest"
        ? readJoinRequest(answer, decision.state)
        : undefined;
    return request === undefined
      ? {}
      : { joinRequests: { communityId, page: false, requests: [request], next: null } };
  }
  if (op === "CommunityModerationTweetCasesSlice") {
    const slice = record(record(result(data.communityResults).moderation).tweet_cases_slice);
    if (!Array.isArray(slice.items)) return {};
    return {
      reportCases: {
        communityId,
        cases: slice.items.filter(isRecord).flatMap(readReportCase),
        next: asString(record(slice.slice_info).next_cursor) || null,
      },
    };
  }
  return {};
}

/**
 * A module of people under X's own header (a Community's Moderators, its Members), with where its
 * footer's "Show more" goes. X links there on twitter.com; the engine lives on x.com.
 */
function readSection(entry: Json): EnginePeopleSection | undefined {
  const content = record(entry.content);
  const title = asString(record(content.header).text);
  if (typeof entry.entryId !== "string" || title === undefined) return undefined;
  const items = arr(content.items).map((i) => record(record(record(i).item).itemContent));
  if (items.length === 0 || items.some((i) => i.itemType !== "TimelineUser")) return undefined;
  const link = asString(record(record(content.footer).landingUrl).url);
  return {
    title,
    userIds: items.flatMap((i) => readUser(record(i.user_results).result)?.userId ?? []),
    link: link?.replace(/^https:\/\/(www\.)?twitter\.com\//, "https://x.com/") ?? null,
  };
}

const flag = (value: unknown) => (typeof value === "boolean" ? value : null);

const sportsDate = (value: unknown) => {
  const ms = asCount(value);
  if (ms === null || ms === 0) return null;
  const date = new Date(ms);
  return Number.isFinite(date.getTime()) ? date : null;
};

/**
 * An NBA game in any of X's shapes for it: a card in a team's schedule, a game on the day's
 * scoreboard, or the game's own hydrate and live calls, whose re-polls carry only the score and
 * the plays since the last one.
 */
function readGame(game: Json): EngineGame | undefined {
  const gameId = asString(game.rest_id);
  if (gameId === undefined || !X_ID.test(gameId)) return undefined;
  const live = record(game.live);
  const summary = record(game.summary);
  const side = (at: "away" | "home"): EngineGameTeam => {
    const team = record(summary[at]);
    const teamId = asString(record(team.team).rest_id);
    return {
      ...(teamId !== undefined && X_ID.test(teamId) ? { teamId } : {}),
      abbreviation: asString(team.abbreviation) ?? null,
      name: asString(team.name) ?? null,
      points: asCount(live[`${at}_points`]) ?? asCount(team.points),
      timeouts: asCount(live[`${at}_timeouts`]),
      bonus: flag(live[`${at}_bonus`]),
    };
  };
  // The newest play by X's sequence, a millisecond count sent as a string.
  const last = arr(record(game.plays).periods)
    .flatMap((p) => arr(record(p).plays))
    .filter(isRecord)
    .reduce<Json | undefined>(
      (newest, play) =>
        newest === undefined || Number(play.sequence) >= Number(newest.sequence) ? play : newest,
      undefined,
    );
  const description = asString(last?.description);
  return {
    gameId,
    status: asString(live.status) ?? asString(summary.status) ?? null,
    startsAt: sportsDate(summary.scheduled_ms)?.toISOString() ?? null,
    away: side("away"),
    home: side("home"),
    period: asCount(live.quarter) ?? asCount(summary.quarter),
    periodType: asString(live.period_type) ?? asString(summary.period_type) ?? null,
    clock: asString(live.clock) ?? asString(summary.clock) ?? null,
    halftime: flag(live.halftime),
    lastPlay: description === undefined ? null : { kind: asString(last?.kind) ?? "", description },
    ...readGameDetail(game),
    odds: null,
  };
}

const NHL_GAME_CALLS = /^(NHLGameHydrate|NHLLiveGame|NHLGameOdds|NHLSchedule)$/;
const MLB_GAME_CALLS = /^(MLBGameHydrate|MLBLiveGame|MLBGameOdds|MLBSchedule)$/;

function readNhlGame(game: Json, gameId: string): EngineGame {
  const summary = record(game.summary);
  const live = record(game.live);
  const line = record(game.line_score);
  const box = record(game.boxscore);
  const side = (at: "away" | "home"): EngineGameTeam => {
    const team = record(summary[at]);
    const shots =
      asCount(record(line[at]).shots) ?? asCount(live[`${at}_shots`]) ?? asCount(team.shots);
    return {
      abbreviation: asString(team.abbreviation) ?? null,
      name: asString(team.name) ?? null,
      points: asCount(live[`${at}_goals`]) ?? asCount(team.goals),
      ...(shots === null ? {} : { shots }),
      timeouts: null,
      bonus: null,
    };
  };
  return {
    ...unknownGame(gameId),
    ...readGameInfo(game),
    league: "nhl",
    status: asString(live.status) ?? asString(summary.status) ?? null,
    startsAt: sportsDate(summary.scheduled_ms)?.toISOString() ?? null,
    away: side("away"),
    home: side("home"),
    period: asCount(live.period) ?? asCount(summary.period),
    periodType: asString(live.period_type) ?? asString(summary.period_type) ?? null,
    clock: asString(live.clock) ?? asString(summary.clock) ?? null,
    lineScore: readGamePeriods(line.periods, "goals"),
    boxScore:
      isRecord(box.away) && isRecord(box.home)
        ? { away: readBoxSide(box.away, "skaters"), home: readBoxSide(box.home, "skaters") }
        : null,
  };
}

function readNhlGames(op: string, variables: Json, data: Json): ReadonlyArray<EngineGame> {
  if (op === "NHLSchedule")
    return arr(record(data.nhl_schedule).games).flatMap((value) => {
      const game = record(value);
      const id = asString(game.rest_id);
      return id !== undefined && X_ID.test(id) ? [readNhlGame(game, id)] : [];
    });
  const id = asString(variables.rest_id);
  if (id === undefined || !X_ID.test(id)) return [];
  const game = record(data.nhl_game);
  if (game.rest_id != null && game.rest_id !== id) return [];
  if (op === "NHLGameOdds") {
    const odds = readOdds(game.betting_odds_v2);
    return odds === null ? [] : [{ ...unknownGame(id), league: "nhl", odds }];
  }
  return [game.summary, game.live, game.line_score, game.boxscore].some(isRecord)
    ? [readNhlGame(game, id)]
    : [];
}

function readMlbSituation(live: Json): EngineMlbSituation | undefined {
  const outs = asCount(live.outs);
  const halfOver = live.half_over === true || (outs !== null && outs >= 3);
  const lastPlay = record(live.last_play);
  const lastInning = asCount(lastPlay.inning);
  const useLast = halfOver && lastInning !== null && lastPlay.half != null;
  const inning = useLast ? lastInning : asCount(live.inning);
  const half = useLast ? lastPlay.half : live.half;
  if (inning === null || inning < 1 || (half !== "TOP" && half !== "BOTTOM")) return;
  const bases = (["first", "second", "third"] as const).filter(
    (base) => !halfOver && live[`on_${base}`] != null,
  );
  return {
    inning,
    half,
    halfOver,
    balls: asCount(live.balls),
    strikes: asCount(live.strikes),
    outs,
    bases,
    batter: nonblank(record(live.batter).name),
    pitcher: nonblank(record(live.pitcher).name),
    pitchCount: asCount(record(live.pitcher).pitch_count),
  };
}

function readMlbBoxSide(side: Json): EngineMlbBoxSide {
  const player = (row: Json) => {
    const playerId = asString(record(row.player).rest_id);
    const name = nonblank(row.name);
    return playerId !== undefined && X_ID.test(playerId) && name !== null
      ? { playerId, name, position: nonblank(row.position), stats: statLine(row.stats) }
      : undefined;
  };
  return {
    batting: arr(side.batting)
      .filter(isRecord)
      .flatMap((row) => player(row) ?? []),
    pitching: arr(side.pitching)
      .filter(isRecord)
      .flatMap((row) => {
        const pitcher = player(row);
        return pitcher === undefined ? [] : [{ ...pitcher, decision: nonblank(row.decision) }];
      }),
    teamBatting: statLine(side.team_batting),
    leftOnBase: asCount(side.left_on_base),
  };
}

function readMlbGame(game: Json, gameId: string): EngineGame {
  const summary = record(game.summary);
  const live = record(game.live);
  const line = record(game.line_score);
  const box = record(game.boxscore);
  const side = (at: "away" | "home"): EngineGameTeam => {
    const team = record(summary[at]);
    const teamId = asString(record(team.team).rest_id);
    const total = (stat: "runs" | "hits" | "errors") =>
      asCount(live[`${at}_${stat}`]) ??
      asCount(team[stat]) ??
      asCount(record(line[at])[stat]) ??
      asCount(record(box[at])[stat]);
    const hits = total("hits");
    const errors = total("errors");
    return {
      ...(teamId !== undefined && X_ID.test(teamId) ? { teamId } : {}),
      abbreviation: nonblank(team.abbreviation),
      name: nonblank(team.name),
      points: total("runs"),
      ...(hits === null ? {} : { hits }),
      ...(errors === null ? {} : { errors }),
      timeouts: null,
      bonus: null,
    };
  };
  const situation = readMlbSituation(live);
  const decisions = record(game.decisions);
  return {
    ...unknownGame(gameId),
    ...readGameInfo(game),
    league: "mlb",
    status: nonblank(live.status) ?? nonblank(summary.status),
    startsAt:
      summary.status === "TBD" ? null : (sportsDate(summary.scheduled_ms)?.toISOString() ?? null),
    away: side("away"),
    home: side("home"),
    period: asCount(live.final_inning) ?? situation?.inning ?? asCount(live.inning),
    lineScore: Array.isArray(line.innings)
      ? line.innings.filter(isRecord).flatMap((row) => {
          const period = asCount(row.inning);
          return period === null || period < 1
            ? []
            : [
                {
                  period,
                  periodType: "INNING",
                  away: asCount(row.away_runs),
                  home: asCount(row.home_runs),
                },
              ];
        })
      : null,
    ...(isRecord(box.away) && isRecord(box.home)
      ? { mlbBoxScore: { away: readMlbBoxSide(box.away), home: readMlbBoxSide(box.home) } }
      : {}),
    ...(situation === undefined ? {} : { mlbSituation: situation }),
    ...(isRecord(game.decisions)
      ? {
          mlbDecisions: (["win", "loss", "save"] as const).flatMap(
            (kind): ReadonlyArray<EngineMlbDecision> => {
              const row = record(decisions[kind]);
              const name = nonblank(row.name);
              if (name === null) return [];
              const era = typeof row.era === "number" && Number.isFinite(row.era) ? row.era : null;
              return kind === "save"
                ? [{ kind, name, era, saves: asCount(row.saves) }]
                : [{ kind, name, era, wins: asCount(row.wins), losses: asCount(row.losses) }];
            },
          ),
        }
      : {}),
  };
}

function readMlbGames(op: string, variables: Json, data: Json): ReadonlyArray<EngineGame> {
  if (op === "MLBSchedule")
    return arr(record(data.mlb_schedule).games)
      .filter(isRecord)
      .flatMap((game) => {
        const id = asString(game.rest_id);
        return id !== undefined && X_ID.test(id) ? [readMlbGame(game, id)] : [];
      });
  const id = asString(variables.rest_id);
  if (id === undefined || !X_ID.test(id)) return [];
  const game = record(data.mlb_game);
  if (game.rest_id != null && game.rest_id !== id) return [];
  if (op === "MLBGameOdds") {
    const odds = readOdds(game.betting_odds_v2);
    return odds === null ? [] : [{ ...unknownGame(id), league: "mlb", odds }];
  }
  return [game.summary, game.live, game.line_score, game.boxscore, game.decisions].some(isRecord)
    ? [readMlbGame(game, id)]
    : [];
}

const SOCCER_CALLS = /^(SoccerGame|SoccerGameOdds|SoccerMatchweeks|SoccerSchedule)$/;

/** X's soccer statuses in the other leagues' words; X counts halftime as live. */
const SOCCER_STATUS: Readonly<Record<string, string>> = {
  abandoned: "CANCELLED",
  halftime: "IN_PROGRESS",
};

/** X's soccer clock rule: "67:12" is the 68th minute, "00:00" no minute at all. */
function soccerMinute(value: unknown): number | null {
  const clock = /^(\d+):(\d+)$/.exec(asString(value) ?? "");
  if (clock === null) return null;
  const [minutes, seconds] = [Number(clock[1]), Number(clock[2])];
  return minutes === 0 && seconds === 0 ? null : seconds > 0 ? minutes + 1 : minutes;
}

/** X turns "Vale, Ines" into "Ines Vale". */
function soccerName(value: unknown): string | null {
  const name = nonblank(value);
  const parts = name?.split(", ");
  return parts?.length === 2 ? `${parts[1]} ${parts[0]}` : name;
}

/** X's `{ key, value }` statistics, each rounded as X shows it. */
const soccerStats = (value: unknown): EngineStatLine =>
  Object.fromEntries(
    arr(value)
      .filter(isRecord)
      .flatMap((s) =>
        typeof s.key === "string" && typeof s.value === "number" && Number.isFinite(s.value)
          ? [[s.key, Math.round(s.value)]]
          : [],
      ),
  );

function readSoccerSide(game: Json, at: "away" | "home"): EngineSoccerSide {
  const lineup = record(record(game.lineups)[at]);
  const listed = arr(lineup.players).filter(isRecord);
  const idOf = (p: Json) => nonblank(record(p.player).rest_id) ?? nonblank(p.sportradar_id);
  const order = new Map(listed.map((p, i) => [idOf(p), i]));
  const team = arr(record(game.match_statistics).teams)
    .filter(isRecord)
    .find((t) => t.qualifier === at);
  const players = arr(team?.players)
    .filter(isRecord)
    .flatMap((p): ReadonlyArray<EngineSoccerPlayer> => {
      const playerId = idOf(p);
      const name = soccerName(p.name);
      if (playerId === null || name === null) return [];
      const spot = listed[order.get(playerId) ?? -1];
      const jersey = asCount(spot?.jersey_number);
      return [
        {
          playerId,
          name,
          jersey: jersey === null ? null : String(jersey),
          position: nonblank(spot?.type),
          starter: p.starter === true,
          stats: soccerStats(p.statistics),
        },
      ];
    })
    .toSorted(
      (a, b) =>
        (order.get(a.playerId) ?? Number.MAX_SAFE_INTEGER) -
        (order.get(b.playerId) ?? Number.MAX_SAFE_INTEGER),
    );
  return {
    stats: team === undefined ? null : soccerStats(team.statistics),
    players,
    manager: soccerName(lineup.manager_name),
  };
}

/** An EPL match from X's soccer calls: the game's own, or one in its matchweeks or schedule. */
function readSoccerGame(game: Json, gameId: string): EngineGame {
  const summary = record(game.summary);
  const live = record(game.live);
  const raw = asString(live.status) ?? asString(summary.status);
  const side = (at: "away" | "home"): EngineGameTeam => {
    const team = record(summary[at]);
    const club = record(team.team);
    const info = record(club.team_information);
    const teamId = asString(club.rest_id);
    return {
      ...(teamId !== undefined && X_ID.test(teamId) ? { teamId } : {}),
      abbreviation:
        nonblank(info.abbreviation) ??
        nonblank(team.abbreviation) ??
        nonblank(info.short_name) ??
        nonblank(info.team_name),
      name: nonblank(info.short_name) ?? nonblank(info.team_name) ?? nonblank(team.name),
      points: asCount(live[`${at}_goals`]) ?? asCount(team.goals),
      timeouts: null,
      bonus: null,
    };
  };
  const minute = soccerMinute(live.match_clock);
  const venue = nonblank(summary.venue_name);
  return {
    ...unknownGame(gameId),
    league: "epl",
    status: raw === undefined ? null : (SOCCER_STATUS[raw] ?? raw.toUpperCase()),
    halftime: raw === undefined ? null : raw === "halftime",
    startsAt: sportsDate(summary.scheduled_ms)?.toISOString() ?? null,
    away: side("away"),
    home: side("home"),
    period: asCount(live.period),
    periodType: nonblank(live.period_type),
    venue: venue === null ? null : { name: venue, city: null },
    ...(typeof live.match_clock === "string"
      ? {
          soccerClock:
            minute === null ? null : { minute, stoppage: soccerMinute(live.stoppage_time_played) },
        }
      : {}),
    ...(isRecord(game.match_statistics) || isRecord(game.lineups)
      ? { soccer: { away: readSoccerSide(game, "away"), home: readSoccerSide(game, "home") } }
      : {}),
  };
}

function readSoccerGames(op: string, variables: Json, data: Json): ReadonlyArray<EngineGame> {
  const listed = (games: unknown, matchweek?: number) =>
    arr(games)
      .filter(isRecord)
      .flatMap((game) => {
        const id = asString(game.rest_id);
        return id !== undefined && X_ID.test(id)
          ? [{ ...readSoccerGame(game, id), ...(matchweek === undefined ? {} : { matchweek }) }]
          : [];
      });
  if (op === "SoccerMatchweeks")
    return arr(record(data.soccer_matchweeks).matchweeks)
      .filter(isRecord)
      .flatMap((week, i) => listed(week.games, asCount(week.index) ?? i));
  if (op === "SoccerSchedule") return listed(record(data.soccer_games_schedule).games);
  const id = asString(variables.rest_id);
  if (id === undefined || !X_ID.test(id)) return [];
  const game = record(data.soccer_game);
  if (game.rest_id != null && game.rest_id !== id) return [];
  if (op === "SoccerGameOdds") {
    const odds = readOdds(game.betting_odds);
    return odds === null ? [] : [{ ...unknownGame(id), league: "epl", odds }];
  }
  return [game.summary, game.live, game.match_statistics, game.lineups].some(isRecord)
    ? [readSoccerGame(game, id)]
    : [];
}

/** NFL and NCAAFB share X's football game page, each with its own calls in the same shape. */
const FOOTBALL_CALLS = /^(NFL|NCAAFB)(GameHydrate|LiveGame|GameOdds|Schedule)$/;

/** X's football statuses ("Inprogress", "Closed") in the other leagues' words. */
function footballStatus(value: unknown): string | null {
  const raw = asString(value)
    ?.replace(/[^A-Za-z]/g, "")
    .toLowerCase();
  switch (raw) {
    case undefined:
    case "":
      return null;
    case "closed":
    case "complete":
    case "final":
      return "COMPLETED";
    case "inprogress":
    case "live":
    case "halftime":
      return "IN_PROGRESS";
    case "cancelled":
    case "delayed":
    case "postponed":
    case "suspended":
      return raw.toUpperCase();
    default:
      return "SCHEDULED";
  }
}

/** X's football clock: "00:08:12" shows as "08:12", anything past a quarter as "15:00". */
function footballClock(value: unknown): string | null {
  const clock = nonblank(value);
  const parts = clock?.split(":");
  if (clock === null || parts?.length !== 3) return clock;
  const [hours, minutes] = parts.map(Number);
  return (hours ?? 0) > 0 || (minutes ?? 0) > 15 ? "15:00" : parts.slice(1).join(":");
}

/** X's start: milliseconds, or a date it can parse. */
const footballDate = (value: unknown) => {
  const ms = sportsDate(value);
  if (ms !== null) return ms;
  const parsed = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isFinite(parsed) ? new Date(parsed) : null;
};

const FOOTBALL_SEASON: Readonly<Record<string, "pre" | "regular" | "post">> = {
  Preseason: "pre",
  RegularSeason: "regular",
  Postseason: "post",
  pre: "pre",
  regular: "regular",
  post: "post",
};

const FOOTBALL_GROUPS = [
  "passing",
  "rushing",
  "receiving",
  "kick_returns",
  "punt_returns",
  "int_returns",
  "defense",
  "field_goals",
  "extra_points",
  "punts",
] as const;

function readFootballSide(side: Json): EngineFootballSide {
  const stats = record(side.game_stats);
  const groups = {
    first_downs: statLine(stats.first_downs),
    thirddown: statLine(record(stats.efficiency).thirddown),
    fumbles: statLine(stats.fumbles),
    passing: statLine(stats.passing),
    penalties: statLine(stats.penalties),
    rushing: statLine(stats.rushing),
    summary: statLine(stats.summary),
  };
  const sent = Object.entries(groups).filter(
    (kv): kv is [EngineFootballTeamGroup, EngineStatLine] => kv[1] !== null,
  );
  return {
    stats: sent.length === 0 ? null : Object.fromEntries(sent),
    players: arr(side.players)
      .filter(isRecord)
      .flatMap((row): ReadonlyArray<EngineFootballPlayer> => {
        const player = record(row.player);
        const info = record(player.player_information);
        const meta = record(player.player_metadata);
        const playerId = asString(player.rest_id);
        // X names a player by full name, else short name.
        const name = nonblank(info.name) ?? nonblank(info.short_name);
        if (playerId === undefined || !X_ID.test(playerId) || name === null) return [];
        const lines = FOOTBALL_GROUPS.flatMap((group) => {
          const line = statLine(row[group]);
          return line === null ? [] : [[group, line] as const];
        });
        return [
          {
            playerId,
            name,
            position: nonblank(meta.position),
            jersey: nonblank(meta.jersey),
            stats: Object.fromEntries(lines),
          },
        ];
      }),
  };
}

/**
 * A football game from X's NFL or NCAAFB calls: the game's own, or one in the schedule. X names
 * its sides by the score's summaries and finds each in `basic_data.teams`.
 */
function readFootballGame(
  game: Json,
  gameId: string,
  league: "nfl" | "ncaafb",
  scheduled = false,
): EngineGame {
  const basic = record(game.basic_data);
  const score = record(game.score);
  const summaries = record(score.team_score_summaries);
  // X's teams: `basic_data`'s, plus any only the score's summaries name.
  const scored = [summaries.away_team, summaries.home_team].map((t) => record(record(t).team));
  const listed = arr(basic.teams).filter(isRecord);
  const teams = [
    ...listed,
    ...scored.filter(
      (t) =>
        Object.keys(t).length > 0 &&
        !listed.some((l) => t.rest_id != null && l.rest_id === t.rest_id),
    ),
  ];
  const byId = (id: unknown) =>
    id == null || id === "" ? undefined : teams.find((t) => t.rest_id === id);
  const [awayFound, homeFound] = scored.map((t) => byId(t.rest_id));
  const away = awayFound ?? teams.find((t) => t !== homeFound);
  const home = homeFound ?? teams.find((t) => t !== away);
  const side = (team: Json | undefined, at: "away_team" | "home_team"): EngineGameTeam => {
    const info = record(team?.team_information);
    const teamId = asString(team?.rest_id);
    const summary = record(summaries[at]);
    return {
      ...(teamId !== undefined && X_ID.test(teamId) ? { teamId } : {}),
      abbreviation: nonblank(info.abbreviation),
      name: nonblank(info.short_name) ?? nonblank(info.team_name),
      points: asCount(summary.points),
      timeouts: asCount(summary.remaining_timeouts),
      bonus: null,
    };
  };
  const status = footballStatus(score.status);
  const quarter = asCount(score.quarter);
  const clock = footballClock(score.clock);
  const periods = arr(score.period_score_summaries)
    .filter(isRecord)
    .toSorted((a, b) => (asCount(a.sequence) ?? 0) - (asCount(b.sequence) ?? 0));
  const overtimes = periods.filter((p) => p.period_type === "Overtime");
  const situation = record(score.situation);
  const sideOf = (teamId: unknown) =>
    teamId == null
      ? null
      : teamId === away?.rest_id
        ? "away"
        : teamId === home?.rest_id
          ? "home"
          : null;
  const lastPlay = record(game.recent_play);
  const description = nonblank(lastPlay.description);
  const venue = nonblank(basic.venue);
  const season = FOOTBALL_SEASON[asString(basic.season_type) ?? ""] ?? "regular";
  const week = asCount(basic.season_week);
  const stats = record(game.stats);
  const tbd =
    league === "ncaafb" && (score.status === "FlexSchedule" || score.status === "TimeTbd");
  return {
    ...unknownGame(gameId),
    league,
    status,
    startsAt: tbd ? null : (footballDate(basic.start_time)?.toISOString() ?? null),
    away: side(away, "away_team"),
    home: side(home, "home_team"),
    period: quarter,
    periodType:
      quarter === null ? null : quarter > 4 || overtimes.length > 0 ? "OVERTIME" : "QUARTER",
    clock,
    // X's halftime: its status, or the second quarter's clock run out.
    halftime:
      status === null
        ? null
        : score.status === "Halftime" || (quarter === 2 && clock !== null && /^[0:]+$/.test(clock)),
    lastPlay:
      description === null ? null : { kind: nonblank(lastPlay.play_type) ?? "", description },
    lineScore: Array.isArray(score.period_score_summaries)
      ? [
          ...periods.flatMap((p) => {
            const period = asCount(p.quarter_number);
            return p.period_type !== "Quarter" || period === null
              ? []
              : [
                  {
                    period,
                    periodType: "QUARTER",
                    away: asCount(p.away_points),
                    home: asCount(p.home_points),
                  },
                ];
          }),
          ...overtimes.map((p, i) => ({
            period: 5 + i,
            periodType: "OVERTIME",
            away: asCount(p.away_points),
            home: asCount(p.home_points),
          })),
        ]
      : null,
    venue: venue === null ? null : { name: venue, city: null },
    // A schedule's score may leave the down out; only the game's own calls clear it.
    ...(isRecord(game.score) && (!scheduled || isRecord(score.situation))
      ? {
          footballSituation: [situation.down, situation.yfd, situation.yardline].every(
            (v) => v == null,
          )
            ? null
            : {
                down: asCount(situation.down),
                yardsToFirst: asCount(situation.yfd),
                yardline: asCount(situation.yardline),
                yardlineTeam: nonblank(
                  record(byId(record(situation.yardline_team).rest_id)?.team_information)
                    .abbreviation,
                ),
                possession: sideOf(record(situation.possession_team).rest_id),
              },
        }
      : {}),
    ...(week === null || week < 1 ? {} : { footballWeek: { season, week } }),
    ...(isRecord(game.stats)
      ? {
          football: {
            away: readFootballSide(record(stats.away_team_stats)),
            home: readFootballSide(record(stats.home_team_stats)),
          },
        }
      : {}),
  };
}

function readFootballGames(op: string, variables: Json, data: Json): ReadonlyArray<EngineGame> {
  const league = op.startsWith("NCAAFB") ? "ncaafb" : "nfl";
  if (op.endsWith("Schedule"))
    return arr(record(data[`${league}_schedule`]).games)
      .filter(isRecord)
      .flatMap((game) => {
        const id = asString(game.rest_id);
        return id !== undefined && X_ID.test(id) ? [readFootballGame(game, id, league, true)] : [];
      });
  const id = asString(variables.rest_id);
  if (id === undefined || !X_ID.test(id)) return [];
  const game = record(data[`${league}_game`]);
  if (game.rest_id != null && game.rest_id !== id) return [];
  if (op.endsWith("GameOdds")) {
    const odds = readOdds(game.betting_odds);
    return odds === null ? [] : [{ ...unknownGame(id), league, odds }];
  }
  return [game.basic_data, game.score, game.stats, game.recent_play].some(isRecord)
    ? [readFootballGame(game, id, league)]
    : [];
}

/** The values of a stat line X sends, by X's own names; nothing else rides along. */
const statLine = (value: unknown): EngineStatLine | null => {
  if (!isRecord(value)) return null;
  const line = Object.entries(value).filter(
    (kv): kv is [string, number | string] =>
      typeof kv[1] === "string" || (typeof kv[1] === "number" && Number.isFinite(kv[1])),
  );
  return line.length === 0 ? null : Object.fromEntries(line);
};

const readSeasonStats = (side: Json) => {
  const season = record(side.season_stats);
  const team = statLine(season.team_stats);
  const opponent = statLine(season.opponent_stats);
  return team === null && opponent === null ? null : { team, opponent };
};

const nonblank = (value: unknown) => asString(value)?.trim() || null;

function readMatchupSide(side: Json, teamId: string): EngineNbaMatchupSide {
  const seen = new Set<string>();
  const injuries = arr(side.injuries).flatMap((item) => {
    const row = record(item);
    const player = record(row.player);
    const playerId = asString(player.rest_id);
    const name = nonblank(row.name);
    if (playerId === undefined || !X_ID.test(playerId) || name === null || seen.has(playerId))
      return [];
    seen.add(playerId);
    return [
      {
        playerId,
        name,
        position: nonblank(row.position),
        injury: nonblank(row.body_part) ?? nonblank(row.comment),
        status: nonblank(row.status),
      },
    ];
  });
  const recent = arr(record(side.schedule_v2).games)
    .flatMap((item) => {
      const game = record(item);
      const gameId = asString(game.rest_id);
      const summary = record(game.summary);
      const date = sportsDate(summary.scheduled_ms);
      if (
        gameId === undefined ||
        !X_ID.test(gameId) ||
        date === null ||
        summary.status !== "COMPLETED"
      )
        return [];
      const away = record(summary.away);
      const home = record(summary.home);
      const atHome = record(home.team).rest_id === teamId;
      if (!atHome && record(away.team).rest_id !== teamId) return [];
      const [ours, theirs] = atHome ? [home, away] : [away, home];
      const opponent = nonblank(theirs.name) ?? nonblank(theirs.abbreviation);
      const points = asCount(ours.points);
      const opponentPoints = asCount(theirs.points);
      return opponent === null || points === null || opponentPoints === null
        ? []
        : [{ gameId, startsAt: date.toISOString(), opponent, points, opponentPoints }];
    })
    .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt))
    .slice(0, 5);
  return { seasonStats: readSeasonStats(side), injuries, recent };
}

function readNbaMatchup(op: string, variables: Json, body: unknown): EngineBatch {
  const awayId = asString(variables.away_team_rest_id);
  const homeId = asString(variables.home_team_rest_id);
  const data = record(record(body).data);
  const away = record(data.away_team);
  const home = record(data.home_team);
  let matchup: EngineNbaMatchup | undefined;
  if (
    awayId !== undefined &&
    X_ID.test(awayId) &&
    homeId !== undefined &&
    X_ID.test(homeId) &&
    (away.rest_id === awayId || home.rest_id === homeId) &&
    (away.rest_id == null || away.rest_id === awayId) &&
    (home.rest_id == null || home.rest_id === homeId)
  ) {
    const day = sportsDate(variables.recent_end_ms);
    const year = asCount(variables.season_year);
    if (op === "NBAMatchup" && day !== null) {
      matchup = {
        kind: "recent",
        day: day.toLocaleDateString("en-CA"),
        hasSeasonData: [away, home].some(
          (side) =>
            (asCount(record(record(side.season_stats).team_stats).games_played) ?? 0) > 0 ||
            arr(record(side.leaders).categories).length > 0,
        ),
        away: readMatchupSide(away, awayId),
        home: readMatchupSide(home, homeId),
      };
    } else if (op === "NBAMatchupSeason" && year !== null) {
      matchup = { kind: "season", year, away: readSeasonStats(away), home: readSeasonStats(home) };
    }
  }
  return {
    op,
    key: matchup === undefined ? null : `${awayId}:${homeId}`,
    cursor: null,
    top: null,
    bottom: null,
    posts: [],
    users: [],
    people: [],
    sections: [],
    order: [],
    modules: [],
    trends: [],
    notifications: [],
    lists: [],
    communities: [],
    homeTabs: null,
    exploreTabs: null,
    viewer: null,
    ...(matchup === undefined ? {} : { nbaMatchup: matchup }),
  };
}

const readBoxPlayers = (value: unknown): ReadonlyArray<EngineBoxPlayer> =>
  arr(value).flatMap((p): ReadonlyArray<EngineBoxPlayer> => {
    const player = record(p);
    const playerId = asString(record(player.player).rest_id);
    const name = asString(player.name);
    if (playerId === undefined || name === undefined) return [];
    return [
      {
        playerId,
        name,
        position: asString(player.position) || null,
        jersey: asString(player.jersey_number) || null,
        starter: player.starter === true,
        played: player.played === true,
        stats: statLine(player.stats),
      },
    ];
  });

function readBoxSide(side: Json, players: "players" | "skaters" = "players"): EngineBoxSide {
  return {
    players: readBoxPlayers(side[players]),
    ...(players === "skaters" ? { goalies: readBoxPlayers(side.goalies) } : {}),
    team: statLine(side.team_stats),
  };
}

function readGameInfo(game: Json): Pick<EngineGame, "venue" | "broadcasts" | "watchUrl"> {
  const venue = record(game.summary).venue;
  return {
    venue: isRecord(venue)
      ? { name: asString(venue.name) || null, city: asString(venue.city) || null }
      : null,
    broadcasts: Array.isArray(game.broadcasts)
      ? [...new Set(game.broadcasts.flatMap((b) => asString(record(b).network)?.trim() || []))]
      : null,
    watchUrl: httpsUrl(record(game.watch_link).game_page_url),
  };
}

function readGamePeriods(value: unknown, score: "points" | "goals"): EngineGame["lineScore"] {
  if (!Array.isArray(value)) return null;
  return value.filter(isRecord).flatMap((p) => {
    const period = asCount(p.period);
    return period === null || (score === "goals" && period < 1)
      ? []
      : [
          {
            period,
            periodType: asString(p.period_type) ?? null,
            away: asCount(p[`away_${score}`]),
            home: asCount(p[`home_${score}`]),
          },
        ];
  });
}

function readGameDetail(
  game: Json,
): Pick<EngineGame, "lineScore" | "boxScore" | "venue" | "broadcasts" | "watchUrl"> {
  const box = record(game.boxscore);
  return {
    ...readGameInfo(game),
    lineScore: readGamePeriods(record(game.line_score).periods, "points"),
    boxScore:
      isRecord(box.away) && isRecord(box.home)
        ? { away: readBoxSide(box.away), home: readBoxSide(box.home) }
        : null,
  };
}

/** A link X offers only over https, as X's page checks it. */
const httpsUrl = (value: unknown) => {
  const url = asString(value)?.trim();
  return url !== undefined && /^https:\/\/[^\s]+$/.test(url) ? url : null;
};

const oddsMarket = (value: unknown): EngineOddsMarket | null => {
  const title = asString(record(value).title) || null;
  const subTitle = asString(record(value).sub_title) || null;
  return title === null && subTitle === null ? null : { title, subTitle };
};

const oddsSide = (value: unknown): EngineOddsSide | null => {
  const side = record(value);
  const spread = oddsMarket(side.spread);
  const total = oddsMarket(side.total);
  const moneyLine = oddsMarket(side.money_line);
  return spread === null && total === null && moneyLine === null
    ? null
    : { spread, total, moneyLine };
};

/** X's odds card (`betting_odds_v2`, soccer's `betting_odds`); null when X has no market. */
function readOdds(value: unknown): EngineGameOdds | null {
  const odds = record(value);
  const away = oddsSide(odds.away_team_odds);
  const home = oddsSide(odds.home_team_odds);
  const draw = oddsSide(odds.draw_odds);
  return away === null && home === null && draw === null
    ? null
    : { away, home, ...(draw === null ? {} : { draw }), url: httpsUrl(odds.url) };
}

/** A game this response says nothing of but its id: every field is left to the store. */
function unknownGame(gameId: string): EngineGame {
  const team = { abbreviation: null, name: null, points: null, timeouts: null, bonus: null };
  return {
    gameId,
    status: null,
    startsAt: null,
    away: team,
    home: team,
    period: null,
    periodType: null,
    clock: null,
    halftime: null,
    lastPlay: null,
    lineScore: null,
    boxScore: null,
    venue: null,
    broadcasts: null,
    watchUrl: null,
    odds: null,
  };
}

/** X's prompt in a timeline (the Subs tab's subscribe prompt): its words and its button. */
function readPrompt(item: Json): EnginePrompt | undefined {
  const content = record(item.content);
  const header = asString(content.headerText)?.trim();
  if (header === undefined) return undefined;
  const action = record(content.primaryButtonAction);
  const text = asString(action.text);
  const url = asString(record(action.action).url);
  return {
    header,
    body: asString(content.bodyText)?.trim() ?? "",
    // X links there on twitter.com; the engine lives on x.com.
    button:
      text === undefined || url === undefined
        ? null
        : { text, url: url.replace(/^https:\/\/(www\.)?twitter\.com\//, "https://x.com/") },
  };
}

/** X's titled box of posts on Explore (For you's "Posts For You"): its header, with no people. */
function readPostsModule(entry: Json): EngineModule | undefined {
  const content = record(entry.content);
  const title = asString(record(content.header).text);
  const items = arr(content.items).map((i) => record(record(record(i).item).itemContent));
  return typeof entry.entryId === "string" &&
    title !== undefined &&
    content.displayType === "Vertical" &&
    items.length > 0 &&
    items.every((i) => i.itemType === "TimelineTweet")
    ? { id: entry.entryId, title, userIds: [] }
    : undefined;
}

function readHomeTabs(body: Json): ReadonlyArray<EngineHomeTab> | null {
  const pinned = record(record(body.data).pinned_timelines).pinned_timelines;
  if (!Array.isArray(pinned)) return null;
  return pinned.filter(isRecord).flatMap((t): ReadonlyArray<EngineHomeTab> => {
    if (t.__typename === "TagPinnedTimeline") {
      const tag = asString(t.tag);
      const label = asString(t.tab_label) ?? asString(t.name);
      return tag === undefined || label === undefined ? [] : [{ id: `tag:${tag}`, label }];
    }
    // A Community or a List, under whichever results key X used.
    const target = result(t.community_results ?? t.list_results ?? { result: t.list });
    const id = asString(target.id_str) ?? asString(target.rest_id);
    const label = asString(target.name);
    if (id === undefined || !X_ID.test(id) || label === undefined) return [];
    return [
      { id: t.__typename === "CommunityPinnedTimeline" ? `community:${id}` : `list:${id}`, label },
    ];
  });
}

/** The Lists X's pinned tabs name, only when they name each List X pinned (see `pinnedLists`). */
function readPinnedLists(body: Json): ReadonlyArray<string> | undefined {
  const tabs = readHomeTabs(body);
  const pinned = arr(record(record(body.data).pinned_timelines).pinned_timelines);
  const lists = (tabs ?? []).flatMap((t) => (t.id.startsWith("list:") ? [t.id.slice(5)] : []));
  return tabs === null ||
    Array.isArray(body.errors) ||
    lists.length !== pinned.filter((t) => record(t).__typename === "ListPinnedTimeline").length
    ? undefined
    : lists;
}

function readExploreTabs(body: Json): ReadonlyArray<EngineExploreTab> | null {
  const tabs = record(record(record(body.data).explore_page).body).timelines;
  if (!Array.isArray(tabs)) return null;
  return tabs.filter(isRecord).flatMap((t) => {
    const id = asString(t.id);
    const label = asString(t.labelText);
    const timelineId = asString(record(t.timeline).id);
    return id === undefined || label === undefined || timelineId === undefined
      ? []
      : [{ id, label, timelineId }];
  });
}

/** One tile of X's GIF search; none without an id or a picture. */
function readGif(item: unknown): ReadonlyArray<EngineGif> {
  if (!isRecord(item)) return [];
  const id = asString(item.id);
  const preview = record(item.preview_image);
  const url = asString(preview.url);
  if (id === undefined || url === undefined) return [];
  return [
    {
      id,
      altText: asString(item.alt_text) ?? null,
      url,
      stillUrl: asString(preview.still_image_url) ?? null,
      width: asNumber(preview.width),
      height: asNumber(preview.height),
      provider: asString(record(item.provider).display_name) ?? "",
    },
  ];
}

/**
 * The request's variables, from the URL of a GET or the body of a POST (X sends HomeTimeline as
 * a POST). Unknown or unreadable variables are empty.
 */
export function requestVariables(url: string, postData: string | undefined): Json {
  try {
    const raw = new URL(url).searchParams.get("variables");
    if (raw !== null) return record(JSON.parse(raw));
    return record(record(JSON.parse(postData ?? "")).variables);
  } catch {
    return {};
  }
}

const INSPIRATION_ID = "Timeline:\x0c\x00\xca";
const FILTER_WORD = /^[A-Za-z-]{1,40}$/;

/**
 * X's Inspiration names its filters in the timelineId: base64 of "Timeline:" and a thrift struct
 * (field 202) of strings, engagement (1), language (2) or country (3), period (6). Keyed
 * `inspiration:Likes:Daily:en`, `…:Daily::DEU` or, for neither, `…:Daily:`; other ids are null.
 */
function inspirationKey(timelineId: string | undefined): string | null {
  let raw: string;
  try {
    raw = atob(timelineId ?? "");
  } catch {
    return null;
  }
  if (!raw.startsWith(INSPIRATION_ID)) return null;
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const fields = new Map<number, string>();
  let at = INSPIRATION_ID.length;
  // Each string field is its type (11), id and length, then its bytes; a stop byte ends the struct.
  while (bytes[at] === 11 && at + 7 <= bytes.length) {
    const length = view.getUint32(at + 3);
    fields.set(view.getUint16(at + 1), raw.slice(at + 7, at + 7 + length));
    at += 7 + length;
  }
  const [engagement, period] = [fields.get(1), fields.get(6)];
  const [language, country] = [fields.get(2), fields.get(3)];
  return bytes[at] === 0 &&
    engagement !== undefined &&
    period !== undefined &&
    [engagement, period, language, country].every((v) => v === undefined || FILTER_WORD.test(v))
    ? `inspiration:${engagement}:${period}:${language ?? ""}${country === undefined ? "" : `:${country}`}`
    : null;
}

/** The search X's Radar page runs for a query's posts: the query, then its own range. */
const RADAR_POSTS = /^([^]+) -is:retweet since:(\d{4}-\d{2}-\d{2})(?: until:\d{4}-\d{2}-\d{2})?$/;

const isoOf = (value: unknown) => {
  const date = typeof value === "number" || typeof value === "string" ? new Date(value) : null;
  return date === null || Number.isNaN(date.getTime()) ? undefined : date.toISOString();
};

/** X's daily counts (`InsightsPostsCount`, seconds); a day before `complete` is still counting. */
const radarCounts = (counts: unknown, complete?: number): ReadonlyArray<EngineRadarCount> =>
  arr(counts).flatMap((c) => {
    const start = record(c).start_time;
    const count = asCount(record(c).count);
    if (typeof start !== "number") return [];
    return [
      {
        at: new Date(start * 1000).toISOString(),
        count: complete !== undefined && start < complete ? null : count,
      },
    ];
  });

/**
 * A Radar query in X's shape (`ApiInsightRule`) and when it last changed, which X's list sorts
 * by. Its query is what X's page searches: its tags joined by OR, else its raw query.
 */
function radarRule(item: unknown) {
  const rule = record(item);
  const core = record(rule.core);
  const id = asString(rule.rest_id);
  const createdAt = isoOf(core.created_at);
  let tags: unknown = null;
  try {
    tags = JSON.parse(asString(core.tags) ?? "null");
  } catch {}
  const query =
    (Array.isArray(tags) && tags.every((t) => typeof t === "string") ? tags.join(" OR ") : "") ||
    (asString(core.advanced_query) ?? "");
  if (id === undefined || !X_ID.test(id) || createdAt === undefined) return [];
  const radar: EngineRadarQuery = {
    id,
    title: asString(core.title) ?? "",
    query,
    createdAt,
    preview: radarCounts(record(rule.preview).counts),
    alerts: core.notifications_enabled === true,
  };
  return [{ radar, updated: Date.parse(isoOf(core.updated_at) ?? createdAt) }];
}

/**
 * X's Radar (Relay, Premium): its queries, what it allows, a query's daily counts, and what the
 * user's click in X's page deleted or changed. X's update answers only the id, so a change is what
 * the click sent.
 */
function readRadar(
  op: string,
  variables: Record<string, unknown>,
  data: Json,
): Pick<
  EngineBatch,
  "radarQueries" | "radarLimit" | "radarConfig" | "radarCounts" | "radarDeleted" | "radarUpdated"
> {
  const deleted = record(data.delete_insight_rule_v2);
  const gone = asString(record(deleted.result).rest_id);
  if (op === "deleteInsightButtonMutation" && deleted.__typename === "InsightRuleMutationSuccess")
    return gone === undefined ? {} : { radarDeleted: gone };
  const updated = record(data.update_insight_rule_v2);
  const changed = asString(record(updated.result).rest_id);
  if (updated.__typename === "InsightRuleMutationSuccess" && changed !== undefined) {
    if (op === "insightProviderUpdateMutation" && typeof variables.title === "string")
      return {
        radarUpdated: {
          id: changed,
          title: variables.title,
          alerts: variables.notifications_enabled === true,
        },
      };
    if (op === "toggleAlertNotificationMutation")
      return { radarUpdated: { id: changed, alerts: variables.notificationsEnabled === true } };
  }
  const user = result(record(data.viewer_v2).user_results);
  const rules = record(user.insight_rules).items;
  if (op === "insightsListContextQuery" && Array.isArray(rules))
    return {
      radarQueries: rules
        .flatMap(radarRule)
        .toSorted((a, b) => b.updated - a.updated)
        .map((r) => r.radar),
    };
  if (op === "insightProviderGetQuery") {
    const rule = radarRule(user.insight_rule_by_id)[0];
    return rule === undefined ? {} : { radarQueries: [rule.radar] };
  }
  const limit = record(user.insights_config).saved_query_limit;
  if (op === "insightsConfigQuery" && typeof limit === "number") {
    const config = record(user.insights_config);
    const days = config.time_range_limit_days;
    return {
      radarLimit: limit,
      ...(typeof days === "number" && {
        radarConfig: {
          days,
          hourly: arr(config.allow_granularity).includes("Hour"),
          alerts: config.allow_alert_notifications === true,
        },
      }),
    };
  }
  const counts = record(record(user.insight_rule_by_id).matched_post_counts);
  if (op === "usePostCountQuery" && Array.isArray(counts.counts)) {
    const complete = counts.oldest_complete_count;
    return {
      radarCounts: radarCounts(counts.counts, typeof complete === "number" ? complete : undefined),
    };
  }
  return {};
}

/**
 * A post in X's Radar list (postListQuery), in X's newer shape: text, time and entities under
 * `details`, counts under `counts`, no media.
 */
function readRadarPost(tweet: Json): EnginePost | undefined {
  const postId = asString(tweet.rest_id);
  const user = readUser(result(record(tweet.core).user_results));
  const details = record(tweet.details);
  const createdAt = isoOf(Number(details.created_at_ms));
  const counts = record(tweet.counts);
  if (postId === undefined || !X_ID.test(postId) || user === undefined || createdAt === undefined)
    return undefined;
  const text = (asString(details.full_text) ?? "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
  // The legacy entity names, so the shared readers place them.
  const source = {
    urls: tweet.url_entities,
    user_mentions: tweet.mention_entities,
    hashtags: details.hashtag_entities,
    symbols: details.cashtag_entities,
  };
  const links = readLinks(source);
  return {
    postId,
    author: {
      userId: user.userId,
      handle: user.handle,
      name: user.name,
      followers: user.followers,
      verified: user.verified,
    },
    text,
    createdAt,
    isReply: false,
    isRepost: false,
    isPromoted: false,
    hasMedia: false,
    hasLink: links.length > 0,
    metrics: {
      views: asCount(record(tweet.views).count),
      likes: asCount(counts.favorite_count) ?? 0,
      reposts: asCount(counts.retweet_count) ?? 0,
      replies: asCount(counts.reply_count) ?? 0,
      quotes: asCount(counts.quote_count) ?? 0,
      bookmarks: asCount(counts.bookmark_count) ?? 0,
    },
    avatarUrl: user.avatarUrl,
    media: [],
    quotedId: null,
    replyToId: null,
    replyingTo: [],
    entities: readEntities(source, links, text),
    card: null,
    poll: null,
    note: null,
    context: null,
    liked: false,
    reposted: false,
    bookmarked: false,
    conversation: null,
    edits: [],
    editsRemaining: null,
    editableUntil: null,
    aiGenerated: false,
    translation: null,
  };
}

/** X's two post tabs of a search of Communities: Top, and Latest. */
const HUB_SEARCH_POSTS = /^GlobalCommunities(Latest)?PostSearchTimeline$/;

/** What one operation's request asked for, when the operation serves many pages. */
function keyOf(op: string, variables: Json, exploreTabs: ReadonlyArray<EngineExploreTab> | null) {
  const s = (k: string) => asString(variables[k]);
  // One list per query; X's picker opens on its empty query.
  if (op === "GifSearch") return `gifs:${s("query") ?? ""}`;
  if (op === "AboutAccountQuery") return s("screenName")?.toLowerCase() ?? null;
  // X's Articles page lists Drafts and Published apart.
  if (op === "ArticleEntitiesSlice") return `articles:${s("lifecycle") ?? "Draft"}`;
  if (op === "HomeTimeline") return s("tag") === undefined ? null : `tag:${s("tag")}`;
  // Following sorted Popular is its own list (X's sort menu); Recent is X's chronological one.
  if (op === "HomeLatestTimeline") return variables.enableRanking === true ? "popular" : null;
  // A search inside a Community, one list per order and query; Top is X's default, by likes.
  if (op === "CommunityTweetSearchModuleQuery")
    return s("communityId") === undefined || s("query") === undefined
      ? null
      : `communitySearch:${s("communityId")}:${s("timelineRankingMode") ?? "Likes"}:${s("query")}`;
  // X's search of Communities, by its query: the operation is the tab (Communities, Top, Latest).
  if (op === "CommunitiesSearchQuery") return s("query") || null;
  if (HUB_SEARCH_POSTS.test(op)) return s("rawQuery") || null;
  // Every Community call names it; a Community's Latest is its posts by Recency, its own list.
  if (op.startsWith("Communit") && s("communityId") !== undefined) {
    const mode = s("rankingMode");
    return op === "CommunityTweetsTimeline" && mode !== undefined && mode !== "Relevance"
      ? `community:${s("communityId")}:${mode}`
      : `community:${s("communityId")}`;
  }
  if (op.startsWith("List") && s("listId") !== undefined) return `list:${s("listId")}`;
  if (op === "NotificationsTimeline") return s("timeline_type") ?? null;
  const inspiration = op === "GenericTimelineById" ? inspirationKey(s("timelineId")) : null;
  if (inspiration !== null) return inspiration;
  if (op === "GenericTimelineById") return s("timelineId") ?? null;
  // Explore's first page is its "for_you" tab, fetched by another name.
  if (op === "ExplorePage") return exploreTabs?.find((t) => t.id === "for_you")?.timelineId ?? null;
  if (op === "SearchTimeline")
    return s("product") === undefined || s("rawQuery") === undefined
      ? null
      : `${s("product")}:${s("rawQuery")}`;
  if (op === "TweetDetail") {
    // Each reply order is its own list (`?sort_replies=` on X's page); Relevance is X's default.
    const mode = s("rankingMode");
    const id = s("focalTweetId");
    return id === undefined
      ? null
      : mode === undefined || mode === "Relevance"
        ? id
        : `${id}:${mode}`;
  }
  if (op === "ModeratedTimeline") return s("rootTweetId") ?? null;
  if (op === "UserByScreenName") return s("screen_name")?.toLowerCase() ?? null;
  // A post's reposters and likers (X's Post activity).
  if (op === "Retweeters" || op === "Favoriters") return s("tweetId") ?? null;
  if (op === "TweetActivityQuery") return s("restId") ?? null;
  // X's Edit History page (bundle.TweetEditHistory) asks by the post's latest version.
  if (op === "TweetEditHistory") return s("tweetId") ?? null;
  if (op === "AudioSpaceById" || op === "spacesDetailsProviderQuery") return s("id") ?? null;
  // X's list of the user's Spaces, its first page; X's next pages as its own list scrolls.
  if (op === "spacesOverviewProviderQuery") return s("cursor") === undefined ? "spaces" : null;
  // X's broadcasts, its first page; X's next pages ask with an `{ offset }` cursor.
  if (op === "liveOverviewProviderQuery")
    return variables.cursor === null || variables.cursor === undefined ? "live" : null;
  if (op === "liveDetailsQuery") return s("broadcastId") ?? null;
  // A broadcast's hours for X's range: its days from the broadcast's start.
  if (op === "liveDetailsTimeSeriesQuery") {
    const id = s("broadcastId");
    const days = (Number(variables.endTime) - Number(variables.startTime)) / 86_400_000;
    return id === undefined || !Number.isFinite(days) ? null : `${id}:${Math.round(days)}`;
  }
  if (op === "activeFollowersTileQuery") return s("window") ?? null;
  // A video's own page on X's All time, which it opens on (no start); X's other ranges are not read.
  if (op === "videoDetailsProviderQuery")
    return (variables.start_time_ms ?? null) === null ? (s("id") ?? null) : null;
  if (op === "videoDetailsProviderMediaPostsQuery") return s("id") ?? null;
  if (op === "postDetailsProviderMetricsTotalQuery" || op === "postDetailsProviderAudienceQuery")
    return s("rest_id") ?? null;
  // X's realtime chart asks for the last hour by the minute and three by the hour: Xtend reads the minutes.
  if (op === "postDetailsProviderRealtimeDataQuery")
    return s("granularity") === "OneMinute" ? (s("restId") ?? null) : null;
  const accountAnalytics = accountAnalyticsKey(op, variables);
  if (accountAnalytics !== undefined) return accountAnalytics;
  // A news story's page asks for it by its trend id.
  if (op === "AiTrendByRestId") return s("trendId") ?? null;
  // X's Follow page asks with a JSON context: empty for Who to follow, only the creators flag
  // for its other tab. Any other context (people like someone) is no tab of that page.
  if (op === "ConnectTabTimeline") {
    let context: unknown;
    try {
      context = JSON.parse(s("context") ?? "");
    } catch {
      return null;
    }
    if (!isRecord(context) || Array.isArray(context)) return null;
    const keys = Object.keys(context);
    return keys.length === 0
      ? "connect:who"
      : keys.length === 1 && context.isCreatorOnlyConnectTab === true
        ? "connect:creators"
        : null;
  }
  // A team's schedule and a game's own calls name it by id; a game's posts by its gameId.
  if (
    op === "UserSportsProfile" ||
    op === "NBAGameHydrate" ||
    op === "NBALiveGame" ||
    op === "NBAGameOdds" ||
    (op !== "NHLSchedule" && NHL_GAME_CALLS.test(op)) ||
    (op !== "MLBSchedule" && MLB_GAME_CALLS.test(op)) ||
    op === "SoccerGame" ||
    op === "SoccerGameOdds" ||
    (FOOTBALL_CALLS.test(op) && !op.endsWith("Schedule"))
  )
    return s("rest_id") ?? null;
  if (op === "SportsGameTopTimeline" || op === "SportsGameLatestTimeline")
    return s("gameId") ?? null;
  // A bookmark folder's posts, by the folder.
  if (op === "BookmarkFolderTimeline") return s("bookmark_collection_id") ?? null;
  // X's Radar: its one list, a query's own page and counts by its id (its 1D's hours apart), and
  // a query's posts per tab and range.
  if (op === "insightsListContextQuery") return "radar";
  if (op === "insightProviderGetQuery") return s("id") ?? null;
  if (op === "usePostCountQuery")
    return s("id") === undefined
      ? null
      : s("granularity") === "Hour"
        ? `${s("id")}:Hour`
        : s("id")!;
  if (op === "postListQuery") {
    const [, query, since] = RADAR_POSTS.exec(s("query") ?? "") ?? [];
    return query === undefined || s("product") === undefined
      ? null
      : `radar:${s("product")}:${since}:${query}`;
  }
  return s("userId") ?? null;
}

/** A Space's time, X's milliseconds; null for none. */
const spaceTime = (value: unknown) => {
  const ms = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return typeof ms === "number" && ms > 0 ? new Date(ms).toISOString() : null;
};

/** One of AudioSpaceById's participants (admins, speakers, listeners). */
function readSpacePerson(
  value: unknown,
  role: EngineSpacePerson["role"],
): EngineSpacePerson | undefined {
  const p = record(value);
  const handle = asString(p.twitter_screen_name);
  if (handle === undefined || !X_HANDLE.test(handle)) return undefined;
  const userId = asString(record(p.user_results).rest_id);
  const periscopeId = asString(p.periscope_user_id);
  return {
    ...(periscopeId === undefined ? {} : { periscopeId }),
    userId: userId !== undefined && X_ID.test(userId) ? userId : null,
    handle: handle.toLowerCase(),
    name: asString(p.display_name) ?? handle,
    avatarUrl: asString(p.avatar_url) ?? null,
    verified: p.is_verified === true,
    role,
    muted: role !== "listener" && (p.is_muted_by_admin === true || p.is_muted_by_guest === true),
  };
}

/** X's answer for one Space (AudioSpaceById): its state, title, counts and people, in X's order. */
function readSpace(op: string, data: Json): EngineSpace | undefined {
  if (op !== "AudioSpaceById") return undefined;
  const space = record(data.audioSpace);
  const meta = record(space.metadata);
  const spaceId = asString(meta.rest_id);
  const state = asString(meta.state);
  if (spaceId === undefined || !SPACE_ID.test(spaceId) || state === undefined) return undefined;
  const participants = record(space.participants);
  const admins = arr(participants.admins).flatMap(
    (a, i) => readSpacePerson(a, i === 0 ? "host" : "cohost") ?? [],
  );
  const community = result(meta.community_results);
  const communityId = asString(community.rest_id) ?? asString(community.id_str);
  const communityName = asString(community.name);
  return {
    spaceId,
    state,
    title: asString(meta.title) ?? "",
    scheduledStart: spaceTime(meta.scheduled_start),
    startedAt: spaceTime(meta.started_at),
    endedAt: spaceTime(meta.ended_at),
    listening: asCount(meta.total_live_listeners),
    replays: asCount(meta.total_replay_watched),
    recorded: meta.is_space_available_for_replay === true,
    community:
      communityId !== undefined && X_ID.test(communityId) && communityName !== undefined
        ? { communityId, name: communityName }
        : null,
    people: [
      ...admins,
      ...arr(participants.speakers).flatMap((p) => readSpacePerson(p, "speaker") ?? []),
      ...arr(participants.listeners).flatMap((p) => readSpacePerson(p, "listener") ?? []),
    ],
    total: asCount(participants.total),
  };
}

/**
 * X's Space analytics (bundle.AccountAnalytics): a page of the user's Spaces, X's next ones asked
 * with its `cursor` as its list scrolls, and one Space's numbers.
 */
function readSpaceAnalytics(
  op: string,
  variables: Json,
  data: Json,
): Pick<EngineBatch, "spaceAnalytics"> {
  const ms = (value: unknown) =>
    typeof value === "number" && value > 0 ? new Date(value).toISOString() : null;
  if (op === "spacesOverviewProviderQuery") {
    const slice = record(result(record(data.viewer_v2).user_results).created_spaces_slice);
    if (!Array.isArray(slice.items)) return {};
    return {
      spaceAnalytics: {
        kind: "list",
        first: asString(variables.cursor) === undefined,
        // X's page pages on while its answer carries a next cursor.
        more: Boolean(asString(record(slice.slice_info).next_cursor)),
        spaces: slice.items.flatMap((item) => {
          const space = record(item);
          const meta = record(space.metadata);
          const spaceId = asString(space.rest_id);
          if (spaceId === undefined || !SPACE_ID.test(spaceId)) return [];
          const state = asString(space.state);
          return [
            {
              spaceId,
              title: asString(meta.title) ?? "",
              // X's list says Running or Ended, and Scheduled for any other state.
              state: state === "Running" || state === "Ended" ? state : "Scheduled",
              startedAt: ms(meta.start),
              endedAt: ms(meta.ended_at),
              scheduledStart: ms(meta.scheduled_start),
              listening: asCount(meta.total_live_listeners),
              replays: asCount(meta.total_replay_watched),
              recorded: meta.is_space_available_for_replay === true,
              speakers: arr(record(space.participants).speakers).length,
            },
          ];
        }),
      },
    };
  }
  if (op !== "spacesDetailsProviderQuery") return {};
  const space = record(data.audio_space_by_rest_id);
  const meta = record(space.metadata);
  const spaceId = asString(space.rest_id);
  if (spaceId === undefined || !SPACE_ID.test(spaceId)) return {};
  return {
    spaceAnalytics: {
      kind: "space",
      space: {
        spaceId,
        title: asString(meta.title) ?? "",
        state: asString(space.state) ?? "",
        startedAt: ms(meta.start),
        endedAt: ms(meta.ended_at),
        recorded: meta.is_space_available_for_replay === true,
        participants: asCount(meta.total_participated),
        replays: asCount(meta.total_replay_watched),
        concurrent: arr(meta.view_count_graph).flatMap((n) => (typeof n === "number" ? [n] : [])),
        speakers: arr(record(space.participants).speakers).flatMap((p) => {
          const user = result(record(p).user_results);
          const core = record(user.core);
          const handle = asString(core.screen_name) ?? asString(record(p).twitter_screen_name);
          return handle === undefined || !X_HANDLE.test(handle)
            ? []
            : [
                {
                  handle: handle.toLowerCase(),
                  name: asString(core.name) ?? handle,
                  avatarUrl: asString(record(user.avatar).image_url) ?? null,
                },
              ];
        }),
      },
    },
  };
}

/** One of X's broadcast counts, which X may send as a string; 0 for none, as X's page reads it. */
const broadcastCount = (value: unknown) => {
  const count = Number(value ?? 0);
  return Number.isFinite(count) ? count : 0;
};

/** One of X's columns of a broadcast's counts (`total_counts`, `live_counts`, `replay_counts`). */
const readBroadcastCounts = (value: unknown): EngineBroadcastCounts => {
  const counts = record(value);
  return {
    views: broadcastCount(counts.views),
    viewers: broadcastCount(counts.unique_viewers),
    minutesWatched: broadcastCount(counts.minutes_watched),
  };
};

/** One of X's broadcasts as its Live analytics answer it. */
function readBroadcast(b: Json): EngineBroadcastRow | undefined {
  const broadcastId = asString(b.broadcast_id);
  // Broadcasts and Spaces share Periscope's ids.
  if (broadcastId === undefined || !SPACE_ID.test(broadcastId)) return undefined;
  return {
    broadcastId,
    title: asString(b.status) ?? "",
    state: asString(b.state) ?? "",
    startedAt: spaceTime(b.start_time),
    endedAt: spaceTime(b.end_time),
    scheduledStart: spaceTime(b.scheduled_start_time),
    imageUrl: asString(b.image_url) ?? null,
    ...readBroadcastCounts(record(b.counts).total_counts),
  };
}

/** X's views by country or device: `{ key, value }` pairs, a pair without its key left out. */
const readBroadcastViews = (value: unknown): Array<EngineBroadcastViews> =>
  arr(value).flatMap((v) => {
    const key = asString(record(v).key);
    return key === undefined ? [] : [{ key, views: broadcastCount(record(v).value) }];
  });

/**
 * X's Live analytics (bundle.AccountAnalytics): a page of the user's broadcasts (X's next ones
 * asked with its `{ offset }` cursor as its list scrolls) and whether X has more, one broadcast's
 * numbers, one X answered with none, or a broadcast's hours for X's range.
 */
function readLiveAnalytics(
  op: string,
  variables: Json,
  data: Json,
): Pick<EngineBatch, "liveAnalytics"> {
  if (op === "liveOverviewProviderQuery") {
    const user = result(record(data.viewer_v2).user_results);
    // An error alone carries no user.
    if (user.__typename !== "User") return {};
    // X's page reads the user's answer without its list as no broadcasts, and no more.
    const listed = record(user.broadcasts);
    const list = Array.isArray(listed.broadcasts) ? listed.broadcasts : null;
    return {
      liveAnalytics: {
        kind: "list",
        broadcasts: (list ?? []).flatMap((b) => readBroadcast(record(b)) ?? []),
        first: (variables.cursor ?? null) === null,
        // X's empty offset is its end.
        more: list !== null && (asString(record(listed.cursor).offset) ?? "") !== "",
      },
    };
  }
  if (op === "liveDetailsTimeSeriesQuery") {
    const broadcastId = asString(variables.broadcastId);
    const from = spaceTime(variables.startTime);
    const to = spaceTime(variables.endTime);
    if (broadcastId === undefined || from === null || to === null) return {};
    // X's page draws an answer without hours, or an error, as none.
    const series = arr(record(data.broadcast_by_rest_id).counts_time_series);
    return {
      liveAnalytics: {
        kind: "hours",
        broadcastId,
        from,
        days: Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000),
        hours: series.flatMap((h) => {
          const at = spaceTime(record(h).timestamp);
          const counts = readBroadcastCounts(record(h).total_counts);
          return at === null
            ? []
            : [{ at, views: counts.views, minutesWatched: counts.minutesWatched }];
        }),
      },
    };
  }
  if (op !== "liveDetailsQuery") return {};
  const asked = asString(variables.broadcastId);
  // X answers a broadcast it no longer has (deleted) with null; an error carries no answer.
  if (data.broadcast_by_rest_id === null && asked !== undefined && SPACE_ID.test(asked))
    return { liveAnalytics: { kind: "unavailable", broadcastId: asked } };
  const b = record(data.broadcast_by_rest_id);
  const broadcast = readBroadcast(b);
  const demographics = record(record(b.demographic_counts).total_demographic_counts);
  return broadcast === undefined
    ? {}
    : {
        liveAnalytics: {
          kind: "broadcast",
          broadcast: {
            ...broadcast,
            concurrent: arr(b.concurrent_viewers_time_series).flatMap((v) =>
              typeof v === "number" ? [v] : [],
            ),
            live: readBroadcastCounts(record(b.counts).live_counts),
            replay: readBroadcastCounts(record(b.counts).replay_counts),
            countries: readBroadcastViews(demographics.views_by_country),
            devices: readBroadcastViews(demographics.views_by_device),
          },
        },
      };
}

/** X's chat of a Space's recording, a page of which X fetches while its captions are on. */
export const isSpaceCaptionsUrl = (url: string) => {
  try {
    // By path, as the capture's other matches go: X serves it from api.x.com.
    const u = new URL(url);
    return u.pathname === "/live-chat" && u.searchParams.get("replay") === "1";
  } catch {
    return false;
  }
};

/** X's transcription lines (chat type 45) that X counts final; X's `ts` is in nanoseconds. */
const TRANSCRIPTION = 45;

/**
 * A page of X's recording chat (JSON lines) as the Space's captions, keyed by the Space
 * (`broadcastId`); null for a page with none.
 */
export function renderSpaceCaptions(url: string, text: string): EngineBatch | null {
  const spaceId = new URL(url).searchParams.get("broadcastId") ?? "";
  if (!SPACE_ID.test(spaceId)) return null;
  const captions = text.split("\n").flatMap((line) => {
    let m: Json;
    try {
      m = record(JSON.parse(line));
    } catch {
      return [];
    }
    const said = asString(m.message);
    const who = asString(m.userId);
    const ts = asString(m.ts);
    if (
      m.chatType !== TRANSCRIPTION ||
      m.final !== true ||
      !said ||
      who === undefined ||
      ts === undefined ||
      !/^\d{7,}$/.test(ts)
    )
      return [];
    return [{ periscopeId: who, text: said, at: new Date(Number(ts.slice(0, -6))).toISOString() }];
  });
  return captions.length === 0
    ? null
    : { ...renderEngineBatch("LiveChatReplay", {}, {}), key: spaceId, spaceCaptions: captions };
}

/** A profile's people pages (X's Followers, Following, Followers you know, Verified Followers). */
const PEOPLE_PAGES = /^(Followers|Following|FollowersYouKnow|BlueVerifiedFollowers)$/;

/**
 * Everything in one response for the engine's screens. People are the ones X lists (search
 * People, Who to follow, a profile's own header), not every post's author.
 */
export function renderEngineBatch(op: string, variables: Json, body: unknown): EngineBatch {
  // Recent results belong to this matchup's window, independently of the live game's store.
  if (op === "NBAMatchup" || op === "NBAMatchupSeason") return readNbaMatchup(op, variables, body);
  const people: Array<string> = [];
  const sections: Array<EnginePeopleSection> = [];
  const order: Array<string> = [];
  const modules: Array<EngineModule> = [];
  const tombstones = new Map<string, EngineTombstone>();
  const conversations = new Map<string, NonNullable<EnginePost["conversation"]>>();
  const trends: Array<EngineTrend> = [];
  const notifications: Array<EngineNotification> = [];
  const lists: Array<EngineList> = [];
  const communities = new Map<string, EngineCommunity>();
  const communityAdmin = new Map<string, EngineCommunityAdmin>();
  const games = new Map<string, EngineGame>();
  const data = record(record(body).data);
  const nhl = NHL_GAME_CALLS.test(op);
  if (nhl) for (const game of readNhlGames(op, variables, data)) games.set(game.gameId, game);
  if (MLB_GAME_CALLS.test(op))
    for (const game of readMlbGames(op, variables, data)) games.set(game.gameId, game);
  if (FOOTBALL_CALLS.test(op))
    for (const game of readFootballGames(op, variables, data)) games.set(game.gameId, game);
  if (SOCCER_CALLS.test(op))
    for (const game of readSoccerGames(op, variables, data)) games.set(game.gameId, game);
  let prompt: EnginePrompt | undefined;
  const replyMore: Array<EngineReplyMore> = [];
  let top: string | null = null;
  let bottom: string | null = null;
  const explore = op === "ExplorePage" || op === "GenericTimelineById";
  // Depth first in document order, each node with the header of the module it sits in.
  const stack: Array<{ node: unknown; group: string | null }> = [{ node: body, group: null }];
  while (stack.length > 0) {
    const { node, group } = stack.pop()!;
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push({ node: node[i], group });
      continue;
    }
    if (!isRecord(node)) continue;
    const type = node.itemType;
    // Listed before the entry's post, so a post under X's notice is listed in the entry's place.
    const listedGone = entryTombstone(node);
    if (listedGone !== undefined && !tombstones.has(listedGone.id)) {
      tombstones.set(listedGone.id, listedGone);
      if (!order.includes(listedGone.id)) order.push(listedGone.id);
    }
    if (type === "TimelineTweet") {
      const id = listedId(node);
      if (id !== undefined && !order.includes(id)) order.push(id);
    }
    const amongPosts =
      typeof node.entryId === "string" &&
      node.entryId.startsWith("who-to-follow") &&
      Array.isArray(record(node.content).items) &&
      asString(record(record(node.content).header).text) !== undefined;
    // A Who to follow among the posts is a module, not one of a page's titled boxes of people.
    const section = amongPosts ? undefined : readSection(node);
    if (section !== undefined) sections.push(section);
    // Listed before its posts, which the walk reaches next, so the header draws where X put it.
    const titled = explore ? readPostsModule(node) : undefined;
    if (titled !== undefined && !order.includes(titled.id)) {
      order.push(titled.id);
      modules.push(titled);
    }
    if (type === "TimelineUser") {
      const user = readUser(record(node.user_results).result);
      if (user !== undefined && !people.includes(user.userId)) people.push(user.userId);
    } else if (amongPosts && typeof node.entryId === "string") {
      // X's Who to follow among the posts, under its header: listed where it sits, its people in
      // X's order. A box with no header is a people page's own list.
      const content = record(node.content);
      const userIds = arr(content.items).flatMap(
        (item) =>
          readUser(result(record(record(record(item).item).itemContent).user_results))?.userId ??
          [],
      );
      if (userIds.length > 0 && !order.includes(node.entryId)) {
        order.push(node.entryId);
        modules.push({
          id: node.entryId,
          title: asString(record(content.header).text)!,
          userIds,
        });
      }
    } else if (
      typeof node.entryId === "string" &&
      record(node.content).displayType === "VerticalConversation"
    ) {
      // A self-thread or a reply under its parent, which X draws joined by a line.
      const module = node.entryId;
      const ids = arr(record(node.content).items).flatMap((item) =>
        tweetId(record(record(item).item).itemContent),
      );
      ids.forEach((id, index) => conversations.set(id, { id: module, index, size: ids.length }));
    } else if (type === "TimelineTrend") {
      const trend = readTrend(node, group);
      if (trend !== undefined) trends.push(trend);
    } else if (explore && type === "TimelineEventSummary") {
      const event = readExploreEvent(node, group);
      if (event !== undefined) trends.push(event);
    } else if (type === "TimelineNotification") {
      const n = readNotification(node);
      if (n !== undefined) notifications.push(n);
    } else if (type === "TimelineTweet" && op === "NotificationsTimeline") {
      // A reply or a mention is a notification that is the post itself.
      for (const id of tweetId(node))
        notifications.push({
          id: `post-${id}`,
          kind: "post",
          icon: "",
          text: "",
          at: null,
          users: [],
          postIds: [id],
        });
    } else if (type === "TimelineTwitterList") {
      const list = readList(node, group);
      if (list !== undefined) lists.push(list);
    } else if (node.__typename === "Community") {
      const community = readCommunity(node);
      if (community !== undefined && !communities.has(community.communityId))
        communities.set(community.communityId, community);
      const admin = readCommunityAdmin(node);
      if (admin !== undefined)
        communityAdmin.set(admin.communityId, {
          ...communityAdmin.get(admin.communityId),
          ...admin,
        });
    } else if (
      !nhl &&
      !op.startsWith("MLB") &&
      !op.startsWith("Soccer") &&
      isRecord(record(node.summary).away) &&
      isRecord(record(node.summary).home) &&
      typeof node.rest_id === "string" &&
      !games.has(node.rest_id)
    ) {
      // A game: X's summary names its two sides, whichever call sent it.
      const game = readGame(node);
      if (game !== undefined) games.set(game.gameId, game);
    } else if (type === "TimelineMessagePrompt") {
      prompt ??= readPrompt(node);
    } else if (
      op === "TweetDetail" &&
      (node.cursorType === "ShowMoreThreads" || node.cursorType === "ShowMoreThreadsPrompt")
    ) {
      // X's prompt draws its line beside a plain "Show": the line is what names the button.
      const treatment = record(node.displayTreatment);
      const label = asString(treatment.labelText) ?? asString(treatment.actionText);
      const cursor = asString(node.value);
      if (label !== undefined && cursor !== undefined) replyMore.push({ cursor, label });
    } else if (node.cursorType === "Top" || node.cursorType === "Bottom") {
      const value = asString(node.value) ?? null;
      if (node.cursorType === "Top") top ??= value;
      else bottom ??= value;
    }
    // Tweets carry no people, trends or Lists worth listing; their insides are read by the post walk.
    if (node.__typename === "Tweet" || type === "TimelineNotification") continue;
    const header = asString(record(node.header).text);
    const values = Object.values(node);
    for (let i = values.length - 1; i >= 0; i--)
      stack.push({ node: values[i], group: header ?? group });
  }
  const missing = directTombstone(op, variables, record(body));
  if (missing !== undefined && !tombstones.has(missing.id)) {
    tombstones.set(missing.id, missing);
    if (!order.includes(missing.id)) order.push(missing.id);
  }
  // A List's own page names it in its header.
  if (op === "ListByRestId") {
    const list = readList({ list: data.list }, null);
    if (list !== undefined) lists.push(list);
  }
  const pinnedLists = readPinnedLists(record(body));
  const written = readListWrite(op, data);
  if (written !== undefined) lists.push(written);
  // X's DeleteList answers with no List; an answer with errors deleted nothing.
  const deleted = asString(variables.listId);
  const listDeleted =
    op === "DeleteList" &&
    deleted !== undefined &&
    X_ID.test(deleted) &&
    isRecord(record(body).data) &&
    !Array.isArray(record(body).errors)
      ? deleted
      : undefined;
  const exploreTabs = readExploreTabs(record(body));
  // X's GIF search is no timeline: its tiles and its next page's cursor sit in one slice.
  const gifSlice = op === "GifSearch" ? record(data.gif_search_slice) : null;
  if (gifSlice !== null) bottom = asString(record(gifSlice.slice_info).next_cursor) ?? null;
  const folders = readFolderChange(op, variables, data);
  const claims = readClaims(op, data);
  const chatUnread = op === "ViewerBadgeCounts" ? readChatUnread(data) : undefined;
  const articles = walkTweets(body, readArticle);
  const space = readSpace(op, data);
  const asked = asString(variables.id);
  const about = readAbout(op, data);
  const spaceUnavailable =
    op === "AudioSpaceById" && space === undefined && asked !== undefined && SPACE_ID.test(asked)
      ? asked
      : undefined;
  // X's odds call names its game in the request, not always in the answer.
  const oddsFor = op === "NBAGameOdds" ? asString(variables.rest_id) : undefined;
  if (oddsFor !== undefined && X_ID.test(oddsFor))
    games.set(oddsFor, {
      ...(games.get(oddsFor) ?? unknownGame(oddsFor)),
      odds: readOdds(record(data.nba_game).betting_odds_v2),
    });
  return {
    op,
    // The user's Communities, once X answered with the list (empty, when they left the last one):
    // the hub's carousel, and the composer's audience card (CommunitiesMembershipsSlice, whose
    // slice sits under X's older viewer).
    key:
      op === "CarouselQuery" || op === "CommunitiesMembershipsSlice"
        ? [data.viewer_v2, data.viewer].some((v) =>
            Array.isArray(
              record(result(record(v).user_results).community_memberships_slice).items_results,
            ),
          )
          ? "communities:mine"
          : null
        : // An error alone (X's rate limit) carries no list, so it is no answer of nobody, nor
          // of an empty folder.
          (PEOPLE_PAGES.test(op) &&
              !Array.isArray(record(record(result(data.user).timeline).timeline).instructions)) ||
            (op === "BookmarkFolderTimeline" &&
              !Array.isArray(
                record(record(data.bookmark_collection_timeline).timeline).instructions,
              ))
          ? null
          : // Bookmarks X answered, posts or none: with no folder list beside it, no Premium.
            op === "Bookmarks"
            ? Array.isArray(record(record(data.bookmark_timeline_v2).timeline).instructions)
              ? "bookmarks"
              : null
            : keyOf(op, variables, exploreTabs),
    // Explore asks with an empty cursor for its first page.
    cursor: asString(variables.cursor) || null,
    top,
    bottom,
    // X's own composer answers with the post it created, outside any timeline.
    posts:
      op === "postListQuery"
        ? walkTweets(body, readRadarPost)
        : renderPostsFromGraphql(
            /^Create(Note)?Tweet$/.test(op) ? (readCreatedTweet(body) ?? body) : body,
          ).map((p) => {
            const conversation = conversations.get(p.postId);
            return conversation === undefined ? p : { ...p, conversation };
          }),
    // X's About names its person without bio, counts or follow state; its rows go in `about`.
    users:
      op === "AboutAccountQuery"
        ? []
        : readUsers(body, op === "UserByScreenName" ? result(data.user) : undefined),
    people,
    sections,
    order,
    modules,
    ...(tombstones.size === 0 ? {} : { tombstones: [...tombstones.values()] }),
    trends,
    notifications,
    lists,
    communities: [...communities.values()],
    ...(articles.length === 0 ? {} : { articles }),
    homeTabs: readHomeTabs(record(body)),
    exploreTabs,
    viewer: op === "Viewer" ? readViewer(result(record(data.viewer).user_results)) : null,
    ...(games.size > 0
      ? { games: [...games.values()] }
      : // X's schedule answered with no games that day: the day is empty, not unknown.
        op === "NBASchedule" && Array.isArray(record(data.nba_schedule).games)
        ? { games: [] }
        : {}),
    ...(gifSlice === null ? {} : { gifs: arr(gifSlice.items).flatMap(readGif) }),
    ...(prompt === undefined ? {} : { prompt }),
    ...(replyMore.length === 0 ? {} : { replyMore }),
    ...readAnalytics(op, data),
    ...readAccountAnalytics(op, variables, data),
    ...readStoryAndLeague(op, data),
    ...(folders === undefined ? {} : { bookmarkFolders: folders }),
    ...(claims === undefined ? {} : { claims }),
    ...(chatUnread === undefined ? {} : { chatUnread }),
    ...readRadar(op, variables, data),
    ...readXArticles(op, data),
    ...(listDeleted === undefined ? {} : { listDeleted }),
    ...(pinnedLists === undefined ? {} : { pinnedLists }),
    ...(space === undefined ? {} : { spaces: [space] }),
    ...readSpaceAnalytics(op, variables, data),
    ...readLiveAnalytics(op, variables, data),
    ...readActiveFollowers(op, variables, data),
    ...readVideoAnalytics(op, variables, data),
    ...readPostAnalytics(op, variables, data),
    ...(spaceUnavailable === undefined ? {} : { spaceUnavailable }),
    ...(about === undefined ? {} : { about }),
    ...(communityAdmin.size === 0 ? {} : { communityAdmin: [...communityAdmin.values()] }),
    ...readCommunityCreate(op, data),
    ...readModeration(op, variables, data),
  };
}

const DAY_MS = 86_400_000;

function readChatUnread(data: Json) {
  const counts = record(result(record(data.viewer_v2).user_results).badge_counts);
  const valid = (n: unknown): n is number =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  return [counts.xchat_unread_count, counts.dm_unread_count].find(valid);
}
/** Milliseconds from a number, or from an ISO time or X's `{ iso8601_time }`; NaN for neither. */
const msOf = (value: unknown) =>
  typeof value === "number"
    ? value
    : Date.parse(asString(value) ?? asString(record(value).iso8601_time) ?? "");

/** The days a range of X's analytics spans; X's ranges end a millisecond short of midnight. */
const spanDays = (from: unknown, to: unknown) => Math.round((msOf(to) - msOf(from)) / DAY_MS);

/**
 * X's account analytics queries (x.com/i/account_analytics) and the range each asked for, in
 * days. The video overview asks for its range and the one before it at once.
 */
const ACCOUNT_ANALYTICS: Readonly<
  Record<string, (v: Json) => { kind: EngineAccountAnalytics["kind"]; days: number | null }>
> = {
  accountOverviewDailyQuery: (v) => ({
    kind: "overview",
    days: spanDays(v.current_from, v.current_to),
  }),
  accountOverviewHourlyQuery: (v) => ({
    kind: "overview",
    days: spanDays(v.current_from, v.current_to),
  }),
  contentPageQuery: (v) => ({ kind: "content", days: spanDays(v.from_time, v.to_time) }),
  mediaMetricsQuery: (v) => ({
    kind: "video",
    days: Math.round(spanDays(v.from_timestamp, v.to_timestamp) / 2),
  }),
  videoListProviderQuery: () => ({ kind: "videos", days: null }),
  audienceOverviewDataQuery: (v) => ({
    kind: "audience",
    days: spanDays(v.from_time_incl, v.to_time_excl),
  }),
};

/** `<kind>:<days>` for an account analytics answer; undefined for any other operation. */
function accountAnalyticsKey(op: string, variables: Json): string | null | undefined {
  if (!Object.hasOwn(ACCOUNT_ANALYTICS, op)) return undefined;
  const { kind, days } = ACCOUNT_ANALYTICS[op]!(variables);
  // X's next pages of videos, as its own list scrolls: Xtend lists the first.
  if (days === null)
    return variables.cursor === null || variables.cursor === undefined ? kind : null;
  return Number.isSafeInteger(days) && days > 0 ? `${kind}:${days}` : null;
}

/** X's overview counts its engagement types as these metrics (its `cd` map). */
const ENGAGEMENT_METRIC: Readonly<Record<string, string>> = {
  Bookmark: "Bookmark",
  Displayed: "Impressions",
  Fav: "Likes",
  Follow: "Follows",
  ProfilePic: "ProfileVisits",
  QuoteCreate: "CreateQuote",
  QuoteTweet: "Retweets",
  Reply: "Replies",
  ReplyCreate: "CreateReply",
  Retweet: "Retweets",
  Share: "Share",
  TweetCreate: "CreateTweet",
  Unfollow: "Unfollows",
};

/** Sums X's `{ engagement_type, count }` rows by metric. */
function countRows(rows: ReadonlyArray<unknown>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows) {
    const metric = ENGAGEMENT_METRIC[asString(record(row).engagement_type) ?? ""];
    if (metric !== undefined) out[metric] = (out[metric] ?? 0) + Number(record(row).count ?? 0);
  }
  return out;
}

/** X's rows by the day (its UTC midnight) each counts. */
function rowsByDay(rows: unknown): ReadonlyMap<number, ReadonlyArray<unknown>> {
  const out = new Map<number, Array<unknown>>();
  for (const row of arr(rows)) {
    const day = msOf(record(row).timestamp);
    out.set(day, [...(out.get(day) ?? []), row]);
  }
  return out;
}

/** X's `[{ metric_type, metric_value }]` as counts; a value X leaves out is 0. */
const metricValues = (values: unknown): Record<string, number> =>
  Object.fromEntries(
    arr(values).flatMap((m) => {
      const type = asString(record(m).metric_type);
      return type === undefined ? [] : [[type, asNumber(record(m).metric_value)]];
    }),
  );

/** X's follows and unfollows per day, which replace the engagement rows' own (X's `cj`). */
const followsByDay = (series: unknown) =>
  new Map(
    arr(series).map((point) => [
      msOf(record(point).timestamp),
      metricValues(record(point).metric_values),
    ]),
  );
const followsOf = (counts: Readonly<Record<string, number>>) => ({
  Follows: counts.Follows ?? 0,
  Unfollows: counts.Unfollows ?? 0,
});

const MEDIA_KEY = /^(7|13)_(\d{1,20})$/;
const HOUR_MS = 3_600_000;

/** Adds each metric of `list` up. */
const sumMetrics = (list: ReadonlyArray<Readonly<Record<string, number>>>) => {
  const out: Record<string, number> = {};
  for (const m of list) for (const [k, v] of Object.entries(m)) out[k] = (out[k] ?? 0) + v;
  return out;
};

/** X's `{ active_count, is_approximate }`; null when X's answer carries none. */
const activeOf = (value: unknown): EngineActiveFollowers | null => {
  const active = record(value);
  const count = asCount(active.active_count);
  return count === null ? null : { count, approximate: active.is_approximate === true };
};

/** What X's overview answers say beside their series, whichever granularity X asked for. */
const overviewTotals = (viewer: Json) => {
  const previousFollows = [...followsByDay(viewer.legacy_previous_metrics).values()];
  // X sends it as a string ("6").
  const verified = Number(viewer.verified_follower_count ?? Number.NaN);
  return {
    previous: {
      ...countRows(arr(viewer.previous_totals)),
      Follows: previousFollows.reduce((n, d) => n + (d.Follows ?? 0), 0),
      Unfollows: previousFollows.reduce((n, d) => n + (d.Unfollows ?? 0), 0),
    },
    followers: asNumber(record(viewer.relationship_counts).followers),
    verifiedFollowers: Number.isFinite(verified) ? verified : null,
    activeFollowers: activeOf(viewer.realtime_active_followers),
  };
};

/** X's audience rows (its breakdown by age, gender, app and following, then by country). */
const readAudienceRows = (rows: unknown, countries: unknown): Array<EngineAudienceRow> => {
  const text = (value: unknown) => asString(value) ?? null;
  return [...arr(rows), ...arr(countries)]
    .map((value) => {
      const r = record(value);
      const network = text(r.is_in_network);
      return {
        type: asString(r.engagement_type) ?? "",
        count: Number(r.count ?? 0),
        age: text(r.age),
        gender: text(r.gender),
        app:
          r.client_app_id === undefined || r.client_app_id === null
            ? null
            : String(r.client_app_id),
        country: text(r.country),
        // X's page counts "true" as followers and any other value it sends as not.
        inNetwork: network === null || network === "" ? null : network === "true",
      };
    })
    .filter((r) => r.type !== "");
};

/**
 * X's account analytics answers, read as X's page reads them.
 * Each kind keeps X's own numbers; what X's page derives (engagement rate, totals) is the screen's.
 */
function readAccountAnalytics(
  op: string,
  variables: Json,
  data: Json,
): Pick<EngineBatch, "accountAnalytics"> {
  const key = accountAnalyticsKey(op, variables);
  if (key === undefined || key === null) return {};
  const days = Number(key.split(":")[1]);
  const viewer = result(record(data.viewer_v2).user_results);
  // An error alone (X's rate limit, no access) carries no user.
  if (viewer.__typename !== "User") return {};
  switch (op) {
    case "accountOverviewDailyQuery": {
      const from = msOf(variables.current_from);
      const byDay = rowsByDay(viewer.current_time_series);
      const backfill = rowsByDay(viewer.hourly_backfill);
      const daily = Array.from({ length: days }, (_, i) =>
        countRows(byDay.get(from + i * DAY_MS) ?? []),
      );
      // The latest days X has not counted yet read from its hourly counts, as X's page does.
      for (let i = days - 1; i >= 0 && (daily[i]!.Impressions ?? 0) === 0; i--) {
        const hours = backfill.get(from + i * DAY_MS);
        if (hours !== undefined) daily[i] = countRows(hours);
      }
      const follows = followsByDay(viewer.legacy_current_metrics);
      return {
        accountAnalytics: {
          kind: "overview",
          days,
          from: new Date(from).toISOString(),
          daily: daily.map((counts, i) => {
            const day = follows.get(from + i * DAY_MS);
            return day === undefined ? counts : { ...counts, ...followsOf(day) };
          }),
          hours: null,
          ...overviewTotals(viewer),
        },
      };
    }
    case "accountOverviewHourlyQuery": {
      // X asks from the local midnight of its range's first day, by the hour.
      const from = msOf(variables.current_from);
      const byHour = rowsByDay(viewer.current_time_series);
      const follows = followsByDay(viewer.legacy_current_metrics);
      const hours = Array.from({ length: days * 24 }, (_, i) => {
        const counts = countRows(byHour.get(from + i * HOUR_MS) ?? []);
        const hour = follows.get(from + i * HOUR_MS);
        return hour === undefined ? counts : { ...counts, ...followsOf(hour) };
      });
      return {
        accountAnalytics: {
          kind: "overview",
          days,
          from: new Date(from).toISOString(),
          daily: Array.from({ length: days }, (_, d) =>
            sumMetrics(hours.slice(d * 24, d * 24 + 24)),
          ),
          hours,
          ...overviewTotals(viewer),
        },
      };
    }
    case "contentPageQuery":
      return {
        accountAnalytics: {
          kind: "content",
          days,
          posts: arr(viewer.tweets_results).flatMap((entry) => {
            const tweet = result(entry);
            const postId = asString(tweet.rest_id);
            const details = record(tweet.details);
            if (postId === undefined || !X_ID.test(postId)) return [];
            const range = arr(details.display_text_range);
            const text = [...(asString(details.full_text) ?? "")];
            return [
              {
                postId,
                text: text.slice(asNumber(range[0]), asNumber(range[1]) || undefined).join(""),
                createdAt: new Date(asNumber(details.created_at_ms)).toISOString(),
                reply: asString(record(tweet.reply_to_results).rest_id) !== undefined,
                community: asString(record(tweet.community_results).rest_id) !== undefined,
                metrics: metricValues(tweet.organic_metrics_total),
              },
            ];
          }),
        },
      };
    case "mediaMetricsQuery": {
      // X counts the range only, from its first day; the rows before are the range before it.
      const start = msOf(variables.to_timestamp) + 1 - days * DAY_MS;
      const daily: Array<Record<string, number>> = Array.from({ length: days }, () => ({}));
      for (const point of arr(
        record(viewer.media_metrics_time_series_for_publisher).metric_values,
      )) {
        const day = daily[Math.floor((msOf(record(point).timestamp) - start) / DAY_MS)];
        if (day !== undefined)
          for (const [metric, value] of Object.entries(metricValues(record(point).metric_values)))
            day[metric] = (day[metric] ?? 0) + value;
      }
      return {
        accountAnalytics: {
          kind: "video",
          days,
          totals: sumMetrics(daily),
          from: new Date(start).toISOString(),
          daily,
        },
      };
    }
    case "videoListProviderQuery": {
      const seen = new Set<string>();
      const videos = arr(record(viewer.get_media_filtered).media_results).flatMap((entry) => {
        const media = result(entry);
        const mediaKey = asString(media.media_key) ?? "";
        const id = MEDIA_KEY.exec(mediaKey)?.[2];
        if (id === undefined || seen.has(mediaKey)) return [];
        seen.add(mediaKey);
        const info = record(media.media_info);
        const views = record(media.video_view_count).total;
        return [
          {
            mediaKey,
            name: asString(media.video_media_name) ?? "",
            views: typeof views === "number" ? views : asNumber(media.public_video_view_count),
            durationMs: asNumber(info.duration_millis),
            previewUrl: asString(record(info.preview_image).original_img_url) ?? null,
            // A media id is a snowflake: its time is in its upper bits, as X's page reads it.
            createdAt: new Date(Number((BigInt(id) >> 22n) + 1_288_834_974_657n)).toISOString(),
          },
        ];
      });
      return {
        accountAnalytics: {
          kind: "videos",
          videos: videos.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt)),
        },
      };
    }
    case "audienceOverviewDataQuery": {
      return {
        accountAnalytics: {
          kind: "audience",
          days,
          rows: readAudienceRows(
            viewer.uec_metrics_daily_time_series_count,
            viewer.uec_country_metrics_daily_time_series_count,
          ),
          activeMetric: asString(arr(variables.requested_metrics)[0]) ?? null,
          // X's heatmap sums each hour's values.
          active: arr(viewer.organic_metrics_time_series).flatMap((point) => {
            const at = msOf(record(point).timestamp);
            const values = Object.values(metricValues(record(point).metric_values));
            return Number.isFinite(at)
              ? [{ at: new Date(at).toISOString(), count: values.reduce((a, b) => a + b, 0) }]
              : [];
          }),
        },
      };
    }
    default:
      return {};
  }
}

/** X's Active followers tile for the window it asked about (activeFollowersTileQuery). */
function readActiveFollowers(
  op: string,
  variables: Json,
  data: Json,
): Pick<EngineBatch, "activeFollowers"> {
  const window = asString(variables.window);
  if (op !== "activeFollowersTileQuery" || window === undefined) return {};
  const active = activeOf(result(record(data.viewer_v2).user_results).realtime_active_followers);
  return active === null ? {} : { activeFollowers: { window, ...active } };
}

/** X's `[{ name, value }]` shares, in percent. */
const sharesOf = (value: unknown) =>
  arr(value).flatMap((d) => {
    const name = asString(record(d).name);
    const share = Number(record(d).value);
    return name === undefined || !Number.isFinite(share) ? [] : [{ name, share }];
  });

/**
 * A video's own page of X's analytics (bundle.AccountAnalytics): its numbers for all time
 * (videoDetailsProviderQuery) and the posts that carry it (videoDetailsProviderMediaPostsQuery).
 */
function readVideoAnalytics(
  op: string,
  variables: Json,
  data: Json,
): Pick<EngineBatch, "videoAnalytics"> {
  const media = record(data.api_media_v2);
  const mediaKey = asString(media.media_key);
  if (mediaKey === undefined || !MEDIA_KEY.test(mediaKey)) return {};
  // X counts views and watch time as digit strings.
  const n = (value: unknown) => asCount(value) ?? 0;
  if (op === "videoDetailsProviderMediaPostsQuery")
    return {
      videoAnalytics: {
        kind: "posts",
        mediaKey,
        posts: arr(media.get_media_posts_results).flatMap((entry) => {
          const tweet = result(entry);
          const postId = asString(tweet.rest_id);
          const details = record(tweet.details);
          if (postId === undefined || !X_ID.test(postId)) return [];
          const range = arr(details.display_text_range);
          const text = [...(asString(details.full_text) ?? "")];
          const counts = record(tweet.counts);
          return [
            {
              postId,
              text: text.slice(asNumber(range[0]), asNumber(range[1]) || undefined).join(""),
              createdAt: new Date(asNumber(details.created_at_ms)).toISOString(),
              reply: false,
              community: false,
              metrics: {
                Impressions: n(record(tweet.views).count),
                Likes: n(counts.favorite_count),
                Replies: n(counts.reply_count),
                Retweets: n(counts.retweet_count),
              },
            },
          ];
        }),
      },
    };
  if (op !== "videoDetailsProviderQuery" || (variables.start_time_ms ?? null) !== null) return {};
  const counts = (c: unknown) => ({
    views: n(record(c).video_views),
    watchMs: n(record(c).watch_time_ms),
  });
  const info = record(media.media_info);
  return {
    videoAnalytics: {
      kind: "video",
      video: {
        mediaKey,
        name: asString(media.video_media_name) ?? "",
        previewUrl: asString(record(info.preview_image).original_img_url) ?? null,
        views: n(record(media.total_views).total),
        completionRate: Number(record(media.video_completion_rate).total ?? 0) || 0,
        averageWatchMs: Number(media.average_watch_time_for_video ?? 0) || 0,
        quartiles: arr(media.video_quartile_views).map((q) => ({
          stage: asString(record(q).stage) ?? "",
          views: n(record(q).total),
        })),
        series: arr(record(media.video_detail_time_series).timeseries).flatMap((point) => {
          const at = Number(record(point).timestamp_ms);
          const organic = counts(record(point).organic_media_counts);
          const promoted = counts(record(point).promoted_media_counts);
          return Number.isFinite(at)
            ? [
                {
                  at: new Date(at).toISOString(),
                  views: organic.views + promoted.views,
                  watchMs: organic.watchMs + promoted.watchMs,
                },
              ]
            : [];
        }),
        countries: sharesOf(media.get_country_distribution_for_video),
        devices: sharesOf(media.get_client_distribution_for_video),
      },
    },
  };
}

/**
 * A post's page of X's account analytics (x.com/i/account_analytics/content/<id>): X's totals for
 * it, who engaged with it, and its engagements by the minute, which X's page asks for again every
 * ten seconds while it shows.
 */
function readPostAnalytics(
  op: string,
  variables: Json,
  data: Json,
): Pick<EngineBatch, "postAnalytics"> {
  const tweet = result(data.tweet_result_by_rest_id);
  const postId = asString(tweet.rest_id);
  if (tweet.__typename !== "Tweet" || postId === undefined || !X_ID.test(postId)) return {};
  switch (op) {
    case "postDetailsProviderMetricsTotalQuery":
      return {
        postAnalytics: {
          kind: "totals",
          postId,
          metrics: metricValues(tweet.organic_metrics_total),
        },
      };
    case "postDetailsProviderAudienceQuery":
      return {
        postAnalytics: {
          kind: "audience",
          postId,
          rows: readAudienceRows(
            tweet.uec_metrics_daily_time_series_count,
            tweet.uec_country_metrics_daily_time_series_count,
          ),
        },
      };
    case "postDetailsProviderRealtimeDataQuery": {
      const to = Number(variables.toTimestamp);
      if (variables.granularity !== "OneMinute" || !Number.isFinite(to)) return {};
      return {
        postAnalytics: {
          kind: "realtime",
          postId,
          realtime: {
            to: new Date(to).toISOString(),
            minutes: arr(record(tweet.uec_instant_refresh).items).flatMap((item) => {
              const at = Number(record(item).timestamp);
              const type = asString(record(item).engagement_type);
              return Number.isFinite(at) && type !== undefined
                ? [{ at: new Date(at).toISOString(), type, count: Number(record(item).count ?? 0) }]
                : [];
            }),
          },
        },
      };
    }
    default:
      return {};
  }
}

const recordOf = (value: unknown): EngineRecord | null => {
  const r = record(value);
  return typeof r.wins === "number" && typeof r.losses === "number"
    ? { wins: r.wins, losses: r.losses }
    : null;
};
const numberOr = (value: unknown) => (typeof value === "number" ? value : null);
/** X's name for a conference or division, its alias when the name is empty. */
const groupName = (value: unknown) =>
  asString(record(value).name) || asString(record(value).alias) || "";

/**
 * X's news story (AiTrendByRestId) and its NBA league page's standings and stat leaders
 * (NBAStandings, NBALeaders), as X's pages read them: standings in each division by X's rank,
 * then by games over .500 and wins; leaders by rank.
 */
function readStoryAndLeague(
  op: string,
  data: Json,
): Pick<EngineBatch, "story" | "standings" | "leaders"> {
  if (op === "AiTrendByRestId") {
    const page = record(result(data.ai_trend_by_rest_id).page);
    const article = record(page.article);
    const title = asString(article.title);
    if (title === undefined) return {};
    const updated = Number(page.last_updated_at_ms);
    return {
      story: {
        title,
        summary: asString(record(article.article_text).text) ?? "",
        updatedAt: updated > 0 ? new Date(updated).toISOString() : null,
        disclaimer: asString(page.disclaimer) ?? null,
        timelines: arr(page.post_timelines).flatMap((t) => {
          const timelineId = asString(record(record(t).post_timeline).id);
          return timelineId === undefined
            ? []
            : [{ label: asString(record(t).label) ?? "", timelineId }];
        }),
      },
    };
  }
  if (op === "NBAStandings") {
    const conferences = record(data.nba_standings).conferences;
    if (!Array.isArray(conferences)) return {};
    const rank = (t: Json) => numberOr(t.division_rank) ?? Number.MAX_SAFE_INTEGER;
    return {
      standings: conferences.map((c) => ({
        name: groupName(record(c).conference),
        divisions: arr(record(c).divisions).map((d) => ({
          name: groupName(record(d).division),
          teams: arr(record(d).teams)
            .map(record)
            .toSorted(
              (a, b) =>
                rank(a) - rank(b) ||
                asNumber(b.wins) - asNumber(b.losses) - (asNumber(a.wins) - asNumber(a.losses)) ||
                asNumber(b.wins) - asNumber(a.wins),
            )
            .map((t) => ({
              teamId: asString(record(t.team).rest_id) ?? "",
              abbreviation: asString(t.abbreviation) ?? "",
              name: asString(t.name) ?? "",
              wins: asNumber(t.wins),
              losses: asNumber(t.losses),
              gamesBack: numberOr(t.games_behind_division),
              home: recordOf(t.home),
              road: recordOf(t.road),
              division: recordOf(t.vs_division),
              conference: recordOf(t.vs_conference),
              pointsFor: numberOr(t.points_for),
              pointsAgainst: numberOr(t.points_against),
              pointDiff: numberOr(t.point_diff),
              streak: asString(t.streak) || null,
              lastTen: recordOf(t.last_10),
            })),
        })),
      })),
    };
  }
  if (op === "NBALeaders") {
    const categories = record(data.nba_leaders).categories;
    if (!Array.isArray(categories)) return {};
    return {
      leaders: categories.flatMap((c) => {
        const leaders = arr(record(c).leaders)
          .map(record)
          .toSorted((a, b) => asNumber(a.rank) - asNumber(b.rank))
          .map((l) => {
            const info = record(record(l.player).info);
            return {
              rank: asNumber(l.rank),
              name: asString(info.full_name) ?? asString(l.name) ?? "",
              position: asString(info.position) ?? asString(l.position) ?? null,
              value: asString(l.display_value) ?? String(asNumber(l.value)),
              headshotUrl: asString(record(info.headshot).url) ?? null,
            };
          });
        return leaders.length === 0
          ? []
          : [
              {
                key: asString(record(c).key) ?? "",
                title: asString(record(c).name) ?? "",
                leaders,
              },
            ];
      }),
    };
  }
  return {};
}

/** X's Post Analytics numbers (TweetActivityQuery), by X's metric name. */
function readAnalytics(op: string, data: Json): Pick<EngineBatch, "analytics"> {
  const grid = result(data.tweet_result_by_rest_id).datapoints_grid;
  if (op !== "TweetActivityQuery" || !Array.isArray(grid)) return {};
  return {
    analytics: Object.fromEntries(
      grid.flatMap((d) => {
        const metric = asString(record(d).metric_type);
        return metric === undefined ? [] : [[metric, asNumber(record(d).metric_value)]];
      }),
    ),
  };
}

/** A bookmark folder in X's BookmarkCollection shape; none without an id or a name. */
function readFolder(value: Json): ReadonlyArray<EngineBookmarkFolder> {
  const folderId = asString(value.id);
  const name = asString(value.name);
  if (folderId === undefined || !X_ID.test(folderId) || name === undefined) return [];
  const imageUrl = asString(record(record(value.media).media_info).original_img_url) ?? null;
  return [{ folderId, name, imageUrl }];
}

/**
 * What X's folder calls say of the user's bookmark folders (bundle.BookmarkFolders' operations):
 * the list, or what X's own dialog or row just did, which X's writes answer with "Done".
 */
function readFolderChange(op: string, variables: Json, data: Json): EngineFolderChange | undefined {
  const id = (k: string) => {
    const value = asString(variables[k]);
    return value !== undefined && X_ID.test(value) ? value : undefined;
  };
  const folderId = id("bookmark_collection_id");
  const postId = id("tweet_id");
  switch (op) {
    case "BookmarkFoldersSlice": {
      const slice = record(result(record(data.viewer).user_results).bookmark_collections_slice);
      return Array.isArray(slice.items)
        ? { kind: "list", folders: slice.items.flatMap((i) => readFolder(record(i))) }
        : undefined;
    }
    case "createBookmarkFolder":
    case "EditBookmarkFolder": {
      const update = data.bookmark_collection_update;
      // X files a new folder as its answer has it, and a renamed one under the name it asked for.
      const [folder] =
        op === "createBookmarkFolder"
          ? readFolder(record(data.bookmark_collection_create))
          : isRecord(update)
            ? readFolder({ ...update, name: variables.name })
            : [];
      return folder === undefined ? undefined : { kind: "saved", folder };
    }
    case "DeleteBookmarkFolder":
      return data.bookmark_collection_delete === "Done" && folderId !== undefined
        ? { kind: "deleted", folderId }
        : undefined;
    case "bookmarkTweetToFolder":
    case "RemoveTweetFromBookmarkFolder": {
      const added = op === "bookmarkTweetToFolder";
      const answer = added
        ? data.bookmark_collection_tweet_put
        : data.bookmark_collection_tweet_delete;
      return answer === "Done" && folderId !== undefined && postId !== undefined
        ? { kind: "post", folderId, postId, added }
        : undefined;
    }
    default:
      return undefined;
  }
}

/**
 * The features X's GetUserClaims says the account holds: each claim's resources are
 * `client_feature_switch/<feature>/<value>`, and X counts a feature held when its value is "true".
 */
function readClaims(op: string, data: Json): ReadonlyArray<string> | undefined {
  const claims = record(data.viewer_v2).claims;
  if (op !== "GetUserClaims" || !Array.isArray(claims)) return undefined;
  return claims.flatMap((c) =>
    arr(record(c).resources).flatMap((r) => {
      const [kind, feature, value] = (asString(record(r).rest_id) ?? "").split("/");
      return kind === "client_feature_switch" && feature !== undefined && value === "true"
        ? [feature]
        : [];
    }),
  );
}

/** Everyone a response names, in either user shape, first sighting per id. */
function readUsers(body: unknown, profile?: Json): ReadonlyArray<EngineUser> {
  const found = new Map<string, EngineUser>();
  const stack: Array<unknown> = [body];
  while (stack.length > 0) {
    const node = stack.pop();
    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) stack.push(node[i]);
      continue;
    }
    if (!isRecord(node)) continue;
    if (
      node.__typename === "User" &&
      typeof node.rest_id === "string" &&
      !found.has(node.rest_id)
    ) {
      const user = readUser(node);
      if (user === undefined) continue;
      found.set(
        user.userId,
        node === profile
          ? {
              ...user,
              profileDetails: {
                category:
                  asString(record(arr(record(node.professional).category)[0]).name)?.trim() || null,
                birthday: readBirthday(record(node.legacy_extended_profile).birthdate),
              },
            }
          : user,
      );
    }
    const values = Object.values(node);
    for (let i = values.length - 1; i >= 0; i--) stack.push(values[i]);
  }
  return [...found.values()];
}

function readViewer(value: unknown): EngineViewer | null {
  const user = readUser(value);
  return user === undefined
    ? null
    : { userId: user.userId, handle: user.handle, name: user.name, avatarUrl: user.avatarUrl };
}

/** X's REST call, on each profile load, for the people the viewer follows who follow that profile. */
/** X's milliseconds, which it sends as a string of digits, as ISO. */
const msecIso = (value: unknown) =>
  isoOf(typeof value === "string" && /^\d{1,15}$/.test(value) ? Number(value) : value) ?? null;

/**
 * X's About this account (AboutAccountQuery), in the fields X's own About page reads: undefined
 * for an answer that is not one (an error), null when X answered with no account.
 */
function readAbout(op: string, data: Json): EngineAbout | null | undefined {
  if (op !== "AboutAccountQuery" || !isRecord(data.user_result_by_screen_name)) return undefined;
  const value = result(data.user_result_by_screen_name);
  const user = readUser(value);
  if (user === undefined) return null;
  const about = record(value.about_profile);
  const changes = record(about.username_changes);
  const count = Number.parseInt(asString(changes.count) ?? "", 10);
  const lastAt = msecIso(changes.last_changed_at_msec);
  const affiliate = asString(about.affiliate_username);
  const label = record(record(value.identity_profile_labels_highlighted_label).label);
  return {
    userId: user.userId,
    handle: user.handle,
    name: user.name,
    avatarUrl: user.avatarUrl,
    avatarShape: user.avatarShape,
    verified: user.verified || record(value.verification).is_blue_verified === true,
    verifiedType: user.verifiedType,
    joinedAt: msecIso(record(value.core).created_at_ms) ?? user.joinedAt,
    joinedIn: asString(about.created_country) ?? null,
    joinedInAccurate: about.created_country_accurate !== false,
    basedIn: asString(about.account_based_in) ?? null,
    basedInAccurate: about.location_accurate !== false,
    verifiedSince: msecIso(record(record(value.verification_info).reason).verified_since_msec),
    idVerified: record(value.verification_info).is_identity_verified === true,
    affiliate:
      affiliate === undefined || !X_HANDLE.test(affiliate)
        ? null
        : { handle: affiliate, badgeUrl: asString(record(label.badge).url) ?? null },
    usernameChanges: count > 0 && lastAt !== null ? { count, lastAt } : null,
    connectedVia: asString(about.source) ?? null,
  };
}

export const isKnownFollowersUrl = (url: string) =>
  url.includes("/i/api/1.1/friends/following/list.json");

/**
 * How many people the viewer follows follow the profile X asked about (`user_id`), from X's
 * friends/following/list.json; null for any other answer (an error alone, no such user).
 */
export function renderKnownFollowers(url: string, body: unknown): EngineBatch | null {
  const userId = URL.canParse(url) ? new URL(url).searchParams.get("user_id") : null;
  const response = record(body);
  const count = response.total_count;
  if (userId === null || !X_ID.test(userId) || !Number.isSafeInteger(count) || Number(count) < 0)
    return null;
  return {
    ...renderEngineBatch("FriendsFollowingList", {}, {}),
    key: userId,
    knownFollowers: Number(count),
    knownFollowerPreview: arr(response.users)
      .slice(0, 3)
      .flatMap((value) => {
        const legacy = record(value);
        return miniUser({ rest_id: legacy.id_str, legacy });
      }),
  };
}

/** X's REST saves from its own Edit profile and Set up profile (bundle.SettingsProfile, bundle.Ocf). */
const PROFILE_SAVE =
  /^\/i\/api\/1\.1\/account\/(update_profile|update_profile_image|update_profile_banner|remove_profile_banner)\.json$/;
const profileSaveCall = (url: string) =>
  URL.canParse(url) ? PROFILE_SAVE.exec(new URL(url).pathname)?.[1] : undefined;
export const isProfileSaveUrl = (url: string) => profileSaveCall(url) !== undefined;

/**
 * What one of X's profile saves changed, from X's answer: the user as a v1.1 user object (the
 * picture calls ask for it with `return_user`). Only the fields that call saved are X's word: X
 * sends the picture calls beside the text one without waiting, so the others may be stale. X files
 * a removed banner as none itself, whatever its answer says. Null for any other answer (an error).
 */
export function renderProfileSave(url: string, body: unknown): EngineBatch | null {
  const call = profileSaveCall(url);
  const legacy = record(body);
  const user = readUser({ rest_id: legacy.id_str, legacy });
  if (call === undefined || user === undefined) return null;
  const saved =
    call === "update_profile"
      ? { name: user.name, bio: user.bio, location: user.location, website: user.website }
      : call === "update_profile_image"
        ? { avatarUrl: user.avatarUrl }
        : { bannerUrl: call === "update_profile_banner" ? user.bannerUrl : null };
  return {
    ...renderEngineBatch("UpdateProfile", {}, {}),
    profileSaved: { userId: user.userId, handle: user.handle, ...saved },
  };
}

/**
 * X's account settings, which X's page reads on load and answers each change of with (REST, on
 * x.com's /i/api or api.x.com).
 */
export const isAccountSettingsUrl = (url: string) =>
  /^https:\/\/(?:x\.com\/i\/api|api\.(?:x|twitter)\.com)\/1\.1\/account\/settings\.json(?:\?|$)/.test(
    url,
  );

/** The viewer's own X setting for sensitive media, from X's account settings; null for an error. */
export function renderAccountSettings(body: unknown): EngineBatch | null {
  const show = record(body).display_sensitive_media;
  return typeof show === "boolean"
    ? { ...renderEngineBatch("AccountSettings", {}, {}), showSensitive: show }
    : null;
}

/** A batch for X's call `op` that carries nothing a list draws. */
const bare = (op: string): EngineBatch => ({
  op,
  key: null,
  cursor: null,
  top: null,
  bottom: null,
  posts: [],
  users: [],
  people: [],
  sections: [],
  order: [],
  modules: [],
  trends: [],
  notifications: [],
  lists: [],
  communities: [],
  homeTabs: null,
  exploreTabs: null,
  viewer: null,
});

/** A batch that only names the signed-in account, as X's nav shows it. */
export const viewerBatch = (viewer: EngineViewer): EngineBatch => ({
  ...bare("ViewerFromNav"),
  viewer,
});

/** X answered `op` with 429: its `x-rate-limit-reset` (epoch seconds), else X's 15-minute window. */
export const rateLimitBatch = (
  op: string,
  headers: Readonly<Record<string, unknown>>,
  now = Date.now(),
): EngineBatch => {
  const reset = Number(
    Object.entries(headers).find(([name]) => name.toLowerCase() === "x-rate-limit-reset")?.[1],
  );
  const until = reset * 1000 > now ? reset * 1000 : now + 15 * 60_000;
  return { ...bare(op), rateLimitedUntil: new Date(until).toISOString() };
};

/** Whether a batch carries anything a screen draws; X's many housekeeping calls carry nothing. */
export const hasEngineContent = (b: EngineBatch) =>
  b.posts.length > 0 ||
  b.users.length > 0 ||
  b.trends.length > 0 ||
  b.notifications.length > 0 ||
  b.lists.length > 0 ||
  b.communities.length > 0 ||
  b.key === "communities:mine" ||
  // A search of Communities X found nothing for still reaches its screen, which says so.
  // shortcut: an error answer reads the same; tell them apart by the body if X errs there.
  (b.key !== null && (b.op === "CommunitiesSearchQuery" || HUB_SEARCH_POSTS.test(b.op))) ||
  // A profile's people page X answered with nobody (no verified followers): the screen says so.
  (b.key !== null && PEOPLE_PAGES.test(b.op)) ||
  (b.tombstones?.length ?? 0) > 0 ||
  b.showSensitive !== undefined ||
  b.homeTabs !== null ||
  b.exploreTabs !== null ||
  b.viewer !== null ||
  (b.games?.length ?? 0) > 0 ||
  (b.op === "NBASchedule" && b.games !== undefined) ||
  b.nbaMatchup !== undefined ||
  b.gifs !== undefined ||
  b.prompt !== undefined ||
  b.analytics !== undefined ||
  b.knownFollowers !== undefined ||
  b.about !== undefined ||
  b.accountAnalytics !== undefined ||
  b.activeFollowers !== undefined ||
  b.videoAnalytics !== undefined ||
  b.postAnalytics !== undefined ||
  b.story !== undefined ||
  b.standings !== undefined ||
  b.leaders !== undefined ||
  b.bookmarkFolders !== undefined ||
  b.claims !== undefined ||
  b.chatUnread !== undefined ||
  // A folder, or Bookmarks, X answered with no posts: the screen says it is empty.
  (b.key !== null && (b.op === "BookmarkFolderTimeline" || b.op === "Bookmarks")) ||
  // X's Radar: an empty list or a query X found no posts for still reaches its screen.
  b.radarQueries !== undefined ||
  b.radarLimit !== undefined ||
  b.radarCounts !== undefined ||
  b.radarDeleted !== undefined ||
  b.radarUpdated !== undefined ||
  b.listDeleted !== undefined ||
  b.spaces !== undefined ||
  b.spaceCaptions !== undefined ||
  b.spaceAnalytics !== undefined ||
  b.liveAnalytics !== undefined ||
  b.spaceUnavailable !== undefined ||
  b.communityAdmin !== undefined ||
  b.joinRequests !== undefined ||
  b.reportCases !== undefined ||
  // A Community's posts X answered with none (a new one), its cursors still in: X says it is empty.
  (b.op === "CommunityTweetsTimeline" &&
    b.key !== null &&
    b.cursor === null &&
    (b.top !== null || b.bottom !== null)) ||
  b.communityCreate !== undefined ||
  // X's Articles lists, an empty one included: the screen says it has none.
  b.xArticles !== undefined ||
  (b.op === "postListQuery" && b.key !== null);
