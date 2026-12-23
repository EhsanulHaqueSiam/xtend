import { describe, expect, it } from "@effect/vitest";

import {
  hasEngineContent,
  isAccountSettingsUrl,
  renderAccountSettings,
  renderEngineBatch,
  renderKnownFollowers,
  renderProfileSave,
  requestVariables,
} from "./engineBatch.ts";
import { normalizeGraphqlResponse } from "./normalizeGraphql.ts";

// X's 2026 user: no `legacy` block, counts and bio in their own fields.
const user = (id: string, handle: string, extra: Record<string, unknown> = {}) => ({
  __typename: "User",
  rest_id: id,
  core: {
    screen_name: handle,
    name: handle.toUpperCase(),
    created_at: "Thu Oct 13 01:18:04 +0000 2016",
  },
  avatar: { image_url: `https://pbs.twimg.com/profile_images/${id}/a_normal.jpg` },
  banner: { image_url: `https://pbs.twimg.com/profile_banners/${id}/1` },
  profile_bio: {
    description: "Builds things",
    entities: {
      url: {
        urls: [{ display_url: "t3.gg", expanded_url: "https://t3.gg", url: "https://t.co/r" }],
      },
    },
  },
  relationship_counts: { followers: 417961, following: 4326 },
  relationship_perspectives: { following: true, followed_by: false },
  tweet_counts: { tweets: 70152 },
  is_blue_verified: true,
  privacy: { protected: false },
  pinned_items: { tweet_ids_str: ["77"] },
  location: { location: "San Francisco, CA" },
  ...extra,
});

const tweet = (
  id: string,
  legacy: Record<string, unknown> = {},
  extra: Record<string, unknown> = {},
) => ({
  __typename: "Tweet",
  rest_id: id,
  core: { user_results: { result: user("786375418685165568", "theo") } },
  views: { count: "1000" },
  legacy: {
    full_text: "Shipped the thing.",
    created_at: "Wed Oct 22 04:00:00 +0000 2026",
    favorite_count: 10,
    retweet_count: 2,
    reply_count: 1,
    quote_count: 0,
    entities: { urls: [] },
    ...legacy,
  },
  ...extra,
});

const item = (content: unknown, socialContext?: unknown) => ({
  content: {
    itemContent: { itemType: "TimelineTweet", socialContext, tweet_results: { result: content } },
  },
});

const binding = (key: string, value: Record<string, unknown>) => ({ key, value });

describe("renderEngineBatch posts", () => {
  it("reads the post X's composer created, which X sends without its type name", () => {
    const { __typename: _, ...created } = tweet("5", { in_reply_to_status_id_str: "9" });
    const body = { data: { create_tweet: { tweet_results: { result: created } } } };
    const [post] = renderEngineBatch("CreateTweet", {}, body).posts;
    expect([post?.postId, post?.replyToId, post?.author.handle]).toEqual(["5", "9", "theo"]);
  });

  it("draws a reply, its links and card as X does, with the viewer's own state, and X's text to edit it", () => {
    const post = tweet(
      "1",
      {
        full_text: "@theo @dhh read this https://t.co/link https://t.co/card",
        display_text_range: [11, 56],
        entities: {
          user_mentions: [
            { screen_name: "theo", indices: [0, 5] },
            { screen_name: "dhh", indices: [6, 10] },
          ],
          urls: [
            { url: "https://t.co/link", expanded_url: "https://a.dev/x", display_url: "a.dev/x" },
            {
              url: "https://t.co/card",
              expanded_url: "https://bunny.net/blog",
              display_url: "bunny.net/blog",
            },
          ],
        },
        in_reply_to_status_id_str: "9",
        favorited: true,
        bookmarked: true,
      },
      {
        card: {
          legacy: {
            name: "summary_large_image",
            binding_values: [
              binding("title", { string_value: "How we cut our CI bill" }),
              binding("vanity_url", { string_value: "bunny.net" }),
              binding("description", { string_value: "Self-hosted runners." }),
              binding("card_url", { string_value: "https://t.co/card" }),
              binding("photo_image_full_size_large", {
                image_value: { url: "https://pbs.twimg.com/card_img/1" },
              }),
            ],
          },
        },
        birdwatch_pivot: { subtitle: { text: "This image is from 2019." } },
        edit_control: { edit_tweet_ids: ["1"], edits_remaining: "5" },
      },
    );
    const [p] = renderEngineBatch("HomeLatestTimeline", {}, { data: [item(post)] }).posts;
    // As X's Edit post fills its composer: X's display range, the links expanded, the card's kept.
    expect(p!.edit).toEqual({
      text: "read this https://a.dev/x https://bunny.net/blog",
      styles: [],
    });
    expect(p).toMatchObject({
      text: "read this https://t.co/link",
      replyingTo: ["theo", "dhh"],
      card: {
        kind: "link",
        url: "https://bunny.net/blog",
        title: "How we cut our CI bill",
        domain: "bunny.net",
        description: "Self-hosted runners.",
        imageUrl: "https://pbs.twimg.com/card_img/1",
      },
      note: "This image is from 2019.",
      liked: true,
      reposted: false,
      bookmarked: true,
      context: null,
    });
    // Entities sit where the shown text has them; the card's link is drawn as the card.
    expect(p!.entities.urls.map((l) => [l.display, l.indices])).toEqual([
      ["a.dev/x", [10, 27]],
      ["bunny.net/blog", null],
    ]);
  });

  it("reads a unified card, an X Article and a poll", () => {
    const unified = {
      type: "image_website",
      component_objects: {
        details_1: {
          type: "details",
          data: {
            title: { content: "Target Wallets" },
            subtitle: { content: "addressable.io" },
            destination: "browser_1",
          },
        },
      },
      destination_objects: {
        browser_1: { type: "browser", data: { url_data: { url: "https://www.addressable.io" } } },
      },
      media_entities: { m: { media_url_https: "https://pbs.twimg.com/media/u.png" } },
    };
    const batch = renderEngineBatch(
      "HomeTimeline",
      {},
      {
        data: [
          item(
            tweet(
              "1",
              {},
              {
                card: {
                  legacy: {
                    name: "unified_card",
                    binding_values: [
                      binding("unified_card", { string_value: JSON.stringify(unified) }),
                    ],
                  },
                },
              },
            ),
          ),
          item(
            tweet(
              "2",
              {},
              {
                card: { rest_id: "https://t.co/a" },
                article: {
                  article_results: {
                    result: {
                      rest_id: "55",
                      title: "Brand factory",
                      preview_text: "You can have a brandbook",
                      cover_media: {
                        media_info: { original_img_url: "https://pbs.twimg.com/media/c.jpg" },
                      },
                    },
                  },
                },
              },
            ),
          ),
          item(
            tweet(
              "3",
              {},
              {
                card: {
                  legacy: {
                    name: "poll3choice_text_only",
                    binding_values: [
                      binding("choice1_label", { string_value: "Yes" }),
                      binding("choice1_count", { string_value: "12" }),
                      binding("choice2_label", { string_value: "No" }),
                      binding("choice2_count", { string_value: "3" }),
                      binding("choice3_label", { string_value: "Later" }),
                      binding("choice3_count", { string_value: "0" }),
                      binding("end_datetime_utc", { string_value: "2026-11-01T12:00:00Z" }),
                      binding("counts_are_final", { boolean_value: false }),
                      binding("selected_choice", { string_value: "2" }),
                    ],
                  },
                },
              },
            ),
          ),
        ],
      },
    );
    const [u, a, poll] = batch.posts;
    expect(u!.card).toEqual({
      kind: "link",
      url: "https://www.addressable.io",
      title: "Target Wallets",
      domain: "addressable.io",
      description: null,
      imageUrl: "https://pbs.twimg.com/media/u.png",
    });
    expect(a!.card).toEqual({
      kind: "article",
      url: "https://x.com/i/article/55",
      title: "Brand factory",
      domain: null,
      description: "You can have a brandbook",
      imageUrl: "https://pbs.twimg.com/media/c.jpg",
    });
    expect(poll!.card).toBeNull();
    expect(poll!.poll).toEqual({
      choices: [
        { label: "Yes", votes: 12 },
        { label: "No", votes: 3 },
        { label: "Later", votes: 0 },
      ],
      endsAt: "2026-11-01T12:00:00.000Z",
      final: false,
      voted: 2,
    });
    // A timeline carries the Article's preview, not its body.
    expect(batch.articles).toBeUndefined();
  });

  it("reads an Article's body on its reader page: styles, links, images by media id and Markdown", () => {
    const block = (key: string, type: string, text: string, extra = {}) => ({
      key,
      type,
      text,
      inlineStyleRanges: [],
      entityRanges: [],
      data: {},
      ...extra,
    });
    const entity = (key: string, type: string, data: unknown) => ({
      key,
      value: { type, mutability: "Mutable", data },
    });
    const article = {
      rest_id: "55",
      title: "Brand factory",
      media_entities: [
        {
          media_id: "91",
          media_info: {
            original_img_url: "https://pbs.twimg.com/media/p.jpg",
            original_img_width: 1200,
            original_img_height: 800,
          },
        },
      ],
      content_state: {
        blocks: [
          block("a", "header-two", "Why brands"),
          block("b", "unstyled", "Read 🙂 the guide now", {
            inlineStyleRanges: [{ offset: 5, length: 3, style: "Bold" }],
            entityRanges: [{ offset: 9, length: 5, key: 0 }],
          }),
          block("c", "atomic", " ", { entityRanges: [{ offset: 0, length: 1, key: 1 }] }),
          block("d", "atomic", " ", { entityRanges: [{ offset: 0, length: 1, key: 2 }] }),
          // An embedded post keeps its text; a link that is not the web's is no link.
          block("e", "unstyled", "See this post", {
            entityRanges: [
              { offset: 0, length: 3, key: 3 },
              { offset: 4, length: 4, key: 4 },
            ],
          }),
        ],
        entityMap: [
          entity("0", "LINK", { url: "https://example.com/guide" }),
          entity("1", "MEDIA", {
            mediaItems: [{ mediaId: "91", localMediaId: "5", mediaCategory: "DraftTweetImage" }],
          }),
          entity("2", "MARKDOWN", { markdown: "```ts\nconst a = 1;\n```" }),
          entity("3", "TWEET", { tweetId: "77" }),
          entity("4", "LINK", { url: "javascript:alert(1)" }),
        ],
      },
    };
    const batch = renderEngineBatch(
      "TweetResultByRestId",
      { tweetId: "2" },
      {
        data: {
          tweetResult: {
            result: tweet("2", {}, { article: { article_results: { result: article } } }),
          },
        },
      },
    );
    expect(batch.posts[0]?.card?.url).toBe("https://x.com/i/article/55");
    const none = { styles: [], links: [], images: [], markdown: null };
    expect(batch.articles).toEqual([
      {
        postId: "2",
        blocks: [
          { ...none, key: "a", type: "header-two", text: "Why brands" },
          {
            ...none,
            key: "b",
            type: "unstyled",
            text: "Read 🙂 the guide now",
            styles: [{ offset: 5, length: 3, style: "Bold" }],
            links: [{ offset: 9, length: 5, url: "https://example.com/guide" }],
          },
          {
            ...none,
            key: "c",
            type: "atomic",
            text: " ",
            images: [{ url: "https://pbs.twimg.com/media/p.jpg", width: 1200, height: 800 }],
          },
          { ...none, key: "d", type: "atomic", text: " ", markdown: "```ts\nconst a = 1;\n```" },
          { ...none, key: "e", type: "unstyled", text: "See this post" },
        ],
      },
    ]);
  });

  it("carries X's social context to the post below it, not to the post it quotes", () => {
    const quoted = tweet("8");
    const pinned = tweet(
      "1",
      { quoted_status_id_str: "8" },
      { quoted_status_result: { result: quoted } },
    );
    const original = tweet("2");
    const repost = tweet(
      "3",
      { retweeted_status_result: { result: original } },
      {
        core: { user_results: { result: user("5", "dhh") } },
      },
    );
    const batch = renderEngineBatch(
      "UserOriginalsTimeline",
      {},
      {
        data: [
          item(pinned, { type: "TimelineGeneralContext", contextType: "Pin", text: "Pinned" }),
          item(repost),
        ],
      },
    );
    expect(batch.posts.map((p) => [p.postId, p.context])).toEqual([
      ["1", { type: "Pin", text: "Pinned", handle: null }],
      ["8", null],
      ["2", { type: "Retweet", text: "DHH reposted", handle: "dhh" }],
    ]);
  });
});

