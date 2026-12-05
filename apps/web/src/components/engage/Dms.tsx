import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import type { DmEvent } from "@xtend/contracts";
import * as Exit from "effect/Exit";
import { useEffect, useState } from "react";
import { TextMorph } from "torph/react";

import { isElectron } from "../../env";
import { fmtWhen } from "../../lib/time";
import { chatAtom, isChatPath, mergeChat, watchChat } from "../../state/chat";
import { dmsAtom } from "../../state/engage";
import { xPanelOpenAtom, xUrlAtom } from "../../state/x";
import { errorText } from "../analyze/ui";
import { PageHeader } from "../PageHeader";
import { Cost, Empty, Freshness, PageBody } from "../ui/layout";
import { ErrorLine, pill } from "./triage";

/** Whether the side panel shows X's Chat now, the only time Engage reads it. */
const chatBeside = (url: string, panelOpen: boolean) => {
  if (!isElectron || !panelOpen) return false;
  try {
    return isChatPath(new URL(url).pathname);
  } catch {
    return false;
  }
};

const row =
  "grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 border-b border-border px-6 py-2.5 text-[13px]";

/**
 * DMs, free first: the conversations X's Chat draws in the side panel, read only while the panel
 * shows it and as far as the user scrolls it there. One page of DM events through X's API is the
 * paid lane, run only for its priced button; when X's API fails, X's Chat stays.
 */
export function Dms() {
  const call = useAtomSet(dmsAtom, { mode: "promiseExit" });
  const [chat, setChat] = useAtom(chatAtom);
  const live = chatBeside(useAtomValue(xUrlAtom), useAtomValue(xPanelOpenAtom));
  const [quote, setQuote] = useState<number | null>(null);
  const [events, setEvents] = useState<ReadonlyArray<DmEvent> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- fetches the free DM quote from the service when the panel mounts.
  useEffect(() => {
    void call(false).then((exit) =>
      Exit.isSuccess(exit) ? setQuote(exit.value.quoteUsd) : setError(errorText(exit.cause)),
    );
  }, [call]);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- reads X's chat roots while the side panel shows X's Chat beside this section, and only then.
  useEffect(() => {
    if (!live) return;
    const stop = new AbortController();
    watchChat(stop.signal, (read) => setChat((s) => mergeChat(s, read)));
    return () => {
      stop.abort();
      setChat((s) => ({ ...s, locked: false, search: null }));
    };
  }, [live, setChat]);

  const load = async () => {
    setBusy(true);
    setError(null);
    const exit = await call(true);
    setBusy(false);
    if (Exit.isFailure(exit)) return setError(errorText(exit.cause));
    setEvents(exit.value.error === null ? exit.value.events : null);
    setError(exit.value.error);
  };

  const button = (label: string) => (
    <button
      type="button"
      className={pill}
      disabled={busy || quote === null}
      onClick={() => void load()}
    >
      <TextMorph duration={250}>{busy ? "Loading…" : label}</TextMorph>
      {quote === null ? <Cost label="…" /> : <Cost usd={quote} />}
    </button>
  );
  // X's API page once it answered; else X's Chat, whose inbox stays as read once the panel moves on.
  const view =
    events !== null
      ? ({ kind: "events", events } as const)
      : chat.locked
        ? ({ kind: "locked" } as const)
        : chat.inbox !== null
          ? ({ kind: "chats", rows: chat.inbox } as const)
          : ({ kind: "none" } as const);
  const emptyAction = (
    <div className="flex gap-1.5">
      {view.kind === "locked" || (isElectron && !live) ? (
        <Link to="/chat" search={{ tab: "all" }} className={pill}>
          Open Chat
        </Link>
      ) : null}
      {button("Load DM history")}
    </div>
  );

  return (
    <>
      <PageHeader
        title="DMs"
        detail={
          view.kind === "events" ? (
            <Freshness state="fresh">{`${view.events.length} events · X's API`}</Freshness>
          ) : view.kind === "chats" ? (
            <Freshness state={live ? "live" : "fresh"}>
              {`${view.rows.length} chats · ${live ? "X's Chat beside" : "X's Chat as last open"}`}
            </Freshness>
          ) : undefined
        }
        // Before anything lists, the button sits where the messages will be.
        actions={
          view.kind === "events"
            ? button("Load again")
            : view.kind === "chats"
              ? button("Load DM history")
              : undefined
        }
      />
      <PageBody>
        {error !== null ? <ErrorLine>{error}</ErrorLine> : null}
        {view.kind === "locked" ? (
          // X's passcode is X's to ask and the user's to type, into X's own field.
          <Empty action={emptyAction}>
            X's Chat is locked with X's passcode. Type it in X's Chat beside, or open Chat.
          </Empty>
        ) : view.kind === "none" ? (
          <Empty action={emptyAction}>
            {!isElectron
              ? "Your chats open only in the desktop app, in your X session. One page of DM events can come through X's API."
              : live
                ? "Reading X's Chat beside. One page of DM events can come through X's API."
                : "Open X's Chat to list your chats free, or load one page of DM events through X's API."}
          </Empty>
        ) : view.kind === "chats" ? (
          view.rows.length === 0 ? (
            <Empty>No chats in X's Chat.</Empty>
          ) : (
            view.rows.map((r) => (
              <div key={r.id} data-x="dm-row" className={row}>
                <div className="min-w-0">
                  <p className="truncate font-mono text-2xs text-muted-foreground">
                    {r.name}
                    {r.unread ? " · unread" : ""}
                  </p>
                  <p className="mt-0.5 truncate">{r.preview}</p>
                </div>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {r.time}
                </span>
              </div>
            ))
          )
        ) : view.events.length === 0 ? (
          <Empty>No DM events came back.</Empty>
        ) : (
          view.events.map((e) => (
            <div key={e.id} className={row}>
              <div className="min-w-0">
                <p className="truncate font-mono text-2xs text-muted-foreground">
                  {e.eventType}
                  {e.senderId === null ? "" : ` · ${e.senderId}`}
                </p>
                <p className="mt-0.5 break-words whitespace-pre-wrap">{e.text}</p>
              </div>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {e.createdAt === null ? "" : fmtWhen(e.createdAt)}
              </span>
            </div>
          ))
        )}
      </PageBody>
    </>
  );
}
