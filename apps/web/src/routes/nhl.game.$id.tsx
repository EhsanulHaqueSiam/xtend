import { useAtom, useAtomValue } from "@effect/atom-react";
import { createFileRoute, notFound, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

import { GameInfo, GameOdds } from "../components/xnative/GameDetail";
import { NhlGameStats } from "../components/xnative/NhlGameStats";
import { GameHeader, phase, ScoreStrip } from "../components/xnative/Sports";
import { Timeline } from "../components/xnative/Timeline";
import { XColumn, XTabs, XTitle } from "../components/xnative/XColumn";
import { XEmpty } from "../components/xnative/XRows";
import { isElectron } from "../env";
import { engineAtom, gameKey, gameSurface } from "../state/engine";
import { isXRoute, xGo, xLeave, xNavigate, xPanelOpenAtom } from "../state/x";

const tabs = [
  { id: "top", label: "Top" },
  { id: "latest", label: "Latest" },
  { id: "highlights", label: "Highlights" },
  { id: "stats", label: "Stats" },
  { id: "plays", label: "Plays" },
  { id: "chat", label: "Chat" },
  { id: "odds", label: "Odds" },
] as const;

function NhlGame() {
  const { id } = Route.useParams();
  const { tab } = Route.useSearch();
  const engine = useAtomValue(engineAtom);
  const [panelOpen, setPanel] = useAtom(xPanelOpenAtom);
  const navigate = useNavigate();
  const router = useRouter();
  const path = `/i/nhl/game/${id}`;
  const url = `https://x.com${path}`;
  const game = engine.games.get(gameKey(id, "nhl"));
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
        return panelOpen || isXRoute(current) || current === `/nhl/game/${id}`;
      }),
    [id, panelOpen, path, router],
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
          : "NHL game"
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
      <ScoreStrip gameId={id} league="nhl" />
      {game === undefined ? null : <GameHeader game={game} />}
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
                to: "/nhl/game/$id",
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
        <GameInfo game={game} />
      ) : (
        <NhlGameStats key={id} game={game} />
      )}
    </XColumn>
  );
}

export const Route = createFileRoute("/nhl/game/$id")({
  params: {
    parse: ({ id }) => {
      if (!/^\d{1,25}$/.test(id)) throw notFound();
      return { id };
    },
  },
  validateSearch: (search: Record<string, unknown>): { tab: "top" | "stats" | "odds" } => ({
    tab: search.tab === "stats" || search.tab === "odds" ? search.tab : "top",
  }),
  component: NhlGame,
});