describe("renderEngineBatch around posts", () => {
  it("reads a profile header in X's 2026 user shape", () => {
    const batch = renderEngineBatch(
      "UserByScreenName",
      { screen_name: "Theo" },
      {
        data: { user: { result: user("786375418685165568", "theo") } },
      },
    );
    expect(batch.key).toBe("theo");
    expect(batch.users).toEqual([
      {
        userId: "786375418685165568",
        handle: "theo",
        name: "THEO",
        avatarUrl: "https://pbs.twimg.com/profile_images/786375418685165568/a_normal.jpg",
        bannerUrl: "https://pbs.twimg.com/profile_banners/786375418685165568/1",
        bio: "Builds things",
        location: "San Francisco, CA",
        website: { url: "https://t3.gg", display: "t3.gg" },
        joinedAt: "2016-10-13T01:18:04.000Z",
        followers: 417961,
        following: 4326,
        posts: 70152,
        verified: true,
        isProtected: false,
        youFollow: true,
        followsYou: false,
        pinnedPostId: "77",
        verifiedType: null,
        avatarShape: "Circle",
        affiliate: null,
        profileDetails: { category: null, birthday: null },
      },
    ]);
    // The observation path reads the same followers count.
    const [observed] = normalizeGraphqlResponse({ data: tweet("1") });
    expect(observed!.author.followers).toBe(417961);
  });

  it("reads notifications, trends with their section, Lists and cursors", () => {
    const batch = renderEngineBatch(
      "NotificationsTimeline",
      { timeline_type: "Mentions", cursor: "c0" },
      {
        data: {
          instructions: [
            {
              entries: [
                {
                  content: {
                    entryType: "TimelineTimelineCursor",
                    cursorType: "Top",
                    value: "top1",
                  },
                },
                {
                  content: {
                    itemContent: {
                      itemType: "TimelineNotification",
                      id: "n1",
                      notification_icon: "heart_icon",
                      rich_message: { text: "YASIR liked your reply" },
                      timestamp_ms: "2026-10-27T08:20:14.612Z",
                      template: {
                        from_users: [{ user_results: { result: user("6", "yasir") } }],
                        target_objects: [{ tweet_results: { result: tweet("40") } }],
                      },
                    },
                  },
                },
                item(tweet("41")),
                {
                  content: {
                    entryType: "TimelineTimelineModule",
                    header: { text: "Today's News" },
                    items: [
                      {
                        item: {
                          itemContent: {
                            itemType: "TimelineTrend",
                            name: "OpenCode",
                            social_context: {
                              text: "18 hours ago · News",
                              contextImageUrls: ["https://pbs.twimg.com/a.jpg"],
                            },
                            trend_url: { url: "twitter://trending/2116228585229042106" },
                          },
                        },
                      },
                    ],
                  },
                },
                {
                  content: {
                    itemContent: {
                      itemType: "TimelineTrend",
                      name: "Halloween",
                      trend_metadata: { domain_context: "Trending in Bangladesh" },
                      trend_url: { url: "twitter://search/?query=Halloween&src=trend_click" },
                    },
                  },
                },
                {
                  content: {
                    entryType: "TimelineTimelineModule",
                    header: { text: "Discover new Lists" },
                    items: [
                      {
                        item: {
                          itemContent: {
                            itemType: "TimelineTwitterList",
                            // X's round Follow on the row.
                            displayType: "ListWithSubscribe",
                            list: {
                              id_str: "1295892683890872320",
                              name: "Bangladesh",
                              description: "",
                              member_count: 26,
                              subscriber_count: 30545,
                              mode: "Public",
                              following: false,
                              pinning: false,
                              default_banner_media: {
                                media_info: {
                                  original_img_url: "https://pbs.twimg.com/media/b.png",
                                },
                              },
                              user_results: { result: user("7", "nation_crf") },
                            },
                          },
                        },
                      },
                    ],
                  },
                },
                {
                  content: {
                    entryType: "TimelineTimelineCursor",
                    cursorType: "Bottom",
                    value: "bottom1",
                  },
                },
              ],
            },
          ],
        },
      },
    );
    expect([batch.key, batch.cursor, batch.top, batch.bottom]).toEqual([
      "Mentions",
      "c0",
      "top1",
      "bottom1",
    ]);
    expect(batch.notifications).toEqual([
      {
        id: "n1",
        kind: "event",
        icon: "heart_icon",
        text: "YASIR liked your reply",
        at: "2026-10-27T08:20:14.612Z",
        users: [
          {
            userId: "6",
            handle: "yasir",
            name: "YASIR",
            avatarUrl: "https://pbs.twimg.com/profile_images/6/a_normal.jpg",
          },
        ],
        postIds: ["40"],
      },
      { id: "post-41", kind: "post", icon: "", text: "", at: null, users: [], postIds: ["41"] },
    ]);
    // Both the post a notification names and the mention itself reach the posts store.
    expect(batch.posts.map((p) => p.postId)).toEqual(["40", "41"]);
    expect(batch.trends).toEqual([
      {
        name: "OpenCode",
        context: "18 hours ago · News",
        url: "https://x.com/i/trending/2116228585229042106",
        images: ["https://pbs.twimg.com/a.jpg"],
        group: "Today's News",
      },
      {
        name: "Halloween",
        context: "Trending in Bangladesh",
        url: "https://x.com/search?q=Halloween&src=trend_click",
        images: [],
        group: null,
      },
    ]);
    expect(batch.lists).toMatchObject([
      {
        listId: "1295892683890872320",
        name: "Bangladesh",
        members: 26,
        followers: 30545,
        isPrivate: false,
        bannerUrl: "https://pbs.twimg.com/media/b.png",
        owner: { handle: "nation_crf" },
        group: "Discover new Lists",
        following: false,
        pinned: false,
        button: "follow",
      },
    ]);
  });

  it("names Home's pinned tabs and Explore's tabs, and keys each tab's posts", () => {
    const tabs = renderEngineBatch(
      "PinnedTimelines",
      {},
      {
        data: {
          pinned_timelines: {
            pinned_timelines: [
              {
                __typename: "TagPinnedTimeline",
                tag: "1925949722688126976",
                tab_label: "Tech",
                name: "Makers and tools",
              },
              {
                __typename: "CommunityPinnedTimeline",
                community_results: {
                  result: { id_str: "1493446837214187523", name: "Build in Public" },
                },
              },
              {
                __typename: "ListPinnedTimeline",
                list: { id_str: "1295892683890872320", name: "Bangladesh" },
              },
            ],
          },
        },
      },
    );
    expect(tabs.homeTabs).toEqual([
      { id: "tag:1925949722688126976", label: "Tech" },
      { id: "community:1493446837214187523", label: "Build in Public" },
      { id: "list:1295892683890872320", label: "Bangladesh" },
    ]);
    // Every List tab read, no errors: the whole set of pinned Lists. A List tab X sent without its
    // name, or an answer with errors, says nothing of the Lists it leaves out.
    expect(tabs.pinnedLists).toEqual(["1295892683890872320"]);
    const partial = (body: unknown) => renderEngineBatch("PinnedTimelines", {}, body);
    const unnamed = partial({
      data: {
        pinned_timelines: {
          pinned_timelines: [{ __typename: "ListPinnedTimeline", list: { id_str: "12" } }],
        },
      },
    });
    const failed = partial({
      data: { pinned_timelines: { pinned_timelines: [] } },
      errors: [{ message: "Timeout" }],
    });
    expect([unnamed.homeTabs, unnamed.pinnedLists, failed.homeTabs, failed.pinnedLists]).toEqual([
      [],
      undefined,
      [],
      undefined,
    ]);
    const explore = renderEngineBatch(
      "ExplorePage",
      {},
      {
        data: {
          explore_page: {
            body: {
              timelines: [
                { id: "for_you", labelText: "Explore", timeline: { id: "VF9" } },
                { id: "trending", labelText: "Trending", timeline: { id: "VTR" } },
              ],
            },
          },
        },
      },
    );
    expect(renderEngineBatch("ExplorePage", { cursor: "" }, {}).cursor).toBeNull();
    expect([explore.key, explore.exploreTabs]).toEqual([
      "VF9",
      [
        { id: "for_you", label: "Explore", timelineId: "VF9" },
        { id: "trending", label: "Trending", timelineId: "VTR" },
      ],
    ]);
    expect(
      renderEngineBatch(
        "HomeTimeline",
        requestVariables(
          "https://x.com/i/api/graphql/q/HomeTimeline",
          '{"variables":{"tag":"19"}}',
        ),
        {},
      ).key,
    ).toBe("tag:19");
    expect(renderEngineBatch("HomeTimeline", {}, {}).key).toBeNull();
    // Following sorted Popular is its own list; Recent is X's chronological one.
    const following = (enableRanking: boolean) =>
      renderEngineBatch("HomeLatestTimeline", { count: 20, enableRanking }, {}).key;
    expect([following(true), following(false)]).toEqual(["popular", null]);
    expect(
      renderEngineBatch("SearchTimeline", { rawQuery: "from:theo", product: "Latest" }, {}).key,
    ).toBe("Latest:from:theo");
    expect(renderEngineBatch("TweetDetail", { focalTweetId: "42" }, {}).key).toBe("42");
    // A thread sorted by Recent or Likes is its own list; Relevant is X's default.
    const sorted = (rankingMode: string) =>
      renderEngineBatch("TweetDetail", { focalTweetId: "42", rankingMode }, {}).key;
    expect([sorted("Relevance"), sorted("Recency"), sorted("Likes")]).toEqual([
      "42",
      "42:Recency",
      "42:Likes",
    ]);
    // A post's hidden replies, X's page under the post.
    expect(renderEngineBatch("ModeratedTimeline", { rootTweetId: "42", count: 20 }, {}).key).toBe(
      "42",
    );
    // Post activity's people: who reposted and who liked post 42.
    expect(renderEngineBatch("Retweeters", { tweetId: "42", count: 20 }, {}).key).toBe("42");
    expect(renderEngineBatch("Favoriters", { tweetId: "42", count: 20 }, {}).key).toBe("42");
    // The Follow page's two tabs, as X's requests carry them; other suggestions are no tab.
    const connect = (context: string) =>
      renderEngineBatch("ConnectTabTimeline", { count: 20, context }, {}).key;
    expect([
      connect("{ }"),
      connect('{"isCreatorOnlyConnectTab" : true}'),
      connect('{"contextualUserId":"7"}'),
      connect('{"contextualUserId":"7","isCreatorOnlyConnectTab":true}'),
      connect("not json"),
      connect("[]"),
    ]).toEqual(["connect:who", "connect:creators", null, null, null, null]);
    expect(renderEngineBatch("ConnectTabTimeline", { count: 20 }, {}).key).toBeNull();
    const header = renderEngineBatch(
      "ListByRestId",
      { listId: "12" },
      {
        data: { list: { id_str: "12", name: "Bangladesh", mode: "Private", member_count: 26 } },
      },
    );
    expect([header.key, header.lists.map((l) => [l.name, l.isPrivate, l.members])]).toEqual([
      "list:12",
      [["Bangladesh", true, 26]],
    ]);
    expect(
      renderEngineBatch(
        "CommunityTweetsTimeline",
        requestVariables(
          'https://x.com/i/api/graphql/q/CommunityTweetsTimeline?variables={"communityId":"14"}',
          undefined,
        ),
        {},
      ).key,
    ).toBe("community:14");
    // A Community's Latest is its posts by Recency; Top is X's default order.
    const community = (rankingMode: string) =>
      renderEngineBatch("CommunityTweetsTimeline", { communityId: "14", rankingMode }, {}).key;
    expect([community("Relevance"), community("Recency")]).toEqual([
      "community:14",
      "community:14:Recency",
    ]);
    expect(renderEngineBatch("CommunityAboutTimeline", { communityId: "14" }, {}).key).toBe(
      "community:14",
    );
    // A search inside a Community is its own list per order and query: Top is X's by likes.
    const search = (variables: Record<string, unknown>, body: unknown = {}) =>
      renderEngineBatch(
        "CommunityTweetSearchModuleQuery",
        { communityId: "14", ...variables },
        body,
      );
    expect([
      search({ query: "ship it", timelineRankingMode: "Likes" }).key,
      search({ query: "ship it" }).key,
      search({ query: "ship it", timelineRankingMode: "Recency" }).key,
      search({}).key,
    ]).toEqual([
      "communitySearch:14:Likes:ship it",
      "communitySearch:14:Likes:ship it",
      "communitySearch:14:Recency:ship it",
      null,
    ]);
    // X's answer, in the shape a live read showed.
    const entry = (id: string) => ({
      entryId: `tweet-${id}`,
      content: {
        entryType: "TimelineTimelineItem",
        itemContent: { itemType: "TimelineTweet", tweet_results: { result: tweet(id) } },
      },
    });
    const cursor = (cursorType: string) => ({
      entryId: `cursor-${cursorType.toLowerCase()}-1`,
      content: { entryType: "TimelineTimelineCursor", value: `c-${cursorType}`, cursorType },
    });
    const found = search(
      { query: "ship it", timelineRankingMode: "Likes" },
      {
        data: {
          communityResults: {
            result: {
              community_filtered_timeline: {
                timeline: {
                  id: "CommunitySearchTopProduct-Timeline",
                  instructions: [
                    { type: "TimelineClearCache" },
                    {
                      type: "TimelineAddEntries",
                      entries: [entry("61"), entry("60"), cursor("Top"), cursor("Bottom")],
                    },
                  ],
                },
              },
            },
          },
        },
      },
    );
    expect([found.order, found.top, found.bottom]).toEqual([["61", "60"], "c-Top", "c-Bottom"]);
    // A thread's buttons under its replies, in X's words; a reply's own "Show replies" inside its
    // conversation is no such button.
    const button = (cursorType: string, displayTreatment: Record<string, string>) => ({
      entryId: `cursor-${cursorType.toLowerCase()}-1`,
      content: {
        entryType: "TimelineTimelineItem",
        itemContent: {
          itemType: "TimelineTimelineCursor",
          value: `c-${cursorType}`,
          cursorType,
          displayTreatment,
        },
      },
    });
    const thread = renderEngineBatch(
      "TweetDetail",
      { focalTweetId: "61" },
      {
        data: {
          threaded_conversation_with_injections_v2: {
            instructions: [
              {
                type: "TimelineAddEntries",
                entries: [
                  entry("61"),
                  button("ShowMore", { actionText: "Show replies" }),
                  button("ShowMoreThreads", { actionText: "Show more replies" }),
                  button("ShowMoreThreadsPrompt", {
                    actionText: "Show",
                    labelText: "Show probable spam",
                  }),
                ],
              },
            ],
          },
        },
      },
    );
    expect(thread.replyMore).toEqual([
      { cursor: "c-ShowMoreThreads", label: "Show more replies" },
      { cursor: "c-ShowMoreThreadsPrompt", label: "Show probable spam" },
    ]);
    // X's Inspiration names its filters inside the timelineId: a language, a country or neither. An
    // Explore tab's id and a cut-off one are no Inspiration: they keep the id.
    const generic = (timelineId: string) =>
      renderEngineBatch("GenericTimelineById", { timelineId, count: 20 }, {}).key;
    const others = [
      "VGltZWxpbmU6DAC2CwABAAAACHRyZW5kaW5nAAA=",
      "VGltZWxpbmU6DADKCwABAAAABUxpa2VzCwACAAAAAmVuCwA=",
    ];
    expect([
      generic("VGltZWxpbmU6DADKCwABAAAABUxpa2VzCwACAAAAAmVuCwAGAAAABURhaWx5AAA="),
      generic(
        "VGltZWxpbmU6DADKCwABAAAAEVZpZGVvUXVhbGl0eVZpZXdzCwACAAAAAmVuCwAGAAAAB01vbnRobHkAAA==",
      ),
      generic("VGltZWxpbmU6DADKCwABAAAABUxpa2VzCwADAAAAA0RFVQsABgAAAAVEYWlseQAA"),
      generic("VGltZWxpbmU6DADKCwABAAAAB1JlcGxpZXMLAAYAAAAGV2Vla2x5AAA="),
      ...others.map(generic),
    ]).toEqual([
      "inspiration:Likes:Daily:en",
      "inspiration:VideoQualityViews:Monthly:en",
      "inspiration:Likes:Daily::DEU",
      "inspiration:Replies:Weekly:",
      ...others,
    ]);
  });

  it("reads Communities in X's shapes: a carousel's tiles, a card, and none from a post's reference", () => {
    const banner = (url: string) => ({ media_info: { original_img_url: url } });
    const tile = (id: string, name: string) => ({
      id: "Q29tbXVuaXR5",
      result: {
        __typename: "Community",
        id_str: id,
        name,
        default_banner_media: banner(`https://pbs.twimg.com/community_banner_img/${id}.jpg`),
      },
    });
    const carousel = renderEngineBatch(
      "CarouselQuery",
      {},
      {
        data: {
          viewer_v2: {
            user_results: {
              result: {
                __typename: "User",
                community_memberships_slice: { items_results: [tile("21", "B"), tile("20", "A")] },
              },
            },
          },
        },
      },
    );
    expect(carousel.communities.map((c) => [c.communityId, c.name, c.members])).toEqual([
      ["21", "B", null],
      ["20", "A", null],
    ]);

    const card = renderEngineBatch(
      "CommunitiesFetchOneQuery",
      { communityId: "20" },
      {
        data: {
          communityResults: {
            result: {
              __typename: "Community",
              id_str: "20",
              name: "A",
              description: "Makers",
              member_count: 1200,
              join_policy: "RestrictedJoinRequestsRequireModeratorApproval",
              role: "NonMember",
              primary_community_topic: { topic_id: "1", topic_name: "Makers and tools" },
              rules: [
                { rest_id: "9", name: "Be kind", description: "No insults" },
                { name: "Stay on topic" },
              ],
              default_banner_media: banner("https://pbs.twimg.com/default.png"),
              custom_banner_media: banner("https://pbs.twimg.com/custom.jpg"),
              creator_results: { result: user("7", "maker") },
            },
          },
        },
      },
    );
    expect([card.key, card.communities]).toEqual([
      "community:20",
      [
        {
          communityId: "20",
          name: "A",
          description: "Makers",
          bannerUrl: "https://pbs.twimg.com/custom.jpg",
          members: 1200,
          topic: "Makers and tools",
          rules: [
            { name: "Be kind", description: "No insults" },
            { name: "Stay on topic", description: "" },
          ],
          joinPolicy: "RestrictedJoinRequestsRequireModeratorApproval",
          role: "NonMember",
        },
      ],
    ]);

    // A post X labels with its Community carries only the Community's id.
    const feed = renderEngineBatch(
      "CommunitiesExploreTimeline",
      {},
      {
        data: {
          instructions: [
            item(
              tweet(
                "50",
                {},
                { community_results: { result: { __typename: "Community", id_str: "20" } } },
              ),
              { type: "TimelineGeneralContext", contextType: "Community", text: "A" },
            ),
          ],
        },
      },
    );
    expect([feed.order, feed.communities, feed.posts[0]?.context?.text]).toEqual([["50"], [], "A"]);
  });

  it("reads what a Community's moderators see: X's Admin tools, its page's counts and its settings", () => {
    // X's Admin tools alias the Community's id and name it not.
    const tools = (spotlight: Record<string, unknown>, requests: Record<string, unknown>) =>
      renderEngineBatch(
        "CommunityToolsScreenContainerQuery",
        { communityId: "20" },
        {
          data: {
            communityResults: {
              result: {
                __typename: "Community",
                communityId: "20",
                role: "Admin",
                moderation: { count: 3, id: "m" },
                member_count: 1284,
                actions: { community_spotlight_setup_action_result: spotlight, id: "a" },
                join_requests_result: requests,
              },
            },
          },
        },
      );
    const personal = tools(
      {
        __typename: "CommunitySpotlightSetupActionShow",
        deeplink:
          'twitter://onboarding/task?flow_name=convert_to_professional&input_flow_data={"requested_variant": "communities"}',
      },
      { __typename: "CommunityJoinRequests", pending_join_request_count: 4 },
    );
    expect([personal.communities, personal.communityAdmin]).toEqual([
      [],
      [
        {
          communityId: "20",
          role: "Admin",
          reported: 3,
          requests: 4,
          spotlight: "/i/flow/convert_to_professional",
        },
      ],
    ]);
    expect(hasEngineContent(personal)).toBe(true);
    // A professional account's row goes to X's Profile Spotlight; an Open Community takes no requests.
    const open = tools(
      { __typename: "CommunitySpotlightSetupActionShow", deeplink: "twitter://spotlight" },
      { __typename: "CommunityJoinRequestsUnavailable" },
    );
    expect(open.communityAdmin?.[0]).toMatchObject({
      requests: null,
      spotlight: "/settings/professional_profile/profile_spotlight",
    });
    expect(
      tools({ __typename: "CommunitySpotlightSetupActionUnavailable" }, {}).communityAdmin?.[0],
    ).toEqual({ communityId: "20", role: "Admin", reported: 3, spotlight: null });

    // X's own fetch of it: its settings, beside what the Community itself shows.
    const settings = renderEngineBatch(
      "CommunitiesFetchOneQuery",
      { communityId: "20" },
      {
        data: {
          communityResults: {
            result: {
              __typename: "Community",
              id_str: "20",
              name: "A",
              question: "",
              search_tags: ["saas", "mrr"],
              is_nsfw: false,
              actions: { delete_action_result: { __typename: "CommunityDeleteAction" } },
            },
          },
        },
      },
    );
    expect(settings.communityAdmin).toEqual([
      {
        communityId: "20",
        question: null,
        searchTags: ["saas", "mrr"],
        nsfw: false,
        deletable: true,
      },
    ]);
  });

  it("passes on a Community's posts X answered with none, cursors in, but not an answer with errors", () => {
    const empty = renderEngineBatch(
      "CommunityTweetsTimeline",
      { communityId: "20", rankingMode: "Relevance" },
      {
        data: {
          communityResults: {
            result: {
              ranked_community_timeline: {
                timeline: {
                  instructions: [
                    {
                      type: "TimelineAddEntries",
                      entries: [
                        { entryId: "cursor-top-1", content: { cursorType: "Top", value: "t" } },
                        {
                          entryId: "cursor-bottom-1",
                          content: { cursorType: "Bottom", value: "b" },
                        },
                      ],
                    },
                  ],
                },
              },
            },
          },
        },
      },
    );
    expect([empty.key, empty.posts, hasEngineContent(empty)]).toEqual(["community:20", [], true]);
    const failed = renderEngineBatch(
      "CommunityTweetsTimeline",
      { communityId: "20" },
      { errors: [{}] },
    );
    expect(hasEngineContent(failed)).toBe(false);
  });

  it("reads X's moderation queues: Member requests, the one X's Approve decided, and Reported posts", () => {
    const asker = (id: string, extra: Record<string, unknown> = {}) => ({
      user_relationship: {
        user_results: {
          result: {
            ...user(id, `asker${id}`),
            relationship_perspectives: { following: false, followed_by: true, ...extra },
          },
        },
      },
    });
    const requests = renderEngineBatch(
      "MemberRequests_Query",
      { communityId: "20" },
      {
        data: {
          communityResults: {
            result: {
              __typename: "Community",
              join_requests_result: {
                __typename: "CommunityJoinRequests",
                pending_join_requests_slice: {
                  items: [
                    {
                      answer: " An invoicing tool ",
                      created_at: 1762250000000,
                      state: "Pending",
                      ...asker("31"),
                    },
                    { answer: "", created_at: 1762240000000, ...asker("32", { muting: true }) },
                  ],
                  slice_info: { next_cursor: "DAACCgAB" },
                },
              },
            },
          },
        },
      },
    );
    expect(requests.joinRequests).toEqual({
      communityId: "20",
      page: true,
      next: "DAACCgAB",
      requests: [
        {
          userId: "31",
          answer: "An invoicing tool",
          at: new Date(1762250000000).toISOString(),
          state: "Pending",
          blocking: false,
          muting: false,
        },
        {
          userId: "32",
          answer: null,
          at: new Date(1762240000000).toISOString(),
          state: "Pending",
          blocking: false,
          muting: true,
        },
      ],
    });
    // The people who ask are read as people, for their rows.
    expect(requests.users.map((u) => u.handle)).toEqual(["asker31", "asker32"]);
    expect(hasEngineContent(requests)).toBe(true);

    // X's Approve answers with the request; one without its state is the decision X took.
    const approved = renderEngineBatch(
      "actions_approveMemberRequest_Mutation",
      { communityId: "20", userId: "31" },
      {
        data: {
          community_join_request_approve: { __typename: "CommunityJoinRequest", ...asker("31") },
        },
      },
    );
    expect(approved.joinRequests).toMatchObject({
      page: false,
      requests: [{ userId: "31", state: "Approved" }],
    });
    // An error answer decided nothing.
    expect(
      renderEngineBatch(
        "actions_denyMemberRequest_Mutation",
        { communityId: "20", userId: "31" },
        { errors: [{}] },
      ).joinRequests,
    ).toBeUndefined();

    // X's Reported posts: each post, its count and the rule each report named; X's own reports.
    const report = (by: string, rule: string) => ({
      created_at: 1762250000000,
      rule: { rest_id: "9", name: rule },
      reporter_relationship: { user_results: { result: user(by, `r${by}`) } },
    });
    const cases = renderEngineBatch(
      "CommunityModerationTweetCasesSlice",
      { communityId: "20", count: 20 },
      {
        data: {
          communityResults: {
            result: {
              __typename: "Community",
              moderation: {
                tweet_cases_slice: {
                  items: [
                    {
                      tweet_id_str: "50",
                      report_count: 2,
                      report_created_at_max: 1762250000000,
                      reports_slice: {
                        items: [report("41", "Stay on topic"), report("783214", "No spam")],
                      },
                      tweet_results: { result: tweet("50") },
                    },
                  ],
                  slice_info: {},
                },
              },
            },
          },
        },
      },
    );
    expect(cases.reportCases).toEqual({
      communityId: "20",
      next: null,
      cases: [
        {
          postId: "50",
          reports: 2,
          at: new Date(1762250000000).toISOString(),
          byX: true,
          rules: ["Stay on topic", "No spam"],
        },
      ],
    });
    expect(cases.posts.map((p) => p.postId)).toEqual(["50"]);
  });

  it("reads X's Create a new Community for the account: its form, its upsell, or none", () => {
    const create = (result: Record<string, unknown>) =>
      renderEngineBatch(
        "CommunitiesCreateButtonQuery",
        {},
        { data: { viewer: { create_community_action_result: result } } },
      ).communityCreate;
    expect([
      create({ __typename: "CommunityCreateActionAvailable" }),
      create({ __typename: "CommunityCreateActionUnavailable", reason: "NotVerified" }),
      create({ __typename: "CommunityCreateActionUnavailable", reason: "Suspended" }),
      renderEngineBatch("CommunitiesCreateButtonQuery", {}, { errors: [{}] }).communityCreate,
    ]).toEqual(["create", "verify", null, undefined]);
  });

  it("reads a Community's About as X's two boxes, Moderators then Members, each with its Show more", () => {
    // X's About: one module per box, under its header, with a footer to the full list.
    const box = (entryId: string, title: string, page: string, ids: ReadonlyArray<string>) => ({
      entryId,
      sortIndex: "1",
      content: {
        __typename: "TimelineTimelineModule",
        entryType: "TimelineTimelineModule",
        displayType: "Vertical",
        header: { displayType: "Classic", sticky: true, text: title },
        footer: {
          displayType: "Classic",
          text: "Show more",
          landingUrl: {
            url: `https://twitter.com/i/communities/20/${page}`,
            urlType: "ExternalUrl",
          },
        },
        items: ids.map((id) => ({
          entryId: `${entryId.slice(0, -1)}-${id}`,
          item: {
            itemContent: {
              __typename: "TimelineUser",
              itemType: "TimelineUser",
              userDisplayType: "UserConcise",
              user_results: { result: user(id, `u${id}`) },
            },
          },
        })),
      },
    });
    const about = renderEngineBatch(
      "CommunityAboutTimeline",
      { communityId: "20" },
      {
        data: {
          communityResults: {
            result: {
              __typename: "Community",
              about_timeline: {
                timeline: {
                  instructions: [
                    { type: "TimelineClearCache" },
                    {
                      type: "TimelineAddEntries",
                      entries: [
                        box("communityModerators", "Moderators", "moderators", ["5", "6"]),
                        box("communityMembers", "Members", "members", ["3", "5", "4"]),
                      ],
                    },
                    { type: "TimelineTerminateTimeline", direction: "Top" },
                  ],
                },
              },
            },
          },
        },
      },
    );
    expect([about.key, about.people, about.sections]).toEqual([
      "community:20",
      ["5", "6", "3", "4"],
      [
        {
          title: "Moderators",
          userIds: ["5", "6"],
          link: "https://x.com/i/communities/20/moderators",
        },
        {
          title: "Members",
          userIds: ["3", "5", "4"],
          link: "https://x.com/i/communities/20/members",
        },
      ],
    ]);
  });

  it("passes on the user's Communities when X lists none, and nothing when X answered without the list", () => {
    const carousel = (slice: unknown) =>
      renderEngineBatch(
        "CarouselQuery",
        {},
        {
          data: {
            viewer_v2: { user_results: { result: { __typename: "User", ...(slice as object) } } },
          },
        },
      );
    const none = carousel({ community_memberships_slice: { items_results: [] } });
    expect([none.key, none.communities, hasEngineContent(none)]).toEqual([
      "communities:mine",
      [],
      true,
    ]);
    const unknown = carousel({});
    expect([unknown.key, hasEngineContent(unknown)]).toEqual([null, false]);
    // X's composer's audience card asks the same list under its older viewer.
    const audience = renderEngineBatch(
      "CommunitiesMembershipsSlice",
      {},
      {
        data: {
          viewer: {
            user_results: {
              result: { __typename: "User", community_memberships_slice: { items_results: [] } },
            },
          },
        },
      },
    );
    expect([audience.key, hasEngineContent(audience)]).toEqual(["communities:mine", true]);
  });

  it("reads X's news story: its headline, Grok's summary, when X updated it, and its tabs", () => {
    const story = renderEngineBatch(
      "AiTrendByRestId",
      { trendId: "1985000000000000001" },
      {
        data: {
          ai_trend_by_rest_id: {
            result: {
              rest_id: "1985000000000000001",
              page: {
                article: {
                  title: "Rays win in overtime",
                  article_text: { text: "The Rays beat..." },
                },
                last_updated_at_ms: "1793612400000",
                disclaimer: "This story is a summary of posts on X and may evolve over time.",
                post_timelines: [
                  { label: "Top", post_timeline: { id: "VGltZWxpbmU6Top" } },
                  { label: "Latest", post_timeline: { id: "VGltZWxpbmU6Latest" } },
                  { label: "Broken" },
                ],
              },
            },
          },
        },
      },
    );
    expect([story.key, story.story, hasEngineContent(story)]).toEqual([
      "1985000000000000001",
      {
        title: "Rays win in overtime",
        summary: "The Rays beat...",
        updatedAt: "2026-11-02T09:40:00.000Z",
        disclaimer: "This story is a summary of posts on X and may evolve over time.",
        timelines: [
          { label: "Top", timelineId: "VGltZWxpbmU6Top" },
          { label: "Latest", timelineId: "VGltZWxpbmU6Latest" },
        ],
      },
      true,
    ]);
    // X found no story (removed, or not one X shows this account): nothing to pass on.
    const none = renderEngineBatch("AiTrendByRestId", { trendId: "1" }, { data: {} });
    expect([none.story, hasEngineContent(none)]).toEqual([undefined, false]);
  });

  it("reads a day X's NBA schedule answered with no games as empty, and an error alone as nothing", () => {
    const empty = renderEngineBatch(
      "NBASchedule",
      { limit: 500 },
      { data: { nba_schedule: { games: [] } } },
    );
    expect([empty.games, hasEngineContent(empty)]).toEqual([[], true]);
    const failed = renderEngineBatch("NBASchedule", { limit: 500 }, { errors: [{}] });
    expect([failed.games, hasEngineContent(failed)]).toEqual([undefined, false]);
  });

  it("reads X's NBA standings in X's order within each division, and stat leaders by rank", () => {
    const team = (id: string, wins: number, losses: number, rank: number | null) => ({
      team: { rest_id: id },
      abbreviation: `T${id}`,
      name: `Team ${id}`,
      wins,
      losses,
      division_rank: rank,
      games_behind_division: rank === 1 ? 0 : 2.5,
      home: { wins: 10, losses: 3 },
      last_10: { wins: 7, losses: 3 },
      points_for: 116.2,
      streak: "W3",
    });
    const standings = renderEngineBatch(
      "NBAStandings",
      {},
      {
        data: {
          nba_standings: {
            conferences: [
              {
                conference: { rest_id: "1", name: "", alias: "East" },
                divisions: [
                  {
                    division: { rest_id: "11", name: "Atlantic" },
                    // X's rank first; without one, games over .500, then wins.
                    teams: [
                      team("3", 20, 10, null),
                      team("2", 22, 8, 2),
                      team("1", 25, 5, 1),
                      team("4", 21, 12, null),
                    ],
                  },
                ],
              },
            ],
          },
        },
      },
    );
    const east = standings.standings![0]!;
    expect([east.name, east.divisions[0]!.name]).toEqual(["East", "Atlantic"]);
    expect(east.divisions[0]!.teams.map((t) => t.abbreviation)).toEqual(["T1", "T2", "T3", "T4"]);
    expect(east.divisions[0]!.teams[0]).toEqual({
      teamId: "1",
      abbreviation: "T1",
      name: "Team 1",
      wins: 25,
      losses: 5,
      gamesBack: 0,
      home: { wins: 10, losses: 3 },
      road: null,
      division: null,
      conference: null,
      pointsFor: 116.2,
      pointsAgainst: null,
      pointDiff: null,
      streak: "W3",
      lastTen: { wins: 7, losses: 3 },
    });
    const leaders = renderEngineBatch(
      "NBALeaders",
      { limit: 25 },
      {
        data: {
          nba_leaders: {
            categories: [
              {
                key: "points",
                name: "Points Per Game",
                leaders: [
                  {
                    rank: 2,
                    display_value: "31.8",
                    player: { info: { full_name: "S. Alexander", position: "G" } },
                  },
                  { rank: 1, display_value: "32.5", name: "L. Doncic", position: "G" },
                ],
              },
              { key: "empty", name: "Blocks", leaders: [] },
            ],
          },
        },
      },
    );
    expect([leaders.leaders, hasEngineContent(leaders)]).toEqual([
      [
        {
          key: "points",
          title: "Points Per Game",
          leaders: [
            { rank: 1, name: "L. Doncic", position: "G", value: "32.5", headshotUrl: null },
            { rank: 2, name: "S. Alexander", position: "G", value: "31.8", headshotUrl: null },
          ],
        },
      ],
      true,
    ]);
  });

  it("reads X's Post Analytics for the post asked about, a metric X sent without a value as 0", () => {
    const activity = renderEngineBatch(
      "TweetActivityQuery",
      {
        restId: "42",
        from_time: "2026-10-30T08:00:00.000Z",
        requested_organic_metrics: ["DetailExpands", "Engagements", "Follows", "Impressions"],
      },
      {
        data: {
          tweet_result_by_rest_id: {
            id: "VHdlZXQ6NDI=",
            result: {
              __typename: "Tweet",
              id: "VHdlZXQ6NDI=",
              datapoints_grid: [
                { metric_type: "DetailExpands", metric_value: 31 },
                { metric_type: "Engagements", metric_value: 118 },
                { metric_type: "Follows" },
                { metric_type: "Impressions", metric_value: 4020 },
                { metric_type: "LinkClicks", metric_value: 3 },
                { metric_type: "ProfileVisits", metric_value: 9 },
              ],
              promotion_info: [{ metric_type: "Impressions", metric_value: 0 }],
              video: [],
            },
          },
        },
      },
    );
    expect([activity.key, activity.analytics, hasEngineContent(activity)]).toEqual([
      "42",
      {
        DetailExpands: 31,
        Engagements: 118,
        Follows: 0,
        Impressions: 4020,
        LinkClicks: 3,
        ProfileVisits: 9,
      },
      true,
    ]);
    // X answered without the numbers (a post that is not the user's): nothing to pass on.
    const none = renderEngineBatch("TweetActivityQuery", { restId: "42" }, { data: {} });
    expect([none.analytics, hasEngineContent(none)]).toEqual([undefined, false]);
  });

  it("reads X's account overview by day as X's page counts it", () => {
    const day = (n: number) => Date.UTC(2026, 9, 27 + n);
    const row = (n: number, engagement_type: string, count: number, verified = "false") => ({
      timestamp: day(n),
      engagement_type,
      count,
      is_engaging_user_verified: verified,
    });
    const follows = (n: number, Follows: number, Unfollows: number) => ({
      timestamp: { iso8601_time: new Date(day(n)).toISOString() },
      metric_values: [
        { metric_type: "Follows", metric_value: Follows },
        { metric_type: "Unfollows", metric_value: Unfollows },
        { metric_type: "MediaViews", metric_value: 7 },
      ],
    });
    const overview = renderEngineBatch(
      "accountOverviewDailyQuery",
      { current_from: day(0), current_to: day(3), prev_from: day(-3), prev_to: day(0) },
      {
        data: {
          viewer_v2: {
            user_results: {
              result: {
                __typename: "User",
                verified_follower_count: "4",
                relationship_counts: { followers: 120 },
                realtime_active_followers: { active_count: 37, is_approximate: false },
                current_time_series: [
                  row(0, "Displayed", 300),
                  row(0, "Displayed", 20, "true"),
                  row(0, "Retweet", 2),
                  row(0, "QuoteTweet", 1),
                  row(0, "Follow", 9),
                  row(1, "Displayed", 80),
                  row(1, "Fav", 5),
                ],
                // The last day X has not counted yet comes from its hourly counts.
                hourly_backfill: [
                  { timestamp: day(2), engagement_type: "Displayed", count: 40 },
                  { timestamp: day(1), engagement_type: "Displayed", count: 999 },
                ],
                previous_totals: [row(-3, "Displayed", 250), row(-3, "Reply", 3)],
                legacy_current_metrics: [follows(0, 2, 1)],
                legacy_previous_metrics: [follows(-3, 1, 0), follows(-2, 1, 1)],
              },
            },
          },
        },
      },
    );
    expect([overview.key, overview.accountAnalytics, hasEngineContent(overview)]).toEqual([
      "overview:3",
      {
        kind: "overview",
        days: 3,
        from: "2026-10-27T00:00:00.000Z",
        daily: [
          // X's follows replace the engagement rows' own; a quote counts as a repost.
          { Impressions: 320, Retweets: 3, Follows: 2, Unfollows: 1 },
          { Impressions: 80, Likes: 5 },
          { Impressions: 40 },
        ],
        hours: null,
        previous: { Impressions: 250, Replies: 3, Follows: 2, Unfollows: 1 },
        followers: 120,
        verifiedFollowers: 4,
        activeFollowers: { count: 37, approximate: false },
      },
      true,
    ]);

    // X's 48H, or Hourly picked on X's page: the same answer by the hour, from the local midnight
    // X asked from.
    const hour = (n: number) => day(0) + n * 3_600_000;
    const hourly = renderEngineBatch(
      "accountOverviewHourlyQuery",
      {
        current_from: day(0),
        current_to: day(2),
        prev_from: day(-2),
        prev_to: day(0),
        show_realtime_active_followers: true,
      },
      {
        data: {
          viewer_v2: {
            user_results: {
              result: {
                __typename: "User",
                relationship_counts: { followers: 120 },
                realtime_active_followers: { active_count: 1200, is_approximate: true },
                current_time_series: [
                  { timestamp: hour(0), engagement_type: "Displayed", count: 30 },
                  { timestamp: hour(0), engagement_type: "Fav", count: 2 },
                  { timestamp: hour(25), engagement_type: "Displayed", count: 7 },
                ],
                previous_totals: [{ timestamp: day(-2), engagement_type: "Displayed", count: 50 }],
                legacy_current_metrics: [
                  {
                    timestamp: { iso8601_time: new Date(hour(25)).toISOString() },
                    metric_values: [{ metric_type: "Follows", metric_value: 1 }],
                  },
                ],
                legacy_previous_metrics: [],
              },
            },
          },
        },
      },
    );
    const hours: Array<Record<string, number>> = Array.from({ length: 48 }, () => ({}));
    hours[0] = { Impressions: 30, Likes: 2 };
    hours[25] = { Impressions: 7, Follows: 1, Unfollows: 0 };
    expect([hourly.key, hourly.accountAnalytics]).toEqual([
      "overview:2",
      {
        kind: "overview",
        days: 2,
        from: "2026-10-27T00:00:00.000Z",
        daily: [
          { Impressions: 30, Likes: 2 },
          { Impressions: 7, Follows: 1, Unfollows: 0 },
        ],
        hours,
        previous: { Impressions: 50, Follows: 0, Unfollows: 0 },
        followers: 120,
        verifiedFollowers: null,
        activeFollowers: { count: 1200, approximate: true },
      },
    ]);
  });

  it("reads X's active followers for the window its tile asked about", () => {
    const tile = (result: Record<string, unknown>) =>
      renderEngineBatch(
        "activeFollowersTileQuery",
        { window: "ThreeHours" },
        { data: { viewer_v2: { user_results: { result: { __typename: "User", ...result } } } } },
      );
    const read = tile({ realtime_active_followers: { active_count: 41, is_approximate: false } });
    expect([read.key, read.activeFollowers, hasEngineContent(read)]).toEqual([
      "ThreeHours",
      { window: "ThreeHours", count: 41, approximate: false },
      true,
    ]);
    // X's tile says it could not load them: nothing to pass on.
    expect(tile({}).activeFollowers).toBe(undefined);
  });

  it("reads X's analytics Content, Video and Audience pages for the range each asked about", () => {
    const viewer = (result: Record<string, unknown>) => ({
      data: { viewer_v2: { user_results: { result: { __typename: "User", ...result } } } },
    });
    const content = renderEngineBatch(
      "contentPageQuery",
      {
        from_time: "2026-10-06T00:00:00.000Z",
        to_time: "2026-11-02T23:59:59.999Z",
        max_results: 1000,
      },
      viewer({
        tweets_results: [
          {
            rest_id: "51",
            result: {
              __typename: "Tweet",
              rest_id: "51",
              details: {
                created_at_ms: Date.UTC(2026, 10, 1, 9),
                full_text: "@sam thanks 🙏 https://t.co/x",
                display_text_range: [5, 13],
              },
              reply_to_results: { rest_id: "50" },
              organic_metrics_total: [
                { metric_type: "Impressions", metric_value: 900 },
                { metric_type: "Likes" },
              ],
            },
          },
        ],
      }),
    );
    expect([content.key, content.accountAnalytics]).toEqual([
      "content:28",
      {
        kind: "content",
        days: 28,
        posts: [
          {
            postId: "51",
            text: "thanks 🙏",
            createdAt: "2026-11-01T09:00:00.000Z",
            reply: true,
            community: false,
            metrics: { Impressions: 900, Likes: 0 },
          },
        ],
      },
    ]);

    // The video overview asks for its 7 days and the 7 before at once; it counts its own.
    const to = Date.UTC(2026, 10, 2, 23, 59, 59, 999);
    const point = (daysBack: number, views: number) => ({
      timestamp: to + 1 - daysBack * 86_400_000,
      metric_values: [{ metric_type: "VideoView", metric_value: views }],
    });
    const video = renderEngineBatch(
      "mediaMetricsQuery",
      { from_timestamp: to + 1 - 14 * 86_400_000, to_timestamp: to },
      viewer({
        media_metrics_time_series_for_publisher: {
          metric_values: [point(9, 1000), point(7, 30), point(1, 12)],
        },
      }),
    );
    expect([video.key, video.accountAnalytics]).toEqual([
      "video:7",
      {
        kind: "video",
        days: 7,
        totals: { VideoView: 42 },
        from: "2026-10-27T00:00:00.000Z",
        daily: [{ VideoView: 30 }, {}, {}, {}, {}, {}, { VideoView: 12 }],
      },
    ]);

    // Its videos, newest first by the time in their media id; X lists only videos.
    const media = (key: string, total: number) => ({
      result: {
        __typename: "ApiMedia",
        media_key: key,
        video_media_name: `clip ${key}`,
        video_view_count: { __typename: "Count", total },
        media_info: {
          __typename: "ApiVideo",
          duration_millis: 37_000,
          preview_image: { original_img_url: `https://pbs.twimg.com/${key}.jpg` },
        },
      },
    });
    const videos = renderEngineBatch(
      "videoListProviderQuery",
      { cursor: null, limit: 30 },
      viewer({
        get_media_filtered: {
          media_results: [
            media("13_1700000000000000000", 5),
            media("3_1800000000000000000", 1),
            media("7_1800000000000000000", 9),
          ],
        },
      }),
    );
    expect([videos.key, videos.accountAnalytics]).toEqual([
      "videos",
      {
        kind: "videos",
        videos: [
          {
            mediaKey: "7_1800000000000000000",
            name: "clip 7_1800000000000000000",
            views: 9,
            durationMs: 37_000,
            previewUrl: "https://pbs.twimg.com/7_1800000000000000000.jpg",
            createdAt: "2024-06-10T03:00:17.039Z",
          },
          {
            mediaKey: "13_1700000000000000000",
            name: "clip 13_1700000000000000000",
            views: 5,
            durationMs: 37_000,
            previewUrl: "https://pbs.twimg.com/13_1700000000000000000.jpg",
            createdAt: "2023-09-08T04:15:59.129Z",
          },
        ],
      },
    ]);

    // With X's followers split (IsInNetwork) and its Active times: the 28 days by the hour, for the
    // metric X's page asked about.
    const audience = renderEngineBatch(
      "audienceOverviewDataQuery",
      {
        dimensions: ["Age", "Gender", "EngagementType", "ClientAppId", "IsInNetwork"],
        from_time_incl: Date.UTC(2026, 9, 27),
        to_time_excl: Date.UTC(2026, 10, 3) - 1,
        heatmap_from_time_incl: "2026-10-06T00:00:00.000Z",
        heatmap_to_time_excl: "2026-11-03T00:00:00.000Z",
        requested_metrics: ["Likes"],
      },
      viewer({
        uec_metrics_daily_time_series_count: [
          {
            engagement_type: "Displayed",
            count: 70,
            age: "Age25to34",
            gender: "Female",
            client_app_id: 129032,
            is_in_network: "true",
            timestamp: Date.UTC(2026, 9, 27),
          },
          {
            engagement_type: "Fav",
            count: 4,
            age: "Age18to24",
            gender: "Male",
            client_app_id: 3033300,
            is_in_network: "false",
            timestamp: Date.UTC(2026, 9, 27),
          },
        ],
        uec_country_metrics_daily_time_series_count: [
          { engagement_type: "Fav", count: 3, country: "BD" },
        ],
        organic_metrics_time_series: [
          {
            timestamp: { iso8601_time: "2026-11-02T09:00:00.000Z" },
            metric_values: [{ metric_type: "Likes", metric_value: 5 }],
          },
          // X leaves a zero's value out.
          {
            timestamp: { iso8601_time: "2026-11-02T10:00:00.000Z" },
            metric_values: [{ metric_type: "Likes" }],
          },
        ],
      }),
    );
    expect([audience.key, audience.accountAnalytics]).toEqual([
      "audience:7",
      {
        kind: "audience",
        days: 7,
        rows: [
          {
            type: "Displayed",
            count: 70,
            age: "Age25to34",
            gender: "Female",
            app: "129032",
            country: null,
            inNetwork: true,
          },
          {
            type: "Fav",
            count: 4,
            age: "Age18to24",
            gender: "Male",
            app: "3033300",
            country: null,
            inNetwork: false,
          },
          {
            type: "Fav",
            count: 3,
            age: null,
            gender: null,
            app: null,
            country: "BD",
            inNetwork: null,
          },
        ],
        activeMetric: "Likes",
        active: [
          { at: "2026-11-02T09:00:00.000Z", count: 5 },
          { at: "2026-11-02T10:00:00.000Z", count: 0 },
        ],
      },
    ]);
  });

  it("reads a video's own analytics page: its numbers for all time, its chart by day, and its posts", () => {
    const counts = (video_views: string, watch_time_ms: string) => ({ video_views, watch_time_ms });
    const detail = (variables: Record<string, unknown>) =>
      renderEngineBatch("videoDetailsProviderQuery", variables, {
        data: {
          viewer_v2: { user_results: { result: { __typename: "User", rest_id: "1" } } },
          api_media_v2: {
            media_key: "13_1700000000000000000",
            video_media_name: "launch clip",
            total_views: { total: 950 },
            video_completion_rate: { total: 41.5 },
            average_watch_time_for_video: 12_400,
            video_quartile_views: [
              { stage: "Start", total: "950" },
              { stage: "25%", total: "700" },
              { stage: "Complete", total: "394" },
            ],
            get_country_distribution_for_video: [{ name: "US", value: 60.2 }],
            get_client_distribution_for_video: [{ name: "iOS", value: 70 }],
            video_detail_time_series: {
              timeseries: [
                {
                  timestamp_ms: "1793145600000",
                  organic_media_counts: counts("40", "120000"),
                  promoted_media_counts: counts("10", "0"),
                },
                {
                  timestamp_ms: "1793232000000",
                  organic_media_counts: counts("5", "9000"),
                  promoted_media_counts: counts("0", "0"),
                },
              ],
              total_media_counts: { total: counts("55", "129000") },
            },
            media_info: {
              __typename: "ApiVideo",
              duration_millis: 30_000,
              preview_image: { original_img_url: "https://pbs.twimg.com/clip.jpg" },
            },
          },
        },
      });
    // X opens a video on All time: no start, and no granularity.
    const all = detail({ id: "13_1700000000000000000", end_time_ms: 1793318399999 });
    expect([all.key, all.videoAnalytics, hasEngineContent(all)]).toEqual([
      "13_1700000000000000000",
      {
        kind: "video",
        video: {
          mediaKey: "13_1700000000000000000",
          name: "launch clip",
          previewUrl: "https://pbs.twimg.com/clip.jpg",
          views: 950,
          completionRate: 41.5,
          averageWatchMs: 12_400,
          quartiles: [
            { stage: "Start", views: 950 },
            { stage: "25%", views: 700 },
            { stage: "Complete", views: 394 },
          ],
          series: [
            { at: "2026-10-28T00:00:00.000Z", views: 50, watchMs: 120_000 },
            { at: "2026-10-29T00:00:00.000Z", views: 5, watchMs: 9000 },
          ],
          countries: [{ name: "US", share: 60.2 }],
          devices: [{ name: "iOS", share: 70 }],
        },
      },
      true,
    ]);
    // A range picked on X's own page is not the page Xtend draws.
    const week = detail({
      id: "13_1700000000000000000",
      start_time_ms: 1792713600000,
      end_time_ms: 1793318399999,
      granularity: "Daily",
    });
    expect([week.key, week.videoAnalytics]).toEqual([null, undefined]);

    const posts = renderEngineBatch(
      "videoDetailsProviderMediaPostsQuery",
      { id: "13_1700000000000000000" },
      {
        data: {
          api_media_v2: {
            media_key: "13_1700000000000000000",
            get_media_posts_results: [
              {
                rest_id: "61",
                result: {
                  __typename: "Tweet",
                  rest_id: "61",
                  details: {
                    created_at_ms: Date.UTC(2026, 9, 28, 9),
                    full_text: "Launch day https://t.co/v",
                    display_text_range: [0, 10],
                  },
                  counts: { favorite_count: 8, reply_count: 1, retweet_count: 2 },
                  views: { count: "1200" },
                },
              },
            ],
          },
        },
      },
    );
    expect([posts.key, posts.videoAnalytics]).toEqual([
      "13_1700000000000000000",
      {
        kind: "posts",
        mediaKey: "13_1700000000000000000",
        posts: [
          {
            postId: "61",
            text: "Launch day",
            createdAt: "2026-10-28T09:00:00.000Z",
            reply: false,
            community: false,
            metrics: { Impressions: 1200, Likes: 8, Replies: 1, Retweets: 2 },
          },
        ],
      },
    ]);
  });

  it("reads a post's page of X's account analytics: its totals, who engaged, and its last hour by the minute", () => {
    const tweet = (fields: Record<string, unknown>) => ({
      data: {
        tweet_result_by_rest_id: {
          rest_id: "42",
          result: { __typename: "Tweet", rest_id: "42", ...fields },
        },
      },
    });
    const totals = renderEngineBatch(
      "postDetailsProviderMetricsTotalQuery",
      { rest_id: "42", requested_metrics: ["Impressions", "Likes"] },
      tweet({
        organic_metrics_total: [
          { metric_type: "Impressions", metric_value: 4020 },
          { metric_type: "Likes" },
        ],
      }),
    );
    expect([totals.key, totals.postAnalytics]).toEqual([
      "42",
      { kind: "totals", postId: "42", metrics: { Impressions: 4020, Likes: 0 } },
    ]);

    const audience = renderEngineBatch(
      "postDetailsProviderAudienceQuery",
      {
        rest_id: "42",
        dimensions: ["Age", "Gender", "EngagementType", "ClientAppId", "IsInNetwork"],
      },
      tweet({
        uec_metrics_daily_time_series_count: [
          {
            engagement_type: "Displayed",
            count: 70,
            age: "Age25to34",
            gender: "Female",
            client_app_id: 129032,
            is_in_network: "true",
          },
        ],
        uec_country_metrics_daily_time_series_count: [
          { engagement_type: "Displayed", count: 50, country: "US" },
        ],
      }),
    );
    expect([audience.key, audience.postAnalytics]).toEqual([
      "42",
      {
        kind: "audience",
        postId: "42",
        rows: [
          {
            type: "Displayed",
            count: 70,
            age: "Age25to34",
            gender: "Female",
            app: "129032",
            country: null,
            inNetwork: true,
          },
          {
            type: "Displayed",
            count: 50,
            age: null,
            gender: null,
            app: null,
            country: "US",
            inNetwork: null,
          },
        ],
      },
    ]);

    // X asks every ten seconds while its page shows: the last hour by the minute, and the last
    // three hours by the hour, which Xtend leaves to X.
    const realtime = (granularity: string) =>
      renderEngineBatch(
        "postDetailsProviderRealtimeDataQuery",
        { restId: "42", fromTimestamp: 1793318400000, toTimestamp: 1793322000000, granularity },
        tweet({
          uec_instant_refresh: {
            items: [
              { timestamp: "1793318460000", engagement_type: "Displayed", count: 12 },
              { timestamp: "1793318520000", engagement_type: "Fav", count: 1 },
            ],
          },
        }),
      );
    expect([realtime("OneMinute").key, realtime("OneMinute").postAnalytics]).toEqual([
      "42",
      {
        kind: "realtime",
        postId: "42",
        realtime: {
          to: "2026-10-30T01:00:00.000Z",
          minutes: [
            { at: "2026-10-30T00:01:00.000Z", type: "Displayed", count: 12 },
            { at: "2026-10-30T00:02:00.000Z", type: "Fav", count: 1 },
          ],
        },
      },
    ]);
    expect([realtime("Hour").key, realtime("Hour").postAnalytics]).toEqual([null, undefined]);
  });

  it("reads X's Live analytics: each page of the user's broadcasts, one broadcast's numbers and hours, and one X no longer has", () => {
    const broadcast = {
      broadcast_id: "1yNGaQLqqwdJj",
      state: "Ended",
      status: "Building Xtend live",
      start_time: 1795500000000,
      end_time: 1795504360000,
      scheduled_start_time: null,
      source: "Twitter Media Studio",
      image_url: "https://pbs.twimg.com/live.jpg",
      private_chat: false,
      // X counts with `+`: its numbers may come as strings.
      counts: { total_counts: { views: "1284", unique_viewers: 402, minutes_watched: "3910" } },
      id: "QnJvYWRjYXN0OjF5TkdhUUxxcXdkSmo=",
    };
    const page = (cursor: unknown, broadcasts: unknown, offset = "MTc5NTUwMDAwMDAwMA") =>
      renderEngineBatch(
        "liveOverviewProviderQuery",
        { cursor, limit: 30 },
        {
          data: {
            viewer_v2: {
              user_results: {
                result: { __typename: "User", broadcasts: { broadcasts, cursor: { offset } } },
              },
            },
          },
        },
      );
    const row = {
      broadcastId: "1yNGaQLqqwdJj",
      title: "Building Xtend live",
      state: "Ended",
      startedAt: "2026-11-24T06:00:00.000Z",
      endedAt: "2026-11-24T07:12:40.000Z",
      scheduledStart: null,
      imageUrl: "https://pbs.twimg.com/live.jpg",
      views: 1284,
      viewers: 402,
      minutesWatched: 3910,
    };
    const first = page(null, [
      broadcast,
      {
        broadcast_id: "1OwxWwnoleRGQ",
        state: "NotStarted",
        status: "",
        scheduled_start_time: 1795700000000,
        counts: null,
      },
      { broadcast_id: null, state: "Ended" },
    ]);
    expect([first.key, first.liveAnalytics]).toEqual([
      "live",
      {
        kind: "list",
        first: true,
        more: true,
        broadcasts: [
          row,
          {
            broadcastId: "1OwxWwnoleRGQ",
            title: "",
            state: "NotStarted",
            startedAt: null,
            endedAt: null,
            scheduledStart: "2026-11-26T13:33:20.000Z",
            imageUrl: null,
            views: 0,
            viewers: 0,
            minutesWatched: 0,
          },
        ],
      },
    ]);
    // An empty offset is X's end.
    expect(page(null, [broadcast], "").liveAnalytics).toEqual({
      kind: "list",
      first: true,
      more: false,
      broadcasts: [row],
    });
    // X's next pages, asked with X's offset as its own list scrolls, add to the first.
    const next = page({ offset: "MTc5NTUwMDAwMDAwMA" }, [broadcast], "");
    expect([next.key, next.liveAnalytics]).toEqual([
      null,
      { kind: "list", first: false, more: false, broadcasts: [row] },
    ]);
    // X's own page reads the user's answer without its list as no broadcasts; an error alone,
    // with no user, says nothing.
    const listless = renderEngineBatch(
      "liveOverviewProviderQuery",
      { cursor: null, limit: 30 },
      {
        data: { viewer_v2: { user_results: { result: { __typename: "User", broadcasts: null } } } },
      },
    );
    expect(listless.liveAnalytics).toEqual({
      kind: "list",
      first: true,
      broadcasts: [],
      more: false,
    });
    // Nor does X's cursor beside a missing list say there are more.
    expect(page(null, null).liveAnalytics).toEqual({
      kind: "list",
      first: true,
      broadcasts: [],
      more: false,
    });
    expect(
      renderEngineBatch("liveOverviewProviderQuery", { cursor: null }, { errors: [{}] })
        .liveAnalytics,
    ).toBeUndefined();

    const one = renderEngineBatch(
      "liveDetailsQuery",
      { broadcastId: "1yNGaQLqqwdJj" },
      {
        data: {
          broadcast_by_rest_id: {
            ...broadcast,
            counts: {
              total_counts: { views: "1284", minutes_watched: "3910", unique_viewers: "402" },
              live_counts: { views: "900", minutes_watched: "3000", unique_viewers: "300" },
              replay_counts: { views: "384", minutes_watched: "910", unique_viewers: "102" },
            },
            demographic_counts: {
              total_demographic_counts: {
                views_by_country: [
                  { key: "BD", value: "800" },
                  { key: null, value: "3" },
                ],
                views_by_device: [{ key: "iPhone", value: "700" }],
              },
            },
            concurrent_viewers_time_series: [0, 40, 120, 88],
          },
        },
      },
    );
    expect([one.key, one.liveAnalytics]).toEqual([
      "1yNGaQLqqwdJj",
      {
        kind: "broadcast",
        broadcast: {
          ...row,
          concurrent: [0, 40, 120, 88],
          live: { views: 900, viewers: 300, minutesWatched: 3000 },
          replay: { views: 384, viewers: 102, minutesWatched: 910 },
          countries: [{ key: "BD", views: 800 }],
          devices: [{ key: "iPhone", views: 700 }],
        },
      },
    ]);
    // A broadcast X counted nothing for yet: no split, no countries, no devices.
    expect(
      renderEngineBatch(
        "liveDetailsQuery",
        { broadcastId: "1yNGaQLqqwdJj" },
        { data: { broadcast_by_rest_id: { ...broadcast, counts: null } } },
      ).liveAnalytics,
    ).toMatchObject({
      broadcast: {
        views: 0,
        live: { views: 0, viewers: 0, minutesWatched: 0 },
        countries: [],
        devices: [],
      },
    });
    // X's range asks for the broadcast's hours from its start: 48H, two days of them.
    const hours = renderEngineBatch(
      "liveDetailsTimeSeriesQuery",
      { broadcastId: "1yNGaQLqqwdJj", startTime: 1795500000000, endTime: 1795672800000 },
      {
        data: {
          broadcast_by_rest_id: {
            counts_time_series: [
              { timestamp: 1795500000000, total_counts: { views: "40", minutes_watched: "95" } },
              { timestamp: 1795503600000, total_counts: { views: 12 } },
              { total_counts: { views: "1" } },
            ],
            id: "QnJvYWRjYXN0OjF5TkdhUUxxcXdkSmo=",
          },
        },
      },
    );
    expect([hours.key, hours.liveAnalytics]).toEqual([
      "1yNGaQLqqwdJj:2",
      {
        kind: "hours",
        broadcastId: "1yNGaQLqqwdJj",
        from: "2026-11-24T06:00:00.000Z",
        days: 2,
        hours: [
          { at: "2026-11-24T06:00:00.000Z", views: 40, minutesWatched: 95 },
          { at: "2026-11-24T07:00:00.000Z", views: 12, minutesWatched: 0 },
        ],
      },
    ]);
    // X's page draws an answer without hours, or an error, as none.
    expect(
      renderEngineBatch(
        "liveDetailsTimeSeriesQuery",
        { broadcastId: "1yNGaQLqqwdJj", startTime: 1795500000000, endTime: 1796104800000 },
        { errors: [{}] },
      ).liveAnalytics,
    ).toMatchObject({ kind: "hours", days: 7, hours: [] });
    // A broadcast X no longer has (deleted): X answers with none.
    const gone = renderEngineBatch(
      "liveDetailsQuery",
      { broadcastId: "1yNGaQLqqwdJj" },
      { data: { broadcast_by_rest_id: null } },
    );
    expect(gone.liveAnalytics).toEqual({ kind: "unavailable", broadcastId: "1yNGaQLqqwdJj" });
    // An error alone is no answer about it.
    expect(
      renderEngineBatch("liveDetailsQuery", { broadcastId: "1yNGaQLqqwdJj" }, { errors: [{}] })
        .liveAnalytics,
    ).toBeUndefined();
  });

  it("reads a search of Communities by its query: X's Communities, then its Top and Latest posts", () => {
    const banner = (url: string) => ({ media_info: { original_img_url: url } });
    // X's Communities tab, in the shape a live read showed: each one by `rest_id`, with a facepile.
    const found = renderEngineBatch(
      "CommunitiesSearchQuery",
      { query: "makers", cursor: null },
      {
        data: {
          communities_search_slice: {
            items_results: [
              {
                id: "Q1",
                result: {
                  __typename: "Community",
                  id: "Q29tbXVuaXR5OjIx",
                  rest_id: "21",
                  name: "Makers",
                  member_count: 4200,
                  is_nsfw: false,
                  primary_community_topic: { topic_name: "Software" },
                  custom_banner_media: banner("https://pbs.twimg.com/custom.jpg"),
                  default_banner_media: banner("https://pbs.twimg.com/default.png"),
                  members_facepile_results: [
                    {
                      id: "U1",
                      result: {
                        __typename: "User",
                        id: "VXNlcjo3",
                        avatar: { image_url: "https://pbs.twimg.com/face.jpg" },
                      },
                    },
                  ],
                },
              },
              {
                id: "Q2",
                result: {
                  __typename: "Community",
                  id: "Q29tbXVuaXR5OjIw",
                  rest_id: "20",
                  name: "Tools",
                  member_count: 12,
                  default_banner_media: banner("https://pbs.twimg.com/default.png"),
                },
              },
            ],
            slice_info: { next_cursor: "c-next" },
          },
        },
      },
    );
    expect([
      found.key,
      found.communities.map((c) => [c.communityId, c.name, c.members, c.topic, c.bannerUrl]),
      found.users,
    ]).toEqual([
      "makers",
      [
        ["21", "Makers", 4200, "Software", "https://pbs.twimg.com/custom.jpg"],
        ["20", "Tools", 12, null, "https://pbs.twimg.com/default.png"],
      ],
      [],
    ]);
    // X found none: still its answer, which the screen says.
    const none = renderEngineBatch(
      "CommunitiesSearchQuery",
      { query: "zzz", cursor: null },
      { data: { communities_search_slice: { items_results: [], slice_info: {} } } },
    );
    expect([none.key, hasEngineContent(none)]).toEqual(["zzz", true]);

    // Top and Latest: posts from Communities, each labelled with its Community.
    const posts = (op: string, page: string) =>
      renderEngineBatch(
        op,
        { rawQuery: "makers", count: 20 },
        {
          data: {
            search_by_raw_query: {
              [page]: {
                timeline: {
                  instructions: [
                    { type: "TimelineClearCache" },
                    { type: "TimelineTerminateTimeline", direction: "Top" },
                    {
                      type: "TimelineAddEntries",
                      entries: ["62", "61"].map((id) =>
                        item(tweet(id), {
                          type: "TimelineGeneralContext",
                          contextType: "Community",
                          text: "Makers",
                        }),
                      ),
                    },
                  ],
                },
              },
            },
          },
        },
      );
    const top = posts("GlobalCommunitiesPostSearchTimeline", "communities_posts_search_page");
    const latest = posts(
      "GlobalCommunitiesLatestPostSearchTimeline",
      "communities_latest_posts_search_page",
    );
    expect([top.key, top.order, top.posts[0]?.context?.text, latest.key, latest.order]).toEqual([
      "makers",
      ["62", "61"],
      "Makers",
      "makers",
      ["62", "61"],
    ]);
    // No query is no search.
    const blank = renderEngineBatch("CommunitiesSearchQuery", { query: "" }, {});
    expect([blank.key, hasEngineContent(blank)]).toEqual([null, false]);
    expect(hasEngineContent(renderEngineBatch("GlobalCommunitiesPostSearchTimeline", {}, {}))).toBe(
      false,
    );
  });

  it("lists a profile's followers under the person's id in X's order, and passes on X's answer of nobody", () => {
    const page = (entries: ReadonlyArray<unknown>) => ({
      data: {
        user: {
          result: {
            __typename: "User",
            timeline: { timeline: { instructions: [{ type: "TimelineAddEntries", entries }] } },
          },
        },
      },
    });
    const follower = (id: string, handle: string) => ({
      entryId: `user-${id}`,
      content: {
        entryType: "TimelineTimelineItem",
        itemContent: {
          itemType: "TimelineUser",
          user_results: {
            result: user(id, handle, { relationship_perspectives: { followed_by: true } }),
          },
        },
      },
    });
    const followers = renderEngineBatch(
      "Followers",
      { userId: "5", count: 20 },
      page([
        follower("12", "zed"),
        follower("11", "amy"),
        { entryId: "cursor-bottom-1", content: { cursorType: "Bottom", value: "1369|2117" } },
      ]),
    );
    expect([followers.key, followers.people, followers.bottom]).toEqual([
      "5",
      ["12", "11"],
      "1369|2117",
    ]);
    expect(followers.users.map((u) => u.followsYou)).toEqual([true, true]);
    const none = renderEngineBatch("FollowersYouKnow", { userId: "5", count: 20 }, page([]));
    expect([none.key, none.people, hasEngineContent(none)]).toEqual(["5", [], true]);
    // X's rate limit answers with an error alone: no list, so no answer of nobody.
    const limited = renderEngineBatch(
      "Followers",
      { userId: "5", count: 20 },
      { errors: [{ code: 88, message: "Rate limit exceeded" }] },
    );
    expect([limited.key, hasEngineContent(limited)]).toEqual([null, false]);
  });

  it("reads X's count of followers you know by the profile it asked about, and nothing from an error", () => {
    const url = (id: string) =>
      `https://x.com/i/api/1.1/friends/following/list.json?include_profile_interstitial_type=1&user_id=${id}&count=3`;
    const known = renderKnownFollowers(url("5"), {
      users: [
        { id_str: "11", screen_name: "amy", name: "Amy" },
        { id_str: "not-an-id", screen_name: "broken" },
      ],
      next_cursor: 0,
      previous_cursor: 0,
      total_count: 75,
    })!;
    expect([known.key, known.knownFollowers, hasEngineContent(known)]).toEqual(["5", 75, true]);
    expect(known.knownFollowerPreview).toEqual([
      { userId: "11", handle: "amy", name: "Amy", avatarUrl: null },
    ]);
    expect(renderKnownFollowers(url("6"), { users: [], total_count: 0 })?.knownFollowers).toBe(0);
    expect(renderKnownFollowers(url("5"), { errors: [{ code: 88 }] })).toBeNull();
  });

  it("reads the user's profile from X's answers to its Edit profile saves, each only for what it saved", () => {
    const url = (call: string) => `https://x.com/i/api/1.1/account/${call}.json`;
    // X's v1.1 user, as each of its saves answers.
    const me = {
      id_str: "5",
      screen_name: "Siam",
      name: "Siam H",
      description: "Builds Xtend",
      location: "Dhaka",
      url: "https://t.co/r",
      entities: {
        url: {
          urls: [
            { url: "https://t.co/r", expanded_url: "https://xtend.dev", display_url: "xtend.dev" },
          ],
        },
        description: { urls: [] },
      },
      profile_image_url_https: "https://pbs.twimg.com/profile_images/9/new_normal.jpg",
      profile_banner_url: "https://pbs.twimg.com/profile_banners/5/77",
    };
    const saved = (call: string, body: unknown = me) =>
      renderProfileSave(url(call), body)?.profileSaved;
    const whose = { userId: "5", handle: "siam" };
    expect(saved("update_profile")).toEqual({
      ...whose,
      name: "Siam H",
      bio: "Builds Xtend",
      location: "Dhaka",
      website: { url: "https://xtend.dev", display: "xtend.dev" },
    });
    expect(saved("update_profile_image")).toEqual({
      ...whose,
      avatarUrl: me.profile_image_url_https,
    });
    expect(saved("update_profile_banner")).toEqual({ ...whose, bannerUrl: me.profile_banner_url });
    // X files a removed banner as none, whatever its answer still says.
    expect(saved("remove_profile_banner")).toEqual({ ...whose, bannerUrl: null });
    expect(saved("update_profile", { errors: [{ code: 120 }] })).toBeUndefined();
    expect(saved("verify_credentials")).toBeUndefined();
  });
});

