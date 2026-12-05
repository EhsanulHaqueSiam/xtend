import { createFileRoute, notFound } from "@tanstack/react-router";

import { LeagueGame } from "../components/xnative/LeagueGame";
import { SoccerGameStats } from "../components/xnative/SoccerGameStats";

function EplGame() {
  const { id } = Route.useParams();
  const { tab } = Route.useSearch();
  return <LeagueGame id={id} league="epl" tab={tab} Stats={SoccerGameStats} />;
}

export const Route = createFileRoute("/epl/game/$id")({
  params: {
    parse: ({ id }) => {
      if (!/^\d{1,25}$/.test(id)) throw notFound();
      return { id };
    },
  },
  validateSearch: (search: Record<string, unknown>): { tab: "top" | "stats" | "odds" } => ({
    tab: search.tab === "stats" || search.tab === "odds" ? search.tab : "top",
  }),
  component: EplGame,
});
