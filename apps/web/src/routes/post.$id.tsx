import { useAtomValue } from "@effect/atom-react";
import { createFileRoute, Link, Navigate, useRouter } from "@tanstack/react-router";
import type { EnginePost, EngineTombstone } from "@xtend/contracts";
import { ChevronRight } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { useShown } from "../components/xnative/PostParts";
import { PostRail } from "../components/xnative/PostRail";
import { ReplyComposer } from "../components/xnative/ReplyComposer";
import { REPLY_SORT, ReplySort } from "../components/xnative/ReplySort";
import { useOpenPost } from "../components/xnative/Timeline";
import { XColumn, XTitle } from "../components/xnative/XColumn";
import { TombstoneRow, XPostView } from "../components/xnative/XPostView";
import { XEmpty } from "../components/xnative/XRows";
import {
  at,
  engineAtom,
  postOn,
  postSurface,
  REPLY_SORTS,
  type ReplySort as Sort,
} from "../state/engine";
import { refreshScreen, xGo, xNavigate, xShowReplies, xSortReplies } from "../state/x";

type ThreadRow = EnginePost | EngineTombstone;

const isPost = (row: ThreadRow): row is EnginePost => "postId" in row;

function splitThread(
  rows: ReadonlyArray<ThreadRow>,
  id: string,
): {
  above: ReadonlyArray<ThreadRow>;
  focal: EnginePost | undefined;
  below: ReadonlyArray<ThreadRow>;
} {
  const index = rows.findIndex((row) => isPost(row) && row.postId === id);
  const focal = rows[index];
  return focal === undefined || !isPost(focal)
    ? { above: [], focal: undefined, below: [] }
    : { above: rows.slice(0, index), focal, below: rows.slice(index + 1) };
}

