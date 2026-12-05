import { expect, it } from "vite-plus/test";

import { xtendRoute } from "./RichText";

it("opens x.com posts, Articles, profiles, searches, the Follow page and Communities in Xtend's own screens, and everything else outside", () => {
  expect(xtendRoute("https://x.com/rauchg/status/123?s=20")).toBe("/post/123?h=rauchg");
  expect(xtendRoute("https://x.com/rauchg/article/124")).toBe("/article/124?h=rauchg");
  expect(xtendRoute("https://twitter.com/levelsio")).toBe("/u/levelsio");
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
  // X's own pages Xtend does not draw, and other sites, open in the browser.
  expect(xtendRoute("https://x.com/i/spaces/1")).toBeNull();
  expect(xtendRoute("https://x.com/home")).toBeNull();
  expect(xtendRoute("https://levels.io/vps")).toBeNull();
  expect(xtendRoute("not a url")).toBeNull();
});
