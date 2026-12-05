import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import type { EngineBatch, EngineGame, EnginePost } from "@xtend/contracts";
import { useEffect } from "react";
import { expect, it } from "vite-plus/test";

import { installFakeBridge } from "../../../test/fakeBridge";
import { render } from "../../../test/render";
import { Route as GameRoute } from "../../routes/nba.game.$id";
import { markXReady, registerXWebview, xGo, type XWebview } from "../../state/x";
import { EngineSync } from "./EngineSync";
import { TeamSchedule } from "./Sports";
import { synth } from "./engineFixtures";

const batch = (op: string, extra: Partial<EngineBatch>): EngineBatch => ({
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
  ...extra,
});

const team = (abbreviation: string, points: number | null, extra = {}) => ({
  abbreviation,
  name: `${abbreviation} team`,
  points,
  timeouts: null,
  bonus: null,
  ...extra,
});
const game = (gameId: string, extra: Partial<EngineGame> = {}): EngineGame => ({
  gameId,
  status: "COMPLETED",
  startsAt: "2026-11-01T12:00:00.000Z",
  away: team("LAL", 132),
  home: team("UTA", 123),
  period: null,
  periodType: null,
  clock: null,
  halftime: false,
  lastPlay: null,
  lineScore: null,
  boxScore: null,
  venue: null,
  broadcasts: null,
  watchUrl: null,
  odds: null,
  ...extra,
});
const live = game("52", {
  status: "IN_PROGRESS",
  away: team("TOR", 82, { timeouts: 3, bonus: true }),
  home: team("LAL", 104, { timeouts: 5, bonus: false }),
  period: 3,
  periodType: "QUARTER",
  clock: "00:00",
  lastPlay: { kind: "REBOUND", description: "Raptors offensive rebound" },
});
// Midday UTC: the same day wherever the test runs.
const later = game("53", {
  status: "SCHEDULED",
  startsAt: "2026-11-03T12:00:00.000Z",
  away: team("MIA", null),
  home: team("LAL", null),
});

const post = (postId: string, text: string): EnginePost => ({
  postId,
  author: { userId: "1", handle: "fan", name: "Fan", followers: 10, verified: false },
  text,
  createdAt: "2026-11-02T03:00:00.000Z",
  isReply: false,
  isRepost: false,
  isPromoted: false,
  hasMedia: false,
  hasLink: false,
  metrics: { views: 10, likes: 1, reposts: 0, replies: 0, quotes: 0, bookmarks: 0 },
  avatarUrl: null,
  media: [],
  quotedId: null,
  replyToId: null,
  replyingTo: [],
  entities: { urls: [], mentions: [], hashtags: [], cashtags: [] },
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
});

it("draws a team's schedule in X's card forms, and nothing for an account X gives none", async () => {
  const bridge = installFakeBridge();
  await using screen = await render(
    <>
      <EngineSync />
      <TeamSchedule userId="20" />
      <TeamSchedule userId="21" />
    </>,
    { service: {} },
  );
  bridge.emitEngine(batch("UserSportsProfile", { key: "20", games: [game("51"), live, later] }));
  const cards = screen.getByRole("link");
  await expect
    .poll(() => cards.elements().map((c) => c.textContent))
    .toEqual([
      "FinalLAL132UTA123",
      "LIVEQ3 00:00TOR82LAL104",
      expect.stringMatching(/^Nov 3\d{1,2}:\d{2}\s[AP]MMIALAL$/),
    ]);
  expect(cards.elements().map((c) => c.getAttribute("href"))).toEqual([
    "/nba/game/51",
    "/nba/game/52",
    "/nba/game/53",
  ]);
  // One carousel: the other account has no schedule.
  expect(screen.getByRole("region", { name: "Schedule" }).elements()).toHaveLength(1);
});

