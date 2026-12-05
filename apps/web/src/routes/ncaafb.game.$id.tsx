import { createFileRoute, notFound } from "@tanstack/react-router";

import { FootballGameStats, FootballSituation } from "../components/xnative/FootballGameStats";
import { LeagueGame } from "../components/xnative/LeagueGame";

function NcaafbGame() {
  const { id } = Route.useParams();
  const { tab } = Route.useSearch();
  return (
    <LeagueGame
      id={id}
      league="ncaafb"
      tab={tab}
      Stats={FootballGameStats}
      Context={FootballSituation}
    />
  );
}

export const Route = createFileRoute("/ncaafb/game/$id")({
  params: {
    parse: ({ id }) => {
      if (!/^\d{1,25}$/.test(id)) throw notFound();
      return { id };
    },
  },
  validateSearch: (search: Record<string, unknown>): { tab: "top" | "stats" | "odds" } => ({
    tab: search.tab === "stats" || search.tab === "odds" ? search.tab : "top",
  }),
  component: NcaafbGame,
});