describe("renderEngineBatch for live text, edits, threads and people", () => {
  it("places entities in the shown text, reads edits, groups a conversation, and keeps every user", () => {
    const text = "🚀 @Theo ships #buildinpublic for $TSLA fans @theo";
    const live = tweet(
      "2",
      {
        full_text: text,
        entities: {
          user_mentions: [
            { screen_name: "Theo", indices: [2, 7] },
            { screen_name: "theo", indices: [43, 48] },
          ],
          hashtags: [{ text: "buildinpublic", indices: [14, 28] }],
          symbols: [{ text: "TSLA", indices: [33, 38] }],
          urls: [],
        },
      },
      {
        edit_control: {
          edit_control_initial: {
            edit_tweet_ids: ["1", "2"],
            editable_until_msecs: "1793383169000",
            edits_remaining: "4",
          },
        },
      },
    );
    const parent = tweet("1");
    const listed = user("9", "dhh");
    const batch = renderEngineBatch(
      "HomeLatestTimeline",
      {},
      {
        data: {
          entries: [
            {
              entryId: "home-conversation-2",
              content: {
                entryType: "TimelineTimelineModule",
                displayType: "VerticalConversation",
                items: [
                  { item: { itemContent: { tweet_results: { result: parent } } } },
                  { item: { itemContent: { tweet_results: { result: live } } } },
                ],
              },
            },
            {
              content: {
                itemContent: { itemType: "TimelineUser", user_results: { result: listed } },
              },
            },
          ],
        },
      },
    );
    const [first, second] = batch.posts;
    const at = (start: number, end: number) => [text.slice(start, end), [start, end]];
    expect(second!.entities.mentions.map((m) => [m.handle, ...at(...m.indices)])).toEqual([
      ["theo", "@Theo", [3, 8]],
      ["theo", "@theo", [45, 50]],
    ]);
    expect(second!.entities.hashtags.map((h) => text.slice(...h.indices))).toEqual([
      "#buildinpublic",
    ]);
    expect(second!.entities.cashtags.map((c) => text.slice(...c.indices))).toEqual(["$TSLA"]);
    expect([second!.edits, second!.editsRemaining, second!.editableUntil]).toEqual([
      ["1", "2"],
      4,
      "2026-10-30T17:59:29.000Z",
    ]);
    expect([first!.conversation, second!.conversation]).toEqual([
      { id: "home-conversation-2", index: 0, size: 2 },
      { id: "home-conversation-2", index: 1, size: 2 },
    ]);
    // Everyone named is known; only the one X listed is a person on this page.
    expect(batch.users.map((u) => u.handle).sort()).toEqual(["dhh", "theo"]);
    expect(batch.people).toEqual(["9"]);
  });

  it("draws a long post's bold and italic where X's richtext_tags put them in the shown text", () => {
    // X counts in the whole text, "Replying to" handle included; a tag X sent empty is nothing.
    const full = "@theo Ship it today. Then rest.";
    const note = {
      text: full,
      entity_set: { user_mentions: [{ screen_name: "theo", indices: [0, 5] }] },
      richtext: {
        richtext_tags: [
          { from_index: 6, to_index: 13, richtext_types: ["Bold"] },
          { from_index: 11, to_index: 19, richtext_types: ["Italic", "Bold"] },
          { from_index: 21, to_index: 21, richtext_types: ["Bold"] },
        ],
      },
    };
    const reply = tweet(
      "5",
      {
        full_text: full,
        display_text_range: [6, 31],
        entities: { user_mentions: [{ screen_name: "theo", indices: [0, 5] }], urls: [] },
      },
      {
        note_tweet: { note_tweet_results: { result: note } },
        edit_control: { edit_tweet_ids: ["5"], edits_remaining: "5" },
      },
    );
    const [post] = renderEngineBatch("TweetDetail", {}, { data: [reply] }).posts;
    expect(post!.text).toBe("Ship it today. Then rest.");
    // X's Edit post opens a long post's whole note, its runs where X's tags put them.
    expect(post!.edit).toEqual({
      text: full,
      styles: [
        { start: 6, end: 13, style: "Bold" },
        { start: 11, end: 19, style: "Italic" },
        { start: 11, end: 19, style: "Bold" },
      ],
    });
    expect(post!.styles!.map((s) => [s.style, post!.text.slice(s.start, s.end)])).toEqual([
      ["Bold", "Ship it"],
      ["Italic", "it today"],
      ["Bold", "it today"],
    ]);
    expect(renderEngineBatch("TweetDetail", {}, { data: [tweet("6")] }).posts[0]!.styles).toBe(
      undefined,
    );
  });

  it("reads every version X's Edit History page answers with, under the post it asked for", () => {
    const chain = { edit_control_initial: { edit_tweet_ids: ["1", "2"], edits_remaining: "4" } };
    const version = (id: string, text: string) =>
      item(tweet(id, { full_text: text }, { edit_control: chain }));
    // bundle.TweetEditHistory: the timeline sits in the post's result.
    const body = {
      data: {
        tweet_result_by_rest_id: {
          result: {
            edit_history_timeline: {
              timeline: {
                instructions: [
                  {
                    type: "TimelineAddEntries",
                    entries: [version("2", "Second take."), version("1", "First take.")],
                  },
                ],
              },
            },
          },
        },
      },
    };
    const batch = renderEngineBatch(
      "TweetEditHistory",
      { tweetId: "2", withQuickPromoteEligibilityTweetFields: true },
      body,
    );
    expect(batch.key).toBe("2");
    expect(batch.posts.map((p) => [p.postId, p.text, p.edits])).toEqual([
      ["2", "Second take.", ["1", "2"]],
      ["1", "First take.", ["1", "2"]],
    ]);
  });
});