it("opens a game with the day's strip and X's header, and Latest presses X's own tab for its own list", async () => {
  const bridge = installFakeBridge();
  const scripts: Array<string> = [];
  // X's page follows X's router, as the engine's moves drive it.
  let url = "https://x.com/home";
  registerXWebview({
    executeJavaScript: (code: string) => {
      scripts.push(code);
      const to = /pushState\(null, "", "([^"]+)"\)/.exec(code)?.[1];
      if (to !== undefined) url = `https://x.com${to}`;
      return Promise.resolve(true);
    },
    getURL: () => url,
    loadURL: () => Promise.resolve(),
  } as unknown as XWebview);
  markXReady();
  // The real screen, under a router that holds its route.
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/nba/game/$id",
        validateSearch: GameRoute.options.validateSearch,
        component: GameRoute.options.component!,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/nba/game/52"] }),
  });
  try {
    await using screen = await render(
      <div style={{ height: 800, display: "flex" }}>
        <EngineSync />
        <RouterProvider router={router} />
      </div>,
      { router: false, service: {} },
    );
    // X answers for the game once the screen has moved the engine there.
    await expect.poll(() => url).toBe("https://x.com/i/nba/game/52");
    bridge.emitEngine(batch("NBASchedule", { games: [game("51"), live] }));
    bridge.emitEngine(batch("NBAGameHydrate", { key: "52", games: [live] }));
    bridge.emitEngine(
      batch("SportsGameTopTimeline", { key: "52", posts: [post("61", "Top take")], order: ["61"] }),
    );
    const strip = screen.getByRole("navigation", { name: "Today's games" });
    await expect.element(strip.getByRole("link", { name: "LAL Final 132-123 UTA" })).toBeVisible();
    await expect
      .element(strip.getByRole("link", { name: "TOR Q3 LAL" }))
      .toHaveAttribute("aria-current", "page");
    const header = screen.getByRole("heading", { name: "TOR @ LAL" });
    await expect.element(header).toBeVisible();
    await expect.element(screen.getByText("3 of 7 timeouts remaining · Bonus")).toBeVisible();
    await expect.element(screen.getByText("5 of 7 timeouts remaining")).toBeVisible();
    await expect.element(screen.getByText("Raptors offensive rebound")).toBeVisible();
    await expect.element(screen.getByText("Top take")).toBeVisible();

    await screen.getByRole("tab", { name: "Latest" }).click();
    // X's tab is pressed in place on the game's own page.
    await expect
      .poll(() => scripts.some((s) => s.includes("/i/nba/game/52") && s.includes('"Latest"')))
      .toBe(true);
    await expect.element(screen.getByText("Loading the game from X.")).toBeVisible();
    bridge.emitEngine(
      batch("SportsGameLatestTimeline", {
        key: "52",
        posts: [post("62", "Latest take")],
        order: ["62"],
      }),
    );
    await expect.element(screen.getByText("Latest take")).toBeVisible();
    expect(screen.getByText("Top take").elements()).toHaveLength(0);
  } finally {
    registerXWebview(null);
  }
});

it("takes the engine off a game the user left for a screen that moves it nowhere, and leaves it to one that does", async () => {
  installFakeBridge();
  const scripts: Array<string> = [];
  registerXWebview({
    executeJavaScript: (code: string) => (scripts.push(code), Promise.resolve(true)),
    getURL: () => "https://x.com/i/nba/game/52",
    loadURL: () => Promise.resolve(),
  } as unknown as XWebview);
  markXReady();
  const panel = localStorage.getItem("xtend:x-panel-open");
  localStorage.setItem("xtend:x-panel-open", "false");
  // A screen that moves the engine itself, as Xtend's X screens do, and one that does not.
  function Explore() {
    useEffect(() => void xGo("https://x.com/explore"), []);
    return null;
  }
  const root = createRootRoute();
  const route = (path: string, component: () => null) =>
    createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/nba/game/$id",
        validateSearch: GameRoute.options.validateSearch,
        component: GameRoute.options.component!,
      }),
      route("/explore", Explore),
      route("/settings", () => null),
    ]),
    history: createMemoryHistory({ initialEntries: ["/nba/game/52"] }),
  });
  const parked = () => scripts.some((s) => s.includes('pushState(null, "", "/home")'));
  try {
    await using screen = await render(<RouterProvider router={router} />, {
      router: false,
      service: {},
    });
    const game = screen.getByRole("heading", { name: "Game" });
    await expect.element(game).toBeVisible();
    router.history.push("/explore");
    await expect.poll(() => scripts.some((s) => s.includes('"/explore"'))).toBe(true);
    expect(parked()).toBe(false);
    await router.navigate({ to: "/nba/game/$id", params: { id: "52" } });
    await expect.element(game).toBeVisible();
    router.history.push("/settings");
    await expect.poll(parked).toBe(true);
  } finally {
    registerXWebview(null);
    if (panel === null) localStorage.removeItem("xtend:x-panel-open");
    else localStorage.setItem("xtend:x-panel-open", panel);
  }
});

