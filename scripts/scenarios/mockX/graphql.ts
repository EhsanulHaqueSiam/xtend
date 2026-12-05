import type {
  EngineAbout,
  EngineAccountAnalytics,
  EngineArticle,
  EngineBatch,
  EngineBookmarkFolder,
  EngineBoxSide,
  EngineBroadcastCounts,
  EngineBroadcastRow,
  EngineBroadcastViews,
  EngineCommunity,
  EngineCommunityAdmin,
  EngineEntities,
  EngineGame,
  EngineGameOdds,
  EngineGameTeam,
  EngineList,
  EngineMetrics,
  EngineNbaMatchupSide,
  EngineNbaSeasonStats,
  EngineNotification,
  EngineOddsMarket,
  EngineOddsSide,
  EnginePost,
  EnginePrompt,
  EngineRadarQuery,
  EngineSpace,
  EngineSpacePerson,
  EngineStatLine,
  EngineTombstone,
  EngineTrend,
  EngineUser,
  EngineViewer,
} from "@xtend/contracts";

/**
 * Mock X's GraphQL bodies: an engine batch written back in the shapes X sends (timeline
 * instructions, entries, `tweet_results`, `user_results`, cursors), so the desktop's capture reads
 * them as it reads x.com. `graphql.test.ts` holds the round trip: what this writes,
 * `renderEngineBatch` reads back as the batch it came from.
 */

type Json = Record<string, unknown>;

const DAYS = "Sun Mon Tue Wed Thu Fri Sat".split(" ");
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const pad = (n: number) => String(n).padStart(2, "0");
/** ISO as X writes dates: "Sun Nov 01 12:00:00 +0000 2026". */
const xDate = (iso: string) => {
  const d = new Date(iso);
  return `${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} +0000 ${d.getUTCFullYear()}`;
};

const when = <A>(condition: boolean, value: () => A): A | Record<never, never> =>
  condition ? value() : {};

/**
 * A person in X's 2026 user shape. `typed` adds the `__typename` that makes the capture list them
 * among the response's people; X's Viewer, a List's owner and a notification's faces go without
 * here, since the screens read only their name and face.
 */
function encodeUser(u: EngineUser, typed = true): Json {
  return {
    ...when(typed, () => ({ __typename: "User" })),
    rest_id: u.userId,
    is_blue_verified: u.verified,
    profile_image_shape: u.avatarShape,
    core: {
      screen_name: u.handle,
      name: u.name,
      ...when(u.joinedAt !== null, () => ({ created_at: xDate(u.joinedAt!) })),
    },
    avatar: u.avatarUrl === null ? {} : { image_url: u.avatarUrl },
    ...when(u.bannerUrl !== null, () => ({ banner: { image_url: u.bannerUrl } })),
    profile_bio: {
      description: u.bio,
      ...when(u.website !== null, () => ({
        entities: {
          url: {
            urls: [
              {
                url: "https://t.co/site",
                expanded_url: u.website!.url,
                display_url: u.website!.display,
              },
            ],
          },
        },
      })),
    },
    ...when(u.location !== null, () => ({ location: { location: u.location } })),
    relationship_counts: {
      ...when(u.followers !== null, () => ({ followers: u.followers })),
      ...when(u.following !== null, () => ({ following: u.following })),
    },
    tweet_counts: when(u.posts !== null, () => ({ tweets: u.posts })),
    // X leaves `protected` out for public accounts in many responses; the capture reads absent as public.
    ...when(u.isProtected, () => ({ privacy: { protected: true } })),
    relationship_perspectives: { following: u.youFollow, followed_by: u.followsYou },
    verification: {
      verified: u.verified,
      ...when(u.verifiedType !== null, () => ({ verified_type: u.verifiedType })),
    },
    ...when(u.pinnedPostId !== null, () => ({
      pinned_items: { tweet_ids_str: [u.pinnedPostId] },
    })),
    ...when(u.affiliate !== null, () => ({
      affiliates_highlighted_label: {
        label: {
          description: u.affiliate!.name,
          ...when(u.affiliate!.badgeUrl !== null, () => ({
            badge: { url: u.affiliate!.badgeUrl },
          })),
          ...when(u.affiliate!.url !== null, () => ({ url: { url: u.affiliate!.url } })),
        },
      },
    })),
    ...when(u.offersSubscriptions !== undefined, () => ({
      super_follow_eligible: u.offersSubscriptions,
    })),
    ...when(u.subscribed !== undefined, () => ({ super_following: u.subscribed })),
    ...when(u.canMessage !== undefined, () => ({ dm_permissions: { can_dm: u.canMessage } })),
    ...(u.profileDetails?.category == null
      ? {}
      : {
          professional: {
            rest_id: u.userId,
            category: [
              { id: 1, name: u.profileDetails.category, icon_name: "IconBriefcaseStroke" },
            ],
          },
        }),
    ...(u.profileDetails?.birthday == null
      ? {}
      : {
          legacy_extended_profile: {
            birthdate: {
              month: u.profileDetails.birthday.month,
              day: u.profileDetails.birthday.day,
              ...(u.profileDetails.birthday.year === null
                ? {}
                : { year: u.profileDetails.birthday.year }),
              visibility: u.profileDetails.birthday.visibility,
              year_visibility: u.profileDetails.birthday.yearVisibility,
            },
          },
        }),
  };
}

/** X's About this account answer for one person, in the fields X's About page asks for. */
const encodeAbout = (a: EngineAbout): Json => ({
  __typename: "User",
  rest_id: a.userId,
  profile_image_shape: a.avatarShape,
  core: {
    screen_name: a.handle,
    name: a.name,
    ...when(a.joinedAt !== null, () => ({ created_at_ms: Date.parse(a.joinedAt!) })),
  },
  avatar: a.avatarUrl === null ? {} : { image_url: a.avatarUrl },
  about_profile: {
    ...when(a.joinedIn !== null, () => ({
      created_country: a.joinedIn,
      created_country_accurate: a.joinedInAccurate,
    })),
    ...when(a.basedIn !== null, () => ({
      account_based_in: a.basedIn,
      location_accurate: a.basedInAccurate,
    })),
    ...when(a.affiliate !== null, () => ({ affiliate_username: a.affiliate!.handle })),
    // X counts in a string, and sends "0" with no date for an account never renamed.
    username_changes:
      a.usernameChanges === null
        ? { count: "0" }
        : {
            count: String(a.usernameChanges.count),
            last_changed_at_msec: String(Date.parse(a.usernameChanges.lastAt)),
          },
    ...when(a.connectedVia !== null, () => ({ source: a.connectedVia })),
  },
  verification: {
    is_blue_verified: a.verified,
    ...when(a.verifiedType !== null, () => ({ verified_type: a.verifiedType })),
  },
  verification_info: {
    is_identity_verified: a.idVerified,
    ...when(a.verifiedSince !== null, () => ({
      reason: { verified_since_msec: String(Date.parse(a.verifiedSince!)) },
    })),
  },
  ...when(a.affiliate?.badgeUrl != null, () => ({
    identity_profile_labels_highlighted_label: { label: { badge: { url: a.affiliate!.badgeUrl } } },
  })),
});

/** A person as X's v1.1 REST calls answer (account/update_profile and its picture calls). */
export const encodeRestUser = (u: EngineUser): Json => ({
  id_str: u.userId,
  screen_name: u.handle,
  name: u.name,
  description: u.bio,
  location: u.location ?? "",
  url: u.website === null ? null : "https://t.co/site",
  entities: {
    description: { urls: [] },
    ...when(u.website !== null, () => ({
      url: {
        urls: [
          {
            url: "https://t.co/site",
            expanded_url: u.website!.url,
            display_url: u.website!.display,
          },
        ],
      },
    })),
  },
  protected: u.isProtected,
  followers_count: u.followers ?? 0,
  friends_count: u.following ?? 0,
  statuses_count: u.posts ?? 0,
  ...when(u.joinedAt !== null, () => ({ created_at: xDate(u.joinedAt!) })),
  profile_image_url_https: u.avatarUrl,
  ...when(u.bannerUrl !== null, () => ({ profile_banner_url: u.bannerUrl })),
});

type Mini = Pick<EngineUser, "userId" | "handle" | "name" | "avatarUrl">;
const encodeMini = (u: Mini): Json => ({
  rest_id: u.userId,
  core: { screen_name: u.handle, name: u.name },
  avatar: u.avatarUrl === null ? {} : { image_url: u.avatarUrl },
});

/** The author as a full person: the batch's own record of them, or one made from the post. */
const authorOf = (p: EnginePost, users: ReadonlyMap<string, EngineUser>): EngineUser =>
  users.get(p.author.userId) ?? {
    userId: p.author.userId,
    handle: p.author.handle,
    name: p.author.name,
    avatarUrl: p.avatarUrl,
    bannerUrl: null,
    bio: "",
    location: null,
    website: null,
    joinedAt: null,
    followers: p.author.followers,
    following: null,
    posts: null,
    verified: p.author.verified,
    isProtected: p.author.isProtected === true,
    youFollow: false,
    followsYou: false,
    pinnedPostId: null,
    verifiedType: null,
    avatarShape: "Circle",
    affiliate: null,
  };

const codePoints = (s: string) => [...s].length;
/** X escapes post text as HTML would. */
const escapeText = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** Entities in X's raw shape, their indices moved by `shift` code points. */
function encodeEntities(e: EngineEntities, shift: number): Json {
  const at = (r: readonly [number, number] | null) =>
    r === null ? [] : [r[0] + shift, r[1] + shift];
  return {
    urls: e.urls.map((u) => ({
      url: u.url,
      expanded_url: u.expanded,
      display_url: u.display,
      indices: at(u.indices),
    })),
    user_mentions: e.mentions.map((m) => ({ screen_name: m.handle, indices: at(m.indices) })),
    hashtags: e.hashtags.map((h) => ({ text: h.tag, indices: at(h.indices) })),
    symbols: e.cashtags.map((c) => ({ text: c.tag, indices: at(c.indices) })),
  };
}

const binding = (key: string, value: Json) => ({ key, value });
const str = (key: string, value: string) => binding(key, { string_value: value, type: "STRING" });

function encodeCard(p: EnginePost): Json {
  if (p.poll !== null) {
    const poll = p.poll;
    return {
      card: {
        rest_id: `card://${p.postId}`,
        legacy: {
          name: `poll${poll.choices.length}choice_text_only`,
          binding_values: [
            ...poll.choices.flatMap((c, i) => [
              str(`choice${i + 1}_label`, c.label),
              str(`choice${i + 1}_count`, String(c.votes)),
            ]),
            ...(poll.endsAt === null
              ? []
              : [str("end_datetime_utc", poll.endsAt.replace(/\.\d{3}Z$/, "Z"))]),
            binding("counts_are_final", { boolean_value: poll.final, type: "BOOLEAN" }),
            ...(poll.voted === null ? [] : [str("selected_choice", String(poll.voted))]),
          ],
        },
      },
    };
  }
  // X's Space card names only the Space; X's page asks AudioSpaceById for the rest.
  if (p.spaceId !== undefined)
    return {
      card: {
        rest_id: `card://${p.postId}`,
        legacy: {
          name: "3691233323:audiospace",
          binding_values: [str("id", p.spaceId), str("card_url", `https://t.co/${p.spaceId}`)],
        },
      },
    };
  const card = p.card;
  if (card === null) return {};
  if (card.kind === "article")
    return {
      article: {
        article_results: {
          result: {
            rest_id: /\/i\/article\/(\d+)/.exec(card.url)?.[1] ?? "0",
            title: card.title,
            ...when(card.description !== null, () => ({ preview_text: card.description })),
            ...when(card.imageUrl !== null, () => ({
              cover_media: { media_info: { original_img_url: card.imageUrl } },
            })),
          },
        },
      },
    };
  const short = p.entities.urls.find((u) => u.expanded === card.url)?.url ?? card.url;
  return {
    card: {
      rest_id: `card://${p.postId}`,
      legacy: {
        name: "summary_large_image",
        binding_values: [
          str("title", card.title),
          str("card_url", short),
          ...(card.domain === null ? [] : [str("vanity_url", card.domain)]),
          ...(card.description === null ? [] : [str("description", card.description)]),
          ...(card.imageUrl === null
            ? []
            : [
                binding("photo_image_full_size_large", {
                  image_value: { url: card.imageUrl },
                  type: "IMAGE",
                }),
              ]),
        ],
      },
    },
  };
}