describe("renderEngineBatch media and the viewer", () => {
  it("plays a video from its best mp4 with its length, keeps a photo's alt text, and shows a repost as its original", () => {
    const video = tweet("2", {
      extended_entities: {
        media: [
          {
            type: "video",
            media_url_https: "https://pbs.twimg.com/poster.jpg",
            original_info: { width: 1280, height: 720 },
            video_info: {
              duration_millis: 24866,
              variants: [
                { content_type: "application/x-mpegURL", url: "https://video.twimg.com/v.m3u8" },
                {
                  content_type: "video/mp4",
                  bitrate: 832000,
                  url: "https://video.twimg.com/low.mp4",
                },
                {
                  content_type: "video/mp4",
                  bitrate: 2176000,
                  url: "https://video.twimg.com/high.mp4",
                },
              ],
            },
          },
          {
            type: "photo",
            media_url_https: "https://pbs.twimg.com/p.jpg",
            ext_alt_text: "A cat on a desk",
          },
        ],
      },
    });
    const repost = tweet("3", { retweeted_status_result: { result: video } });
    const [post] = renderEngineBatch("HomeLatestTimeline", {}, { data: [repost] }).posts;
    expect(post!.postId).toBe("2");
    expect(post!.media).toEqual([
      {
        kind: "video",
        url: "https://pbs.twimg.com/poster.jpg",
        videoUrl: "https://video.twimg.com/high.mp4",
        width: 1280,
        height: 720,
        durationMs: 24866,
        altText: null,
      },
      {
        kind: "photo",
        url: "https://pbs.twimg.com/p.jpg",
        videoUrl: null,
        width: 0,
        height: 0,
        durationMs: null,
        altText: "A cat on a desk",
      },
    ]);
  });

  it("names the signed-in account from X's Viewer call", () => {
    const batch = renderEngineBatch(
      "Viewer",
      {},
      { data: { viewer: { user_results: { result: user("7", "siamships") } } } },
    );
    expect(batch.viewer).toEqual({
      userId: "7",
      handle: "siamships",
      name: "SIAMSHIPS",
      avatarUrl: "https://pbs.twimg.com/profile_images/7/a_normal.jpg",
    });
    expect(renderEngineBatch("HomeTimeline", {}, {}).viewer).toBeNull();
  });
});

