import { useAtom, useAtomValue } from "@effect/atom-react";
import { useNavigate, useRouter } from "@tanstack/react-router";
import type { EngineGame } from "@xtend/contracts";
import { type ComponentType, useEffect } from "react";

import { GameInfo, GameOdds } from "./GameDetail";
import { GameHeader, phase, ScoreStrip } from "./Sports";
import { Timeline } from "./Timeline";
import { XColumn, XTabs, XTitle } from "./XColumn";
import { XEmpty } from "./XRows";
import { isElectron } from "../../env";
import { engineAtom, gameKey, gameSurface } from "../../state/engine";
import { isXRoute, xGo, xLeave, xNavigate, xPanelOpenAtom } from "../../state/x";

const tabs = [
  { id: "top", label: "Top" },
  { id: "latest", label: "Latest" },
  { id: "highlights", label: "Highlights" },
  { id: "stats", label: "Stats" },
  { id: "plays", label: "Plays" },
  { id: "chat", label: "Chat" },
  { id: "odds", label: "Odds" },
] as const;

/** X's word for the start, in its "Stats available at …" line before the game. */
const START: Record<NonNullable<EngineGame["league"]>, string> = {
  nhl: "puck drop",
  mlb: "first pitch",
  epl: "kickoff",
  nfl: "kickoff",
  ncaafb: "kickoff",
};

/** A league's game page: X's header and tabs, with the league's own Stats and live context. */
export function LeagueGame({
  Context,
  id,
  league,
  Stats,
  tab,
}: {
  readonly Context?: ComponentType<{ readonly game: EngineGame }>;
  readonly id: string;
  readonly league: NonNullable<EngineGame["league"]>;
  readonly Stats: ComponentType<{ readonly game: EngineGame }>;
  readonly tab: "top" | "stats" | "odds";
}) {
  const engine = useAtomValue(engineAtom);
  const [panelOpen, setPanel] = useAtom(xPanelOpenAtom);
  const navigate = useNavigate();
  const router = useRouter();
  const path = `/i/${league}/game/${id}`;
  const url = `https://x.com${path}`;
  const game = engine.games.get(gameKey(id, league));
  const when = game === undefined ? null : phase(game);
  const hasOdds = game?.odds != null && when !== "final";
  const selected = tab === "odds" && !hasOdds ? "top" : tab;

  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- moves the parked session view to the game while its native page is open.
  useEffect(() => void xGo(url), [url]);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- parks the session view when leaving a game and no other screen needs it.
  useEffect(
    () => () =>
      xLeave(path, () => {
        const current = router.state.location.pathname;
        return panelOpen || isXRoute(current) || current === `/${league}/game/${id}`;
      }),
    [id, league, panelOpen, path, router],
  );

  const reopen = () => void xNavigate(url);
  const openOnX = () => {
    if (isElectron) {
      void xGo(url);
      setPanel(true);
    } else window.open(url, "_blank", "noreferrer");
  };
  const header = (
    <XTitle
      title={
        game?.away.abbreviation && game.home.abbreviation
          ? `${game.away.abbreviation} @ ${game.home.abbreviation}`
          : `${league.toUpperCase()} game`
      }
      onBack={() => router.history.back()}
      actions={
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="cursor-pointer px-3 py-1 text-[14px] font-bold hover:underline"
          onClick={(event) => {
            if (!isElectron || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
              return;
            event.preventDefault();
            openOnX();
          }}
        >
          Open on X
        </a>
      }
    />
  );
  const top = (
    <>
      <ScoreStrip gameId={id} league={league} />
      {game === undefined ? null : <GameHeader game={game} />}
      {game !== undefined && Context !== undefined ? <Context game={game} /> : null}
      <div className="border-b border-border">
        <XTabs
          label="Game"
          tabs={tabs
            .filter((t) => t.id !== "odds" || hasOdds)
            .map((t) => (t.id === "stats" && when === "upcoming" ? { ...t, label: "Game" } : t))}
          value={selected}
          onChange={(next) => {
            if (next === "top" || next === "stats" || next === "odds")
              void navigate({
                to: `/${league}/game/$id`,
                params: { id },
                search: { tab: next },
                replace: true,
              });
            else openOnX();
          }}
        />
      </div>
    </>
  );
  const empty = isElectron
    ? "Loading the game from X."
    : "Open Xtend on desktop to load the game from X.";
  if (selected === "top")
    return (
      <Timeline
        surface={gameSurface(id, "Top")}
        header={header}
        top={top}
        empty={empty}
        onReopen={reopen}
      />
    );
  return (
    <XColumn header={header}>
      {top}
      {game === undefined ? (
        <XEmpty empty={empty} onReopen={reopen} />
      ) : selected === "odds" ? (
        <GameOdds game={game} />
      ) : when === "upcoming" ? (
        <>
          <GameInfo game={game} />
          <p className="px-4 py-8 text-center text-[15px] text-muted-foreground">
            Stats available at {START[league]}
          </p>
        </>
      ) : (
        <Stats key={id} game={game} />
      )}
    </XColumn>
  );
}