/** The categories X's media warnings name, by the word X's cover shows for each. */
const WARNING_KEYS: Readonly<Record<string, string>> = {
  Nudity: "adult_content",
  Violence: "graphic_violence",
  "Sensitive content": "other",
};
const FLAGGED_BY_AUTHOR = "The post author flagged this post as showing sensitive content.";

/**
 * How X marks a post's media for its cover: the author's categories on each media item, X's
 * `possibly_sensitive` alone, or else X's own interstitial, which rides the visibility wrapper
 * (`tweetItem` adds it).
 */
function sensitiveShape(p: EnginePost) {
  const s = p.sensitive;
  if (s === undefined) return { possibly: false, warning: null, interstitial: null };
  const names = s.title.replace(/^Content warning: /, "").split(/, and |, | and /);
  const keys = names.map((n) => WARNING_KEYS[n]);
  if (s.text === FLAGGED_BY_AUTHOR && keys.every((k) => k !== undefined))
    return {
      possibly: true,
      warning: Object.fromEntries(keys.map((k) => [k, true])),
      interstitial: null,
    };
  if (s.title === "Content warning:") return { possibly: true, warning: null, interstitial: null };
  return {
    possibly: false,
    warning: null,
    interstitial: {
      opacity: 0.6,
      title: { text: s.title },
      text: { rtl: false, text: s.text, entities: [] },
    },
  };
}

/** X's TweetTombstone or TweetUnavailable for a post X answers in its place. */
function encodeGone(t: Pick<EngineTombstone, "text" | "link">): Json {
  const reason = Object.entries(UNAVAILABLE_REASONS).find(([, text]) => text === t.text)?.[0];
  return reason !== undefined && t.link === null
    ? { __typename: "TweetUnavailable", reason }
    : {
        __typename: "TweetTombstone",
        tombstone: { __typename: "TextTombstone", text: richText(t) },
      };
}

/** X's TweetUnavailable reasons mock X sends, by X's words for each. */
const UNAVAILABLE_REASONS: Readonly<Record<string, string>> = {
  Suspended: "This post is from a suspended account.",
  Protected: "This post is from a protected account.",
};

/** A tombstone's words as X's rich text, its "Learn more" a URL entity. */
const richText = (t: Pick<EngineTombstone, "text" | "link">) => ({
  rtl: false,
  text: t.text,
  entities:
    t.link === null
      ? []
      : [
          {
            fromIndex: t.link.range[0],
            toIndex: t.link.range[1],
            ref: { type: "TimelineUrl", url: t.link.url, urlType: "ExternalUrl" },
          },
        ],
});

/**
 * One post as X's `Tweet` result, with the nested quote or X's answer in its place.
 */
export function encodeTweet(
  p: EnginePost,
  users: ReadonlyMap<string, EngineUser>,
  quoted?: EnginePost,
): Json {
  const sensitive = sensitiveShape(p);
  // X's raw text: the "Replying to" handles first, the media and quote links last.
  const lead = p.replyingTo.map((h) => `@${h} `).join("");
  const mediaLinks = p.media.map((_, i) => `https://t.co/m${p.postId}x${i}`);
  const quoteLink = p.quotedId === null ? [] : [`https://t.co/q${p.postId}`];
  const tail = [...mediaLinks, ...quoteLink];
  const raw = `${lead}${p.text}${tail.length === 0 ? "" : ` ${tail.join(" ")}`}`;
  const start = codePoints(lead);
  let at = 0;
  const leadMentions = p.replyingTo.map((h) => {
    const indices = [at, at + h.length + 1];
    at += h.length + 2;
    return { screen_name: h, indices };
  });
  const entities = encodeEntities(p.entities, start);
  return {
    __typename: "Tweet",
    rest_id: p.postId,
    core: { user_results: { result: encodeUser(authorOf(p, users)) } },
    views: p.metrics.views === null ? { state: "Enabled" } : { count: String(p.metrics.views) },
    ...encodeCard(p),
    ...when(p.note !== null, () => ({ birdwatch_pivot: { subtitle: { text: p.note } } })),
    ...when(p.aiGenerated, () => ({
      content_disclosure: { ai_generated_disclosure: { has_ai_generated_media: true } },
    })),
    // Bold and italic ride a long post (X's note_tweet), counted in UTF-16 units of its whole text.
    ...when((p.styles?.length ?? 0) > 0, () => ({
      note_tweet: {
        is_expandable: false,
        note_tweet_results: {
          result: {
            id: `note-${p.postId}`,
            text: raw,
            entity_set: {
              ...entities,
              user_mentions: [...leadMentions, ...(entities.user_mentions as Array<unknown>)],
            },
            richtext: {
              richtext_tags: p.styles!.map((s) => ({
                from_index: lead.length + s.start,
                to_index: lead.length + s.end,
                richtext_types: [s.style],
              })),
            },
          },
        },
      },
    })),
    ...when(p.edits.length > 0 || p.editsRemaining !== null || p.editableUntil !== null, () => ({
      edit_control: {
        edit_tweet_ids: p.edits,
        ...when(p.editableUntil !== null, () => ({
          editable_until_msecs: String(Date.parse(p.editableUntil!)),
        })),
        ...when(p.editsRemaining !== null, () => ({ edits_remaining: String(p.editsRemaining) })),
      },
    })),
    ...when(p.translation !== null, () => ({
      grok_translated_post_with_availability: {
        data: {
          translation: p.translation!.text,
          source_language: p.translation!.from,
          entities: encodeEntities(p.translation!.entities, 0),
        },
      },
    })),
    ...when(quoted !== undefined && p.quotedUnavailable === undefined, () => ({
      quoted_status_result: { result: encodeTweet(quoted!, users) },
    })),
    ...(p.quotedUnavailable === undefined
      ? {}
      : {
          quoted_status_result: { result: encodeGone(p.quotedUnavailable) },
        }),
    legacy: {
      id_str: p.postId,
      created_at: xDate(p.createdAt),
      full_text: escapeText(raw),
      display_text_range: [start, start + codePoints(p.text)],
      entities: {
        ...entities,
        user_mentions: [...leadMentions, ...(entities.user_mentions as Array<unknown>)],
      },
      ...when(p.media.length > 0, () => ({
        extended_entities: {
          media: p.media.map((m, i) => ({
            type: m.kind === "gif" ? "animated_gif" : m.kind,
            url: mediaLinks[i],
            media_url_https: m.url,
            original_info: { width: m.width, height: m.height },
            ...when(m.altText !== null, () => ({ ext_alt_text: m.altText })),
            ...when(sensitive.warning !== null, () => ({
              sensitive_media_warning: sensitive.warning,
            })),
            ...when(m.kind !== "photo", () => ({
              video_info: {
                ...when(m.durationMs !== null, () => ({ duration_millis: m.durationMs })),
                variants:
                  m.videoUrl === null
                    ? []
                    : [{ content_type: "video/mp4", bitrate: 2_176_000, url: m.videoUrl }],
              },
            })),
          })),
        },
      })),
      favorite_count: p.metrics.likes,
      retweet_count: p.metrics.reposts,
      reply_count: p.metrics.replies,
      quote_count: p.metrics.quotes,
      bookmark_count: p.metrics.bookmarks,
      ...when(sensitive.possibly, () => ({ possibly_sensitive: true })),
      favorited: p.liked,
      retweeted: p.reposted,
      bookmarked: p.bookmarked,
      ...when(p.replyToId !== null, () => ({
        in_reply_to_status_id_str: p.replyToId,
        in_reply_to_screen_name: p.replyingTo[0],
      })),
      ...when(p.quotedId !== null, () => ({
        is_quote_status: true,
        quoted_status_id_str: p.quotedId,
        quoted_status_permalink: {
          url: quoteLink[0],
          expanded: `https://x.com/i/status/${p.quotedId}`,
          display: `x.com/i/status/${p.quotedId}`,
        },
      })),
    },
  };
}

/**
 * An Article's body as X's reader page sends it in the Article's result: Draft.js blocks, one
 * entity per link, set of images and Markdown, X's entity map as a list, and the images as the
 * Article's own media.
 */
function encodeArticleBody(body: EngineArticle): Json {
  const entityMap: Array<Json> = [];
  const media: Array<Json> = [];
  const entity = (offset: number, length: number, type: string, data: Json) => {
    entityMap.push({ key: String(entityMap.length), value: { type, mutability: "Mutable", data } });
    return { offset, length, key: entityMap.length - 1 };
  };
  const blocks = body.blocks.map((b) => ({
    key: b.key,
    type: b.type,
    text: b.text,
    data: {},
    inlineStyleRanges: b.styles,
    entityRanges: [
      ...b.links.map((l) => entity(l.offset, l.length, "LINK", { url: l.url })),
      ...(b.images.length === 0
        ? []
        : [
            entity(0, 1, "MEDIA", {
              mediaItems: b.images.map((img) => {
                const mediaId = String(1_000 + media.length);
                media.push({
                  media_id: mediaId,
                  media_info: {
                    original_img_url: img.url,
                    original_img_width: img.width,
                    original_img_height: img.height,
                  },
                });
                return { mediaId, localMediaId: mediaId, mediaCategory: "DraftTweetImage" };
              }),
            }),
          ]),
      ...(b.markdown === null ? [] : [entity(0, 1, "MARKDOWN", { markdown: b.markdown })]),
    ],
  }));
  return { content_state: { blocks, entityMap }, media_entities: media };
}

interface Encoder {
  readonly users: ReadonlyMap<string, EngineUser>;
  readonly posts: ReadonlyMap<string, EnginePost>;
  readonly tombstones: ReadonlyMap<string, EngineTombstone>;
}

/** A timeline item for a post: a repost in its reposter's wrapper, other context as X's line. */
function tweetItem(p: EnginePost, x: Encoder): Json {
  const quoted = p.quotedId === null ? undefined : x.posts.get(p.quotedId);
  const plain = encodeTweet(p, x.users, quoted);
  // X's notice over the whole post, and X's own blur for its media, ride a visibility wrapper.
  const notice = x.tombstones.get(p.postId);
  const interstitial = sensitiveShape(p).interstitial;
  const tweet =
    notice?.reveal == null && interstitial === null
      ? plain
      : {
          __typename: "TweetWithVisibilityResults",
          tweet: plain,
          ...when(notice?.reveal != null, () => ({
            tweetInterstitial: {
              __typename: "ContextualTweetInterstitial",
              displayType: "EntireTweet",
              text: richText(notice!),
              revealText: { rtl: false, text: notice!.reveal, entities: [] },
            },
          })),
          ...when(interstitial !== null, () => ({
            mediaVisibilityResults: { blurred_image_interstitial: interstitial },
          })),
        };
  const reposter =
    p.context?.type === "Retweet"
      ? [...x.users.values()].find((u) => u.handle === p.context!.handle)
      : undefined;
  const result =
    reposter === undefined
      ? tweet
      : {
          __typename: "Tweet",
          rest_id: `1${p.postId}`,
          core: { user_results: { result: encodeUser(reposter) } },
          legacy: {
            id_str: `1${p.postId}`,
            created_at: xDate(p.createdAt),
            full_text: `RT @${p.author.handle}: ${escapeText(p.text)}`,
            favorite_count: 0,
            retweet_count: p.metrics.reposts,
            reply_count: 0,
            quote_count: 0,
            retweeted_status_result: { result: tweet },
          },
        };
  return {
    itemType: "TimelineTweet",
    __typename: "TimelineTweet",
    tweetDisplayType: "Tweet",
    tweet_results: { result },
    ...when(p.context !== null && reposter === undefined, () => ({
      socialContext: {
        type: "TimelineGeneralContext",
        contextType: p.context!.type,
        text: p.context!.text,
        ...when(p.context!.handle !== null, () => ({
          landingUrl: { url: `twitter://user?screen_name=${p.context!.handle}` },
        })),
      },
    })),
    ...when(p.isPromoted, () => ({ promotedMetadata: { advertiser_results: {} } })),
  };
}

const item = (entryId: string, itemContent: Json) => ({
  entryId,
  sortIndex: entryId,
  content: { entryType: "TimelineTimelineItem", __typename: "TimelineTimelineItem", itemContent },
});

