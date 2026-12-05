import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { Ghost, Maximize2, Minimize2, MoreHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "../../lib/utils";
import type { GrokRead } from "../../state/grok";
import {
  askLegacy,
  deleteLegacy,
  type GrokLegacyBar,
  type GrokLegacyRow,
  grokLegacyAtom,
  markdownBlocks,
  openChat,
  renameLegacy,
  settleLegacy,
  turnsOf,
  unaskLegacy,
  xGrokLegacyBar,
  xGrokLegacyHistoryPress,
  xGrokLegacyModels,
  xGrokLegacyPickModel,
  xGrokLegacyPrivate,
  xGrokLegacySend,
} from "../../state/grokLegacy";
import { xGo, xUrlAtom } from "../../state/x";
import { Menu, MenuItem } from "../ui/menu";
import { GrokConversation, ModelMenu, useGrokPress } from "./Grok";

const ROUND =
  "no-drag grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-[#71767b] hover:bg-white/[0.08] hover:text-foreground";

/** The `conversation` X's older page names in its URL; null on a new chat. */
const chatOf = (url: string) => {
  try {
    return new URL(url).searchParams.get("conversation");
  } catch {
    return null;
  }
};

/**
 * X's older Grok client (bundle.Grok) drawn by Xtend from X's own answers: the conversation X's
 * page shows, its streamed answer word by word, and a box that sends through X's own. Its model,
 * Private and Focus Mode sit where X puts them; its other controls stay X's, on X's page.
 */
export function GrokLegacy({
  focus,
  onFocus,
}: {
  /** Focus Mode: the conversation fills the screen, the rail hidden. */
  readonly focus: boolean;
  readonly onFocus: () => void;
}) {
  const navigate = useNavigate();
  const [legacy, setLegacy] = useAtom(grokLegacyAtom);
  const url = useAtomValue(xUrlAtom);
  const { press, setToast } = useGrokPress();
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [bar, setBar] = useState<GrokLegacyBar | null>(null);
  const readBar = () => void xGrokLegacyBar(chatOf(url)).then(setBar);
  // Read by the effects below, which must not rerun when a Send starts or settles.
  const sendingRef = useRef(false);
  const chat = chatOf(url);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- reads X's model and Private off X's page for the chat X shows.
  useEffect(() => {
    void xGrokLegacyBar(chat).then(setBar);
  }, [chat]);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- marks the chat X's page shows as the one on screen while it is, so the store keeps it.
  useEffect(() => {
    // Another chat opened: a new chat's question no stream took is dropped, unless this is the
    // chat X just created for it.
    setLegacy((s) =>
      openChat(sendingRef.current || chat === s.created ? s : settleLegacy(s), chat),
    );
    return () => setLegacy((s) => (s.open === chat ? openChat(s, null) : s));
  }, [chat, setLegacy]);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- drops a new chat's question no stream took when the user leaves Grok.
  useEffect(
    () => () => {
      if (!sendingRef.current) setLegacy(settleLegacy);
    },
    [setLegacy],
  );
  const turns = chat === null ? [] : turnsOf(legacy, chat);
  const live = turns.some((t) => t.live);
  // One new chat at a time: its question waits for X's stream to say which chat it started.
  const waiting = chat === null && legacy.fresh !== null;
  // The same conversation Xtend draws for X's newer client, from X's markdown.
  const read: GrokRead = {
    path: "/i/grok",
    page: "xweb",
    followUps: [],
    alert: null,
    composer: null,
    model: null,
    private: null,
    conversation: chat !== null,
    chat,
    turns: turns.map((t) => ({
      id: t.id,
      user: t.user,
      answer:
        t.answer === null && t.thinking === null
          ? null
          : {
              id: `a-${t.id}`,
              trace: t.live && t.answer === null ? "Thinking" : null,
              blocks: markdownBlocks(t.answer ?? ""),
              sources: null,
              done: false,
              feedback: null,
              regenerate: false,
            },
    })),
  };
  const send = async () => {
    const text = draft;
    if (text.trim() === "" || sending || live || waiting) return;
    setSending(true);
    sendingRef.current = true;
    // X's stream names the turn but not the question: its turn in this chat takes these words.
    setLegacy((s) => askLegacy(s, chat, text));
    const sent = await press(() => xGrokLegacySend(text));
    sendingRef.current = false;
    setSending(false);
    if (sent !== "sent" && sent !== "pending") setLegacy((s) => unaskLegacy(s, chat, text));
    if (sent === "sent") setDraft("");
    if (sent === "draft") setToast({ text: "X's Grok box holds a draft; finish it in X." });
    // X draws no Send Xtend knows here: the words wait in X's own box, on X's page.
    if (sent === "unlabelled") void navigate({ to: "/x" });
  };
  return (
    <>
      <div className="drag-region flex min-h-[53px] items-center gap-2 px-3">
        <button
          type="button"
          aria-label={focus ? "Exit Focus Mode" : "Focus Mode"}
          className={ROUND}
          onClick={onFocus}
        >
          {focus ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
        </button>
        <span className="flex-1 text-[15px] font-bold">Grok</span>
        {bar?.private == null ? null : (
          <button
            type="button"
            aria-pressed={bar.private}
            className="no-drag flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[13px] font-bold text-[#71767b] hover:bg-white/[0.06] aria-pressed:bg-white aria-pressed:text-black"
            onClick={() =>
              void press(() => xGrokLegacyPrivate()).then((done) => {
                if (done !== null) readBar();
              })
            }
          >
            <Ghost className="size-4" />
            Private
          </button>
        )}
        <button
          type="button"
          className="no-drag h-8 cursor-pointer rounded-full border border-white/[0.18] px-3 text-[13px] font-bold hover:bg-white/[0.06]"
          onClick={() => void navigate({ to: "/x" })}
        >
          Open in X
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <GrokConversation read={read} />
      </div>
      {waiting ? (
        <p className="px-4 pt-2 text-[13px] text-[#71767b]">
          Waiting for Grok to start the last chat
        </p>
      ) : bar?.private === true ? (
        <p className="px-4 pt-2 text-[13px] text-[#71767b]">
          This chat won’t appear in your history and will not be used to train models.
        </p>
      ) : null}
      <div className="flex items-end gap-2 px-4 pt-2 pb-4">
        {bar?.model == null ? null : (
          <ModelMenu
            model={bar.model}
            load={xGrokLegacyModels}
            choose={xGrokLegacyPickModel}
            onPicked={readBar}
          />
        )}
        <textarea
          aria-label="Ask Grok"
          placeholder="Ask anything"
          rows={1}
          value={draft}
          disabled={sending}
          className="max-h-40 min-h-10 flex-1 resize-none rounded-3xl border border-white/[0.16] bg-black px-4 py-2 text-[15px] outline-hidden [field-sizing:content] placeholder:text-[#71767b]"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void send();
          }}
        />
        <button
          type="button"
          disabled={draft.trim() === "" || sending || live || waiting}
          className="h-10 shrink-0 cursor-pointer rounded-full bg-foreground px-4 text-[14px] font-bold text-background disabled:cursor-default disabled:opacity-40"
          onClick={() => void send()}
        >
          Send
        </button>
      </div>
    </>
  );
}

