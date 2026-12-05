import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect } from "react";

import { EditHistory } from "../components/xnative/EditHistory";
import { XColumn, XTitle } from "../components/xnative/XColumn";
import { xGo, xNavigate } from "../state/x";

/** An edited post's versions, read from X's own Edit History page. */
function EditHistoryScreen() {
  const { id } = Route.useParams();
  const { h } = Route.useSearch();
  const router = useRouter();
  const url = `https://x.com/${h}/status/${id}/history`;
  const open = useCallback(() => void xGo(url), [url]);
  // "Load again": a full load of the same page, since X's router does nothing on the page it shows.
  const reload = () => void xNavigate(url);

  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- moves the engine to X's Edit History page for this post
  useEffect(open, [open]);
  return (
    <XColumn header={<XTitle title="Edit History" onBack={() => router.history.back()} />}>
      <EditHistory postId={id} onReopen={reload} />
    </XColumn>
  );
}

export const Route = createFileRoute("/post/$id_/history")({
  validateSearch: (s: Record<string, unknown>): { h: string } => ({
    h: typeof s.h === "string" ? s.h : "i",
  }),
  component: EditHistoryScreen,
});