it("presses a finished game's Latest at once in place, once X answered for it before any pick", async () => {
  const bridge = installFakeBridge();
  const scripts: Array<string> = [];
  // The engine already shows the game (the user opened it in X's panel), so nothing moves it.
  registerXWebview({
    executeJavaScript: (code: string) => (scripts.push(code), Promise.resolve(true)),
    getURL: () => "https://x.com/i/nba/game/53",
    loadURL: () => Promise.resolve(),
  } as unknown as XWebview);
  markXReady();
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/nba/game/$id",
        validateSearch: GameRoute.options.validateSearch,
        component: GameRoute.options.component!,
      }),
      createRoute({ getParentRoute: () => root, path: "/settings", component: () => null }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/settings"] }),
  });
  try {
    await using screen = await render(
      <div style={{ height: 800, display: "flex" }}>
        <EngineSync />
        <RouterProvider router={router} />
      </div>,
      { router: false, service: {} },
    );
    // A finished game: X answers once and sends nothing more.
    bridge.emitEngine(batch("NBAGameHydrate", { key: "53", games: [later] }));
    router.history.push("/nba/game/53");
    await expect.element(screen.getByRole("tab", { name: "Latest" })).toBeVisible();
    await screen.getByRole("tab", { name: "Latest" }).click();
    await expect
      .poll(() => scripts.some((s) => s.includes("/i/nba/game/53") && s.includes('"Latest"')))
      .toBe(true);
  } finally {
    registerXWebview(null);
  }
});

