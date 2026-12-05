import { createFileRoute, notFound } from "@tanstack/react-router";

import { LeagueGame } from "../components/xnative/LeagueGame";
import { MlbGameStats, MlbSituation } from "../components/xnative/MlbGameStats";

function MlbGame() {
  const { id } = Route.useParams();
  const { tab } = Route.useSearch();
  return <LeagueGame id={id} league="mlb" tab={tab} Stats={MlbGameStats} Context={MlbSituation} />;
}

export const Route = createFileRoute("/mlb/game/$id")({
  params: {
    parse: ({ id }) => {
      if (!/^\d{1,25}$/.test(id)) throw notFound();
      return { id };
    },
  },
  validateSearch: (search: Record<string, unknown>): { tab: "top" | "stats" | "odds" } => ({
    tab: search.tab === "stats" || search.tab === "odds" ? search.tab : "top",
  }),
  component: MlbGame,
});