/**
 * One of X's older client's history rows, with X's own More: Rename (the title becomes X's field,
 * saved on Enter or on leaving it, as X saves it) and Delete, which X does at once, as X's does.
 */
function LegacyRow({ row }: { readonly row: GrokLegacyRow }) {
  const setLegacy = useAtomSet(grokLegacyAtom);
  const url = useAtomValue(xUrlAtom);
  const { press } = useGrokPress();
  const [title, setTitle] = useState<string | null>(null);
  // Read as the menu closes: Rename keeps focus in its field, not on More.
  const renaming = useRef(false);
  const edit = (next: string | null) => {
    renaming.current = next !== null;
    setTitle(next);
  };
  const act = async (action: "rename" | "delete", value = "") => {
    edit(null);
    if ((await press(() => xGrokLegacyHistoryPress(row.id, action, value))) === null) return;
    if (action === "rename") return setLegacy((s) => renameLegacy(s, row.id, value));
    setLegacy((s) => deleteLegacy(s, row.id));
    // X's page showed the chat just deleted: a new chat takes its place.
    if (chatOf(url) === row.id) void xGo("https://x.com/i/grok");
  };
  const save = () => {
    const next = title?.trim() ?? "";
    if (next === "" || next === row.title) return edit(null);
    void act("rename", next);
  };
  return (
    <li
      data-x="grok-history-row"
      className={cn(
        "group flex h-10 items-center gap-1 rounded-lg px-2 hover:bg-white/[0.04]",
        chatOf(url) === row.id && "bg-white/[0.08]",
      )}
    >
      {title !== null ? (
        <input
          aria-label="Rename"
          autoFocus
          value={title}
          className="min-w-0 flex-1 bg-transparent text-[15px] outline-hidden"
          onChange={(e) => setTitle(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            // Leaving the field saves it, once.
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") edit(null);
          }}
        />
      ) : (
        <button
          type="button"
          className="min-w-0 flex-1 cursor-pointer truncate text-left text-[15px]"
          onClick={() =>
            void xGo(`https://x.com/i/grok?conversation=${encodeURIComponent(row.id)}`)
          }
        >
          {row.title || "Untitled chat"}
        </button>
      )}
      <Menu
        label="More"
        align="end"
        finalFocus={() => !renaming.current}
        trigger={
          <button
            type="button"
            aria-label="More"
            className={cn(
              ROUND,
              "invisible aria-expanded:visible",
              title === null && "group-hover:visible",
            )}
          >
            <MoreHorizontal className="size-4" />
          </button>
        }
      >
        <MenuItem onClick={() => edit(row.title)}>Rename</MenuItem>
        <MenuItem onClick={() => void act("delete")}>
          <span className="text-[#f4212e]">Delete</span>
        </MenuItem>
      </Menu>
    </li>
  );
}

/** X's older client's history in the rail, from X's own GrokHistory: one click opens a chat in X. */
export function GrokLegacyHistory() {
  const rows = useAtomValue(grokLegacyAtom).history;
  return (
    <section
      aria-label="History"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 py-3"
    >
      {rows === null ? (
        <p className="px-2 py-6 text-center text-[13px] text-[#71767b]">
          Your history shows once X loads it: open Chat history in X.
        </p>
      ) : (
        <ul>
          {[...rows]
            .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.at - a.at)
            .map((row) => (
              <LegacyRow key={row.id} row={row} />
            ))}
        </ul>
      )}
    </section>
  );
}
