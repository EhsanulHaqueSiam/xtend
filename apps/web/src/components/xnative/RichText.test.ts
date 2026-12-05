import { expect, it } from "vite-plus/test";

import { xtendRoute, xtendSpace } from "./RichText";

it("opens every x.com page Xtend draws in its own screen, on the tab the link names, and everything else outside", () => {
  expect(xtendRoute("https://x.com/maker_one/status/123?s=20")).toBe("/post/123?h=maker_one");
  expect(xtendRoute("https://x.com/maker_one/status/123/hidden")).toBe(
    "/post/123/hidden?h=maker_one",
  );
  expect(xtendRoute("https://x.com/maker_one/article/124")).toBe("/article/124?h=maker_one");
  expect(xtendRoute("https://twitter.com/maker_two")).toBe("/u/maker_two");
  expect(xtendRoute("https://x.com/search?q=%23buildinpublic")).toBe("/search?q=%23buildinpublic");
  expect(xtendRoute("https://x.com/i/connect_people?show_topics=false")).toBe("/follow");
  expect(xtendRoute("https://x.com/i/connect_people?is_creator_only=true")).toBe(
    "/follow?tab=creators",
  );
  expect(xtendRoute("https://twitter.com/i/communities/1600000000000000001")).toBe(
    "/communities/1600000000000000001",
  );
  expect(xtendRoute("https://x.com/i/communities/1600000000000000001/latest")).toBe(
    "/communities/1600000000000000001?tab=latest",
  );
  expect(xtendRoute("https://x.com/i/communities/1600000000000000001/about?s=20")).toBe(
    "/communities/1600000000000000001?tab=about",
  );
  expect(xtendRoute("https://x.com/i/communities/1600000000000000001/members")).toBeNull();
  // X's Admin tools and General settings are Xtend's; X's other tools and each edit stay X's.
  expect(xtendRoute("https://x.com/i/communities/16/tools")).toBe("/communities/16/tools");
  expect(xtendRoute("https://x.com/i/communities/16/tools/settings")).toBe(
    "/communities/16/tools/settings",
  );
  expect(xtendRoute("https://x.com/i/communities/16/tools/settings/name")).toBeNull();
  expect(xtendRoute("https://x.com/i/communities/16/tools/members")).toBeNull();
  expect(xtendRoute("https://x.com/i/communities/16/moderation/reported_tweets")).toBe(
    "/communities/16/moderation/reported_tweets",
  );
  expect(xtendRoute("https://x.com/i/communities/16/moderation/moderation_log")).toBeNull();
  expect(xtendRoute("https://x.com/you/communities/explore")).toBe("/communities?tab=explore");
  expect(xtendRoute("https://x.com/you/communities")).toBe("/communities");
  // A news story (Explore's news rows link it) and the NBA league page by X's tab.
  expect(xtendRoute("https://x.com/i/trending/1985000000000000001")).toBe(
    "/trending/1985000000000000001",
  );
  expect(xtendRoute("https://x.com/i/trending/1985000000000000001?timeline=VGltZQ%3D%3D")).toBe(
    "/trending/1985000000000000001?timeline=VGltZQ%3D%3D",
  );
  expect(xtendRoute("https://x.com/i/trending/1985000000000000001/history")).toBeNull();
  expect(xtendRoute("https://x.com/i/nba")).toBe("/nba?tab=games");
  expect(xtendRoute("https://x.com/i/nba/standings")).toBe("/nba?tab=standings");
  expect(xtendRoute("https://x.com/i/nhl/game/51?s=20")).toBe("/nhl/game/51");
  expect(xtendRoute("https://x.com/i/nhl/game/51/other")).toBeNull();
  expect(xtendRoute("https://x.com/i/mlb/game/61?s=20")).toBe("/mlb/game/61");
  expect(xtendRoute("https://x.com/i/mlb/game/61/other")).toBeNull();
  expect(xtendRoute("https://x.com/i/epl/game/41?s=20")).toBe("/epl/game/41");
  expect(xtendRoute("https://x.com/i/nfl/game/61?s=20")).toBe("/nfl/game/61");
  expect(xtendRoute("https://x.com/i/ncaafb/game/63")).toBe("/ncaafb/game/63");
  expect(xtendRoute("https://x.com/i/nba/media")).toBeNull();
  // A post's activity, analytics, media and handle-less links.
  expect(xtendRoute("https://x.com/maker_one/status/123/quotes")).toBe(
    "/post/123/activity?h=maker_one&tab=quotes",
  );
  expect(xtendRoute("https://x.com/maker_one/status/123/retweets/with_comments")).toBe(
    "/post/123/activity?h=maker_one&tab=quotes",
  );
  expect(xtendRoute("https://x.com/maker_one/status/123/retweets")).toBe(
    "/post/123/activity?h=maker_one&tab=reposts",
  );
  expect(xtendRoute("https://x.com/maker_one/status/123/likes")).toBe(
    "/post/123/activity?h=maker_one&tab=likes",
  );
  expect(xtendRoute("https://x.com/maker_one/status/123/analytics")).toBe(
    "/post/123/analytics?h=maker_one",
  );
  expect(xtendRoute("https://x.com/maker_one/status/123/photo/1")).toBe("/post/123?h=maker_one");
  expect(xtendRoute("https://x.com/i/status/123")).toBe("/post/123");
  expect(xtendRoute("https://x.com/i/web/status/123")).toBe("/post/123");
  // A profile's tabs and people.
  expect(xtendRoute("https://x.com/maker_two/with_replies")).toBe("/u/maker_two?tab=replies");
  expect(xtendRoute("https://x.com/maker_two/media")).toBe("/u/maker_two?tab=media");
  expect(xtendRoute("https://x.com/maker_two/highlights")).toBe("/u/maker_two?tab=highlights");
  expect(xtendRoute("https://x.com/maker_two/followers")).toBe("/u/maker_two/people?tab=followers");
  expect(xtendRoute("https://x.com/maker_two/following")).toBe("/u/maker_two/people?tab=following");
  expect(xtendRoute("https://x.com/maker_two/verified_followers")).toBe(
    "/u/maker_two/people?tab=verified_followers",
  );
  // Lists, bookmarks and X's top-level pages.
  expect(xtendRoute("https://x.com/i/lists/1500000000000000001")).toBe(
    "/lists/1500000000000000001",
  );
  expect(xtendRoute("https://x.com/i/lists/15/members")).toBe("/lists/15/people?of=members");
  expect(xtendRoute("https://x.com/i/lists/15/followers")).toBe("/lists/15/people?of=followers");
  expect(xtendRoute("https://x.com/i/bookmarks")).toBe("/bookmarks");
  expect(xtendRoute("https://x.com/i/bookmarks/1700000000000000001")).toBe(
    "/bookmarks?folder=1700000000000000001",
  );
  expect(xtendRoute("https://x.com/home")).toBe("/home");
  expect(xtendRoute("https://x.com/explore")).toBe("/explore");
  expect(xtendRoute("https://x.com/explore/tabs/for_you")).toBe("/explore");
  expect(xtendRoute("https://x.com/notifications")).toBe("/notifications");
  expect(xtendRoute("https://x.com/notifications/mentions")).toBe("/notifications?tab=mentions");
  expect(xtendRoute("https://x.com/notifications/verified")).toBe("/notifications");
  expect(xtendRoute("https://x.com/search?q=xtend&f=live")).toBe("/search?q=xtend&f=latest");
  expect(xtendRoute("https://x.com/hashtag/buildinpublic?src=hashtag_click")).toBe(
    "/search?q=%23buildinpublic",
  );
  expect(xtendRoute("https://x.com/messages")).toBe("/chat");
  expect(xtendRoute("https://x.com/i/chat/requests")).toBe("/chat?tab=requests");
  expect(xtendRoute("https://x.com/i/grok")).toBe("/grok");
  // X's own pages Xtend does not draw, and other sites, open in the browser.
  expect(xtendRoute("https://x.com/i/spaces/1")).toBeNull();
  expect(xtendRoute("https://x.com/explore/tabs/sports")).toBeNull();
  expect(xtendRoute("https://x.com/settings")).toBeNull();
  expect(xtendRoute("https://x.com/maker_two/lists")).toBeNull();
  expect(xtendRoute("https://x.com/i/chat/1-2")).toBeNull();
  expect(xtendRoute("https://example.com/page")).toBeNull();
  expect(xtendRoute("not a url")).toBeNull();
});

it("opens an x.com Space link in X's Space dock, as X does", () => {
  expect(xtendSpace("https://x.com/i/spaces/1AbCdEfGhIjKl?s=20")).toBe("1AbCdEfGhIjKl");
  expect(xtendSpace("https://twitter.com/i/spaces/1AbCdEfGhIjKl/peek")).toBe("1AbCdEfGhIjKl");
  expect(xtendSpace("https://x.com/i/spaces/<script>")).toBeNull();
  expect(xtendSpace("https://x.com/i/lists/15")).toBeNull();
});
