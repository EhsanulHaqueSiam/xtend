import { useAtom, useAtomValue } from "@effect/atom-react";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef } from "react";

import { GameOdds, GamePregame, GameStats } from "../components/xnative/GameDetail";
import { GameHeader, phase, ScoreStrip } from "../components/xnative/Sports";
import { Timeline } from "../components/xnative/Timeline";
import { XColumn, XTabs, XTitle } from "../components/xnative/XColumn";
import { XEmpty } from "../components/xnative/XRows";
import { isElectron } from "../env";
import { engineAtom, gameSurface, nbaPregame } from "../state/engine";
import { isXRoute, xGo, xLeave, xNavigate, xPanelOpenAtom, xPickGameTab } from "../state/x";

// X's tabs, switched in place on one URL, Odds only while X offers it. Xtend draws Top, Latest,
// Stats and Odds; the rest open X's page.
const TABS = [
  { id: "top", label: "Top" },
  { id: "latest", label: "Latest" },
  { id: "highlights", label: "Highlights" },
  { id: "stats", label: "Stats" },
  { id: "plays", label: "Plays" },
  { id: "chat", label: "Chat" },
  { id: "odds", label: "Odds" },
] as const;
const DRAWN = ["latest", "stats", "odds"] as const;
type Drawn = (typeof DRAWN)[number];
const isDrawn = (tab: unknown): tab is Drawn => DRAWN.some((d) => d === tab);

/**
 * An NBA game, drawn by Xtend from the engine on x.com/i/nba/game/<id>: the day's score strip, X's
 * header (teams, scores, clock, timeouts, the last play), then the open tab: the posts of X's Top
 * or Latest, which the engine presses in place on X's page, or X's Stats or Odds, read from the
 * calls X's page made for the game. Those two press nothing.
 */
function GameScreen() {
  const { id } = Route.useParams();
  const asked = Route.useSearch().tab;
  const latest = asked === "latest";
  const navigate = useNavigate();
  const router = useRouter();
  const engine = useAtomValue(engineAtom);
  const [panelOpen, setPanel] = useAtom(xPanelOpenAtom);
  const game = engine.games.get(id);
  const when = game === undefined ? null : phase(game);
  // X offers its Odds tab while it has odds for the game and the game is not over.
  const odds = game?.odds != null && when !== "final";
  // X drops its Odds tab once the game is over; a saved link to it opens Top.
  const open = asked === "odds" && !odds ? undefined : asked;
  const url = `https://x.com/i/nba/game/${id}`;
  const tab = latest ? "Latest" : "Top";
  // The teams X's score hero names when X serves this game from its cache; by value, so a new
  // score does not pick the tab again.
  const [awayName, awayAbbr, homeName, homeAbbr] = [
    game?.away.name ?? null,
    game?.away.abbreviation ?? null,
    game?.home.name ?? null,
    game?.home.abbreviation ?? null,
  ];
  const sides = useMemo(
    () =>
      awayName === null && awayAbbr === null
        ? undefined
        : {
            away: { name: awayName, abbreviation: awayAbbr },
            home: { name: homeName, abbreviation: homeAbbr },
          },
    [awayName, awayAbbr, homeName, homeAbbr],
  );
  // Leaving the game or its tab ends a tab pick still waiting on X's load.
  const live = useRef(new AbortController());
  const pick = useCallback(
    (loaded: Promise<unknown>) => void xPickGameTab(id, tab, loaded, live.current.signal, sides),
    [id, tab, sides],
  );
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- moves the engine (the session view) to this game's X page and picks X's tab there while it is open.
  useEffect(() => {
    live.current = new AbortController();
    pick(xGo(url));
    const mine = live.current;
    return () => mine.abort();
  }, [url, pick]);
  // Leaving for a screen that moves the engine nowhere (Analyze, Settings) takes it off the game,
  // so X stops re-polling a live game nobody sees; X's own page in view (the panel, /x) keeps it.
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- parks the engine (the session view) when the user leaves this game's screen.
  useEffect(
    () => () => {
      const where = () => router.state.location.pathname;
      xLeave(
        `/i/nba/game/${id}`,
        () => panelOpen || isXRoute(where()) || where() === `/nba/game/${id}`,
      );
    },
    [id, panelOpen, router],
  );
  // ⌘R and "Load again": X's page in full, since X's router does nothing on the page it shows.
  const reload = () => pick(xNavigate(url));
  // X's own page with its tabs, beside the tool; a browser opens it in a tab.
  const openOnX = () =>
    isElectron ? setPanel(true) : void window.open(url, "_blank", "noreferrer");

  const teams =
    game?.away.abbreviation == null || game.home.abbreviation == null
      ? "Game"
      : `${game.away.abbreviation} @ ${game.home.abbreviation}`;
  // X's Watch, in its top bar while the game is on and X links somewhere to watch it.
  const watch = when === "live" ? (game?.watchUrl ?? null) : null;
  const pill =
    "rounded-full px-3 py-1 text-[15px] font-bold transition-colors duration-150 hover:bg-white/10";
  const header = (
    <XTitle
      title={teams}
      onBack={() => router.history.back()}
      actions={
        <>
          {watch === null ? null : (
            <a href={watch} target="_blank" rel="noreferrer" className={pill}>
              Watch
            </a>
          )}
          {/* X's league page: its schedule, standings and stat leaders. */}
          <Link to="/nba" search={{ tab: "games" }} className={pill}>
            NBA
          </Link>
        </>
      }
    />
  );
  const top = (
    <div data-x="game-page">
      <ScoreStrip gameId={id} />
      {game === undefined ? null : <GameHeader game={game} />}
      <div className="border-b border-border">
        <XTabs
          label="Game"
          // Before tip-off X calls its Stats tab "Game".
          tabs={TABS.filter((t) => t.id !== "odds" || odds).map((t) =>
            t.id === "stats" && when === "upcoming" ? { ...t, label: "Game" } : t,
          )}
          value={open ?? "top"}
          onChange={(next) =>
            next === "top" || isDrawn(next)
              ? void navigate({
                  to: "/nba/game/$id",
                  params: { id },
                  search: next === "top" ? {} : { tab: next },
                  replace: true,
                })
              : openOnX()
          }
        />
      </div>
    </div>
  );
  if (open === "stats" || open === "odds")
    return (
      <XColumn header={header}>
        {top}
        {game === undefined ? (
          <XEmpty empty="Loading the game from X." onReopen={reload} />
        ) : open === "stats" && when === "upcoming" ? (
          <GamePregame key={id} game={game} matchup={nbaPregame(engine, game)} />
        ) : open === "stats" ? (
          <GameStats game={game} />
        ) : (
          <GameOdds game={game} />
        )}
      </XColumn>
    );
  return (
    <Timeline
      surface={gameSurface(id, tab)}
      keepPlace
      header={header}
      top={top}
      empty="Loading the game from X."
      onReopen={reload}
    />
  );
}

export const Route = createFileRoute("/nba/game/$id")({
  // Top is the default, so a link to a game needs no tab.
  validateSearch: (s: Record<string, unknown>): { tab?: Drawn } =>
    isDrawn(s.tab) ? { tab: s.tab } : {},
  component: GameScreen,
});