describe("renderEngineBatch entry order, badges and labels", () => {
  it("reads the Chat count, including zero, with a fallback for legacy DMs", () => {
    const badges = (badge_counts: Record<string, unknown>, op = "ViewerBadgeCounts") =>
      renderEngineBatch(
        op,
        {},
        {
          data: { viewer_v2: { user_results: { result: { __typename: "User", badge_counts } } } },
        },
      );
    expect(badges({ xchat_unread_count: 4, dm_unread_count: 7 }).chatUnread).toBe(4);
    const cleared = badges({ xchat_unread_count: 0, dm_unread_count: 7 });
    expect(cleared.chatUnread).toBe(0);
    expect(hasEngineContent(cleared)).toBe(true);
    expect(badges({ dm_unread_count: 7 }).chatUnread).toBe(7);
    expect(hasEngineContent(badges({ xchat_unread_count: -1, dm_unread_count: "7" }))).toBe(false);
    expect(badges({ xchat_unread_count: 4 }, "Viewer").chatUnread).toBeUndefined();
  });

  it("lists X's entries in order, a pinned one first and a repost as its original", () => {
    const pinned = tweet("1");
    const quoting = tweet(
      "2",
      { quoted_status_id_str: "1" },
      { quoted_status_result: { result: pinned } },
    );
    const repost = tweet("4", { retweeted_status_result: { result: tweet("3") } });
    const entry = (t: unknown) => ({
      content: { itemContent: { itemType: "TimelineTweet", tweet_results: { result: t } } },
    });
    const batch = renderEngineBatch(
      "UserOriginalsTimeline",
      {},
      {
        data: {
          instructions: [
            { type: "TimelinePinEntry", entry: entry(pinned) },
            { entries: [entry(quoting), entry(repost)] },
          ],
        },
      },
    );
    expect(batch.order).toEqual(["1", "2", "3"]);
  });

  it("lists X's Who to follow where it sits among the posts, its people in X's order", () => {
    // X's module entry as HomeTimeline sends it (synthetic: no recording holds one yet).
    const suggested = (id: string, handle: string) => ({
      entryId: `who-to-follow-1849-user-${id}`,
      item: {
        itemContent: {
          itemType: "TimelineUser",
          userDisplayType: "User",
          user_results: { result: user(id, handle) },
        },
      },
    });
    const batch = renderEngineBatch(
      "HomeTimeline",
      {},
      {
        data: {
          home: {
            home_timeline_urt: {
              instructions: [
                {
                  type: "TimelineAddEntries",
                  entries: [
                    { entryId: "tweet-1", ...item(tweet("1")) },
                    {
                      entryId: "who-to-follow-1849",
                      content: {
                        entryType: "TimelineTimelineModule",
                        displayType: "Vertical",
                        header: { displayType: "Classic", text: "Who to follow" },
                        footer: { displayType: "Classic", text: "Show more" },
                        items: [suggested("12", "zed"), suggested("11", "amy")],
                      },
                    },
                    { entryId: "tweet-2", ...item(tweet("2")) },
                  ],
                },
              ],
            },
          },
        },
      },
    );
    expect(batch.order).toEqual(["1", "who-to-follow-1849", "2"]);
    expect(batch.modules).toEqual([
      { id: "who-to-follow-1849", title: "Who to follow", userIds: ["12", "11"] },
    ]);
    // Drawn once, as the module: not also as a page's titled box of people.
    expect(batch.sections).toEqual([]);
  });

  it("reads Explore's For you in X's order: news, trends, Who to follow, Posts For You, then paged posts", () => {
    // X's ExplorePage as x.com/explore sent it in November 2026 (synthetic values).
    const trend = (name: string, context: string) => ({
      itemType: "TimelineTrend",
      name,
      trend_metadata: { domain_context: context },
      trend_url: { url: `twitter://search/?query=${name}` },
    });
    const module = (entryId: string, header: string, items: ReadonlyArray<unknown>) => ({
      entryId,
      content: {
        entryType: "TimelineTimelineModule",
        displayType: "Vertical",
        header: { displayType: "Classic", text: header },
        items: items.map((itemContent, i) => ({
          entryId: `${entryId}-${i}`,
          item: { itemContent },
        })),
      },
    });
    const cursors = (top: string, bottom: string) =>
      (["Top", "Bottom"] as const).map((cursorType) => ({
        entryId: `cursor-${cursorType.toLowerCase()}-1`,
        content: {
          entryType: "TimelineTimelineCursor",
          cursorType,
          value: cursorType === "Top" ? top : bottom,
        },
      }));
    const page = (entries: ReadonlyArray<unknown>) => ({
      data: {
        explore_page: {
          body: {
            initialTimeline: {
              id: "for_you",
              labelText: "Explore",
              timeline: { timeline: { instructions: [{ type: "TimelineAddEntries", entries }] } },
            },
            timelines: [
              { id: "for_you", labelText: "Explore", timeline: { id: "VF9" } },
              { id: "trending", labelText: "Trending", timeline: { id: "VTR" } },
            ],
          },
        },
      },
    });
    const tweetItem = (id: string) => item(tweet(id)).content.itemContent;
    const first = renderEngineBatch(
      "ExplorePage",
      { cursor: "" },
      page([
        module("stories-9", "Today's News", [trend("Rockets launch", "2 hours ago · News")]),
        {
          entryId: "event-42",
          content: {
            itemContent: {
              itemType: "TimelineEventSummary",
              event: { rest_id: "42" },
              title: "The night sky this week",
              supporting_text: "Science",
              url: { url: "twitter://events/timeline/42", urlType: "DeepLink" },
            },
          },
        },
        { entryId: "trend-Halloween", content: { itemContent: trend("Halloween", "Trending") } },
        module("who-to-follow-8", "Who to follow", [
          { itemType: "TimelineUser", user_results: { result: user("12", "zed") } },
        ]),
        module("tweet-1", "Posts For You", [tweetItem("1"), tweetItem("2")]),
        ...cursors("t1", "b1"),
      ]),
    );
    expect(first.trends.map((t) => [t.name, t.group])).toEqual([
      ["Rockets launch", "Today's News"],
      ["The night sky this week", null],
      ["Halloween", null],
    ]);
    expect(first.trends[1]).toMatchObject({
      kind: "event",
      context: "Science",
      url: "https://x.com/i/events/42",
    });
    expect(first.order).toEqual(["who-to-follow-8", "tweet-1", "1", "2"]);
    expect(first.modules).toEqual([
      { id: "who-to-follow-8", title: "Who to follow", userIds: ["12"] },
      { id: "tweet-1", title: "Posts For You", userIds: [] },
    ]);
    expect([first.key, first.cursor, first.top, first.bottom]).toEqual(["VF9", null, "t1", "b1"]);
    // Scrolling asks with the bottom cursor and gets plain posts, keyed to the same tab.
    const next = renderEngineBatch(
      "ExplorePage",
      { cursor: "b1" },
      page([{ entryId: "tweet-3", ...item(tweet("3")) }, ...cursors("t2", "b2")]),
    );
    expect([next.key, next.cursor, next.order, next.modules]).toEqual(["VF9", "b1", ["3"], []]);
    // A thread's Discover more is a titled box of posts too, but not one Explore draws.
    expect(
      renderEngineBatch(
        "TweetDetail",
        {},
        page([module("related-1", "Discover more", [tweetItem("4")])]),
      ).modules,
    ).toEqual([]);
  });

  it("reads the badge kind, avatar shape, organisation badge and the Made with AI label", () => {
    const org = user("8", "heyglif", {
      verification: { verified_type: "Business" },
      profile_image_shape: "Square",
      affiliates_highlighted_label: {
        label: {
          description: "X",
          badge: { url: "https://pbs.twimg.com/b.jpg" },
          url: { url: "https://twitter.com/X" },
        },
      },
    });
    const made = tweet(
      "5",
      {},
      {
        core: { user_results: { result: org } },
        content_disclosure: { ai_generated_disclosure: { has_ai_generated_media: true } },
      },
    );
    const batch = renderEngineBatch("SearchTimeline", {}, { data: [made] });
    expect(batch.posts[0]!.aiGenerated).toBe(true);
    expect(batch.users.find((u) => u.handle === "heyglif")).toMatchObject({
      verifiedType: "Business",
      avatarShape: "Square",
      affiliate: {
        name: "X",
        badgeUrl: "https://pbs.twimg.com/b.jpg",
        url: "https://twitter.com/X",
      },
    });
  });

  it("reads X's own translation, trimmed like the text, with its links placed", () => {
    const es = tweet(
      "6",
      {
        full_text: "Mira esto https://t.co/a https://t.co/m",
        entities: {
          urls: [{ url: "https://t.co/a", expanded_url: "https://a.es", display_url: "a.es" }],
        },
        extended_entities: {
          media: [
            {
              url: "https://t.co/m",
              type: "photo",
              media_url_https: "https://pbs.twimg.com/m.jpg",
            },
          ],
        },
      },
      {
        grok_translated_post_with_availability: {
          is_available: true,
          data: {
            source_language: "es",
            destination_language: "en",
            translation: "Look at this https://t.co/a https://t.co/m",
            entities: {
              urls: [{ url: "https://t.co/a", expanded_url: "https://a.es", display_url: "a.es" }],
            },
          },
        },
      },
    );
    const none = tweet(
      "7",
      {},
      { grok_translated_post_with_availability: { is_available: false } },
    );
    const [translated, plain] = renderEngineBatch("SearchTimeline", {}, { data: [es, none] }).posts;
    expect(translated!.translation).toEqual({
      text: "Look at this https://t.co/a",
      from: "es",
      entities: {
        urls: [
          { url: "https://t.co/a", expanded: "https://a.es", display: "a.es", indices: [13, 27] },
        ],
        mentions: [],
        hashtags: [],
        cashtags: [],
      },
    });
    expect(plain!.translation).toBeNull();
  });
});

describe("renderEngineBatch GIF search", () => {
  // X's GifSearch item, as read live on 2026-11-02 (gif_search_slice), with made-up values.
  const image = (n: number) => ({
    url: `https://media1.giphy.com/media/g${n}/200_d.gif`,
    still_image_url: `https://media1.giphy.com/media/g${n}/200_d_s.gif`,
    width: 200,
    height: 150,
  });
  const gif = (n: number, alt?: string) => ({
    id: `giphy_g${n}`,
    provider: { id: "giphy", display_name: "GIPHY" },
    preview_image: image(n),
    full_image: image(n),
    thumbnail_images: [image(n)],
    ...(alt === undefined ? {} : { alt_text: alt }),
  });
  const slice = (items: ReadonlyArray<unknown>, next?: string) => ({
    data: {
      gif_search_slice: { items, slice_info: next === undefined ? {} : { next_cursor: next } },
    },
  });

  it("lists X's tiles in X's order under the query, with the cursor of X's next page", () => {
    const first = renderEngineBatch(
      "GifSearch",
      { query: "cat" },
      slice([gif(1, "Cat Jump"), { id: "giphy_none" }, gif(2)], "go50c50"),
    );
    expect([first.key, first.cursor, first.bottom]).toEqual(["gifs:cat", null, "go50c50"]);
    expect(first.gifs).toEqual([
      {
        id: "giphy_g1",
        altText: "Cat Jump",
        url: "https://media1.giphy.com/media/g1/200_d.gif",
        stillUrl: "https://media1.giphy.com/media/g1/200_d_s.gif",
        width: 200,
        height: 150,
        provider: "GIPHY",
      },
      expect.objectContaining({ id: "giphy_g2", altText: null }),
    ]);
    const next = renderEngineBatch(
      "GifSearch",
      { query: "cat", cursor: "go50c50" },
      slice([gif(3)]),
    );
    expect([next.cursor, next.bottom, next.gifs?.map((g) => g.id)]).toEqual([
      "go50c50",
      null,
      ["giphy_g3"],
    ]);
  });

  it("passes on a search X found nothing for, and no GIFs on any other call", () => {
    const none = renderEngineBatch("GifSearch", {}, slice([]));
    expect([none.key, none.gifs, hasEngineContent(none)]).toEqual(["gifs:", [], true]);
    expect(renderEngineBatch("HomeTimeline", {}, {}).gifs).toBeUndefined();
  });
});

describe("renderEngineBatch for a profile's Subs", () => {
  it("reads profile details and action availability from the user's own result", () => {
    const result = user("50", "maker", {
      super_following: true,
      dm_permissions: { can_dm: true },
      professional: { category: [{ id: 1, name: "Writer", icon_name: "IconBriefcaseStroke" }] },
      legacy_extended_profile: {
        birthdate: { month: 2, day: 29, visibility: "Public", year_visibility: "Self" },
      },
    });
    const profile = renderEngineBatch(
      "UserByScreenName",
      { screen_name: "maker" },
      {
        data: { user: { result } },
      },
    ).users[0];
    expect(profile).toMatchObject({
      subscribed: true,
      canMessage: true,
      profileDetails: {
        category: "Writer",
        birthday: { month: 2, day: 29, year: null, visibility: "Public", yearVisibility: "Self" },
      },
    });
    const lite = renderEngineBatch("TweetDetail", {}, { result }).users[0];
    expect(lite?.subscribed).toBe(true);
    expect(lite?.profileDetails).toBeUndefined();
  });

  it("names a creator who offers Subscriptions, and reads X's subscribe prompt in place of posts", () => {
    const header = (eligible?: boolean) =>
      renderEngineBatch(
        "UserByScreenName",
        { screen_name: "maker" },
        {
          data: {
            user: {
              result: user(
                "50",
                "maker",
                eligible === undefined ? {} : { super_follow_eligible: eligible },
              ),
            },
          },
        },
      ).users[0]!;
    expect([
      header(true).offersSubscriptions,
      header(false).offersSubscriptions,
      "offersSubscriptions" in header(),
    ]).toEqual([true, false, false]);

    // X's answer for someone who does not subscribe, in the shape a live read showed.
    const subs = renderEngineBatch(
      "UserSuperFollowTweets",
      { userId: "50", count: 20, includePromotedContent: true, withVoice: true },
      {
        data: {
          user: {
            result: {
              __typename: "User",
              timeline: {
                timeline: {
                  instructions: [
                    { type: "TimelineClearCache" },
                    {
                      type: "TimelineAddEntries",
                      entries: [
                        {
                          entryId: "messageprompt-50",
                          sortIndex: "50",
                          content: {
                            __typename: "TimelineTimelineItem",
                            entryType: "TimelineTimelineItem",
                            clientEventInfo: { component: "subscribe_prompt", element: "message" },
                            itemContent: {
                              __typename: "TimelineMessagePrompt",
                              itemType: "TimelineMessagePrompt",
                              content: {
                                contentType: "TimelineInlinePrompt",
                                headerText: "Unlock more with Subscriptions",
                                bodyText:
                                  // X ends its body with a tab, which drawn text drops.
                                  "@maker has shared 12 Subscriber-only posts. Subscribe to see their exclusive posts and bonus content.\t",
                                primaryButtonAction: {
                                  text: "Subscribe",
                                  action: {
                                    dismissOnClick: false,
                                    url: "https://twitter.com/maker/superfollows/subscribe",
                                  },
                                },
                              },
                            },
                          },
                        },
                        {
                          entryId: "cursor-top-50",
                          sortIndex: "50",
                          content: {
                            entryType: "TimelineTimelineCursor",
                            __typename: "TimelineTimelineCursor",
                            cursorType: "Top",
                            value: "c-Top",
                          },
                        },
                      ],
                    },
                  ],
                },
              },
            },
          },
        },
      },
    );
    expect([subs.key, subs.order, subs.top]).toEqual(["50", [], "c-Top"]);
    expect(subs.prompt).toEqual({
      header: "Unlock more with Subscriptions",
      body: "@maker has shared 12 Subscriber-only posts. Subscribe to see their exclusive posts and bonus content.",
      button: { text: "Subscribe", url: "https://x.com/maker/superfollows/subscribe" },
    });
    // A prompt alone is something to draw.
    expect(hasEngineContent(subs)).toBe(true);
  });
});