it("draws X's Stats and Odds tabs from the game's own calls, pressing nothing on X's page, and drops Odds once the game is over", async () => {
  const bridge = installFakeBridge();
  const scripts: Array<string> = [];
  registerXWebview({
    executeJavaScript: (code: string) => (scripts.push(code), Promise.resolve(true)),
    getURL: () => "https://x.com/i/nba/game/52",
    loadURL: () => Promise.resolve(),
  } as unknown as XWebview);
  markXReady();
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/nba/game/$id",
        validateSearch: GameRoute.options.validateSearch,
        component: GameRoute.options.component!,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/nba/game/52"] }),
  });
  const player = (
    playerId: string,
    name: string,
    starter: boolean,
    stats: Record<string, number | string> | null,
  ) => ({ playerId, name, position: "G", jersey: "7", starter, played: stats !== null, stats });
  const detail: Partial<EngineGame> = {
    lineScore: [
      { period: 2, periodType: "QUARTER", away: 30, home: 38 },
      { period: 1, periodType: "QUARTER", away: 28, home: 35 },
    ],
    boxScore: {
      away: {
        players: [
          player("1", "Dario Vela", true, {
            minutes: "27:40",
            points: 21,
            rebounds: 4,
            assists: 7,
            field_goals_made: 8,
            field_goals_att: 15,
            plus_minus: -6,
          }),
          player("2", "Kofi Mensah", true, { minutes: "25:12", points: 14, rebounds: 9 }),
          player("3", "Ines Okafor", false, null),
        ],
        team: { field_goals_made: 31, field_goals_att: 74, rebounds: 37, assists: 18 },
      },
      home: {
        players: [player("4", "Theo Varga", true, { minutes: "26:30", points: 27, assists: 9 })],
        team: { field_goals_made: 40, field_goals_att: 79, rebounds: 45, assists: 27 },
      },
    },
    venue: { name: "Harbor Arena", city: "Harbor City" },
    broadcasts: ["Harbor Sports Net"],
    watchUrl: "https://watch.example.com/52",
  };
  const odds = {
    away: {
      spread: { title: "+21.5", subTitle: "-110" },
      total: { title: "O 224.5", subTitle: "-112" },
      moneyLine: { title: "+1600", subTitle: null },
    },
    home: null,
    url: "https://sportsbook.example.com/52",
  };
  try {
    await using screen = await render(
      <div style={{ height: 800, display: "flex" }}>
        <EngineSync />
        <RouterProvider router={router} />
      </div>,
      { router: false, service: {} },
    );
    bridge.emitEngine(batch("NBAGameHydrate", { key: "52", games: [{ ...live, ...detail }] }));
    // X's odds call says nothing of the game but its odds.
    const none = { abbreviation: null, name: null, points: null, timeouts: null, bonus: null };
    const oddsOnly = game("52", { status: null, startsAt: null, away: none, home: none, odds });
    bridge.emitEngine(
      batch("NBAGameOdds", { key: "52", games: [{ ...oddsOnly, halftime: null }] }),
    );
    await screen.getByRole("tab", { name: "Stats" }).click();
    // The line score: the quarters X sent in order, the rest dashed, then the score.
    const lines = screen.getByRole("table").first();
    await expect
      .poll(() => lines.elements()[0]?.textContent)
      .toBe("Team1234TTOR team2830--82LAL team3538--104");
    await expect.element(screen.getByText("41.9% (31/74)")).toBeVisible();
    // The box score opens on the away side: its starters, its bench dashed, its Team row.
    await expect.element(screen.getByRole("rowheader", { name: "Dario Vela, G" })).toBeVisible();
    const benched = screen.getByRole("row", { name: /Ines Okafor/ });
    await expect.element(benched).toHaveTextContent("Ines Okafor, G––––––––––––––");
    await expect
      .element(screen.getByRole("row", { name: /^Team –/ }))
      .toHaveTextContent("Team–8231-74––3718–––––––");
    await screen.getByRole("radio", { name: "LAL" }).click();
    await expect.element(screen.getByRole("rowheader", { name: "Theo Varga, G" })).toBeVisible();
    // Game leaders as X picks them from the box score.
    await expect
      .element(screen.getByRole("listitem", { name: "Points" }))
      .toHaveTextContent("Dario Vela21 PTSTheo Varga27 PTS");
    await expect.element(screen.getByText("Harbor Arena · Harbor City")).toBeVisible();
    await expect.element(screen.getByText("Harbor Sports Net")).toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "Watch live" }))
      .toHaveAttribute("href", "https://watch.example.com/52");
    await expect
      .element(screen.getByRole("link", { name: "Watch", exact: true }))
      .toHaveAttribute("href", "https://watch.example.com/52");

    await screen.getByRole("tab", { name: "Odds" }).click();
    await expect.element(screen.getByText("Odds by BetMGM")).toBeVisible();
    await expect
      .element(screen.getByRole("row", { name: /TOR team/ }))
      .toHaveTextContent("TOR team+21.5-110O 224.5-112+1600");
    // Stats and Odds are read, not pressed: X's own tabs are left alone.
    expect(scripts.some((s) => s.includes('"Stats"') || s.includes('"Odds"'))).toBe(false);

    // Final: X drops its Odds tab, and the page goes back to Top.
    bridge.emitEngine(
      batch("NBALiveGame", {
        key: "52",
        games: [{ ...game("52"), away: team("TOR", 110), home: team("LAL", 120) }],
      }),
    );
    await expect
      .element(screen.getByRole("tab", { name: "Top" }))
      .toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Odds" }).elements()).toHaveLength(0);
    expect(screen.getByRole("link", { name: "Watch", exact: true }).elements()).toHaveLength(0);
  } finally {
    registerXWebview(null);
  }
});

it("keeps the Game tab selected when an NBA matchup tips off and swaps to live stats", async () => {
  const bridge = installFakeBridge();
  const id = "900000500005";
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/nba/game/$id",
        validateSearch: GameRoute.options.validateSearch,
        component: GameRoute.options.component!,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [`/nba/game/${id}?tab=stats`] }),
  });
  const fixtures = synth().sports!.batches;
  const hydrate = fixtures.find((b) => b.op === "NBAGameHydrate" && b.key === id)!;
  const matchup = fixtures.find((b) => b.op === "NBAMatchup")!;
  await using screen = await render(
    <div style={{ height: 800, display: "flex" }}>
      <EngineSync />
      <RouterProvider router={router} />
    </div>,
    { router: false, service: {} },
  );
  bridge.emitEngine(hydrate);
  bridge.emitEngine(matchup);
  await expect
    .element(screen.getByRole("tab", { name: "Game", exact: true }))
    .toHaveAttribute("aria-selected", "true");
  await expect.element(screen.getByRole("heading", { name: "Season stats" })).toBeVisible();
  bridge.emitEngine(
    batch("NBALiveGame", {
      key: id,
      games: [{ ...live, gameId: id }],
    }),
  );
  await expect
    .element(screen.getByRole("tab", { name: "Stats", exact: true }))
    .toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("heading", { name: "Season stats" }).elements()).toHaveLength(0);
});