/** One post with the thread above it, joined by X's line, and the replies under it, the composer between. */
function PostScreen() {
  const { id } = Route.useParams();
  const { h, sort = "Relevance" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const engine = useAtomValue(engineAtom);
  const openPost = useOpenPost();
  const [viewed] = useShown(`post:${id}`);
  // X's page carries the reply order; each order's thread sits under its own key.
  const param = REPLY_SORT[sort].param;
  const url = `https://x.com/${h}/status/${id}${param === null ? "" : `?sort_replies=${param}`}`;
  // X's router, so a thread X still holds shows at once.
  const open = useCallback(() => void xGo(url), [url]);
  // "Load again": a full load of the same page, since X's router does nothing on the page it shows.
  const reload = () => void xNavigate(url);
  const surface = postSurface(id, sort);
  // The pick shows at once; X's page may still be drawing the post its sort sits under.
  const [picked, setPicked] = useState<Sort | null>(null);
  // X's own menu first, so the engine already shows the new order when the route asks for it.
  const sortBy = (next: Sort) => {
    setPicked(next);
    void xSortReplies(
      { postId: id, handle: h },
      REPLY_SORT[next],
      REPLY_SORTS.map((s) => REPLY_SORT[s].label),
    )
      .then((took) =>
        // Only once X took it, and while the user is still on this post: X's page may take seconds.
        took && router.state.location.pathname === `/post/${id}`
          ? navigate({
              search: { h, ...(next === "Relevance" ? {} : { sort: next }) },
              replace: true,
            })
          : undefined,
      )
      .finally(() => setPicked(null));
  };

  // The button pressed until X answers with its page, which takes the button away.
  const [showing, setShowing] = useState<string | null>(null);
  const showReplies = (cursor: string, label: string) => {
    setShowing(cursor);
    void xShowReplies(id, label).then((pressed) => pressed || setShowing(null));
  };

  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- moves the engine (the session view) to this screen's X page while it is open.
  useEffect(open, [open]);
  // A reply through the session left the engine on X's composer, so X's router brings the thread
  // back fresh, the reply already in place. One through the API left it here: load the thread again.
  const afterReply = () => void xGo(url).then((moved) => moved || refreshScreen());
  // X shows an edited post's newest version: its page moves there, its thread already with it.
  const notice = engine.tombstones.get(id);
  const newer = notice === undefined ? engine.latest.get(id) : undefined;
  if (newer !== undefined)
    return (
      <Navigate
        to="/post/$id"
        params={{ id: newer }}
        search={{ h, ...(sort === "Relevance" ? {} : { sort }) }}
        replace
      />
    );
  // The thread in X's order, X's rows in a post's place among it (a deleted post in the thread).
  const rows = at(engine.lists, surface).flatMap(
    (pid) => postOn(engine, surface, pid) ?? engine.tombstones.get(pid) ?? [],
  );
  const { above, focal: listed, below } = splitThread(rows, id);
  const focal = listed ?? engine.posts.get(id);
  const hidden = notice?.reveal != null && !viewed;
  const quoted = (pid: string | null) => (pid === null ? undefined : engine.posts.get(pid));
  const renderRow = (row: ThreadRow, threaded: boolean) =>
    isPost(row) ? (
      <XPostView
        key={row.postId}
        post={row}
        quoted={quoted(row.quotedId)}
        threaded={threaded}
        onOpen={openPost}
      />
    ) : (
      <TombstoneRow key={row.id} tombstone={row} />
    );
  return (
    <XColumn
      refresh={{ surfaces: [surface], load: reload }}
      header={<XTitle title="Post" onBack={() => router.history.back()} />}
      rail={<PostRail post={hidden ? undefined : focal} seen={engine.posts.values()} />}
    >
      {focal === undefined ? (
        notice === undefined ? (
          <XEmpty key={id} empty="Loading the post from X." onReopen={reload} />
        ) : (
          <TombstoneRow tombstone={notice} />
        )
      ) : (
        <>
          {above.map((row) => renderRow(row, true))}
          <XPostView
            key={focal.postId}
            post={focal}
            quoted={quoted(focal.quotedId)}
            focal
            under={
              <div className="flex items-center pt-2.5 empty:hidden">
                {/* Once X's first fetch of the thread is in: X drops a sort picked while it is out. */}
                {REPLY_SORTS.some((s) => at(engine.lists, postSurface(id, s)).length > 0) ? (
                  <ReplySort value={picked ?? sort} onChange={sortBy} />
                ) : null}
                {focal.metrics.quotes === 0 ? null : (
                  <Link
                    to="/post/$id/activity"
                    params={{ id }}
                    search={{ h, tab: "quotes" }}
                    className="ml-auto flex items-center text-[14px] text-[#71767b] hover:text-foreground"
                  >
                    View quotes
                    <ChevronRight className="size-4" />
                  </Link>
                )}
              </div>
            }
          />
          {hidden ? null : (
            <ReplyComposer
              post={focal}
              thread={above.filter(isPost).map((p) => p.text)}
              replies={below.filter(isPost)}
              onSent={afterReply}
            />
          )}
          {below.map((row) => renderRow(row, false))}
          {(engine.replyMore[surface] ?? []).map((m) => (
            <button
              key={m.cursor}
              type="button"
              disabled={showing === m.cursor}
              className="w-full cursor-pointer border-b border-border px-4 py-4 text-left text-[15px] text-[#1d9bf0] transition-colors duration-150 hover:bg-white/[0.03] disabled:cursor-default disabled:opacity-50"
              onClick={() => showReplies(m.cursor, m.label)}
            >
              {m.label}
            </button>
          ))}
        </>
      )}
    </XColumn>
  );
}

export const Route = createFileRoute("/post/$id")({
  // Relevance, X's default, stays out of the URL, so links that name only the handle keep working.
  validateSearch: (s: Record<string, unknown>): { h: string; sort?: Sort } => {
    const sort = REPLY_SORTS.find((r) => r === s.sort && r !== "Relevance");
    return { h: typeof s.h === "string" ? s.h : "i", ...(sort === undefined ? {} : { sort }) };
  },
  component: PostScreen,
});