describe("renderEngineBatch for X's sports pages", () => {
  // X's game shapes, as a live read of x.com showed them; the values are made up.
  const side = (abbreviation: string, points: number) => ({
    abbreviation,
    name: `${abbreviation} name`,
    points,
    team: { id: "VGVhbTox", rest_id: "900000530001" },
  });
  const card = (id: string, status: string, away: [string, number], home: [string, number]) => ({
    game: {
      __typename: "SportsProfileNbaGame",
      nba_game: {
        id: "R2FtZTox",
        rest_id: id,
        live: {
          away_points: away[1],
          home_points: home[1],
          clock_running: false,
          halftime: false,
          period_type: "NBA_PERIOD_TYPE_UNSPECIFIED",
          status,
        },
        summary: {
          away: side(...away),
          home: side(...home),
          period_type: "NBA_PERIOD_TYPE_UNSPECIFIED",
          scheduled_ms: "1792962000000",
          status,
          went_to_overtime: false,
        },
      },
    },
    start_time: "1792962000000",
  });
  const play = (sequence: string, kind: string, description: string) => ({
    away_points: 82,
    home_points: 104,
    clock: "00:00",
    description,
    id: "UGxheTox",
    kind,
    participants: [],
    scoring: false,
    sequence,
    team: { id: "VGVhbTox", rest_id: "706000000000000001" },
  });

  it("reads a team's schedule from its profile, and nothing for an account X gives none", () => {
    const schedule = renderEngineBatch(
      "UserSportsProfile",
      { rest_id: "20000001", start_time: "1792900200000", end_time: "1794801300000" },
      {
        data: {
          user_results: {
            id: "VXNlcjox",
            rest_id: "20000001",
            result: {
              __typename: "User",
              rest_id: "20000001",
              sports_profile: {
                league: "NBA",
                season_schedule: {
                  start_time: "1792900200000",
                  end_time: "1794801300000",
                  games: [
                    card("31", "COMPLETED", ["LAL", 132], ["UTA", 123]),
                    card("32", "SCHEDULED", ["MIA", 0], ["LAL", 0]),
                  ],
                },
              },
            },
          },
        },
      },
    );
    expect(schedule.key).toBe("20000001");
    expect(hasEngineContent(schedule)).toBe(true);
    expect(schedule.games).toEqual([
      {
        gameId: "31",
        status: "COMPLETED",
        startsAt: "2026-10-25T21:00:00.000Z",
        away: {
          teamId: "900000530001",
          abbreviation: "LAL",
          name: "LAL name",
          points: 132,
          timeouts: null,
          bonus: null,
        },
        home: {
          teamId: "900000530001",
          abbreviation: "UTA",
          name: "UTA name",
          points: 123,
          timeouts: null,
          bonus: null,
        },
        period: null,
        periodType: "NBA_PERIOD_TYPE_UNSPECIFIED",
        clock: null,
        halftime: false,
        lastPlay: null,
        lineScore: null,
        boxScore: null,
        venue: null,
        broadcasts: null,
        watchUrl: null,
        odds: null,
      },
      expect.objectContaining({ gameId: "32", status: "SCHEDULED" }),
    ]);
    // A football club: X answers with the user alone.
    const none = renderEngineBatch(
      "UserSportsProfile",
      { rest_id: "20000002" },
      { data: { user_results: { result: { __typename: "User", rest_id: "20000002" } } } },
    );
    expect(none.games).toBeUndefined();
    expect(hasEngineContent(none)).toBe(false);
  });

  it("reads a game's clock, timeouts, bonus and newest play, and the day's scoreboard in X's order", () => {
    const game = {
      id: "R2FtZTox",
      rest_id: "41",
      live: {
        away_bonus: true,
        away_points: 82,
        away_timeouts: 3,
        clock: "00:00",
        clock_observed_ms: "1793591485728",
        clock_running: false,
        halftime: false,
        home_bonus: false,
        home_points: 104,
        home_timeouts: 5,
        period_type: "QUARTER",
        quarter: 3,
        status: "IN_PROGRESS",
      },
      plays: {
        latest_sequence: "1793587254024",
        periods: [
          { period: 3, period_type: "QUARTER", plays: [play("1793585521371", "SHOT", "Older")] },
          {
            period: 3,
            period_type: "QUARTER",
            plays: [
              play("1793587254024", "REBOUND", "Raptors offensive rebound"),
              play("1793587254023", "SHOT", "Missed three"),
            ],
          },
        ],
      },
      summary: {
        away: side("TOR", 82),
        home: side("LAL", 104),
        period_type: "QUARTER",
        quarter: 3,
        scheduled_ms: "1793584800000",
        status: "IN_PROGRESS",
        venue: { name: "Bay Arena", city: "Harbor City" },
      },
      line_score: {
        periods: [
          { period: 2, period_type: "QUARTER", away_points: 25, home_points: 31 },
          { period: 1, period_type: "QUARTER", away_points: 30, home_points: 28 },
        ],
      },
      boxscore: {
        away: {
          players: [
            {
              name: "Ana Ruiz",
              jersey_number: "7",
              position: "G",
              starter: true,
              played: true,
              player: { id: "UGxheWVyOjE=", rest_id: "1001" },
              stats: { minutes: "31:04", points: 22, plus_minus: -4, extra: { nested: 1 } },
            },
            { name: "Bo Lind", starter: false, played: false, player: { rest_id: "1002" } },
            { name: "No Id", played: true },
          ],
          team_stats: { points: 82, field_goals_made: 30, field_goals_att: 70 },
        },
        home: { players: [] },
      },
      broadcasts: [{ network: "Net One" }, { network: "Net Two" }, { network: "Net One" }],
      watch_link: { game_page_url: "https://watch.example/41" },
    };
    const hydrate = renderEngineBatch(
      "NBAGameHydrate",
      { rest_id: "41" },
      { data: { nba_game: game } },
    );
    expect(hydrate.key).toBe("41");
    expect(hydrate.games).toEqual([
      {
        gameId: "41",
        status: "IN_PROGRESS",
        startsAt: "2026-11-02T02:00:00.000Z",
        away: {
          teamId: "900000530001",
          abbreviation: "TOR",
          name: "TOR name",
          points: 82,
          timeouts: 3,
          bonus: true,
        },
        home: {
          teamId: "900000530001",
          abbreviation: "LAL",
          name: "LAL name",
          points: 104,
          timeouts: 5,
          bonus: false,
        },
        period: 3,
        periodType: "QUARTER",
        clock: "00:00",
        halftime: false,
        lastPlay: { kind: "REBOUND", description: "Raptors offensive rebound" },
        lineScore: [
          { period: 2, periodType: "QUARTER", away: 25, home: 31 },
          { period: 1, periodType: "QUARTER", away: 30, home: 28 },
        ],
        boxScore: {
          away: {
            players: [
              {
                playerId: "1001",
                name: "Ana Ruiz",
                position: "G",
                jersey: "7",
                starter: true,
                played: true,
                stats: { minutes: "31:04", points: 22, plus_minus: -4 },
              },
              {
                playerId: "1002",
                name: "Bo Lind",
                position: null,
                jersey: null,
                starter: false,
                played: false,
                stats: null,
              },
            ],
            team: { points: 82, field_goals_made: 30, field_goals_att: 70 },
          },
          home: { players: [], team: null },
        },
        venue: { name: "Bay Arena", city: "Harbor City" },
        broadcasts: ["Net One", "Net Two"],
        watchUrl: "https://watch.example/41",
        odds: null,
      },
    ]);
    // X's odds call answers with the odds alone, for the game its request names.
    const market = (title: string, sub_title: string) => ({ title, sub_title });
    const odds = renderEngineBatch(
      "NBAGameOdds",
      { rest_id: "41" },
      {
        data: {
          nba_game: {
            betting_odds_v2: {
              away_team_odds: {
                spread: market("-5.5", "-110"),
                total: market("O 232.5", "-118"),
                money_line: market("-235", ""),
              },
              home_team_odds: { spread: market("+5.5", "-118") },
              url: "https://sportsbook.example/event/41",
            },
          },
        },
      },
    );
    expect([odds.key, odds.games?.length, odds.games?.[0]?.odds]).toEqual([
      "41",
      1,
      {
        away: {
          spread: { title: "-5.5", subTitle: "-110" },
          total: { title: "O 232.5", subTitle: "-118" },
          moneyLine: { title: "-235", subTitle: null },
        },
        home: { spread: { title: "+5.5", subTitle: "-118" }, total: null, moneyLine: null },
        url: "https://sportsbook.example/event/41",
      },
    ]);
    expect(odds.games?.[0]).toEqual(expect.objectContaining({ status: null, lineScore: null }));
    // No market to show: no odds, and nothing else said of the game.
    const none = renderEngineBatch("NBAGameOdds", { rest_id: "41" }, { data: { nba_game: {} } });
    expect(none.games?.[0]?.odds).toBe(null);
    // X's re-poll while live: the score alone, no new plays.
    const poll = renderEngineBatch(
      "NBALiveGame",
      { rest_id: "41", since_sequence: "1793587254024" },
      {
        data: {
          nba_game: {
            rest_id: "41",
            summary: { away: { points: 84 }, home: { points: 104 }, status: "IN_PROGRESS" },
          },
        },
      },
    );
    expect(poll.games).toEqual([
      expect.objectContaining({
        away: { abbreviation: null, name: null, points: 84, timeouts: null, bonus: null },
        lastPlay: null,
        lineScore: null,
        boxScore: null,
        broadcasts: null,
      }),
    ]);
    const day = renderEngineBatch(
      "NBASchedule",
      { start_ms: "1793520000000", end_ms: "1793606400000", limit: 500 },
      {
        data: {
          nba_schedule: {
            games: [
              { ...game, rest_id: "42", summary: { ...game.summary, away: side("BOS", 108) } },
              game,
            ],
          },
        },
      },
    );
    expect(day.games?.map((g) => [g.gameId, g.away.abbreviation])).toEqual([
      ["42", "BOS"],
      ["41", "TOR"],
    ]);
  });

  it("keys a game's Top and Latest posts by the game", () => {
    const entry = (id: string) => ({
      entryId: `tweet-${id}`,
      content: {
        entryType: "TimelineTimelineItem",
        itemContent: { itemType: "TimelineTweet", tweet_results: { result: tweet(id) } },
      },
    });
    const latest = renderEngineBatch(
      "SportsGameLatestTimeline",
      { gameId: "41", count: 20 },
      {
        data: {
          sports_timelines: {
            latest: {
              id: "U3BvcnRzOjE=",
              timeline: {
                instructions: [{ type: "TimelineAddEntries", entries: [entry("62"), entry("61")] }],
              },
            },
          },
        },
      },
    );
    expect([latest.key, latest.order]).toEqual(["41", ["62", "61"]]);
    expect(renderEngineBatch("SportsGameTopTimeline", { gameId: "41" }, {}).key).toBe("41");
  });
});

it("reads NBA matchup data under the requested teams without treating recent results as game updates", () => {
  const day = new Date(2026, 10, 15);
  const startsAt = new Date(2026, 10, 14, 20);
  const teams = { away_team_rest_id: "11", home_team_rest_id: "12" };
  const variables = { ...teams, recent_end_ms: String(day.getTime()) };
  const game = (rest_id: string, status: string, scheduled: string) => ({
    rest_id,
    summary: {
      status,
      scheduled_ms: scheduled,
      away: { team: { rest_id: "13" }, abbreviation: "BAY", points: 100 },
      home: { team: { rest_id: "11" }, abbreviation: "TWN", points: 110 },
    },
  });
  const injury = {
    player: { rest_id: "21" },
    name: "Ada Quinn",
    body_part: " Knee ",
    status: "day_to_day",
  };
  const away = {
    rest_id: "11",
    injuries: [injury, { ...injury, body_part: "Duplicate" }],
    schedule_v2: {
      games: [
        game("42", "SCHEDULED", String(startsAt.getTime())),
        game("43", "COMPLETED", "9999999999999999999999"),
        game("41", "COMPLETED", String(startsAt.getTime())),
      ],
    },
  };
  const body = { data: { away_team: away, home_team: { rest_id: "12" } } };
  const result = renderEngineBatch("NBAMatchup", variables, body);
  expect(result.key).toBe("11:12");
  expect(result.games).toBeUndefined();
  expect(result.nbaMatchup).toEqual({
    kind: "recent",
    day: "2026-11-15",
    hasSeasonData: false,
    away: {
      seasonStats: null,
      injuries: [
        {
          playerId: "21",
          name: "Ada Quinn",
          position: null,
          injury: "Knee",
          status: "day_to_day",
        },
      ],
      recent: [
        {
          gameId: "41",
          startsAt: startsAt.toISOString(),
          opponent: "BAY",
          points: 110,
          opponentPoints: 100,
        },
      ],
    },
    home: { seasonStats: null, injuries: [], recent: [] },
  });
  expect(
    renderEngineBatch("NBAMatchup", { ...variables, away_team_rest_id: "13" }, body).nbaMatchup,
  ).toBeUndefined();
  expect(
    renderEngineBatch(
      "NBAMatchupSeason",
      { ...teams, season_year: 2025 },
      {
        data: {
          away_team: {
            rest_id: "11",
            season_stats: { team_stats: { points: 110, games_played: 1 } },
          },
        },
      },
    ).nbaMatchup,
  ).toEqual({
    kind: "season",
    year: 2025,
    away: { team: { points: 110, games_played: 1 }, opponent: null },
    home: null,
  });
});

describe("renderEngineBatch for bookmark folders", () => {
  // X's own operations and answers (bundle.BookmarkFolders), with made-up ids and names.
  const folder = (id: string, name: string, image?: string) => ({
    id,
    name,
    ...(image === undefined ? {} : { media: { media_info: { original_img_url: image } } }),
  });

  it("reads X's folders, a folder's posts by the folder, and what X's folder dialogs and rows did", () => {
    const slice = renderEngineBatch(
      "BookmarkFoldersSlice",
      {},
      {
        data: {
          viewer: {
            user_results: {
              result: {
                __typename: "User",
                bookmark_collections_slice: {
                  items: [
                    folder("801", "Reading", "https://pbs.twimg.com/media/a.jpg"),
                    { id: "none" },
                    folder("802", "Launch ideas"),
                  ],
                  slice_info: {},
                },
              },
            },
          },
        },
      },
    );
    expect([slice.bookmarkFolders, hasEngineContent(slice)]).toEqual([
      {
        kind: "list",
        folders: [
          { folderId: "801", name: "Reading", imageUrl: "https://pbs.twimg.com/media/a.jpg" },
          { folderId: "802", name: "Launch ideas", imageUrl: null },
        ],
      },
      true,
    ]);

    // A folder X answered with no posts still reaches its screen, which says it is empty.
    const empty = renderEngineBatch(
      "BookmarkFolderTimeline",
      { bookmark_collection_id: "802", includePromotedContent: true },
      { data: { bookmark_collection_timeline: { timeline: { instructions: [] } } } },
    );
    expect([empty.key, hasEngineContent(empty)]).toEqual(["802", true]);
    // An error alone (X's rate limit) is no answer: the screen offers Load again, not "empty".
    const limited = renderEngineBatch(
      "BookmarkFolderTimeline",
      { bookmark_collection_id: "802", includePromotedContent: true },
      { errors: [{ code: 88, message: "Rate limit exceeded" }] },
    );
    expect([limited.key, hasEngineContent(limited)]).toEqual([null, false]);

    const did = (op: string, variables: Record<string, unknown>, data: Record<string, unknown>) =>
      renderEngineBatch(op, variables, { data }).bookmarkFolders;
    expect(
      did(
        "createBookmarkFolder",
        { name: "Recipes" },
        {
          bookmark_collection_create: { id: "803", name: "Recipes" },
        },
      ),
    ).toEqual({ kind: "saved", folder: { folderId: "803", name: "Recipes", imageUrl: null } });
    // X files a renamed folder under the name it asked for, and a failed rename changes nothing.
    expect(
      did(
        "EditBookmarkFolder",
        { bookmark_collection_id: "801", name: "To read" },
        {
          bookmark_collection_update: { id: "801", name: "Reading" },
        },
      ),
    ).toEqual({ kind: "saved", folder: { folderId: "801", name: "To read", imageUrl: null } });
    expect(
      did("EditBookmarkFolder", { bookmark_collection_id: "801", name: "To read" }, {}),
    ).toBeUndefined();
    expect(
      did(
        "DeleteBookmarkFolder",
        { bookmark_collection_id: "802" },
        { bookmark_collection_delete: "Done" },
      ),
    ).toEqual({ kind: "deleted", folderId: "802" });
    const post = { bookmark_collection_id: "801", tweet_id: "77" };
    expect([
      did("bookmarkTweetToFolder", post, { bookmark_collection_tweet_put: "Done" }),
      did("RemoveTweetFromBookmarkFolder", post, { bookmark_collection_tweet_delete: "Done" }),
    ]).toEqual([
      { kind: "post", folderId: "801", postId: "77", added: true },
      { kind: "post", folderId: "801", postId: "77", added: false },
    ]);
    // An error (no "Done") did nothing.
    expect(did("DeleteBookmarkFolder", { bookmark_collection_id: "802" }, {})).toBeUndefined();
  });

  it("passes on Bookmarks X answered, even with no posts, and nothing from an error alone", () => {
    const none = renderEngineBatch(
      "Bookmarks",
      { count: 20, includePromotedContent: true },
      { data: { bookmark_timeline_v2: { timeline: { instructions: [] } } } },
    );
    expect([none.key, hasEngineContent(none)]).toEqual(["bookmarks", true]);
    const limited = renderEngineBatch("Bookmarks", { count: 20 }, { errors: [{ code: 88 }] });
    expect([limited.key, hasEngineContent(limited)]).toEqual([null, false]);
  });

  it("reads the features X's claims say the account holds, and nothing from an answer without them", () => {
    const claims = renderEngineBatch(
      "GetUserClaims",
      {},
      {
        data: {
          viewer_v2: {
            claims: [
              {
                rest_id: "premium-basic",
                origin: "Commerce",
                resources: [
                  { rest_id: "client_feature_switch/subscriptions_feature_1002/true" },
                  { rest_id: "client_feature_switch/subscriptions_feature_1003/false" },
                  { rest_id: "subscription/premium-basic" },
                ],
              },
            ],
          },
        },
      },
    );
    expect([claims.claims, hasEngineContent(claims)]).toEqual([
      ["subscriptions_feature_1002"],
      true,
    ]);
    const none = renderEngineBatch("GetUserClaims", {}, { data: { viewer_v2: { claims: [] } } });
    expect(none.claims).toEqual([]);
    const error = renderEngineBatch("GetUserClaims", {}, { errors: [{ code: 88 }] });
    expect([error.claims, hasEngineContent(error)]).toEqual([undefined, false]);
  });
});

describe("renderEngineBatch for X's Radar", () => {
  // X's Radar answers in its Relay shape (ondemand.Insights): the user's rules under viewer_v2.
  const viewer = (fields: Record<string, unknown>) => ({
    data: {
      viewer_v2: {
        user_results: { result: { __typename: "User", ...fields, id: "VXNlcjox" }, id: "VXNlcjox" },
      },
    },
  });
  const rule = (
    id: string,
    core: Record<string, unknown>,
    extra: Record<string, unknown> = {},
  ) => ({
    rest_id: id,
    core: {
      title: "",
      tags: null,
      advanced_query: null,
      created_at: "2026-10-28T09:00:00.000Z",
      updated_at: "2026-10-28T09:00:00.000Z",
      notifications_enabled: false,
      ...core,
    },
    id: btoa(`InsightRule:${id}`),
    ...extra,
  });

  it("reads the queries in X's order, how many X allows, and a query's days, one X still counts as unknown", () => {
    const list = renderEngineBatch(
      "insightsListContextQuery",
      { previewsEnabled: true },
      viewer({
        insight_rules: {
          items: [
            rule("1801", {
              title: "Bitcoin",
              advanced_query: "bitcoin min_faves:50",
              notifications_enabled: true,
            }),
            // X's older queries name tags, which its page searches joined by OR.
            rule(
              "1802",
              { tags: '["$GOOGL","$AAPL"]', updated_at: "2026-11-01T09:00:00.000Z" },
              {
                preview: {
                  counts: [
                    { start_time: 1_793_491_200, count: 40 },
                    { start_time: 1_793_577_600, count: 12 },
                  ],
                },
              },
            ),
            rule("bad", { title: "Not X's id" }),
          ],
        },
      }),
    );
    const config = renderEngineBatch(
      "insightsConfigQuery",
      {},
      viewer({
        insights_config: {
          __typename: "InsightsConfigSuccess",
          saved_query_limit: 3,
          time_range_limit_days: 30,
          allow_granularity: ["Hour", "Day"],
          allow_alert_notifications: true,
        },
      }),
    );
    const counts = renderEngineBatch(
      "usePostCountQuery",
      { id: "1801", granularity: "Day", from_time: 1_793_404_800, to_time: 1_793_664_000 },
      viewer({
        insight_rule_by_id: {
          matched_post_counts: {
            __typename: "InsightsMatchedPostCountsSuccess",
            counts: [
              { count: 9, start_time: 1_793_404_800 },
              { count: 7, start_time: 1_793_491_200 },
              { count: 30, start_time: 1_793_577_600 },
            ],
            has_incomplete_counts: true,
            oldest_complete_count: 1_793_491_200,
            total: 46,
          },
          id: "SW5zaWdodFJ1bGU6MTgwMQ==",
        },
      }),
    );
    // X's 1D counts by the hour: its own series beside the days.
    const hourly = renderEngineBatch(
      "usePostCountQuery",
      { id: "1801", granularity: "Hour", from_time: 1_793_577_600, to_time: 1_793_664_000 },
      viewer({ insight_rule_by_id: { matched_post_counts: { counts: [] } } }),
    );
    expect(hourly.key).toBe("1801:Hour");
    const empty = renderEngineBatch(
      "insightsListContextQuery",
      { previewsEnabled: false },
      viewer({ insight_rules: { items: [] } }),
    );
    expect([list.key, list.radarQueries]).toEqual([
      "radar",
      [
        {
          id: "1802",
          title: "",
          query: "$GOOGL OR $AAPL",
          createdAt: "2026-10-28T09:00:00.000Z",
          preview: [
            { at: "2026-11-01T00:00:00.000Z", count: 40 },
            { at: "2026-11-02T00:00:00.000Z", count: 12 },
          ],
          alerts: false,
        },
        {
          id: "1801",
          title: "Bitcoin",
          query: "bitcoin min_faves:50",
          createdAt: "2026-10-28T09:00:00.000Z",
          preview: [],
          alerts: true,
        },
      ],
    ]);
    expect([config.radarLimit, config.radarConfig, counts.key, counts.radarCounts]).toEqual([
      3,
      { days: 30, hourly: true, alerts: true },
      "1801",
      [
        { at: "2026-10-31T00:00:00.000Z", count: null },
        { at: "2026-11-01T00:00:00.000Z", count: 7 },
        { at: "2026-11-02T00:00:00.000Z", count: 30 },
      ],
    ]);
    // No queries yet still reaches the screen, which offers X's form.
    expect([empty.radarQueries, hasEngineContent(empty)]).toEqual([[], true]);
    // X's answer to the user's delete names the query gone; a failure names none.
    const deleted = (__typename: string) =>
      renderEngineBatch(
        "deleteInsightButtonMutation",
        { id: "1801" },
        {
          data: {
            delete_insight_rule_v2: {
              __typename,
              result: { rest_id: "1801", id: "SW5zaWdodFJ1bGU6MTgwMQ==" },
            },
          },
        },
      );
    const [done, failed] = [deleted("InsightRuleMutationSuccess"), deleted("InsightRuleFailure")];
    expect([done.radarDeleted, hasEngineContent(failed)]).toEqual(["1801", false]);
  });

  it("reads a rename and an alerts toggle X took from what the user's click sent", () => {
    const updated = (op: string, variables: Record<string, unknown>, __typename: string) =>
      renderEngineBatch(op, variables, {
        data: {
          update_insight_rule_v2: {
            __typename,
            result: { rest_id: "1801", id: "SW5zaWdodFJ1bGU6MTgwMQ==" },
          },
        },
      });
    const renamed = updated(
      "insightProviderUpdateMutation",
      { id: "1801", title: "Crypto", advanced_query: "bitcoin", notifications_enabled: false },
      "InsightRuleMutationSuccess",
    );
    const alerted = updated(
      "toggleAlertNotificationMutation",
      { id: "1801", advancedQuery: "bitcoin", notificationsEnabled: true },
      "InsightRuleMutationSuccess",
    );
    const refused = updated(
      "toggleAlertNotificationMutation",
      { id: "1801", advancedQuery: "bitcoin", notificationsEnabled: true },
      "InsightRuleFailure",
    );
    expect([renamed.radarUpdated, alerted.radarUpdated, hasEngineContent(refused)]).toEqual([
      { id: "1801", title: "Crypto", alerts: false },
      { id: "1801", alerts: true },
      false,
    ]);
  });

  it("reads a query's posts in X's newer post shape, keyed by the tab, the range's start and the query", () => {
    const post = {
      __typename: "Tweet",
      rest_id: "1900",
      core: {
        user_results: {
          result: {
            __typename: "User",
            rest_id: "77",
            core: { name: "Barchart", screen_name: "Barchart" },
            avatar: { image_url: "https://pbs.twimg.com/profile_images/77/b_normal.jpg" },
            verification: { verified_type: "Business" },
            is_blue_verified: true,
            affiliates_highlighted_label: {},
            id: "VXNlcjo3Nw==",
          },
          id: "VXNlcjo3Nw==",
        },
      },
      details: {
        display_text_range: [0, 54],
        full_text: "$GOOGL fell below its 50-day &amp; @nvidia https://t.co/x",
        created_at_ms: 1_793_536_000_000,
        hashtag_entities: [],
        cashtag_entities: [{ indices: [0, 6], text: "GOOGL" }],
        smarttags: [],
      },
      legacy: { entities: { timestamps: [] } },
      url_entities: [
        {
          display_url: "barchart.com/x",
          expanded_url: "https://barchart.com/x",
          indices: [43, 66],
          url: "https://t.co/x",
        },
      ],
      mention_entities: [
        { id_str: "88", indices: [35, 42], is_unmentioned: false, screen_name: "nvidia" },
      ],
      counts: {
        reply_count: 2,
        favorite_count: 30,
        quote_count: 1,
        retweet_count: 4,
        bookmark_count: 5,
      },
      views: { count: "4512" },
      id: "VHdlZXQ6MTkwMA==",
    };
    const body = {
      data: {
        search_by_raw_query: {
          search_timeline: {
            timeline: {
              instructions: [
                {
                  __typename: "TimelineAddEntries",
                  entries: [
                    {
                      content: {
                        __typename: "TimelineTimelineItem",
                        content: {
                          __typename: "TimelineTweet",
                          tweet_results: { rest_id: "1900", result: post },
                        },
                      },
                    },
                    {
                      content: {
                        __typename: "TimelineTimelineCursor",
                        value: "DAADDAAB",
                        cursor_type: "Bottom",
                      },
                    },
                  ],
                },
              ],
            },
          },
          id: "U2VhcmNoUXVlcnk6",
        },
      },
    };
    const top = renderEngineBatch(
      "postListQuery",
      { cursor: null, product: "Top", query: "$GOOGL (buy OR sell) -is:retweet since:2026-10-27" },
      body,
    );
    expect([top.key, top.posts.length, hasEngineContent(top)]).toEqual([
      "radar:Top:2026-10-27:$GOOGL (buy OR sell)",
      1,
      true,
    ]);
    expect(top.posts[0]).toMatchObject({
      postId: "1900",
      author: { userId: "77", handle: "barchart", name: "Barchart", verified: true },
      text: "$GOOGL fell below its 50-day & @nvidia https://t.co/x",
      createdAt: "2026-11-01T12:26:40.000Z",
      hasLink: true,
      metrics: { views: 4512, likes: 30, reposts: 4, replies: 2, quotes: 1, bookmarks: 5 },
      avatarUrl: "https://pbs.twimg.com/profile_images/77/b_normal.jpg",
      entities: {
        urls: [
          {
            url: "https://t.co/x",
            expanded: "https://barchart.com/x",
            display: "barchart.com/x",
            indices: [39, 53],
          },
        ],
        mentions: [{ handle: "nvidia", indices: [31, 38] }],
        cashtags: [{ tag: "GOOGL", indices: [0, 6] }],
      },
    });
    // Latest is its own list, and each range its own (by X's since:); a range ending at until: is
    // still the same query.
    expect(
      renderEngineBatch(
        "postListQuery",
        {
          cursor: null,
          product: "Latest",
          query: "$GOOGL (buy OR sell) -is:retweet since:2026-10-27 until:2026-10-30",
        },
        body,
      ).key,
    ).toBe("radar:Latest:2026-10-27:$GOOGL (buy OR sell)");
  });
});