/** X's prompt in a timeline, as the Subs tab's subscribe prompt; X links its button on twitter.com. */
const promptItem = (p: EnginePrompt): Json => ({
  __typename: "TimelineMessagePrompt",
  itemType: "TimelineMessagePrompt",
  content: {
    contentType: "TimelineInlinePrompt",
    headerText: p.header,
    bodyText: p.body,
    ...when(p.button !== null, () => ({
      primaryButtonAction: {
        text: p.button!.text,
        action: {
          dismissOnClick: false,
          url: p.button!.url.replace(/^https:\/\/x\.com\//, "https://twitter.com/"),
        },
      },
    })),
  },
});

/** A module: X's box of items under one header (or a thread, `VerticalConversation`). */
const moduleEntry = (
  entryId: string,
  items: ReadonlyArray<{ readonly id: string; readonly content: Json }>,
  extra: Json,
) => ({
  entryId,
  sortIndex: entryId,
  content: {
    entryType: "TimelineTimelineModule",
    __typename: "TimelineTimelineModule",
    ...extra,
    items: items.map((i) => ({ entryId: `${entryId}-${i.id}`, item: { itemContent: i.content } })),
  },
});

const userItem = (u: EngineUser): Json => ({
  itemType: "TimelineUser",
  __typename: "TimelineUser",
  userDisplayType: "User",
  user_results: { result: encodeUser(u) },
});

const cursorEntry = (cursorType: "Top" | "Bottom", value: string) => ({
  entryId: `cursor-${cursorType.toLowerCase()}-${value}`,
  sortIndex: value,
  content: {
    entryType: "TimelineTimelineCursor",
    __typename: "TimelineTimelineCursor",
    cursorType,
    value,
  },
});

/** Runs of neighbours that share a key (a thread, a module header), in order. */
function runs<A>(items: ReadonlyArray<A>, key: (a: A) => string | null) {
  const out: Array<{ key: string | null; items: Array<A> }> = [];
  for (const a of items) {
    const k = key(a);
    const last = out.at(-1);
    if (last !== undefined && last.key === k && k !== null) last.items.push(a);
    else out.push({ key: k, items: [a] });
  }
  return out;
}

function trendItem(t: EngineTrend): Json {
  if (t.kind === "event") {
    const eventId = new URL(t.url).pathname.split("/")[3];
    return {
      itemType: "TimelineEventSummary",
      __typename: "TimelineEventSummary",
      event: { rest_id: eventId },
      title: t.name,
      supporting_text: t.context,
      url: { url: `twitter://events/timeline/${eventId}`, urlType: "DeepLink" },
    };
  }
  return {
    itemType: "TimelineTrend",
    __typename: "TimelineTrend",
    name: t.name,
    trend_url: { url: t.url, urlType: "DeepLink" },
    ...when(t.context !== null, () => ({ trend_metadata: { domain_context: t.context } })),
    ...when(t.images.length > 0, () => ({ social_context: { contextImageUrls: t.images } })),
  };
}

function notificationItem(n: EngineNotification, x: Encoder): Json {
  return {
    itemType: "TimelineNotification",
    __typename: "TimelineNotification",
    id: n.id,
    notification_icon: n.icon,
    rich_message: { rtl: false, text: n.text, entities: [] },
    ...when(n.at !== null, () => ({ timestamp_ms: String(Date.parse(n.at!)) })),
    template: {
      __typename: "TimelineNotificationAggregateUserActions",
      from_users: n.users.map((u) => ({ user_results: { result: encodeMini(u) } })),
      target_objects: n.postIds.map((id) => {
        const post = x.posts.get(id);
        return {
          tweet_results: {
            result: post === undefined ? { rest_id: id } : encodeTweet(post, x.users),
          },
        };
      }),
    },
  };
}

function listItem(l: EngineList): Json {
  return {
    itemType: "TimelineTwitterList",
    __typename: "TimelineTwitterList",
    displayType:
      l.button === "pin" ? "ListWithPin" : l.button === "follow" ? "ListWithSubscribe" : "List",
    list: encodeList(l),
  };
}

export function encodeList(l: EngineList): Json {
  return {
    id_str: l.listId,
    name: l.name,
    description: l.description,
    mode: l.isPrivate ? "Private" : "Public",
    ...when(l.members !== null, () => ({ member_count: l.members })),
    ...when(l.followers !== null, () => ({ subscriber_count: l.followers })),
    ...when(l.bannerUrl !== null, () => ({
      default_banner_media: { media_info: { original_img_url: l.bannerUrl } },
    })),
    ...when(l.owner !== null, () => ({ user_results: { result: encodeMini(l.owner!) } })),
    ...when(l.following !== undefined, () => ({ following: l.following })),
    ...when(l.pinned !== undefined, () => ({ pinning: l.pinned })),
  };
}

/** A Community as X sends it; a field the batch does not know is left out, as a tile leaves most. */
function encodeCommunity(c: EngineCommunity): Json {
  return {
    __typename: "Community",
    id: `Q29tbXVuaXR5OjE${c.communityId}`,
    id_str: c.communityId,
    name: c.name,
    ...when(c.description !== null, () => ({ description: c.description })),
    ...when(c.bannerUrl !== null, () => ({
      default_banner_media: { media_info: { original_img_url: c.bannerUrl } },
    })),
    ...when(c.members !== null, () => ({ member_count: c.members })),
    ...when(c.topic !== null, () => ({
      primary_community_topic: { topic_id: "1", topic_name: c.topic },
    })),
    ...when(c.rules !== null, () => ({
      rules: c.rules!.map((r, i) => ({ rest_id: String(i + 1), ...r })),
    })),
    ...when(c.joinPolicy !== null, () => ({ join_policy: c.joinPolicy })),
    ...when(c.role !== null, () => ({ role: c.role })),
  };
}

/**
 * What X adds to a Community for its moderators, on its page and in X's own fetch of it:
 * CommunityQuery's counts, and the settings its General settings shows.
 */
const encodeAdmin = (a: EngineCommunityAdmin | undefined): Json =>
  a === undefined
    ? {}
    : {
        ...when(a.reported !== undefined, () => ({
          moderation: { tweet_case_count: a.reported, id: "TW9kZXJhdGlvbg" },
        })),
        ...when(a.requests !== undefined, () => ({
          join_requests_result:
            a.requests === null
              ? { __typename: "CommunityJoinRequestsUnavailable" }
              : { __typename: "CommunityJoinRequests", pending_join_request_count: a.requests },
        })),
        ...when(a.question !== undefined, () => ({ question: a.question ?? "" })),
        ...when(a.searchTags !== undefined, () => ({ search_tags: a.searchTags })),
        ...when(a.nsfw !== undefined, () => ({ is_nsfw: a.nsfw })),
        ...when(a.deletable !== undefined, () => ({
          actions: {
            delete_action_result: {
              __typename: a.deletable
                ? "CommunityDeleteAction"
                : "CommunityDeleteActionUnavailable",
            },
          },
        })),
      };

/**
 * An NBA game as X's sports calls send it: the score, timeouts and bonus under `live`, the teams
 * under `summary`, the newest play under `plays`. A field the batch does not know is left out.
 */
function encodeGame(g: EngineGame): Json {
  const hockey = g.league === "nhl";
  const score = hockey ? "goals" : "points";
  const side = (t: EngineGameTeam) => ({
    ...when(t.abbreviation !== null, () => ({ abbreviation: t.abbreviation })),
    ...when(t.name !== null, () => ({ name: t.name })),
    ...when(t.points !== null, () => ({ [score]: t.points })),
    team: { id: "VGVhbTox", rest_id: t.teamId },
  });
  const live = (at: "away" | "home", t: EngineGameTeam) => ({
    ...when(t.points !== null, () => ({ [`${at}_${score}`]: t.points })),
    ...when(t.timeouts !== null, () => ({ [`${at}_timeouts`]: t.timeouts })),
    ...when(t.bonus !== null, () => ({ [`${at}_bonus`]: t.bonus })),
  });
  return {
    id: "R2FtZTox",
    rest_id: g.gameId,
    live: {
      ...live("away", g.away),
      ...live("home", g.home),
      ...when(g.clock !== null, () => ({ clock: g.clock })),
      ...when(g.halftime !== null, () => ({ halftime: g.halftime })),
      ...when(g.period !== null, () => ({ [hockey ? "period" : "quarter"]: g.period })),
      ...when(g.periodType !== null, () => ({ period_type: g.periodType })),
      ...when(g.status !== null, () => ({ status: g.status })),
    },
    summary: {
      away: side(g.away),
      home: side(g.home),
      ...when(g.startsAt !== null, () => ({ scheduled_ms: String(Date.parse(g.startsAt!)) })),
      ...when(g.status !== null, () => ({ status: g.status })),
      ...when(g.venue !== null, () => ({ venue: { ...g.venue } })),
    },
    ...when(g.lastPlay !== null, () => ({
      plays: { periods: [{ plays: [{ ...g.lastPlay, sequence: "1", participants: [] }] }] },
    })),
    ...when(g.lineScore !== null, () => ({
      line_score: {
        ...when(hockey, () => ({ away: { shots: g.away.shots }, home: { shots: g.home.shots } })),
        periods: g.lineScore!.map((p) => ({
          period: p.period,
          ...when(p.periodType !== null, () => ({ period_type: p.periodType })),
          ...when(p.away !== null, () => ({ [`away_${score}`]: p.away })),
          ...when(p.home !== null, () => ({ [`home_${score}`]: p.home })),
        })),
      },
    })),
    ...when(g.boxScore !== null, () => ({
      boxscore: {
        away: encodeBoxSide(g.boxScore!.away, hockey),
        home: encodeBoxSide(g.boxScore!.home, hockey),
      },
    })),
    ...when(g.broadcasts !== null, () => ({
      broadcasts: g.broadcasts!.map((network) => ({ network })),
    })),
    ...when(g.watchUrl !== null, () => ({ watch_link: { game_page_url: g.watchUrl } })),
  };
}

function encodeMlbGame(g: EngineGame, liveOnly: boolean): Json {
  const side = (team: EngineGameTeam) => ({
    name: team.name,
    abbreviation: team.abbreviation,
    runs: team.points,
    hits: team.hits,
    errors: team.errors,
    team: { rest_id: team.teamId },
  });
  const player = (p: NonNullable<EngineGame["mlbBoxScore"]>["away"]["batting"][number]) => ({
    player: { rest_id: p.playerId },
    name: p.name,
    position: p.position,
    stats: p.stats,
  });
  const boxSide = (b: NonNullable<EngineGame["mlbBoxScore"]>["away"]) => ({
    batting: b.batting.map(player),
    pitching: b.pitching.map((p) => ({ ...player(p), decision: p.decision })),
    team_batting: b.teamBatting,
    left_on_base: b.leftOnBase,
  });
  const s = g.mlbSituation;
  return {
    ...(liveOnly
      ? {}
      : {
          rest_id: g.gameId,
          summary: {
            status: g.status,
            scheduled_ms: g.startsAt === null ? null : String(Date.parse(g.startsAt)),
            away: side(g.away),
            home: side(g.home),
            venue: g.venue,
          },
        }),
    live: {
      status: g.status,
      ...(g.status === "COMPLETED" ? { final_inning: g.period } : {}),
      away_runs: g.away.points,
      home_runs: g.home.points,
      ...(s === undefined
        ? {}
        : {
            inning: s.inning,
            half: s.half,
            half_over: s.halfOver,
            balls: s.balls,
            strikes: s.strikes,
            outs: s.outs,
            ...Object.fromEntries(
              s.bases.map((base) => [`on_${base}`, { player: { rest_id: "83" } }]),
            ),
            batter: s.batter === null ? null : { name: s.batter },
            pitcher: s.pitcher === null ? null : { name: s.pitcher, pitch_count: s.pitchCount },
          }),
    },
    line_score:
      g.lineScore === null
        ? undefined
        : {
            innings: g.lineScore.map((p) => ({
              inning: p.period,
              away_runs: p.away,
              home_runs: p.home,
            })),
          },
    boxscore:
      g.mlbBoxScore === undefined
        ? undefined
        : {
            away: boxSide(g.mlbBoxScore.away),
            home: boxSide(g.mlbBoxScore.home),
          },
    decisions:
      g.mlbDecisions === undefined
        ? undefined
        : Object.fromEntries(g.mlbDecisions.map(({ kind, ...result }) => [kind, result])),
  };
}

/** X's soccer clock for a minute: "67:30" is the 68th, "00:00" none. */
const clockText = (minute: number | null) => (minute === null ? "00:00" : `${minute - 1}:30`);

/** An EPL match as X's soccer calls send it: names "Last, First", statuses in lower case. */
function encodeSoccerGame(g: EngineGame): Json {
  const status =
    g.status === null ? undefined : g.halftime === true ? "halftime" : g.status.toLowerCase();
  const reversed = (name: string) => {
    const at = name.lastIndexOf(" ");
    return at < 0 ? name : `${name.slice(at + 1)}, ${name.slice(0, at)}`;
  };
  const side = (team: EngineGameTeam) => ({
    team: {
      rest_id: team.teamId,
      team_information: { abbreviation: team.abbreviation, short_name: team.name },
    },
    goals: team.points,
  });
  const stats = (line: EngineStatLine | null) =>
    Object.entries(line ?? {}).map(([key, value]) => ({ key, value }));
  const soccer = g.soccer;
  return {
    rest_id: g.gameId,
    summary: {
      status,
      scheduled_ms: g.startsAt === null ? null : String(Date.parse(g.startsAt)),
      venue_name: g.venue?.name,
      away: side(g.away),
      home: side(g.home),
    },
    live: {
      status,
      away_goals: g.away.points,
      home_goals: g.home.points,
      period: g.period,
      period_type: g.periodType,
      ...when(g.soccerClock !== undefined, () => ({
        match_clock: clockText(g.soccerClock?.minute ?? null),
        stoppage_time_played: clockText(g.soccerClock?.stoppage ?? null),
      })),
    },
    ...(soccer === undefined
      ? {}
      : {
          match_statistics: {
            teams: (["home", "away"] as const).map((qualifier) => ({
              qualifier,
              statistics: stats(soccer[qualifier].stats),
              players: soccer[qualifier].players.map((p) => ({
                player: { rest_id: p.playerId },
                name: reversed(p.name),
                starter: p.starter,
                statistics: stats(p.stats),
              })),
            })),
          },
          lineups: Object.fromEntries(
            (["home", "away"] as const).map((at) => {
              const { manager, players } = soccer[at];
              return [
                at,
                {
                  manager_name: manager === null ? undefined : reversed(manager),
                  players: players.map((p) => ({
                    player: { rest_id: p.playerId },
                    jersey_number: p.jersey === null ? undefined : Number(p.jersey),
                    type: p.position ?? undefined,
                  })),
                },
              ];
            }),
          ),
        }),
  };
}

/** X's football statuses for the shared ones. */
const FOOTBALL_STATUS: Readonly<Record<string, string>> = {
  IN_PROGRESS: "Inprogress",
  COMPLETED: "Closed",
  SCHEDULED: "Scheduled",
  CANCELLED: "Cancelled",
  DELAYED: "Delayed",
  POSTPONED: "Postponed",
  SUSPENDED: "Suspended",
};

const FOOTBALL_SEASON = { pre: "Preseason", regular: "RegularSeason", post: "Postseason" } as const;

/**
 * An NFL or NCAAFB game as X's football calls send it: `basic_data` lists the teams, the score's
 * summaries say which side each is, and a live poll sends the score and newest play alone.
 */
function encodeFootballGame(g: EngineGame, liveOnly: boolean): Json {
  const team = (t: EngineGameTeam) => ({
    rest_id: t.teamId,
    team_information: { abbreviation: t.abbreviation, short_name: t.name },
  });
  const summary = (t: EngineGameTeam) => ({
    team: team(t),
    points: t.points,
    remaining_timeouts: t.timeouts,
  });
  const idOf = (abbreviation: string | null) =>
    [g.away, g.home].find((t) => t.abbreviation === abbreviation)?.teamId;
  const s = g.footballSituation;
  const statSide = (side: NonNullable<EngineGame["football"]>["away"]) => ({
    game_stats:
      side.stats === null
        ? undefined
        : {
            ...side.stats,
            thirddown: undefined,
            efficiency:
              side.stats.thirddown === undefined ? undefined : { thirddown: side.stats.thirddown },
          },
    players: side.players.map((p) => ({
      player: {
        rest_id: p.playerId,
        player_information: { name: p.name },
        player_metadata: { jersey: p.jersey ?? undefined, position: p.position ?? undefined },
      },
      ...p.stats,
    })),
  });
  return {
    ...(liveOnly
      ? {}
      : {
          rest_id: g.gameId,
          basic_data: {
            teams: [team(g.away), team(g.home)],
            start_time: g.startsAt === null ? undefined : String(Date.parse(g.startsAt)),
            venue: g.venue?.name ?? undefined,
            ...when(g.footballWeek !== undefined, () => ({
              season_week: g.footballWeek?.week,
              season_type: FOOTBALL_SEASON[g.footballWeek?.season ?? "regular"],
            })),
          },
        }),
    score: {
      status:
        g.status === null
          ? undefined
          : g.halftime === true
            ? "Halftime"
            : (FOOTBALL_STATUS[g.status] ?? g.status),
      quarter: g.period ?? undefined,
      clock: g.clock === null ? undefined : `00:${g.clock}`,
      team_score_summaries: { away_team: summary(g.away), home_team: summary(g.home) },
      ...when(g.lineScore !== null, () => ({
        period_score_summaries: (g.lineScore ?? []).map((p) =>
          p.periodType === "OVERTIME"
            ? {
                period_type: "Overtime",
                sequence: p.period,
                away_points: p.away,
                home_points: p.home,
              }
            : {
                period_type: "Quarter",
                quarter_number: p.period,
                sequence: p.period,
                away_points: p.away,
                home_points: p.home,
              },
        ),
      })),
      ...when(s != null, () => ({
        situation: {
          down: s?.down,
          yfd: s?.yardsToFirst,
          yardline: s?.yardline,
          yardline_team: { rest_id: idOf(s?.yardlineTeam ?? null) },
          possession_team: {
            rest_id: s?.possession == null ? undefined : g[s.possession].teamId,
          },
        },
      })),
    },
    recent_play:
      g.lastPlay === null
        ? undefined
        : { play_type: g.lastPlay.kind || undefined, description: g.lastPlay.description },
    stats:
      g.football === undefined
        ? undefined
        : {
            away_team_stats: statSide(g.football.away),
            home_team_stats: statSide(g.football.home),
          },
  };
}

const encodeSeason = (season: EngineNbaSeasonStats | null) =>
  season === null ? null : { team_stats: season.team, opponent_stats: season.opponent };

const encodeMatchupSide = (teamId: string, side: EngineNbaMatchupSide) => ({
  rest_id: teamId,
  season_stats: encodeSeason(side.seasonStats),
  injuries: side.injuries.map((row) => ({
    name: row.name,
    position: row.position,
    body_part: row.injury,
    status: row.status,
    player: { rest_id: row.playerId },
  })),
  schedule_v2: {
    games: side.recent.map((row) => ({
      rest_id: row.gameId,
      summary: {
        status: "COMPLETED",
        scheduled_ms: String(Date.parse(row.startsAt)),
        away: { team: { rest_id: teamId }, points: row.points },
        home: {
          team: { rest_id: "900000530009" },
          abbreviation: row.opponent,
          points: row.opponentPoints,
        },
      },
    })),
  },
});

/** One side of X's box score: its players under their ids, then the team's totals. */
const encodeBoxPlayer = (p: EngineBoxSide["players"][number]) => ({
  name: p.name,
  ...when(p.position !== null, () => ({ position: p.position })),
  ...when(p.jersey !== null, () => ({ jersey_number: p.jersey })),
  starter: p.starter,
  played: p.played,
  player: { id: "UGxheWVyOjE=", rest_id: p.playerId },
  ...when(p.stats !== null, () => ({ stats: p.stats })),
});

const encodeBoxSide = (side: EngineBoxSide, hockey: boolean) => ({
  [hockey ? "skaters" : "players"]: side.players.map(encodeBoxPlayer),
  ...when(hockey, () => ({ goalies: (side.goalies ?? []).map(encodeBoxPlayer) })),
  ...when(side.team !== null, () => ({ team_stats: side.team })),
});

/** X's odds card for a game, as its odds call sends it (`betting_odds_v2`). */
const encodeOdds = (odds: EngineGameOdds | null) => {
  const market = (m: EngineOddsMarket | null) =>
    m === null
      ? undefined
      : {
          ...when(m.title !== null, () => ({ title: m.title })),
          ...when(m.subTitle !== null, () => ({ sub_title: m.subTitle })),
        };
  const side = (s: EngineOddsSide | null) =>
    s === null
      ? undefined
      : { spread: market(s.spread), total: market(s.total), money_line: market(s.moneyLine) };
  return odds === null
    ? undefined
    : {
        away_team_odds: side(odds.away),
        home_team_odds: side(odds.home),
        ...when(odds.draw != null, () => ({ draw_odds: side(odds.draw ?? null) })),
        ...when(odds.url !== null, () => ({ url: odds.url })),
      };
};

/**
 * A batch's timeline as X's entries: its posts (threads as conversation modules), people, trends,
 * notifications and Lists, each module under its header, between the page's cursors. Every post
 * is an entry, a quote inside the post that quotes it, or a notification's target.
 */
/** X's Radar answers (Relay, ondemand.Insights) sit under the viewer's own user. */
const radarViewer = (fields: Json) => ({
  data: {
    viewer_v2: {
      user_results: { result: { __typename: "User", ...fields, id: "VXNlcjox" }, id: "VXNlcjox" },
    },
  },
});

/**
 * A Radar query in X's shape (`ApiInsightRule`). X's list is newest change first, so the `index`th
 * row changed a minute before the one above it.
 */
const radarRule = (q: EngineRadarQuery, index: number): Json => ({
  rest_id: q.id,
  core: {
    title: q.title,
    tags: null,
    advanced_query: q.query,
    created_at: q.createdAt,
    updated_at: new Date(Date.UTC(2026, 10, 2) - index * 60_000).toISOString(),
    notifications_enabled: q.alerts,
  },
  ...when(q.preview.length > 0, () => ({
    preview: {
      counts: q.preview.map((d) => ({ start_time: Date.parse(d.at) / 1000, count: d.count })),
    },
  })),
  id: btoa(`InsightRule:${q.id}`),
});

/** A post in X's Radar list: X's newer shape, text and time in `details`, counts in `counts`. */
const radarTweet = (p: EnginePost, users: ReadonlyMap<string, EngineUser>): Json => {
  const raw = encodeEntities(p.entities, 0);
  return {
    __typename: "Tweet",
    rest_id: p.postId,
    core: { user_results: { result: encodeUser(authorOf(p, users)) } },
    details: {
      display_text_range: [0, codePoints(p.text)],
      full_text: escapeText(p.text),
      created_at_ms: Date.parse(p.createdAt),
      hashtag_entities: raw.hashtags,
      cashtag_entities: raw.symbols,
      smarttags: [],
    },
    legacy: { entities: { timestamps: [] } },
    url_entities: raw.urls,
    mention_entities: raw.user_mentions,
    counts: {
      reply_count: p.metrics.replies,
      favorite_count: p.metrics.likes,
      quote_count: p.metrics.quotes,
      retweet_count: p.metrics.reposts,
      bookmark_count: p.metrics.bookmarks,
    },
    views: { count: String(p.metrics.views ?? 0) },
    id: btoa(`Tweet:${p.postId}`),
  };
};

function timelineEntries(batch: EngineBatch, users: ReadonlyMap<string, EngineUser>) {
  const posts = new Map(batch.posts.map((p) => [p.postId, p]));
  const tombstones = new Map((batch.tombstones ?? []).map((t) => [t.id, t]));
  const x: Encoder = { users, posts, tombstones };
  const entries: Array<Json> = [];
  if (batch.top !== null) entries.push(cursorEntry("Top", batch.top));
  if (batch.prompt !== undefined)
    entries.push(item(`messageprompt-${batch.key ?? "0"}`, promptItem(batch.prompt)));

  const modules = new Map(batch.modules.map((m) => [m.id, m]));
  // A titled box of posts (Explore's Posts For You) holds the posts after it, up to the next module.
  const boxed = new Map<string, Array<EnginePost>>();
  let box: Array<EnginePost> | undefined;
  for (const id of batch.order) {
    const m = modules.get(id);
    if (m === undefined) {
      if (posts.has(id)) box?.push(posts.get(id)!);
      continue;
    }
    box = m.userIds.length === 0 ? [] : undefined;
    if (box !== undefined) boxed.set(id, box);
  }
  const inBox = new Set([...boxed.values()].flat().map((p) => p.postId));
  const listed = batch.order.flatMap((id) =>
    inBox.has(id) ? [] : (posts.get(id) ?? modules.get(id) ?? tombstones.get(id) ?? []),
  );
  for (const run of runs(listed, (e) => ("postId" in e ? (e.conversation?.id ?? null) : null))) {
    const first = run.items[0]!;
    if ("reveal" in first)
      // X's answer in a post's place: by the post's id where X names one, else X's own row.
      entries.push(
        /^\d+$/.test(first.id)
          ? item(`tweet-${first.id}`, {
              itemType: "TimelineTweet",
              __typename: "TimelineTweet",
              tweet_results: { result: encodeGone(first) },
            })
          : item(first.id, {
              itemType: "TimelineTombstone",
              __typename: "TimelineTombstone",
              tombstoneDisplayType: "Inline",
              tombstoneInfo: { text: "", richText: richText(first) },
            }),
      );
    else if (!("postId" in first) && first.userIds.length === 0)
      entries.push(
        moduleEntry(
          first.id,
          boxed.get(first.id)!.map((p) => ({ id: `tweet-${p.postId}`, content: tweetItem(p, x) })),
          {
            displayType: "Vertical",
            header: { displayType: "Classic", text: first.title, sticky: false },
            clientEventInfo: { component: "tweets_for_you", element: "module" },
          },
        ),
      );
    else if (!("postId" in first))
      // X's Who to follow among the posts: its header, its people, Show more to the Follow page.
      entries.push(
        moduleEntry(
          first.id,
          first.userIds.flatMap((id) => {
            const u = users.get(id);
            return u === undefined ? [] : [{ id: `user-${id}`, content: userItem(u) }];
          }),
          {
            displayType: "Vertical",
            header: { displayType: "Classic", text: first.title, sticky: false },
            footer: {
              displayType: "Classic",
              text: "Show more",
              landingUrl: { url: "twitter://connect_people", urlType: "DeepLink" },
            },
            clientEventInfo: { component: "suggest_who_to_follow", element: "module" },
          },
        ),
      );
    else if (run.key === null) entries.push(item(`tweet-${first.postId}`, tweetItem(first, x)));
    else
      entries.push(
        moduleEntry(
          run.key,
          run.items.flatMap((p) =>
            "postId" in p ? [{ id: `tweet-${p.postId}`, content: tweetItem(p, x) }] : [],
          ),
          { displayType: "VerticalConversation" },
        ),
      );
  }

  // The Notifications page: a mention or a reply is its post, any other event a notification.
  for (const n of batch.notifications) {
    if (n.kind === "event") {
      entries.push(item(`notification-${n.id}`, notificationItem(n, x)));
      continue;
    }
    const post = posts.get(n.postIds[0] ?? "");
    if (post !== undefined && !batch.order.includes(post.postId))
      entries.push(item(`notification-${n.id}`, tweetItem(post, x)));
  }

  for (const run of runs(batch.trends, (t) => t.group)) {
    if (run.key === null)
      for (const t of run.items) entries.push(item(`trend-${t.name}`, trendItem(t)));
    else
      entries.push(
        moduleEntry(
          `module-${run.key}`,
          run.items.map((t) => ({ id: `trend-${t.name}`, content: trendItem(t) })),
          { displayType: "Vertical", header: { text: run.key } },
        ),
      );
  }

  for (const run of runs(batch.lists, (l) => l.group))
    entries.push(
      moduleEntry(
        `lists-${run.key ?? "all"}`,
        run.items.map((l) => ({ id: `list-${l.listId}`, content: listItem(l) })),
        {
          displayType: "Vertical",
          ...when(run.key !== null, () => ({ header: { text: run.key } })),
        },
      ),
    );

  const cell = (u: EngineUser) => ({
    id: `user-${u.userId}`,
    content: {
      itemType: "TimelineUser",
      __typename: "TimelineUser",
      userDisplayType: "UserConcise",
      user_results: { result: encodeUser(u) },
    },
  });
  // X's titled boxes of people (a Community's Moderators and Members), each with its "Show more".
  for (const [i, section] of batch.sections.entries())
    entries.push(
      moduleEntry(`people-${i}`, section.userIds.flatMap((id) => users.get(id) ?? []).map(cell), {
        displayType: "Vertical",
        header: { displayType: "Classic", text: section.title },
        ...when(section.link !== null, () => ({
          footer: {
            displayType: "Classic",
            text: "Show more",
            landingUrl: { url: section.link, urlType: "ExternalUrl" },
          },
        })),
      }),
    );
  // A people page's own list; the people of a Who to follow among the posts are listed there.
  const inModules = new Set(batch.modules.flatMap((m) => m.userIds));
  const people = batch.people.flatMap((id) => (inModules.has(id) ? [] : (users.get(id) ?? [])));
  if (people.length > 0 && batch.sections.length === 0)
    entries.push(
      moduleEntry(
        "who-to-follow",
        people.map((u) => ({ id: `user-${u.userId}`, content: userItem(u) })),
        { displayType: "Vertical" },
      ),
    );

  // X's buttons under a thread's replies; its spam prompt draws its line beside a plain "Show".
  for (const m of batch.replyMore ?? []) {
    const prompt = m.label === "Show probable spam";
    entries.push(
      item(`cursor-showmorethreads${prompt ? "prompt" : ""}-${m.cursor}`, {
        itemType: "TimelineTimelineCursor",
        __typename: "TimelineTimelineCursor",
        value: m.cursor,
        cursorType: prompt ? "ShowMoreThreadsPrompt" : "ShowMoreThreads",
        displayTreatment: prompt
          ? { actionText: "Show", labelText: m.label }
          : { actionText: m.label },
      }),
    );
  }
  if (batch.bottom !== null) entries.push(cursorEntry("Bottom", batch.bottom));
  return entries;
}

const instructions = (entries: ReadonlyArray<Json>) => ({
  instructions: [{ type: "TimelineAddEntries", entries }],
});

const viewerBody = (v: EngineViewer) => ({
  data: {
    viewer: {
      user_results: {
        result: encodeMini({
          userId: v.userId ?? "0",
          handle: v.handle,
          name: v.name ?? v.handle,
          avatarUrl: v.avatarUrl,
        }),
      },
    },
  },
});

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** X's engagement type for each metric its overview counts; follows come in their own series. */
const ENGAGEMENT_TYPE: Readonly<Record<string, string>> = {
  Bookmark: "Bookmark",
  Impressions: "Displayed",
  Likes: "Fav",
  ProfileVisits: "ProfilePic",
  CreateQuote: "QuoteCreate",
  Retweets: "Retweet",
  Replies: "Reply",
  CreateReply: "ReplyCreate",
  Share: "Share",
  CreateTweet: "TweetCreate",
};
const metricList = (m: EngineMetrics) =>
  Object.entries(m).map(([metric_type, metric_value]) => ({ metric_type, metric_value }));
/** X's analytics answer about the signed-in account, under `viewer_v2` as its Relay queries ask. */
const viewerV2 = (fields: Json) => ({
  data: {
    viewer_v2: {
      user_results: {
        id: btoa("UserResults:you"),
        result: { __typename: "User", id: btoa("User:you"), ...fields },
      },
    },
  },
});

/** X's account analytics answers (x.com/i/account_analytics), for the request's range. */
function encodeAccountAnalytics(a: EngineAccountAnalytics | undefined, variables: Json): Json {
  if (a === undefined) return { data: {} };
  switch (a.kind) {
    case "overview": {
      const from = Date.parse(a.from);
      const rows = (m: EngineMetrics, timestamp: number) =>
        Object.entries(m).flatMap(([metric, count]) => {
          const type = ENGAGEMENT_TYPE[metric];
          return type === undefined
            ? []
            : [{ count, timestamp, engagement_type: type, is_engaging_user_verified: "false" }];
        });
      const follows = (m: EngineMetrics, ms: number) => ({
        metric_values: metricList({ Follows: m.Follows ?? 0, Unfollows: m.Unfollows ?? 0 }),
        timestamp: { iso8601_time: new Date(ms).toISOString() },
      });
      // X's 48H answers by the hour, the same counts at a finer step.
      const [series, step] = a.hours === null ? [a.daily, DAY_MS] : [a.hours, HOUR_MS];
      return viewerV2({
        ...when(a.verifiedFollowers !== null, () => ({
          verified_follower_count: String(a.verifiedFollowers),
          author_follower_metrics: { active_followers: 0, active_verified_followers: 0 },
        })),
        ...when(
          a.activeFollowers !== null && variables.show_realtime_active_followers === true,
          () => ({
            realtime_active_followers: {
              active_count: a.activeFollowers!.count,
              is_approximate: a.activeFollowers!.approximate,
            },
          }),
        ),
        relationship_counts: { followers: a.followers },
        current_time_series: series.flatMap((m, i) => rows(m, from + i * step)),
        previous_totals: rows(a.previous, from - a.days * DAY_MS),
        hourly_backfill: [],
        legacy_current_metrics: series.flatMap((m, i) =>
          m.Follows === undefined ? [] : [follows(m, from + i * step)],
        ),
        legacy_previous_metrics: [follows(a.previous, from - a.days * DAY_MS)],
      });
    }
    case "content":
      return viewerV2({
        tweets_results: a.posts.map((p) => ({
          rest_id: p.postId,
          result: {
            __typename: "Tweet",
            rest_id: p.postId,
            details: {
              created_at_ms: Date.parse(p.createdAt),
              full_text: p.text,
              display_text_range: [0, [...p.text].length],
            },
            organic_metrics_total: metricList(p.metrics),
            ...when(p.reply, () => ({ reply_to_results: { rest_id: "700000000001" } })),
            ...when(p.community, () => ({ community_results: { rest_id: "600000000103" } })),
          },
        })),
      });
    case "video":
      // One point per day of the range; X sends the range before it too, which Xtend leaves out.
      return viewerV2({
        media_metrics_time_series_for_publisher: {
          metric_values: a.daily.map((m, i) => ({
            timestamp: Date.parse(a.from) + i * DAY_MS,
            metric_values: metricList(m),
          })),
        },
      });
    case "videos":
      return viewerV2({
        get_media_filtered: {
          cursor: { offset: a.videos.length },
          media_results: a.videos.map((v) => ({
            result: {
              __typename: "ApiMedia",
              id: btoa(`ApiMedia:${v.mediaKey}`),
              media_key: v.mediaKey,
              video_media_name: v.name,
              public_video_view_count: v.views,
              video_view_count: { __typename: "Count", total: v.views },
              media_info: {
                __typename: "ApiVideo",
                duration_millis: v.durationMs,
                ...when(v.previewUrl !== null, () => ({
                  preview_image: { original_img_url: v.previewUrl },
                })),
              },
            },
          })),
        },
      });
    case "audience": {
      const timestamp = Number(variables.from_time_incl);
      return viewerV2({
        uec_metrics_daily_time_series_count: a.rows
          .filter((r) => r.country === null)
          .map((r) => ({
            age: r.age,
            gender: r.gender,
            engagement_type: r.type,
            count: r.count,
            timestamp,
            // X sends it as a string.
            is_in_network: r.inNetwork === null ? null : String(r.inNetwork),
            client_app_id: r.app === null ? null : Number(r.app),
          })),
        uec_country_metrics_daily_time_series_count: a.rows
          .filter((r) => r.country !== null)
          .map((r) => ({ country: r.country, count: r.count, engagement_type: r.type, timestamp })),
        organic_metrics_time_series: a.active.map((h) => ({
          metric_values: [{ metric_type: a.activeMetric, metric_value: h.count }],
          timestamp: { iso8601_time: h.at },
        })),
      });
    }
  }
}

/** One of the user's posts on its page of X's account analytics, `fields` under its result. */
const postDetails = (postId: string, fields: Json) => ({
  data: {
    tweet_result_by_rest_id: {
      rest_id: postId,
      id: btoa(`TweetResults:${postId}`),
      result: { __typename: "Tweet", rest_id: postId, id: btoa(`Tweet:${postId}`), ...fields },
    },
  },
});

/** X's answers on a video's and a post's own pages of its analytics, in X's Relay shapes. */
function encodeVideoOrPost(batch: EngineBatch): Json {
  const video = batch.videoAnalytics;
  const post = batch.postAnalytics;
  if (video?.kind === "posts")
    return {
      data: {
        api_media_v2: {
          media_key: video.mediaKey,
          get_media_posts_results: video.posts.map((p) => ({
            rest_id: p.postId,
            result: {
              __typename: "Tweet",
              rest_id: p.postId,
              details: {
                created_at_ms: Date.parse(p.createdAt),
                full_text: p.text,
                display_text_range: [0, [...p.text].length],
              },
              counts: {
                favorite_count: p.metrics.Likes ?? 0,
                reply_count: p.metrics.Replies ?? 0,
                retweet_count: p.metrics.Retweets ?? 0,
              },
              views: { count: String(p.metrics.Impressions ?? 0) },
            },
          })),
        },
      },
    };
  if (video?.kind === "video") {
    const v = video.video;
    // X counts as digit strings.
    const counts = (views: number, watchMs: number) => ({
      video_views: String(views),
      watch_time_ms: String(watchMs),
    });
    return {
      data: {
        viewer_v2: { user_results: { result: { __typename: "User", rest_id: "1" } } },
        api_media_v2: {
          media_key: v.mediaKey,
          video_media_name: v.name,
          total_views: { total: v.views },
          video_completion_rate: { total: v.completionRate },
          average_watch_time_for_video: v.averageWatchMs,
          video_quartile_views: v.quartiles.map((q) => ({
            stage: q.stage,
            total: String(q.views),
          })),
          get_country_distribution_for_video: v.countries.map((c) => ({
            name: c.name,
            value: c.share,
          })),
          get_client_distribution_for_video: v.devices.map((d) => ({
            name: d.name,
            value: d.share,
          })),
          monetized: false,
          video_detail_time_series: {
            timeseries: v.series.map((p) => ({
              timestamp_ms: String(Date.parse(p.at)),
              organic_media_counts: counts(p.views, p.watchMs),
              promoted_media_counts: counts(0, 0),
            })),
            total_media_counts: {
              total: counts(
                v.series.reduce((n, p) => n + p.views, 0),
                v.series.reduce((n, p) => n + p.watchMs, 0),
              ),
            },
          },
          media_info: {
            __typename: "ApiVideo",
            duration_millis: 74_000,
            ...when(v.previewUrl !== null, () => ({
              preview_image: { original_img_url: v.previewUrl },
            })),
            variants: [],
          },
        },
      },
    };
  }
  if (post === undefined) return { data: {} };
  switch (post.kind) {
    case "totals":
      return postDetails(post.postId, { organic_metrics_total: metricList(post.metrics) });
    case "audience":
      return postDetails(post.postId, {
        uec_metrics_daily_time_series_count: post.rows
          .filter((r) => r.country === null)
          .map((r) => ({
            age: r.age,
            gender: r.gender,
            engagement_type: r.type,
            count: r.count,
            is_in_network: r.inNetwork === null ? null : String(r.inNetwork),
            client_app_id: r.app === null ? null : Number(r.app),
          })),
        uec_country_metrics_daily_time_series_count: post.rows
          .filter((r) => r.country !== null)
          .map((r) => ({ country: r.country, count: r.count, engagement_type: r.type })),
      });
    case "realtime":
      return postDetails(post.postId, {
        uec_instant_refresh: {
          items: post.realtime.minutes.map((m) => ({
            timestamp: String(Date.parse(m.at)),
            engagement_type: m.type,
            count: m.count,
          })),
        },
      });
  }
}

/** A bookmark folder in X's BookmarkCollection shape, its picture under `media` when it has one. */
export const encodeFolder = (f: EngineBookmarkFolder): Json => ({
  __typename: "BookmarkCollection",
  id: f.folderId,
  name: f.name,
  ...when(f.imageUrl !== null, () => ({ media: { media_info: { original_img_url: f.imageUrl } } })),
});

/**
 * The body X answers `batch.op` with, each operation under its own path in `data` as x.com sends
 * it; `everyone` names the authors the batch does not, and `variables` are the request's. Calls no
 * screen lists answer `{ data: {} }`.
 */
/** A broadcast's counts in one of X's columns; X sends them as strings. */
const encodeBroadcastCounts = (c: EngineBroadcastCounts): Json => ({
  views: String(c.views),
  unique_viewers: String(c.viewers),
  minutes_watched: String(c.minutesWatched),
});
const encodeBroadcastViews = (v: EngineBroadcastViews): Json => ({
  key: v.key,
  value: String(v.views),
});
/** One of the user's broadcasts as X's Live analytics answer it. */
const encodeBroadcast = (b: EngineBroadcastRow): Json => {
  const ms = (iso: string | null) => (iso === null ? null : Date.parse(iso));
  return {
    broadcast_id: b.broadcastId,
    state: b.state,
    status: b.title,
    start_time: ms(b.startedAt),
    end_time: ms(b.endedAt),
    scheduled_start_time: ms(b.scheduledStart),
    image_url: b.imageUrl,
    private_chat: false,
    counts: { total_counts: encodeBroadcastCounts(b) },
    id: btoa(`Broadcast:${b.broadcastId}`),
  };
};

/** One Space as X's AudioSpaceById answers, its people under X's three roles. */
function encodeSpace(sp: EngineSpace): Json {
  const ms = (iso: string | null) => (iso === null ? undefined : Date.parse(iso));
  const person = (p: EngineSpacePerson) => ({
    periscope_user_id: p.periscopeId ?? `p${p.handle}`,
    start: ms(sp.startedAt),
    twitter_screen_name: p.handle,
    display_name: p.name,
    avatar_url: p.avatarUrl,
    is_verified: p.verified,
    is_muted_by_admin: false,
    is_muted_by_guest: p.muted,
    ...when(p.userId !== null, () => ({ user_results: { rest_id: p.userId } })),
  });
  const of = (...roles: ReadonlyArray<EngineSpacePerson["role"]>) =>
    sp.people.filter((p) => roles.includes(p.role)).map(person);
  return {
    data: {
      audioSpace: {
        metadata: {
          rest_id: sp.spaceId,
          state: sp.state,
          title: sp.title,
          media_key: `28_${sp.spaceId}`,
          created_at: ms(sp.startedAt ?? sp.scheduledStart),
          ...when(sp.scheduledStart !== null, () => ({ scheduled_start: ms(sp.scheduledStart) })),
          ...when(sp.startedAt !== null, () => ({ started_at: ms(sp.startedAt) })),
          ...when(sp.endedAt !== null, () => ({ ended_at: String(ms(sp.endedAt)) })),
          is_space_available_for_replay: sp.recorded,
          ...when(sp.listening !== null, () => ({ total_live_listeners: sp.listening })),
          ...when(sp.replays !== null, () => ({ total_replay_watched: sp.replays })),
          ...when(sp.community !== null, () => ({
            community_results: {
              result: { rest_id: sp.community!.communityId, name: sp.community!.name },
            },
          })),
        },
        participants: {
          total: sp.total,
          admins: of("host", "cohost"),
          speakers: of("speaker"),
          listeners: of("listener"),
        },
      },
    },
  };
}

export function encodeBody(
  batch: EngineBatch,
  everyone: ReadonlyMap<string, EngineUser> = new Map(),
  variables: Json = {},
): Json {
  // The batch's own record of a person wins: a page can show them as it saw them.
  const users = new Map([...everyone, ...batch.users.map((u) => [u.userId, u] as const)]);
  const timeline = () => instructions(timelineEntries(batch, users));
  switch (batch.op) {
    case "Viewer":
      return batch.viewer === null ? { data: {} } : viewerBody(batch.viewer);
    case "ViewerBadgeCounts":
      return {
        data: {
          viewer_v2: {
            user_results: {
              result: {
                __typename: "User",
                badge_counts: { xchat_unread_count: batch.chatUnread, dm_unread_count: 0 },
              },
            },
          },
        },
      };
    case "HomeTimeline":
    case "HomeLatestTimeline":
      return { data: { home: { home_timeline_urt: timeline() } } };
    case "GifSearch":
      return {
        data: {
          gif_search_slice: {
            items: (batch.gifs ?? []).map((g) => {
              const image = {
                url: g.url,
                still_image_url: g.stillUrl,
                width: g.width,
                height: g.height,
              };
              return {
                id: g.id,
                alt_text: g.altText,
                provider: { id: "giphy", display_name: g.provider },
                preview_image: image,
                full_image: image,
                thumbnail_images: [image],
              };
            }),
            slice_info: batch.bottom === null ? {} : { next_cursor: batch.bottom },
          },
        },
      };
    case "TweetDetail":
      return { data: { threaded_conversation_with_injections_v2: timeline() } };
    // bundle.TweetEditHistory reads the timeline inside the post's own result.
    case "TweetEditHistory":
      return {
        data: {
          tweet_result_by_rest_id: { result: { edit_history_timeline: { timeline: timeline() } } },
        },
      };
    case "AudioSpaceById": {
      const space = batch.spaces?.[0];
      return space === undefined ? { data: {} } : encodeSpace(space);
    }
    // X's Space analytics (bundle.AccountAnalytics), in its Relay shapes.
    case "spacesOverviewProviderQuery": {
      const a = batch.spaceAnalytics;
      const ms = (iso: string | null) => (iso === null ? null : Date.parse(iso));
      return a?.kind !== "list"
        ? { data: {} }
        : {
            data: {
              viewer_v2: {
                user_results: {
                  result: {
                    __typename: "User",
                    created_spaces_slice: {
                      slice_info: batch.bottom === null ? {} : { next_cursor: batch.bottom },
                      items: a.spaces.map((sp) => ({
                        rest_id: sp.spaceId,
                        state: sp.state === "Scheduled" ? "NotStarted" : sp.state,
                        metadata: {
                          title: sp.title,
                          start: ms(sp.startedAt),
                          ended_at: ms(sp.endedAt),
                          scheduled_start: ms(sp.scheduledStart),
                          total_live_listeners: sp.listening,
                          total_replay_watched: sp.replays,
                          is_space_available_for_replay: sp.recorded,
                        },
                        participants: {
                          speakers: Array.from({ length: sp.speakers }, () => ({
                            __typename: "ParticipantUser",
                          })),
                        },
                      })),
                    },
                  },
                },
              },
            },
          };
    }
    case "spacesDetailsProviderQuery": {
      const a = batch.spaceAnalytics;
      if (a?.kind !== "space") return { data: {} };
      const sp = a.space;
      return {
        data: {
          audio_space_by_rest_id: {
            rest_id: sp.spaceId,
            state: sp.state,
            metadata: {
              title: sp.title,
              start: sp.startedAt === null ? null : Date.parse(sp.startedAt),
              ended_at: sp.endedAt === null ? null : Date.parse(sp.endedAt),
              is_space_available_for_replay: sp.recorded,
              total_participated: sp.participants,
              total_replay_watched: sp.replays,
              view_count_graph: sp.concurrent,
            },
            participants: {
              speakers: sp.speakers.map((p) => ({
                twitter_screen_name: p.handle,
                user_results: {
                  result: {
                    __typename: "User",
                    core: { screen_name: p.handle, name: p.name },
                    avatar: { image_url: p.avatarUrl },
                  },
                },
              })),
            },
          },
        },
      };
    }
    // X's Live analytics (bundle.AccountAnalytics), in its Relay shapes: times in milliseconds.
    case "liveOverviewProviderQuery": {
      const a = batch.liveAnalytics;
      return a?.kind !== "list"
        ? { data: {} }
        : viewerV2({
            broadcasts: {
              broadcasts: a.broadcasts.map(encodeBroadcast),
              // X's empty offset is its end.
              cursor: { offset: a.more ? (batch.bottom ?? String(a.broadcasts.length)) : "" },
            },
          });
    }
    case "liveDetailsQuery": {
      const a = batch.liveAnalytics;
      // X answers a broadcast it no longer has with none.
      if (a?.kind === "unavailable") return { data: { broadcast_by_rest_id: null } };
      return a?.kind !== "broadcast"
        ? { data: {} }
        : {
            data: {
              broadcast_by_rest_id: {
                ...encodeBroadcast(a.broadcast),
                counts: {
                  total_counts: encodeBroadcastCounts(a.broadcast),
                  live_counts: encodeBroadcastCounts(a.broadcast.live),
                  replay_counts: encodeBroadcastCounts(a.broadcast.replay),
                },
                demographic_counts: {
                  total_demographic_counts: {
                    views_by_country: a.broadcast.countries.map(encodeBroadcastViews),
                    views_by_device: a.broadcast.devices.map(encodeBroadcastViews),
                  },
                },
                concurrent_viewers_time_series: a.broadcast.concurrent,
              },
            },
          };
    }
    case "liveDetailsTimeSeriesQuery": {
      const a = batch.liveAnalytics;
      return a?.kind !== "hours"
        ? { data: {} }
        : {
            data: {
              broadcast_by_rest_id: {
                counts_time_series: a.hours.map((h) => ({
                  timestamp: Date.parse(h.at),
                  total_counts: {
                    views: String(h.views),
                    minutes_watched: String(h.minutesWatched),
                  },
                })),
                id: btoa(`Broadcast:${a.broadcastId}`),
              },
            },
          };
    }
    case "AboutAccountQuery":
      return {
        data: {
          user_result_by_screen_name:
            batch.about == null ? {} : { result: encodeAbout(batch.about) },
        },
      };
    case "UserByScreenName": {
      const user = batch.users[0];
      return { data: { user: user === undefined ? {} : { result: encodeUser(user) } } };
    }
    case "SearchTimeline":
      return { data: { search_by_raw_query: { search_timeline: { timeline: timeline() } } } };
    case "Bookmarks":
      return { data: { bookmark_timeline_v2: { timeline: timeline() } } };
    case "NotificationsTimeline":
      return {
        data: {
          viewer_v2: {
            user_results: { result: { notification_timeline: { timeline: timeline() } } },
          },
        },
      };
    case "ExplorePage":
      return {
        data: {
          explore_page: {
            body: {
              timelines: (batch.exploreTabs ?? []).map((t) => ({
                id: t.id,
                labelText: t.label,
                timeline: { id: t.timelineId },
              })),
              initialTimeline: { id: "for_you", timeline: { timeline: timeline() } },
            },
          },
        },
      };
    // The audience card's list: CarouselQuery's slice under X's older viewer.
    case "CommunitiesMembershipsSlice":
      return {
        data: {
          viewer: {
            user_results: {
              result: {
                __typename: "User",
                community_memberships_slice: {
                  items_results: batch.communities.map((c) => ({ result: encodeCommunity(c) })),
                },
              },
            },
          },
        },
      };
    case "CarouselQuery":
      return {
        data: {
          viewer_v2: {
            user_results: {
              result: {
                __typename: "User",
                community_memberships_slice: {
                  items_results: batch.communities.map((c) => ({ result: encodeCommunity(c) })),
                },
              },
            },
          },
        },
      };
    case "CommunitiesRankedTimeline":
      return { data: { viewer: { ranked_communities_timeline: { timeline: timeline() } } } };
    case "CommunitiesExploreTimeline":
      return { data: { viewer: { explore_communities_timeline: { timeline: timeline() } } } };
    case "CommunityQuery":
    case "CommunitiesFetchOneQuery": {
      const c = batch.communities[0];
      return {
        data: {
          communityResults:
            c === undefined
              ? {}
              : { result: { ...encodeCommunity(c), ...encodeAdmin(batch.communityAdmin?.[0]) } },
        },
      };
    }
    // X's Admin tools: X's Relay query aliases the Community's id and names it not.
    case "CommunityToolsScreenContainerQuery": {
      const a = batch.communityAdmin?.[0];
      return {
        data: {
          communityResults:
            a === undefined
              ? {}
              : {
                  result: {
                    __typename: "Community",
                    communityId: a.communityId,
                    role: a.role,
                    moderation: { count: a.reported ?? 0, id: "TW9kZXJhdGlvbg" },
                    actions: {
                      community_spotlight_setup_action_result:
                        a.spotlight == null
                          ? { __typename: "CommunitySpotlightSetupActionUnavailable" }
                          : {
                              __typename: "CommunitySpotlightSetupActionShow",
                              deeplink:
                                a.spotlight === "/i/flow/convert_to_professional"
                                  ? 'twitter://onboarding/task?flow_name=convert_to_professional&input_flow_data={"requested_variant": "communities"}'
                                  : "twitter://settings/professional_profile/profile_spotlight",
                            },
                      id: "QWN0aW9ucw",
                    },
                    ...encodeAdmin({
                      communityId: a.communityId,
                      ...(a.requests === undefined ? {} : { requests: a.requests }),
                    }),
                  },
                },
        },
      };
    }
    // X's Member requests (Relay, aliased `communityResults`): who asks, their answer and when.
    case "MemberRequests_Query": {
      const asked = batch.joinRequests;
      return {
        data: {
          communityResults:
            asked === undefined
              ? {}
              : {
                  result: {
                    __typename: "Community",
                    join_requests_result: {
                      __typename: "CommunityJoinRequests",
                      pending_join_requests_slice: {
                        items: asked.requests.flatMap((r) => {
                          const u = users.get(r.userId);
                          return u === undefined
                            ? []
                            : [
                                {
                                  id: `Sm9pblJlcXVlc3Q${r.userId}`,
                                  answer: r.answer ?? "",
                                  created_at: Date.parse(r.at ?? ""),
                                  state: r.state,
                                  user_relationship: {
                                    user_results: {
                                      result: {
                                        ...encodeUser(u),
                                        relationship_perspectives: {
                                          following: u.youFollow,
                                          followed_by: u.followsYou,
                                          blocking: r.blocking,
                                          muting: r.muting,
                                        },
                                      },
                                    },
                                  },
                                },
                              ];
                        }),
                        slice_info: asked.next === null ? {} : { next_cursor: asked.next },
                      },
                    },
                  },
                },
        },
      };
    }
    // X's Reported posts: each case's post, its count and the rule each report named.
    case "CommunityModerationTweetCasesSlice": {
      const cases = batch.reportCases?.cases ?? [];
      const reporters = batch.users;
      return {
        data: {
          communityResults: {
            result: {
              __typename: "Community",
              moderation: {
                tweet_cases_slice: {
                  items: cases.flatMap((c) => {
                    const p = batch.posts.find((q) => q.postId === c.postId);
                    return p === undefined
                      ? []
                      : [
                          {
                            tweet_id_str: c.postId,
                            report_count: c.reports,
                            report_created_at_max: Date.parse(c.at ?? ""),
                            reports_slice: {
                              items: c.rules.map((rule, i) => ({
                                created_at: Date.parse(c.at ?? ""),
                                rule: { rest_id: String(i + 1), name: rule },
                                reporter_relationship: {
                                  user_results: {
                                    result:
                                      c.byX && i === c.rules.length - 1
                                        ? { __typename: "User", rest_id: "783214" }
                                        : encodeUser(reporters[i % reporters.length]!),
                                  },
                                },
                              })),
                            },
                            tweet_results: { result: encodeTweet(p, users) },
                          },
                        ];
                  }),
                  slice_info:
                    batch.reportCases?.next == null ? {} : { next_cursor: batch.reportCases.next },
                },
              },
            },
          },
        },
      };
    }
    // X's create button: its form, or for an unverified account X's upsell; synthetic: the
    // available result's type name, which X's code never reads.
    case "CommunitiesCreateButtonQuery":
      return {
        data: {
          viewer: {
            create_community_action_result:
              batch.communityCreate === "create"
                ? { __typename: "CommunityCreateAction" }
                : {
                    __typename: "CommunityCreateActionUnavailable",
                    reason: batch.communityCreate === "verify" ? "NotVerified" : "Unavailable",
                  },
          },
        },
      };
    case "CommunityTweetsTimeline":
      return {
        data: {
          communityResults: { result: { ranked_community_timeline: { timeline: timeline() } } },
        },
      };
    case "CommunityMediaTimeline":
      return {
        data: {
          communityResults: { result: { community_media_timeline: { timeline: timeline() } } },
        },
      };
    case "CommunityAboutTimeline":
      return {
        data: {
          communityResults: { result: { about_timeline: { timeline: timeline() } } },
        },
      };
    case "CommunityTweetSearchModuleQuery":
      return {
        data: {
          communityResults: {
            result: {
              community_filtered_timeline: {
                timeline: {
                  id: "CommunitySearchTopProduct-Timeline",
                  instructions: [
                    { type: "TimelineClearCache" },
                    ...instructions(timelineEntries(batch, users)).instructions,
                  ],
                },
              },
            },
          },
        },
      };
    case "TweetResultByRestId": {
      // X's reader page: the post, its Article's body inside the result its card is read from.
      const p = batch.posts[0];
      if (p === undefined) return { data: { tweetResult: {} } };
      const tweet = encodeTweet(p, users);
      const body = batch.articles?.find((a) => a.postId === p.postId);
      const article = (tweet.article as { article_results: { result: Json } } | undefined)
        ?.article_results.result;
      return {
        data: {
          tweetResult: {
            result:
              body === undefined || article === undefined
                ? tweet
                : {
                    ...tweet,
                    article: {
                      article_results: { result: { ...article, ...encodeArticleBody(body) } },
                    },
                  },
          },
        },
      };
    }
    case "CommunitiesSearchQuery":
      return {
        data: {
          communities_search_slice: {
            // X names each Community it finds by `rest_id`.
            items_results: batch.communities.map((c) => {
              const { id_str: _, ...found } = encodeCommunity(c);
              return { id: found.id, result: { ...found, rest_id: c.communityId } };
            }),
            slice_info: batch.bottom === null ? {} : { next_cursor: batch.bottom },
          },
        },
      };
    case "GlobalCommunitiesPostSearchTimeline":
    case "GlobalCommunitiesLatestPostSearchTimeline":
      return {
        data: {
          search_by_raw_query: {
            [batch.op === "GlobalCommunitiesPostSearchTimeline"
              ? "communities_posts_search_page"
              : "communities_latest_posts_search_page"]: {
              timeline: {
                instructions: [{ type: "TimelineClearCache" }, ...timeline().instructions],
              },
            },
          },
        },
      };
    case "UserSportsProfile": {
      const games = batch.games ?? [];
      return {
        data: {
          user_results: {
            rest_id: batch.key,
            result: {
              __typename: "User",
              rest_id: batch.key,
              // Only a team's profile carries a schedule.
              ...when(games.length > 0, () => ({
                sports_profile: {
                  league: "NBA",
                  season_schedule: {
                    games: games.map((g) => ({
                      game: { __typename: "SportsProfileNbaGame", nba_game: encodeGame(g) },
                    })),
                  },
                },
              })),
            },
          },
        },
      };
    }
    case "NBASchedule":
      return { data: { nba_schedule: { games: (batch.games ?? []).map(encodeGame) } } };
    // X's news story page: its article, update time, caveat and tabs of posts.
    case "AiTrendByRestId": {
      const story = batch.story;
      return story === undefined
        ? { data: {} }
        : {
            data: {
              ai_trend_by_rest_id: {
                result: {
                  rest_id: batch.key,
                  page: {
                    article: { title: story.title, article_text: { text: story.summary } },
                    ...when(story.updatedAt !== null, () => ({
                      last_updated_at_ms: String(Date.parse(story.updatedAt!)),
                    })),
                    ...when(story.disclaimer !== null, () => ({ disclaimer: story.disclaimer })),
                    post_timelines: story.timelines.map((t) => ({
                      label: t.label,
                      post_timeline: { id: t.timelineId },
                    })),
                    available_actions: [],
                  },
                },
              },
            },
          };
    }
    case "NBAStandings": {
      const pair = (r: { wins: number; losses: number } | null) => r ?? undefined;
      return {
        data: {
          nba_standings: {
            conferences: (batch.standings ?? []).map((c, ci) => ({
              conference: { rest_id: String(ci + 1), name: c.name },
              divisions: c.divisions.map((d, di) => ({
                division: { rest_id: `${ci + 1}${di + 1}`, name: d.name },
                teams: d.teams.map((t, rank) => ({
                  team: { rest_id: t.teamId },
                  abbreviation: t.abbreviation,
                  name: t.name,
                  wins: t.wins,
                  losses: t.losses,
                  division_rank: rank + 1,
                  games_behind_division: t.gamesBack ?? undefined,
                  home: pair(t.home),
                  road: pair(t.road),
                  vs_division: pair(t.division),
                  vs_conference: pair(t.conference),
                  points_for: t.pointsFor ?? undefined,
                  points_against: t.pointsAgainst ?? undefined,
                  point_diff: t.pointDiff ?? undefined,
                  streak: t.streak ?? undefined,
                  last_10: pair(t.lastTen),
                })),
              })),
            })),
          },
        },
      };
    }
    case "NBALeaders":
      return {
        data: {
          nba_leaders: {
            categories: (batch.leaders ?? []).map((c) => ({
              key: c.key,
              name: c.title,
              leaders: c.leaders.map((l) => ({
                rank: l.rank,
                display_value: l.value,
                player: {
                  info: {
                    full_name: l.name,
                    position: l.position ?? undefined,
                    ...when(l.headshotUrl !== null, () => ({ headshot: { url: l.headshotUrl } })),
                  },
                },
              })),
            })),
          },
        },
      };
    case "NBAGameHydrate":
    case "NBALiveGame": {
      const g = batch.games?.[0];
      return { data: { nba_game: g === undefined ? {} : encodeGame(g) } };
    }
    case "NHLGameHydrate":
    case "NHLLiveGame": {
      const game = batch.games?.[0];
      return { data: { nhl_game: game === undefined ? {} : encodeGame(game) } };
    }
    case "NHLSchedule":
      return { data: { nhl_schedule: { games: (batch.games ?? []).map(encodeGame) } } };
    case "NHLGameOdds":
      return {
        data: { nhl_game: { betting_odds_v2: encodeOdds(batch.games?.[0]?.odds ?? null) } },
      };
    case "MLBGameHydrate":
    case "MLBLiveGame": {
      const game = batch.games?.[0];
      return {
        data: {
          mlb_game: game === undefined ? {} : encodeMlbGame(game, batch.op === "MLBLiveGame"),
        },
      };
    }
    case "MLBSchedule":
      return {
        data: {
          mlb_schedule: { games: (batch.games ?? []).map((game) => encodeMlbGame(game, false)) },
        },
      };
    case "SoccerGame":
      return {
        data: {
          soccer_game: batch.games?.[0] === undefined ? {} : encodeSoccerGame(batch.games[0]),
        },
      };
    case "SoccerGameOdds":
      return {
        data: { soccer_game: { betting_odds: encodeOdds(batch.games?.[0]?.odds ?? null) } },
      };
    case "SoccerSchedule":
      return {
        data: { soccer_games_schedule: { games: (batch.games ?? []).map(encodeSoccerGame) } },
      };
    case "SoccerMatchweeks": {
      const weeks = [...new Set((batch.games ?? []).map((g) => g.matchweek))];
      return {
        data: {
          soccer_matchweeks: {
            matchweeks: weeks.map((index) => ({
              index,
              games: (batch.games ?? []).filter((g) => g.matchweek === index).map(encodeSoccerGame),
            })),
          },
        },
      };
    }
    case "NFLGameHydrate":
    case "NFLLiveGame":
    case "NCAAFBGameHydrate":
    case "NCAAFBLiveGame": {
      const game = batch.games?.[0];
      const league = batch.op.startsWith("NFL") ? "nfl" : "ncaafb";
      return {
        data: {
          [`${league}_game`]:
            game === undefined ? {} : encodeFootballGame(game, batch.op.endsWith("LiveGame")),
        },
      };
    }
    case "NFLGameOdds":
    case "NCAAFBGameOdds":
      return {
        data: {
          [batch.op.startsWith("NFL") ? "nfl_game" : "ncaafb_game"]: {
            betting_odds: encodeOdds(batch.games?.[0]?.odds ?? null),
          },
        },
      };
    case "NFLSchedule":
    case "NCAAFBSchedule":
      return {
        data: {
          [batch.op === "NFLSchedule" ? "nfl_schedule" : "ncaafb_schedule"]: {
            games: (batch.games ?? []).map((game) => encodeFootballGame(game, false)),
          },
        },
      };
    case "MLBGameOdds":
      return {
        data: { mlb_game: { betting_odds_v2: encodeOdds(batch.games?.[0]?.odds ?? null) } },
      };
    case "NBAGameOdds":
      return {
        data: { nba_game: { betting_odds_v2: encodeOdds(batch.games?.[0]?.odds ?? null) } },
      };
    case "NBAMatchup": {
      const matchup = batch.nbaMatchup;
      const [awayId, homeId] = batch.key?.split(":") ?? [];
      return matchup?.kind !== "recent" || awayId === undefined || homeId === undefined
        ? { data: {} }
        : {
            data: {
              away_team: encodeMatchupSide(awayId, matchup.away),
              home_team: encodeMatchupSide(homeId, matchup.home),
            },
          };
    }
    case "SportsGameTopTimeline":
      return { data: { sports_timelines: { top: { id: "U3BvcnRzOjE=", timeline: timeline() } } } };
    case "SportsGameLatestTimeline":
      return {
        data: { sports_timelines: { latest: { id: "U3BvcnRzOjI=", timeline: timeline() } } },
      };
    case "GenericTimelineById":
      return { data: { timeline: { timeline: timeline() } } };
    case "ListsManagementPageTimeline":
      return { data: { viewer: { list_management_timeline: { timeline: timeline() } } } };
    case "ListByRestId": {
      const list = batch.lists[0];
      return { data: { list: list === undefined ? {} : encodeList(list) } };
    }
    case "ListLatestTweetsTimeline":
      return { data: { list: { tweets_timeline: { timeline: timeline() } } } };
    case "ListMembers":
      return { data: { list: { members_timeline: { timeline: timeline() } } } };
    case "ListSubscribers":
      return { data: { list: { subscribers_timeline: { timeline: timeline() } } } };
    case "Retweeters":
      return { data: { retweeters_timeline: { timeline: timeline() } } };
    case "ModeratedTimeline":
      return { data: { tweet: { result: { timeline_response: { timeline: timeline() } } } } };
    case "Favoriters":
      return { data: { favoriters_timeline: { timeline: timeline() } } };
    case "ConnectTabTimeline":
      return { data: { connect_tab_timeline: { timeline: timeline() } } };
    case "BlueVerifiedFollowers":
    case "FollowersYouKnow":
    case "Followers":
    case "Following":
      return {
        data: { user: { result: { __typename: "User", timeline: { timeline: timeline() } } } },
      };
    case "TweetActivityQuery": {
      // X's own shape: a grid of metrics, a zero's value left out, beside the promoted numbers.
      const id = btoa(`Tweet:${batch.key ?? ""}`);
      return {
        data: {
          tweet_result_by_rest_id: {
            id,
            result: {
              __typename: "Tweet",
              id,
              datapoints_grid: Object.entries(batch.analytics ?? {}).map(([metric_type, value]) =>
                value === 0 ? { metric_type } : { metric_type, metric_value: value },
              ),
              promotion_info: [{ metric_type: "Impressions" }],
              video: [],
            },
          },
        },
      };
    }
    case "PinnedTimelines":
      return {
        data: {
          pinned_timelines: {
            pinned_timelines: (batch.homeTabs ?? []).map((t) =>
              t.id.startsWith("tag:")
                ? { __typename: "TagPinnedTimeline", tag: t.id.slice(4), tab_label: t.label }
                : t.id.startsWith("community:")
                  ? {
                      __typename: "CommunityPinnedTimeline",
                      community_results: {
                        result: { id_str: t.id.slice("community:".length), name: t.label },
                      },
                    }
                  : {
                      __typename: "ListPinnedTimeline",
                      list: { id_str: t.id.slice(5), name: t.label },
                    },
            ),
          },
        },
      };
    // X's claims for the account (main's GetUserClaims): one per plan, its features as resources.
    case "activeFollowersTileQuery":
      return viewerV2(
        batch.activeFollowers === undefined
          ? {}
          : {
              realtime_active_followers: {
                active_count: batch.activeFollowers.count,
                is_approximate: batch.activeFollowers.approximate,
              },
            },
      );
    case "videoDetailsProviderQuery":
    case "videoDetailsProviderMediaPostsQuery":
    case "postDetailsProviderMetricsTotalQuery":
    case "postDetailsProviderAudienceQuery":
    case "postDetailsProviderRealtimeDataQuery":
      return encodeVideoOrPost(batch);
    case "accountOverviewDailyQuery":
    case "accountOverviewHourlyQuery":
    case "contentPageQuery":
    case "mediaMetricsQuery":
    case "videoListProviderQuery":
    case "audienceOverviewDataQuery":
      return encodeAccountAnalytics(batch.accountAnalytics, variables);
    case "GetUserClaims":
      return {
        data: {
          viewer_v2: {
            claims:
              (batch.claims ?? []).length === 0
                ? []
                : [
                    {
                      rest_id: "premium-basic",
                      origin: "Commerce",
                      resources: (batch.claims ?? []).map((f) => ({
                        rest_id: `client_feature_switch/${f}/true`,
                      })),
                    },
                  ],
          },
        },
      };
    case "BookmarkFoldersSlice":
      return {
        data: {
          viewer: {
            user_results: {
              result: {
                __typename: "User",
                bookmark_collections_slice: {
                  items:
                    batch.bookmarkFolders?.kind === "list"
                      ? batch.bookmarkFolders.folders.map(encodeFolder)
                      : [],
                  slice_info: {},
                },
              },
            },
          },
        },
      };
    case "BookmarkFolderTimeline":
      return { data: { bookmark_collection_timeline: { timeline: timeline() } } };
    case "insightsConfigQuery":
      return radarViewer({
        insights_config: {
          __typename: "InsightsConfigSuccess",
          allow_build_query: false,
          allow_granularity: batch.radarConfig?.hourly === true ? ["Hour", "Day"] : ["Day"],
          allow_impressions: false,
          allow_post_counts: true,
          allow_unique_users: false,
          saved_query_limit: batch.radarLimit ?? 0,
          subscription_type: "PremiumPlus",
          time_range_limit_days: batch.radarConfig?.days ?? 7,
          allow_alert_notifications: batch.radarConfig?.alerts === true,
          alerts_enabled_by_default: false,
        },
      });
    case "insightsListContextQuery":
      return radarViewer({ insight_rules: { items: (batch.radarQueries ?? []).map(radarRule) } });
    case "insightProviderGetQuery": {
      const q = batch.radarQueries?.[0];
      return radarViewer({ insight_rule_by_id: q === undefined ? null : radarRule(q, 0) });
    }
    case "usePostCountQuery": {
      const days = batch.radarCounts ?? [];
      return radarViewer({
        insight_rule_by_id: {
          matched_post_counts: {
            __typename: "InsightsMatchedPostCountsSuccess",
            counts: days.map((d) => ({ count: d.count, start_time: Date.parse(d.at) / 1000 })),
            has_incomplete_counts: false,
            oldest_complete_count: null,
            total: days.reduce((n, d) => n + (d.count ?? 0), 0),
          },
          id: btoa(`InsightRule:${batch.key ?? ""}`),
        },
      });
    }
    case "postListQuery":
      return {
        data: {
          search_by_raw_query: {
            search_timeline: {
              timeline: {
                instructions: [
                  {
                    __typename: "TimelineAddEntries",
                    entries: batch.posts.map((p) => ({
                      content: {
                        __typename: "TimelineTimelineItem",
                        content: {
                          __typename: "TimelineTweet",
                          tweet_results: { rest_id: p.postId, result: radarTweet(p, users) },
                        },
                      },
                    })),
                  },
                ],
              },
            },
            id: "U2VhcmNoUXVlcnk6",
          },
        },
      };
    default:
      // A profile's tabs (UserTweets, UserMedia...) share one path.
      if (batch.op.startsWith("User"))
        return {
          data: { user: { result: { __typename: "User", timeline: { timeline: timeline() } } } },
        };
      return { data: {} };
  }
}
