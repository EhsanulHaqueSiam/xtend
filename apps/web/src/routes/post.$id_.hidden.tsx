import { useAtomValue } from "@effect/atom-react";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect } from "react";

import { Timeline } from "../components/xnative/Timeline";
import { XTitle } from "../components/xnative/XColumn";
import { engineAtom, hiddenSurface } from "../state/engine";
import { xGo, xNavigate } from "../state/x";

/** The replies a post's author hid, as X's Hidden replies page lists them. */
function HiddenRepliesScreen() {
  const { id } = Route.useParams();
  const { h } = Route.useSearch();
  const router = useRouter();
  const engine = useAtomValue(engineAtom);
  const surface = hiddenSurface(id);
  const url = `https://x.com/${h}/status/${id}/hidden`;
  const open = useCallback(() => void xGo(url), [url]);
  // "Load again": a full load of the same page, since X's router does nothing on the page it shows.
  const reload = () => void xNavigate(url);

  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- moves the engine to X's Hidden replies page while it is open.
  useEffect(open, [open]);
  return (
    <Timeline
      surface={surface}
      header={<XTitle title="Hidden replies" onBack={() => router.history.back()} />}
      // X answered with none: the author hid no replies.
      empty={
        engine.cursors[surface] === undefined
          ? "Loading the hidden replies from X."
          : "No hidden replies."
      }
      onReopen={reload}
    />
  );
}

export const Route = createFileRoute("/post/$id_/hidden")({
  validateSearch: (s: Record<string, unknown>): { h: string } => ({
    h: typeof s.h === "string" ? s.h : "i",
  }),
  component: HiddenRepliesScreen,
});