describe("renderEngineBatch for X's List writes", () => {
  // X's own operations and answers (bundle.UserLists' calls), with a made-up List.
  const list = { id_str: "12", name: "Makers", mode: "Public", member_count: 3 };
  const said = (op: string, data: Record<string, unknown>, variables = { listId: "12" }) =>
    renderEngineBatch(op, variables, { data }).lists.map((l) => [
      l.listId,
      l.members,
      l.following,
      l.pinned,
    ]);

  it("reads the List each write answers with, as X's code counts the write taken", () => {
    expect([
      said("CreateList", { list }, { listId: "" }),
      said("UpdateList", { list }),
      said("ListRemoveMember", { list: { ...list, member_count: 2 } }),
      said("ListSubscribe", { list_subscribe_v3: list }),
      // X takes a List the user unfollows off Home's pinned tabs too.
      said("ListUnsubscribe", { list }),
    ]).toEqual([
      [["12", 3, undefined, undefined]],
      [["12", 3, undefined, undefined]],
      [["12", 2, undefined, undefined]],
      [["12", 3, true, undefined]],
      [["12", 3, false, false]],
    ]);
    const pin = (op: "PinTimeline" | "UnpinTimeline", answer: Record<string, unknown>) =>
      said(
        op,
        { [op === "PinTimeline" ? "pin_timeline" : "unpin_timeline"]: answer },
        {
          listId: "",
        },
      );
    expect([
      pin("PinTimeline", { updated_pinned_timeline: { __typename: "ListPinnedTimeline", list } }),
      pin("UnpinTimeline", { updated_pinned_timeline: { __typename: "ListPinnedTimeline", list } }),
      // X refused (its limit of pinned Timelines), or pinned a Community: no List.
      pin("PinTimeline", { __typename: "PinTimelineErrorResult", message: "Too many" }),
      pin("PinTimeline", {
        updated_pinned_timeline: {
          __typename: "CommunityPinnedTimeline",
          community_results: { result: { id_str: "14", name: "Build" } },
        },
      }),
    ]).toEqual([[["12", 3, undefined, true]], [["12", 3, undefined, false]], [], []]);
  });

  it("lists a pinned List once, under Your Lists with X's Pin, not again as X's Pinned Lists tile", () => {
    const module = (header: string, displayType: string) => ({
      content: {
        entryType: "TimelineTimelineModule",
        header: { text: header },
        items: [
          {
            item: {
              itemContent: {
                itemType: "TimelineTwitterList",
                displayType,
                list: { ...list, pinning: true },
              },
            },
          },
        ],
      },
    });
    const page = renderEngineBatch(
      "ListsManagementPageTimeline",
      {},
      {
        data: {
          viewer: {
            list_management_timeline: {
              timeline: {
                instructions: [
                  {
                    type: "TimelineAddEntries",
                    entries: [
                      module("Pinned Lists", "ListTile"),
                      module("Your Lists", "ListWithPin"),
                    ],
                  },
                ],
              },
            },
          },
        },
      },
    );
    expect(page.lists.map((l) => [l.listId, l.group, l.button, l.pinned])).toEqual([
      ["12", "Your Lists", "pin", true],
    ]);
  });

  it("names a List X deleted, and none from an answer with errors", () => {
    const deleted = (body: unknown) => renderEngineBatch("DeleteList", { listId: "12" }, body);
    expect(hasEngineContent(deleted({ data: { list_delete: "Done" } }))).toBe(true);
    expect([
      deleted({ data: { list_delete: "Done" } }).listDeleted,
      deleted({ data: {}, errors: [{ message: "Not found" }] }).listDeleted,
      renderEngineBatch("DeleteList", { listId: "x" }, { data: {} }).listDeleted,
    ]).toEqual(["12", undefined, undefined]);
  });
});

describe("renderEngineBatch for X's Spaces", () => {
  it("reads X's Space analytics: the user's Spaces in X's order and words, and one Space's numbers", () => {
    const list = renderEngineBatch(
      "spacesOverviewProviderQuery",
      { cursor: null, limit: 30 },
      {
        data: {
          viewer_v2: {
            user_results: {
              result: {
                __typename: "User",
                created_spaces_slice: {
                  slice_info: { next_cursor: "c2" },
                  items: [
                    {
                      rest_id: "1YqKDqWqdPLGV",
                      state: "Ended",
                      metadata: {
                        title: "Churn and pricing",
                        start: 1793786400000,
                        ended_at: 1793789300000,
                        total_live_listeners: 226,
                        total_replay_watched: 318,
                        is_space_available_for_replay: true,
                      },
                      participants: { speakers: [{ __typename: "ParticipantUser" }, {}] },
                    },
                    {
                      rest_id: "1OwGWwnoleRGQ",
                      state: "NotStarted",
                      metadata: { scheduled_start: 1794000000000 },
                    },
                  ],
                },
              },
            },
          },
        },
      },
    );
    expect(list.key).toBe("spaces");
    expect(list.spaceAnalytics).toEqual({
      kind: "list",
      first: true,
      more: true,
      spaces: [
        {
          spaceId: "1YqKDqWqdPLGV",
          title: "Churn and pricing",
          state: "Ended",
          startedAt: "2026-11-04T10:00:00.000Z",
          endedAt: "2026-11-04T10:48:20.000Z",
          scheduledStart: null,
          listening: 226,
          replays: 318,
          recorded: true,
          speakers: 2,
        },
        // X's list calls any state but Running and Ended Scheduled.
        expect.objectContaining({
          spaceId: "1OwGWwnoleRGQ",
          state: "Scheduled",
          scheduledStart: "2026-11-06T21:20:00.000Z",
        }),
      ],
    });
    // X's next pages, as its own list scrolls, are no first page; the last carries no cursor.
    const next = renderEngineBatch(
      "spacesOverviewProviderQuery",
      { cursor: "c2", limit: 30 },
      {
        data: {
          viewer_v2: {
            user_results: {
              result: {
                __typename: "User",
                created_spaces_slice: {
                  slice_info: {},
                  items: [{ rest_id: "1vOxwjaWkDXJB", state: "Ended", metadata: {} }],
                },
              },
            },
          },
        },
      },
    );
    expect(next.key).toBeNull();
    expect(next.spaceAnalytics).toMatchObject({
      first: false,
      more: false,
      spaces: [{ spaceId: "1vOxwjaWkDXJB" }],
    });

    const one = renderEngineBatch(
      "spacesDetailsProviderQuery",
      { id: "1YqKDqWqdPLGV" },
      {
        data: {
          audio_space_by_rest_id: {
            rest_id: "1YqKDqWqdPLGV",
            state: "Ended",
            metadata: {
              title: "Churn and pricing",
              total_participated: 1412,
              total_replay_watched: 318,
              is_space_available_for_replay: true,
              view_count_graph: [0, 12, 226, 80],
            },
            participants: {
              speakers: [
                {
                  twitter_screen_name: "lena",
                  user_results: {
                    result: {
                      core: { screen_name: "Lena", name: "Lena W" },
                      avatar: { image_url: "https://pbs.twimg.com/a.jpg" },
                    },
                  },
                },
              ],
            },
          },
        },
      },
    );
    expect([one.key, one.spaceAnalytics]).toEqual([
      "1YqKDqWqdPLGV",
      {
        kind: "space",
        space: {
          spaceId: "1YqKDqWqdPLGV",
          title: "Churn and pricing",
          state: "Ended",
          startedAt: null,
          endedAt: null,
          recorded: true,
          participants: 1412,
          replays: 318,
          concurrent: [0, 12, 226, 80],
          speakers: [{ handle: "lena", name: "Lena W", avatarUrl: "https://pbs.twimg.com/a.jpg" }],
        },
      },
    ]);
  });

  it("reads a post's Space card as its Space, and X's AudioSpaceById as the Space with its people in X's order", () => {
    const post = tweet(
      "5",
      {
        full_text: "Going live now https://t.co/sp",
        entities: {
          urls: [{ url: "https://t.co/sp", expanded_url: "https://x.com/i/spaces/1YqKDqWqdPLGV" }],
        },
      },
      {
        card: {
          rest_id: "https://t.co/sp",
          legacy: {
            name: "3691233323:audiospace",
            binding_values: [
              binding("id", { string_value: "1YqKDqWqdPLGV" }),
              binding("card_url", { string_value: "https://t.co/sp" }),
            ],
          },
        },
      },
    );
    const [p] = renderEngineBatch("HomeTimeline", {}, { data: [item(post)] }).posts;
    // X draws the Space as the card, so its link has no place in the text.
    expect([p!.spaceId, p!.card, p!.text]).toEqual(["1YqKDqWqdPLGV", null, "Going live now"]);

    const person = (handle: string, extra: Record<string, unknown> = {}) => ({
      periscope_user_id: `1${handle.length}`,
      start: 1793786400000,
      twitter_screen_name: handle,
      display_name: handle.toUpperCase(),
      avatar_url: `https://pbs.twimg.com/profile_images/${handle}.jpg`,
      is_verified: false,
      is_muted_by_admin: false,
      is_muted_by_guest: true,
      ...extra,
    });
    const batch = renderEngineBatch(
      "AudioSpaceById",
      { id: "1YqKDqWqdPLGV", isMetatagsQuery: false, withReplays: true, withListeners: true },
      {
        data: {
          audioSpace: {
            metadata: {
              rest_id: "1YqKDqWqdPLGV",
              state: "Running",
              title: "Churn and pricing",
              media_key: "28_1793786400",
              created_at: 1793786300000,
              started_at: 1793786400000,
              is_space_available_for_replay: true,
              total_live_listeners: 214,
              total_replay_watched: 0,
            },
            participants: {
              total: 214,
              admins: [
                person("maya", {
                  is_verified: true,
                  is_muted_by_guest: false,
                  user_results: { rest_id: "11" },
                }),
                person("dev", { user_results: { rest_id: "12" } }),
              ],
              speakers: [person("lena", { is_muted_by_guest: false })],
              listeners: [
                person("ana", { is_muted_by_guest: true }),
                { twitter_screen_name: "no spaces" },
              ],
            },
          },
        },
      },
    );
    expect(batch.key).toBe("1YqKDqWqdPLGV");
    expect(hasEngineContent(batch)).toBe(true);
    expect(batch.spaceUnavailable).toBeUndefined();
    // X answers an ended, removed or private Space with an error and no Space: X's page then shows
    // only its error, and so does Xtend. An answer for another call names no Space at all.
    for (const body of [
      { errors: [{ message: "Not found", code: 34 }], data: {} },
      { data: { audioSpace: {} } },
    ]) {
      const gone = renderEngineBatch("AudioSpaceById", { id: "1OwGWwnoleRGQ" }, body);
      expect([gone.spaces, gone.spaceUnavailable, hasEngineContent(gone)]).toEqual([
        undefined,
        "1OwGWwnoleRGQ",
        true,
      ]);
    }
    expect(
      renderEngineBatch("AudioSpaceById", { id: "not an id!" }, { data: {} }).spaceUnavailable,
    ).toBeUndefined();
    const [space] = batch.spaces!;
    expect({ ...space!, people: [] }).toEqual({
      spaceId: "1YqKDqWqdPLGV",
      state: "Running",
      title: "Churn and pricing",
      scheduledStart: null,
      startedAt: "2026-11-04T10:00:00.000Z",
      endedAt: null,
      listening: 214,
      replays: 0,
      recorded: true,
      community: null,
      people: [],
      total: 214,
    });
    // The first admin hosts; a listener has no mic to mute, and a handle X cannot have is no one.
    expect(space!.people[0]!.periscopeId).toBe("14");
    expect(space!.people.map((x) => [x.handle, x.role, x.muted, x.userId, x.verified])).toEqual([
      ["maya", "host", false, "11", true],
      ["dev", "cohost", true, "12", false],
      ["lena", "speaker", false, null, false],
      ["ana", "listener", false, null, false],
    ]);
  });
});

describe("renderEngineBatch for the user's own X Articles", () => {
  const entity = (lifecycle: string, extra: Record<string, unknown> = {}) => ({
    rest_id: "1900",
    title: "Two plans",
    preview_text: "Last month we ran one test",
    lifecycle_state: { lifecycle, modified_at_secs: 1_793_491_200 },
    metadata: {
      tweet_results: lifecycle === "Published" ? { result: { rest_id: "1950" } } : {},
    },
    ...extra,
  });

  it("lists X's drafts by lifecycle, and reads one Article's body from its preview", () => {
    const list = renderEngineBatch(
      "ArticleEntitiesSlice",
      { userId: "5", lifecycle: "Draft" },
      {
        data: {
          user: {
            result: {
              __typename: "User",
              articles_article_mixer_slice: {
                items: [
                  { article_entity_results: { result: entity("Draft") } },
                  { article_entity_results: { result: { rest_id: "not X's" } } },
                ],
                slice_info: {},
              },
            },
          },
        },
      },
    );
    expect([list.key, hasEngineContent(list)]).toEqual(["articles:Draft", true]);
    expect(list.xArticles).toEqual([
      {
        id: "1900",
        title: "Two plans",
        preview: "Last month we ran one test",
        lifecycle: "Draft",
        modifiedAt: "2026-11-01T00:00:00.000Z",
        postId: null,
        coverUrl: null,
        blocks: null,
      },
    ]);
    const one = renderEngineBatch(
      "ArticleEntityResultByRestId",
      { articleEntityId: "1900" },
      {
        data: {
          article_result_by_rest_id: {
            result: entity("Published", {
              content_state: {
                blocks: [
                  {
                    key: "a",
                    type: "header-one",
                    text: "Why",
                    inlineStyleRanges: [],
                    entityRanges: [],
                    data: {},
                  },
                ],
                entityMap: [],
              },
            }),
          },
        },
      },
    );
    expect(one.xArticles?.[0]).toMatchObject({
      lifecycle: "Published",
      postId: "1950",
      blocks: [
        {
          key: "a",
          type: "header-one",
          text: "Why",
          styles: [],
          links: [],
          images: [],
          markdown: null,
        },
      ],
    });
  });
});

it("reads NHL goals, shots, and goalies without treating the live poll as an NBA game", () => {
  const hydrate = renderEngineBatch(
    "NHLGameHydrate",
    { rest_id: "51" },
    {
      data: {
        nhl_game: {
          rest_id: "51",
          summary: {
            away: { name: "Foxes", goals: 2, shots: 21 },
            home: { name: "Owls", goals: 1, shots: 18 },
          },
          line_score: {
            periods: [{ period: 1, period_type: "PERIOD", away_goals: 0, home_goals: 1 }],
            away: { shots: 22 },
            home: { shots: 18 },
          },
          boxscore: {
            away: {
              skaters: [],
              goalies: [
                {
                  player: { rest_id: "81" },
                  name: "Mina Stahl",
                  played: true,
                  stats: { saves: 17 },
                },
              ],
              team_stats: { powerplay_goals: 1 },
            },
            home: { skaters: [], goalies: [] },
          },
        },
      },
    },
  );
  expect(hydrate).toMatchObject({
    key: "51",
    games: [
      {
        gameId: "51",
        league: "nhl",
        away: { points: 2, shots: 22 },
        lineScore: [{ period: 1, periodType: "PERIOD", away: 0, home: 1 }],
        boxScore: {
          away: {
            players: [],
            goalies: [{ name: "Mina Stahl", played: true, stats: { saves: 17 } }],
            team: { powerplay_goals: 1 },
          },
        },
      },
    ],
  });
  const live = renderEngineBatch(
    "NHLLiveGame",
    { rest_id: "51" },
    {
      data: { nhl_game: { live: { away_goals: 3, home_goals: 1, period: 3, clock: "04:20" } } },
    },
  );
  expect(live.games?.[0]).toMatchObject({
    gameId: "51",
    league: "nhl",
    period: 3,
    clock: "04:20",
    away: { points: 3 },
    boxScore: null,
  });
  const mismatched = renderEngineBatch(
    "NHLGameHydrate",
    { rest_id: "51" },
    {
      data: { nhl_game: { rest_id: "52", summary: { away: { goals: 2 }, home: { goals: 1 } } } },
    },
  );
  expect(mismatched.games).toBeUndefined();
});

it("reads MLB runs, innings, batting, pitching and decisions from X's baseball fields", () => {
  const batch = renderEngineBatch(
    "MLBGameHydrate",
    { rest_id: "61" },
    {
      data: {
        mlb_game: {
          rest_id: "61",
          summary: {
            status: "COMPLETED",
            away: { name: "Herons", runs: 5, hits: 8 },
            home: { name: "Canyons", runs: 4, errors: 0 },
          },
          live: { final_inning: 10 },
          line_score: {
            innings: [{ inning: 10, away_runs: 1, home_runs: 0 }],
            away: { errors: 1 },
          },
          boxscore: {
            away: {
              batting: [
                { player: { rest_id: "71" }, name: "Jo Arden", stats: { hits: 3, at_bats: 4 } },
              ],
              pitching: [
                {
                  player: { rest_id: "72" },
                  name: "Mara Bell",
                  decision: "W",
                  stats: { innings_pitched: 6.2 },
                },
              ],
              left_on_base: 2,
            },
            home: { batting: [], pitching: [], hits: 7 },
          },
          decisions: { win: { name: "Mara Bell", wins: 3, losses: 1, era: 2.72 } },
        },
      },
    },
  );
  expect(batch).toMatchObject({
    key: "61",
    games: [
      {
        gameId: "61",
        league: "mlb",
        status: "COMPLETED",
        period: 10,
        away: { points: 5, hits: 8, errors: 1 },
        home: { points: 4, hits: 7, errors: 0 },
        lineScore: [{ period: 10, away: 1, home: 0 }],
        mlbBoxScore: {
          away: {
            batting: [{ name: "Jo Arden", stats: { hits: 3, at_bats: 4 } }],
            pitching: [{ name: "Mara Bell", decision: "W", stats: { innings_pitched: 6.2 } }],
            leftOnBase: 2,
          },
        },
        mlbDecisions: [{ kind: "win", name: "Mara Bell", wins: 3, losses: 1, era: 2.72 }],
      },
    ],
  });
});

it("reads a sparse MLB live poll and keeps the last half when X advances the inning early", () => {
  const live = {
    away_runs: 4,
    away_hits: 9,
    inning: 8,
    half: "TOP",
    outs: 3,
    last_play: { half: "BOTTOM", inning: 7 },
  };
  const read = (game: unknown) =>
    renderEngineBatch(
      "MLBLiveGame",
      { rest_id: "61" },
      {
        data: { mlb_game: game },
      },
    );
  expect(read({ live }).games?.[0]).toMatchObject({
    league: "mlb",
    away: { points: 4, hits: 9 },
    lineScore: null,
    mlbSituation: { inning: 7, half: "BOTTOM", halfOver: true },
  });
  expect(read({ rest_id: "62", live }).games).toBeUndefined();
});

it("reads an EPL match from X's soccer fields: goals, clock, team stats, lineups and managers", () => {
  const team = (id: string, abbreviation: string, short_name: string) => ({
    team: {
      rest_id: id,
      team_information: { abbreviation, short_name, team_name: `${short_name} FC` },
    },
  });
  const batch = renderEngineBatch(
    "SoccerGame",
    { rest_id: "41" },
    {
      data: {
        soccer_game: {
          rest_id: "41",
          summary: {
            status: "scheduled",
            scheduled_ms: "1793530800000",
            venue_name: "Millbrook Park",
            home: { ...team("51", "MIL", "Millbrook"), goals: 0 },
            away: { ...team("52", "FEN", "Fenwick"), goals: 0 },
          },
          live: {
            status: "in_progress",
            home_goals: 2,
            away_goals: 1,
            period: 2,
            period_type: "regular_period",
            match_clock: "67:12",
            stoppage_time_played: "00:00",
          },
          match_statistics: {
            teams: [
              {
                qualifier: "home",
                statistics: [
                  { key: "ball_possession", value: 57.6 },
                  { key: "shots_total", value: 11 },
                ],
                players: [
                  {
                    player: { rest_id: "62" },
                    name: "Okafor, Dami",
                    starter: false,
                    statistics: [{ key: "substituted_in", value: 1 }],
                  },
                  {
                    player: { rest_id: "61" },
                    name: "Vale, Ines",
                    starter: true,
                    statistics: [{ key: "goals_scored", value: 2 }],
                  },
                ],
              },
            ],
          },
          lineups: {
            home: {
              manager_name: "Hart, Robin",
              players: [
                { player: { rest_id: "61" }, jersey_number: 9, type: "forward" },
                { player: { rest_id: "62" }, jersey_number: 14, type: "midfielder" },
              ],
            },
          },
        },
      },
    },
  );
  expect(batch).toMatchObject({
    key: "41",
    games: [
      {
        gameId: "41",
        league: "epl",
        status: "IN_PROGRESS",
        halftime: false,
        startsAt: "2026-11-01T11:00:00.000Z",
        venue: { name: "Millbrook Park", city: null },
        home: { teamId: "51", abbreviation: "MIL", name: "Millbrook", points: 2 },
        away: { teamId: "52", abbreviation: "FEN", name: "Fenwick", points: 1 },
        period: 2,
        soccerClock: { minute: 68, stoppage: null },
        soccer: {
          home: {
            stats: { ball_possession: 58, shots_total: 11 },
            manager: "Robin Hart",
            players: [
              {
                playerId: "61",
                name: "Ines Vale",
                jersey: "9",
                position: "forward",
                starter: true,
              },
              { playerId: "62", name: "Dami Okafor", jersey: "14", starter: false },
            ],
          },
          away: { stats: null, players: [], manager: null },
        },
      },
    ],
  });
});

it("reads EPL odds with X's draw row, a halftime poll, and the strip's matchweeks", () => {
  const odds = renderEngineBatch(
    "SoccerGameOdds",
    { rest_id: "41" },
    {
      data: {
        soccer_game: {
          betting_odds: {
            home_team_odds: { money_line: { title: null, sub_title: "-120" } },
            away_team_odds: { money_line: { sub_title: "+300" } },
            draw_odds: { money_line: { sub_title: "+260" } },
          },
        },
      },
    },
  );
  expect(odds.games?.[0]).toMatchObject({
    gameId: "41",
    league: "epl",
    odds: {
      home: { moneyLine: { title: null, subTitle: "-120" } },
      draw: { moneyLine: { subTitle: "+260" } },
    },
  });
  const halftime = renderEngineBatch(
    "SoccerGame",
    { rest_id: "41" },
    {
      data: {
        soccer_game: {
          live: { status: "halftime", match_clock: "45:00", stoppage_time_played: "02:30" },
        },
      },
    },
  );
  expect(halftime.games?.[0]).toMatchObject({
    status: "IN_PROGRESS",
    halftime: true,
    soccerClock: { minute: 45, stoppage: 3 },
  });
  expect(
    renderEngineBatch(
      "SoccerGame",
      { rest_id: "41" },
      { data: { soccer_game: { rest_id: "42", live: {} } } },
    ).games,
  ).toBeUndefined();
  const weeks = renderEngineBatch(
    "SoccerMatchweeks",
    { league: "epl" },
    {
      data: {
        soccer_matchweeks: {
          matchweeks: [
            { index: 9, games: [{ rest_id: "41", summary: { status: "completed" } }] },
            {
              index: 10,
              games: [{ rest_id: "43", summary: { status: "scheduled" } }, { rest_id: "sr:1" }],
            },
          ],
        },
      },
    },
  );
  expect(weeks.games?.map((g) => [g.gameId, g.league, g.status, g.matchweek])).toEqual([
    ["41", "epl", "COMPLETED", 9],
    ["43", "epl", "SCHEDULED", 10],
  ]);
});

it("reads an NFL game from X's football fields: sides by the score, quarters and overtime, the down, team stats and players", () => {
  const team = (id: string, abbreviation: string, short_name: string) => ({
    rest_id: id,
    team_information: { abbreviation, short_name, team_name: `${short_name} Football` },
  });
  const [herons, brook] = [team("71", "HRN", "Herons"), team("72", "BRK", "Brookfield")];
  const quarter = (n: number, away: number, home: number) => ({
    period_type: "Quarter",
    quarter_number: n,
    sequence: n,
    away_points: away,
    home_points: home,
  });
  const batch = renderEngineBatch(
    "NFLGameHydrate",
    { includeRecentGames: false, rest_id: "61" },
    {
      data: {
        nfl_game: {
          rest_id: "61",
          basic_data: {
            // X lists the home side first here; the score's summaries say which is which.
            teams: [herons, brook],
            start_time: "1793530800000",
            venue: "Juniper Field",
            season_week: 9,
            season_type: "RegularSeason",
          },
          score: {
            status: "Inprogress",
            quarter: 5,
            clock: "00:08:12",
            team_score_summaries: {
              away_team: { team: { rest_id: "72" }, points: 27, remaining_timeouts: 1 },
              home_team: { team: { rest_id: "71" }, points: 24, remaining_timeouts: 2 },
            },
            period_score_summaries: [
              { period_type: "Overtime", sequence: 5, away_points: 3, home_points: 0 },
              quarter(1, 7, 0),
              quarter(2, 3, 10),
              quarter(3, 7, 7),
              quarter(4, 7, 7),
            ],
            situation: {
              down: 2,
              yfd: 7,
              yardline: 34,
              yardline_team: { rest_id: "71" },
              possession_team: { rest_id: "72" },
            },
          },
          recent_play: {
            play_type: "pass",
            description: "J.Arden pass short right to T.Reyes for 6 yards",
          },
          stats: {
            away_team_stats: {
              game_stats: {
                first_downs: { total: 21 },
                efficiency: { thirddown: { attempts: 12, successes: 5 } },
                penalties: { penalties: 6, yards: 45 },
                summary: { time_of_possession_seconds: 1931, total_yards: 388, turnovers: 1 },
              },
              players: [
                {
                  player: {
                    rest_id: "81",
                    player_information: { name: "Jo Arden", short_name: "J.Arden" },
                    player_metadata: { jersey: "12", position: "QB" },
                  },
                  passing: {
                    attempts: 31,
                    completions: 22,
                    yards: 276,
                    avg_yards: 8.9,
                    rating: 104.2,
                  },
                  rushing: { attempts: 3, yards: 11, longest: { value: 6 } },
                },
                { player: { rest_id: "82", player_information: {} }, passing: { attempts: 1 } },
              ],
            },
          },
        },
      },
    },
  );
  expect(batch).toMatchObject({
    key: "61",
    games: [
      {
        gameId: "61",
        league: "nfl",
        status: "IN_PROGRESS",
        halftime: false,
        startsAt: "2026-11-01T11:00:00.000Z",
        venue: { name: "Juniper Field", city: null },
        away: { teamId: "72", abbreviation: "BRK", name: "Brookfield", points: 27, timeouts: 1 },
        home: { teamId: "71", abbreviation: "HRN", name: "Herons", points: 24, timeouts: 2 },
        period: 5,
        periodType: "OVERTIME",
        clock: "08:12",
        lastPlay: { kind: "pass", description: "J.Arden pass short right to T.Reyes for 6 yards" },
        lineScore: [
          { period: 1, periodType: "QUARTER", away: 7, home: 0 },
          { period: 2, periodType: "QUARTER", away: 3, home: 10 },
          { period: 3, periodType: "QUARTER", away: 7, home: 7 },
          { period: 4, periodType: "QUARTER", away: 7, home: 7 },
          { period: 5, periodType: "OVERTIME", away: 3, home: 0 },
        ],
        footballSituation: {
          down: 2,
          yardsToFirst: 7,
          yardline: 34,
          yardlineTeam: "HRN",
          possession: "away",
        },
        footballWeek: { season: "regular", week: 9 },
        football: {
          away: {
            stats: {
              first_downs: { total: 21 },
              thirddown: { attempts: 12, successes: 5 },
              penalties: { penalties: 6, yards: 45 },
              summary: { time_of_possession_seconds: 1931, total_yards: 388, turnovers: 1 },
            },
            players: [
              {
                playerId: "81",
                name: "Jo Arden",
                jersey: "12",
                position: "QB",
                stats: {
                  passing: {
                    attempts: 31,
                    completions: 22,
                    yards: 276,
                    avg_yards: 8.9,
                    rating: 104.2,
                  },
                  rushing: { attempts: 3, yards: 11 },
                },
              },
            ],
          },
          home: { stats: null, players: [] },
        },
      },
    ],
  });
});

it("reads NCAAFB odds, a halftime poll that names only the score, another game's response, and the schedule's weeks", () => {
  const odds = renderEngineBatch(
    "NCAAFBGameOdds",
    { rest_id: "63" },
    {
      data: {
        ncaafb_game: {
          betting_odds: {
            away_team_odds: { spread: { title: "+3.5", sub_title: "-110" } },
            home_team_odds: { spread: { title: "-3.5", sub_title: "-110" } },
          },
        },
      },
    },
  );
  expect(odds).toMatchObject({ key: "63" });
  expect(odds.games?.[0]).toMatchObject({
    gameId: "63",
    league: "ncaafb",
    odds: { away: { spread: { title: "+3.5", subTitle: "-110" } } },
  });
  expect(odds.games?.[0]?.footballSituation).toBeUndefined();
  const halftime = renderEngineBatch(
    "NCAAFBLiveGame",
    { rest_id: "63" },
    {
      data: {
        ncaafb_game: {
          score: {
            status: "Halftime",
            quarter: 2,
            clock: "00:00:00",
            team_score_summaries: {
              away_team: { team: { rest_id: "73" }, points: 10 },
              home_team: { team: { rest_id: "74" }, points: 14 },
            },
          },
        },
      },
    },
  );
  expect(halftime.games?.[0]).toMatchObject({
    league: "ncaafb",
    status: "IN_PROGRESS",
    halftime: true,
    away: { teamId: "73", points: 10 },
    lineScore: null,
    footballSituation: null,
  });
  expect(halftime.games?.[0]?.football).toBeUndefined();
  expect(
    renderEngineBatch(
      "NCAAFBLiveGame",
      { rest_id: "63" },
      { data: { ncaafb_game: { rest_id: "64", score: { status: "Closed" } } } },
    ).games,
  ).toBeUndefined();
  const schedule = renderEngineBatch(
    "NCAAFBSchedule",
    { start_time: "1", end_time: "2" },
    {
      data: {
        ncaafb_schedule: {
          games: [
            {
              rest_id: "63",
              basic_data: {
                season_week: 10,
                season_type: "RegularSeason",
                start_time: "1793530800000",
              },
              score: { status: "Closed" },
            },
            {
              rest_id: "65",
              basic_data: {
                season_week: 1,
                season_type: "Postseason",
                start_time: "1793530800000",
              },
              score: { status: "TimeTbd" },
            },
            { rest_id: "sr:1" },
          ],
        },
      },
    },
  );
  expect(
    schedule.games?.map((g) => [g.gameId, g.league, g.status, g.startsAt, g.footballWeek]),
  ).toEqual([
    ["63", "ncaafb", "COMPLETED", "2026-11-01T11:00:00.000Z", { season: "regular", week: 10 }],
    ["65", "ncaafb", "SCHEDULED", null, { season: "post", week: 1 }],
  ]);
  // A schedule names no down here, which must not clear the one the game's own call gave.
  expect(schedule.games?.[0]?.footballSituation).toBeUndefined();
});

describe("renderEngineBatch for an account's About", () => {
  // X's AboutAccountQuery answer, in the fields X's About page asks for (bundle AboutAccountQuery).
  const about = (extra: Record<string, unknown> = {}) => ({
    data: {
      user_result_by_screen_name: {
        result: {
          __typename: "User",
          id: "VXNlcjo1MA==",
          rest_id: "50",
          core: { created_at_ms: 1476321484000, screen_name: "Maker", name: "Maker" },
          avatar: { image_url: "https://pbs.twimg.com/profile_images/50/a_normal.jpg" },
          about_profile: {
            created_country: "Canada",
            created_country_accurate: true,
            account_based_in: "Norway",
            location_accurate: false,
            learn_more_url: "https://help.x.com/managing-your-account/about-x-verified-accounts",
            affiliate_username: "studio",
            username_changes: { count: "2", last_changed_at_msec: "1700000000000" },
            source: "Norway App Store",
          },
          verification: { is_blue_verified: true },
          verification_info: {
            is_identity_verified: true,
            reason: { verified_since_msec: "1690000000000" },
          },
          identity_profile_labels_highlighted_label: {
            label: { badge: { url: "https://pbs.twimg.com/profile_images/9/s_bigger.jpg" } },
          },
          ...extra,
        },
      },
    },
  });

  it("reads X's rows under the handle asked for, and lists no person from it", () => {
    const b = renderEngineBatch("AboutAccountQuery", { screenName: "Maker" }, about());
    expect(b.key).toBe("maker");
    // Its person carries no bio, counts or follow state: read as one, it would blank the profile.
    expect(b.users).toEqual([]);
    expect(hasEngineContent(b)).toBe(true);
    expect(b.about).toEqual({
      userId: "50",
      handle: "maker",
      name: "Maker",
      avatarUrl: "https://pbs.twimg.com/profile_images/50/a_normal.jpg",
      avatarShape: "Circle",
      verified: true,
      verifiedType: null,
      joinedAt: "2016-10-13T01:18:04.000Z",
      joinedIn: "Canada",
      joinedInAccurate: true,
      basedIn: "Norway",
      basedInAccurate: false,
      verifiedSince: "2023-07-22T04:26:40.000Z",
      idVerified: true,
      affiliate: {
        handle: "studio",
        badgeUrl: "https://pbs.twimg.com/profile_images/9/s_bigger.jpg",
      },
      usernameChanges: { count: 2, lastAt: "2023-11-14T22:13:20.000Z" },
      connectedVia: "Norway App Store",
    });
  });

  it("takes X's older date and check, and leaves out rows X sent nothing for", () => {
    const b = renderEngineBatch(
      "AboutAccountQuery",
      { screenName: "maker" },
      about({
        core: { created_at: "Thu Oct 13 01:18:04 +0000 2016", screen_name: "maker", name: "M" },
        about_profile: { username_changes: { count: "0" } },
        verification: {},
        is_blue_verified: true,
        verification_info: {},
        identity_profile_labels_highlighted_label: {},
      }),
    ).about;
    expect(b).toMatchObject({
      joinedAt: "2016-10-13T01:18:04.000Z",
      verified: true,
      joinedIn: null,
      basedIn: null,
      basedInAccurate: true,
      verifiedSince: null,
      idVerified: false,
      affiliate: null,
      usernameChanges: null,
      connectedVia: null,
    });
  });

  it("says X has no such account, and keeps an error answer out", () => {
    const none = renderEngineBatch(
      "AboutAccountQuery",
      { screenName: "gone" },
      { data: { user_result_by_screen_name: {} } },
    );
    expect([none.key, none.about, hasEngineContent(none)]).toEqual(["gone", null, true]);
    const limited = renderEngineBatch(
      "AboutAccountQuery",
      { screenName: "maker" },
      { errors: [{ code: 88 }] },
    );
    expect(limited.about).toBeUndefined();
  });
});

// Shapes from X's web client on abs.twimg.com (main.ffd2713f0b0de6d2a.js, 2026-10): its tweet
// normalizer, URT tombstone parser and sensitive media cover. Handles and ids are made up.
describe("renderEngineBatch sensitive media and unavailable posts", () => {
  const author = { core: { user_results: { result: user("1700000000000000101", "mock_author") } } };
  const photo = (warning?: Record<string, boolean>) => ({
    type: "photo",
    url: "https://t.co/m1",
    media_url_https: "https://pbs.twimg.com/media/mock1.jpg",
    original_info: { width: 1200, height: 800 },
    ...(warning === undefined ? {} : { sensitive_media_warning: warning }),
  });
  const withMedia = (id: string, legacy: Record<string, unknown>, media = [photo()]) =>
    tweet(id, { ...legacy, extended_entities: { media } }, author);
  const richText = (text: string, link?: string) => ({
    rtl: false,
    text,
    entities:
      link === undefined
        ? []
        : [
            {
              fromIndex: text.indexOf("Learn more"),
              toIndex: text.length,
              ref: { type: "TimelineUrl", url: link, urlType: "ExternalUrl" },
            },
          ],
  });
  const entry = (entryId: string, itemContent: Record<string, unknown>) => ({
    entryId,
    sortIndex: entryId,
    content: { entryType: "TimelineTimelineItem", itemContent },
  });
  const tweetEntry = (entryId: string, result: Record<string, unknown>) =>
    entry(entryId, { itemType: "TimelineTweet", tweet_results: { result } });
  const timeline = (entries: ReadonlyArray<unknown>) => ({
    data: {
      home: {
        home_timeline_urt: { instructions: [{ type: "TimelineAddEntries", entries }] },
      },
    },
  });

  it("covers a post's media in X's words: the author's categories, X's interstitial, or X's flag", () => {
    const body = timeline([
      tweetEntry(
        "tweet-1001",
        withMedia("1001", {}, [
          photo({ adult_content: true }),
          photo({ graphic_violence: true, adult_content: false }),
        ]),
      ),
      tweetEntry("tweet-1002", {
        __typename: "TweetWithVisibilityResults",
        tweet: withMedia("1002", {}),
        mediaVisibilityResults: {
          blurred_image_interstitial: {
            opacity: 0.6,
            title: { text: "Content warning: Sensitive content" },
            text: richText("X put a warning on this media."),
          },
        },
      }),
      tweetEntry("tweet-1003", withMedia("1003", { possibly_sensitive: true })),
      // Nothing to cover: X's flag on a post with no media, and a post X did not flag.
      tweetEntry("tweet-1004", tweet("1004", { possibly_sensitive: true }, author)),
      tweetEntry("tweet-1005", withMedia("1005", { possibly_sensitive: false })),
    ]);
    const posts = renderEngineBatch("HomeTimeline", {}, body).posts;
    expect(posts.map((p) => [p.postId, p.sensitive ?? null])).toEqual([
      [
        "1001",
        {
          title: "Content warning: Nudity and Violence",
          text: "The post author flagged this post as showing sensitive content.",
        },
      ],
      [
        "1002",
        { title: "Content warning: Sensitive content", text: "X put a warning on this media." },
      ],
      ["1003", { title: "Content warning:", text: "The following may contain sensitive material" }],
      ["1004", null],
      ["1005", null],
    ]);
  });

  it("lists X's rows for deleted, unavailable and covered posts where X put them, and a quote's", () => {
    const deleted = "This post was deleted by the post author. Learn more";
    const help = "https://help.x.com/rules-and-policies/notices-on-x";
    const body = timeline([
      tweetEntry("tweet-2001", withMedia("2001", {})),
      tweetEntry("tweet-2002", {
        __typename: "TweetTombstone",
        tombstone: { __typename: "TextTombstone", text: richText(deleted, help) },
      }),
      tweetEntry("tweet-2003", { __typename: "TweetUnavailable", reason: "Suspended" }),
      tweetEntry("tweet-2004", { __typename: "TweetUnavailable", reason: "SomethingNew" }),
      entry("tweet-2005", {
        itemType: "TimelineTombstone",
        tombstoneDisplayType: "Inline",
        tombstoneInfo: { text: "This post has been withheld." },
      }),
      tweetEntry("tweet-2006", {
        __typename: "TweetWithVisibilityResults",
        tweet: tweet("2006", {}, author),
        tweetInterstitial: {
          __typename: "ContextualTweetInterstitial",
          displayType: "EntireTweet",
          text: richText("This post violated the X Rules. Learn more", help),
          revealText: richText("View"),
        },
      }),
      tweetEntry(
        "tweet-2007",
        tweet(
          "2007",
          { is_quote_status: true, quoted_status_id_str: "2008" },
          {
            ...author,
            quoted_status_result: {
              result: { __typename: "TweetUnavailable", reason: "Protected" },
            },
          },
        ),
      ),
    ]);
    const batch = renderEngineBatch("HomeTimeline", {}, body);
    expect(batch.order).toEqual(["2001", "2002", "2003", "2004", "2005", "2006", "2007"]);
    const start = deleted.indexOf("Learn more");
    expect(batch.tombstones).toEqual([
      {
        id: "2002",
        text: deleted,
        link: { range: [start, deleted.length], url: help },
        reveal: null,
      },
      { id: "2003", text: "This post is from a suspended account.", link: null, reveal: null },
      { id: "2004", text: "This post is unavailable.", link: null, reveal: null },
      { id: "2005", text: "This post has been withheld.", link: null, reveal: null },
      {
        id: "2006",
        text: "This post violated the X Rules. Learn more",
        link: { range: [32, 42], url: help },
        reveal: "View",
      },
    ]);
    expect(batch.posts.find((p) => p.postId === "2007")?.quotedUnavailable).toEqual({
      text: "This post is from a protected account.",
      link: null,
    });
    // The covered post is still read, under X's notice.
    expect(batch.posts.map((p) => p.postId)).toEqual(["2001", "2006", "2007"]);
    expect(hasEngineContent({ ...batch, posts: [], order: [] })).toBe(true);
  });

  it("renders a directly opened missing post while leaving retryable errors alone", () => {
    const detail = (code: number) =>
      renderEngineBatch("TweetDetail", { focalTweetId: "2009" }, { errors: [{ code }] });
    const missing = detail(144);
    expect(missing.order).toEqual(["2009"]);
    expect(missing.tombstones).toEqual([
      { id: "2009", text: "This post is unavailable.", link: null, reveal: null },
    ]);
    expect(hasEngineContent(detail(88))).toBe(false);
  });

  it("reads the viewer's own X setting for sensitive media from X's account settings", () => {
    const url = "https://x.com/i/api/1.1/account/settings.json?include_ext_sharing=true";
    expect(isAccountSettingsUrl(url)).toBe(true);
    expect(isAccountSettingsUrl("https://api.x.com/1.1/account/settings.json")).toBe(true);
    expect(isAccountSettingsUrl("https://x.com/i/api/1.1/account/settings/geo.json")).toBe(false);
    expect(renderAccountSettings({ display_sensitive_media: true })?.showSensitive).toBe(true);
    expect(renderAccountSettings({ display_sensitive_media: false })?.showSensitive).toBe(false);
    expect(renderAccountSettings({ errors: [{ code: 88 }] })).toBeNull();
  });
});
