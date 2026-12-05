import type { GrokCapture } from "@xtend/contracts";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";

import { decodeModels, type GrokBlock, type GrokRun } from "./grok";
import { xPressOver, xRun } from "./x";

/**
 * X's older Grok client (bundle.Grok), read from X's own answers the capture hands the window
 * (`GrokCapture`): its history, each conversation's items and the answer X streams. In memory
 * only, like Chat's: never the service, a log or an observation.
 */

export interface GrokLegacyRow {
  readonly id: string;
  readonly title: string;
  readonly at: number;
  readonly pinned: boolean;
}
interface LegacyTurn {
  readonly id: string;
  readonly user: string | null;
  /** Grok's answer as X's markdown; null while X has not answered. */
  readonly answer: string | null;
  readonly thinking: string | null;
  /** X is still streaming it. */
  readonly live: boolean;
}
/** One of X's answers in flight, kept apart from the conversations so each word copies only this. */
interface LegacyStream {
  /** The conversation X's ask named, else X's first line; null until either did. */
  readonly conversation: string | null;
  /** The turn it answers, from X's first line on. */
  readonly turn: LegacyTurn | null;
}
export interface GrokLegacyState {
  readonly history: ReadonlyArray<GrokLegacyRow> | null;
  readonly pinned: ReadonlyArray<string>;
  /** The conversations X's items or finished answers last touched, oldest first, `KEEP` at most. */
  readonly conversations: ReadonlyMap<string, ReadonlyArray<LegacyTurn>>;
  /** X's streams in flight, by the capture's stream id. */
  readonly streams: ReadonlyMap<string, LegacyStream>;
  /** What the user asked through Xtend's box, by the chat it was asked in. */
  readonly asked: ReadonlyMap<string, string>;
  /** The new chat's question, one at a time, until X's stream for that chat takes it. */
  readonly fresh: string | null;
  /** The conversation X last created for a new chat. */
  readonly created: string | null;
  /** The chat on screen: never evicted. */
  readonly open: string | null;
}
export const emptyLegacy: GrokLegacyState = {
  history: null,
  pinned: [],
  conversations: new Map(),
  streams: new Map(),
  asked: new Map(),
  fresh: null,
  created: null,
  open: null,
};
const KEEP = 20;
export const grokLegacyAtom = Atom.make(emptyLegacy).pipe(Atom.keepAlive);

const record = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
const list = (v: unknown): ReadonlyArray<unknown> => (Array.isArray(v) ? v : []);
const str = (v: unknown) => (typeof v === "string" ? v : null);

/** X's conversation id on one of its items: `grokConversation.rest_id`, else `.id`. */
const conversationOf = (item: Record<string, unknown>) => {
  const c = record(item.grokConversation);
  return str(c.rest_id) ?? str(c.id);
};

/** The window's copy after one capture: a GraphQL answer, or a line or the end of X's stream. */
export const applyCapture = (state: GrokLegacyState, capture: GrokCapture): GrokLegacyState => {
  if (capture.kind === "graphql") {
    const data = record(record(capture.body).data);
    if (capture.op === "GrokHistory") {
      const rows = list(record(data.grok_conversation_history).items).flatMap((raw) => {
        const item = record(raw);
        const id = conversationOf(item);
        return id === null
          ? []
          : [
              {
                id,
                title: str(item.title) ?? "",
                at: Number(item.created_at_ms) || 0,
                pinned: false,
              },
            ];
      });
      return {
        ...state,
        history: rows.map((r) => ({ ...r, pinned: state.pinned.includes(r.id) })),
      };
    }
    if (capture.op === "GrokPinnedConversations") {
      const pinned = list(record(data.grok_pinned_conversations).items).flatMap((raw) => {
        const id = conversationOf(record(raw));
        return id === null ? [] : [id];
      });
      return {
        ...state,
        pinned,
        history: state.history?.map((r) => ({ ...r, pinned: pinned.includes(r.id) })) ?? null,
      };
    }
    // X creates a new chat's conversation, then asks in it.
    if (capture.op === "CreateGrokConversation")
      return { ...state, created: str(record(data.create_grok_conversation).conversation_id) };
    const id = str(record(capture.variables).restId);
    if (capture.op !== "GrokConversationItemsByRestId" || id === null) return state;
    // X lists a conversation's items newest first.
    const items = [...list(record(data.grok_conversation_items_by_rest_id).items)].reverse();
    const turns: Array<LegacyTurn> = [];
    for (const raw of items) {
      const item = record(raw);
      const text = str(item.message) ?? "";
      if (item.sender_type === "User")
        turns.push({
          id: str(item.chat_item_id) ?? String(turns.length),
          user: text,
          answer: null,
          thinking: null,
          live: false,
        });
      else if (item.sender_type === "Agent") {
        const last = turns.at(-1);
        const answer = {
          answer: text,
          thinking: str(item.thinking_trace),
          live: item.is_partial === true,
        };
        if (last !== undefined && last.answer === null)
          turns[turns.length - 1] = { ...last, ...answer };
        else
          turns.push({ id: str(item.chat_item_id) ?? String(turns.length), user: null, ...answer });
      }
    }
    return { ...state, conversations: remember(state, id, turns) };
  }
  const stream = state.streams.get(capture.stream);
  if (capture.kind === "start")
    return {
      ...state,
      streams: new Map(state.streams).set(capture.stream, {
        conversation: capture.conversation,
        turn: null,
      }),
    };
  if (capture.kind === "end") {
    if (stream === undefined) return state;
    const streams = new Map(state.streams);
    streams.delete(capture.stream);
    // A new chat's stream that ended before naming its turn never will: its question is X's no more.
    if (
      stream.turn === null &&
      (stream.conversation === null || stream.conversation === state.created)
    )
      return { ...settleLegacy(state), streams };
    if (stream.conversation === null || stream.turn === null) return { ...state, streams };
    const done = { ...stream.turn, live: false };
    const turns = state.conversations.get(stream.conversation) ?? [];
    const at = turns.findIndex((t) => t.id === done.id);
    const next =
      at === -1
        ? [...turns, done]
        : turns.with(at, { ...done, user: turns[at]!.user ?? done.user });
    return {
      ...state,
      streams,
      conversations: remember({ ...state, streams }, stream.conversation, next),
    };
  }
  let line: Record<string, unknown>;
  try {
    line = record(JSON.parse(capture.line));
  } catch {
    return state;
  }
  const conversation = stream?.conversation ?? str(line.conversationId);
  if (conversation === null) return state;
  let asked = state.asked;
  let fresh = state.fresh;
  let created = state.created;
  let turn = stream?.turn ?? null;
  if (turn === null) {
    // X's first line names the user's item; its question is the one asked in this chat, once, or
    // the new chat's when X's ask named no chat or the one X just created.
    let question = asked.get(conversation) ?? null;
    if (question !== null) {
      const rest = new Map(asked);
      rest.delete(conversation);
      asked = rest;
    } else if (stream?.conversation === null || conversation === created) {
      question = fresh;
      fresh = null;
      created = null;
    }
    const user = str(line.userChatItemId);
    const agent = str(line.agentChatItemId);
    // A resumed answer goes on from what X's items already hold of it.
    const cached = state.conversations
      .get(conversation)
      ?.find((t) => t.id === user || t.id === agent);
    turn = {
      id: user ?? `live-${capture.stream}`,
      answer: null,
      thinking: null,
      ...cached,
      user: cached?.user ?? question,
      live: true,
    };
  }
  const result = record(line.result);
  const token = str(result.message);
  if (token !== null)
    turn =
      result.isThinking === true
        ? { ...turn, thinking: (turn.thinking ?? "") + token }
        : { ...turn, answer: (turn.answer ?? "") + token };
  return {
    ...state,
    asked,
    fresh,
    created,
    streams: new Map(state.streams).set(capture.stream, { conversation, turn }),
  };
};

/**
 * `conversations` with `id` set to `turns` as the latest touched, less the oldest beyond `KEEP`
 * that neither is on screen nor has a stream in flight.
 */
const remember = (
  state: Pick<GrokLegacyState, "conversations" | "streams" | "open">,
  id: string,
  turns: ReadonlyArray<LegacyTurn>,
) => {
  const next = new Map(state.conversations);
  next.delete(id);
  next.set(id, turns);
  const live = new Set([state.open, ...[...state.streams.values()].map((s) => s.conversation)]);
  for (const key of next.keys()) {
    if (next.size <= KEEP) break;
    if (!live.has(key)) next.delete(key);
  }
  return next;
};

/** The window's copy with `text` asked through Xtend's box in `chat`, or the new chat when null. */
export const askLegacy = (
  state: GrokLegacyState,
  chat: string | null,
  text: string,
): GrokLegacyState =>
  chat === null
    ? { ...state, fresh: text, created: null }
    : { ...state, asked: new Map(state.asked).set(chat, text) };

/** The window's copy with no new chat's question waiting, once X will not answer it. */
export const settleLegacy = (state: GrokLegacyState): GrokLegacyState =>
  state.fresh === null && state.created === null ? state : { ...state, fresh: null, created: null };

/** The window's copy without `text`, a question X never received. */
export const unaskLegacy = (
  state: GrokLegacyState,
  chat: string | null,
  text: string,
): GrokLegacyState => {
  if (chat === null) return state.fresh === text ? { ...state, fresh: null } : state;
  if (state.asked.get(chat) !== text) return state;
  const asked = new Map(state.asked);
  asked.delete(chat);
  return { ...state, asked };
};

/** The window's copy with `chat` on screen, as its latest touched conversation. */
export const openChat = (state: GrokLegacyState, chat: string | null): GrokLegacyState => {
  if (state.open === chat) return state;
  const turns = chat === null ? undefined : state.conversations.get(chat);
  const open = { ...state, open: chat };
  return chat === null || turns === undefined
    ? open
    : { ...open, conversations: remember(open, chat, turns) };
};

/** The window's copy with history row `id` titled `title`, as X's row shows it after Rename. */
export const renameLegacy = (state: GrokLegacyState, id: string, title: string) => ({
  ...state,
  history: state.history?.map((r) => (r.id === id ? { ...r, title } : r)) ?? null,
});

/** The window's copy without conversation `id`, once X's row is gone after Delete. */
export const deleteLegacy = (state: GrokLegacyState, id: string) => {
  const conversations = new Map(state.conversations);
  conversations.delete(id);
  return {
    ...state,
    conversations,
    history: state.history?.filter((r) => r.id !== id) ?? null,
  };
};

/** Conversation `chat`'s turns as X's items list them, with the answers X is streaming in it. */
export const turnsOf = (state: GrokLegacyState, chat: string): ReadonlyArray<LegacyTurn> => {
  const turns = [...(state.conversations.get(chat) ?? [])];
  for (const s of state.streams.values()) {
    if (s.conversation !== chat || s.turn === null) continue;
    const at = turns.findIndex((t) => t.id === s.turn!.id);
    // X's items fill in the question; the words streamed so far are the answer's.
    if (at === -1) turns.push(s.turn);
    else turns[at] = { ...s.turn, user: turns[at]!.user ?? s.turn.user };
  }
  return turns;
};

/** X's inline markdown as runs: **bold**, *italic*, `code` and [links](url). */
const inline = (text: string): ReadonlyArray<GrokRun> => {
  const runs: Array<GrokRun> = [];
  const plain = { bold: false, italic: false, code: false, href: null };
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > at) runs.push({ ...plain, text: text.slice(at, m.index) });
    if (m[1] !== undefined) runs.push({ ...plain, text: m[1], bold: true });
    else if (m[2] !== undefined) runs.push({ ...plain, text: m[2], italic: true });
    else if (m[3] !== undefined) runs.push({ ...plain, text: m[3], code: true });
    else runs.push({ ...plain, text: m[4]!, href: m[5]! });
    at = m.index + m[0].length;
  }
  if (at < text.length) runs.push({ ...plain, text: text.slice(at) });
  return runs;
};

/** X's markdown answer as the blocks Xtend's Grok draws: headings, lists, code, paragraphs. */
export const markdownBlocks = (markdown: string): ReadonlyArray<GrokBlock> => {
  const out: Array<GrokBlock> = [];
  const lines = markdown.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.startsWith("```")) {
      const code: Array<string> = [];
      for (i++; i < lines.length && !lines[i]!.startsWith("```"); i++) code.push(lines[i]!);
      out.push({ kind: "code", lang: line.slice(3).trim(), text: code.join("\n") });
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const item = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(line);
    if (heading !== null)
      out.push({ kind: "h", level: heading[1]!.length, runs: inline(heading[2]!) });
    else if (item !== null)
      out.push({
        kind: "li",
        ordered: /\d/.test(item[2]!),
        depth: Math.floor(item[1]!.length / 2),
        runs: inline(item[3]!),
      });
    else if (/^\s*([-*_])\1{2,}\s*$/.test(line)) out.push({ kind: "hr" });
    else if (line.startsWith(">"))
      out.push({ kind: "quote", runs: inline(line.replace(/^>\s?/, "")) });
    else if (line.trim() !== "") out.push({ kind: "p", runs: inline(line) });
  }
  return out;
};

/** Follows X's older Grok client's traffic into `set` until the returned stop is called. */
export const listenGrokLegacy = (set: (f: (s: GrokLegacyState) => GrokLegacyState) => void) =>
  window.desktopBridge?.onGrok?.((capture) => set((s) => applyCapture(s, capture))) ?? (() => {});

/**
 * Asks Grok `text` in X's older client for the user's click: typed into X's own "Ask anything"
 * box, then X's own Send by its English label. "sent", "pending", "draft" (X's box holds the
 * user's words) or "unlabelled" (no Send Xtend knows); null when X draws no older client here, or
 * the chat, X's box or its words changed before Send was ready (nothing pressed).
 */
export const xGrokLegacySend = async (text: string) => {
  const answer = await xPressOver(
    (mine) => `(async () => {
    const wait = async (check, tries) => { for (let i = 0; i < tries; i++) { const f = check(); if (f) return f; await new Promise((r) => setTimeout(r, 100)); } return check(); };
    const onGrok = location.pathname === "/i/grok" || location.pathname.startsWith("/i/grok/");
    const column = document.querySelector('[data-testid="primaryColumn"]');
    const field = column?.querySelector('textarea[placeholder="Ask anything"]') ?? null;
    if (!onGrok || !field || document.querySelector("fieldset[data-grok-composer]") || !${mine}) return null;
    if (field.value.trim() !== "") return "draft";
    const at = location.pathname + location.search;
    const labels = ["Grok something", "Send"];
    const send = () => [...column.querySelectorAll('button, [role="button"]')].find((b) => labels.includes(b.getAttribute("aria-label") ?? "") && !b.disabled && b.getAttribute("aria-disabled") !== "true") ?? null;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(field, ${JSON.stringify(text)});
    field.dispatchEvent(new Event("input", { bubbles: true }));
    const button = await wait(send, 20);
    if (!button || !${mine}) return "unlabelled";
    // The user opened another chat, or X redrew or changed its box, while X readied Send.
    if (location.pathname + location.search !== at || !field.isConnected || column.querySelector('textarea[placeholder="Ask anything"]') !== field || field.value !== ${JSON.stringify(text)}) return null;
    button.click();
    return (await wait(() => field.value === "", 50)) ? "sent" : "pending";
  })()`,
    "false",
    () => {},
  );
  return answer === "sent" || answer === "pending" || answer === "draft" || answer === "unlabelled"
    ? answer
    : null;
};

/**
 * Script steps on X's older Grok page, by X's English labels (bundle.Grok): its "Ask anything"
 * box, the model button beside it (labelled with the model's own name, the only one in X's box
 * with words), X's "Private" in its header and the "Private" mark X puts in its box while a chat
 * is private, and X's model menu with its "Models" submenu.
 */
const LEGACY = `
    const wait = async (check, tries = 20) => { for (let i = 0; i < tries; i++) { const f = check(); if (f) return f; await new Promise((r) => setTimeout(r, 100)); } return check(); };
    const onGrok = location.pathname === "/i/grok";
    const column = () => document.querySelector('[data-testid="primaryColumn"]');
    const field = () => document.querySelector("fieldset[data-grok-composer]") ? null : column()?.querySelector('textarea[placeholder="Ask anything"]') ?? null;
    // The nearest box around X's field that answers \`find\`, short of X's header.
    const near = (find) => { for (let el = field()?.parentElement; el && el !== column() && !el.querySelector('[aria-label="Chat history"]'); el = el.parentElement) { const hit = find(el); if (hit) return hit; } return null; };
    const leaves = (el) => [...el.querySelectorAll("*")].filter((e) => e.children.length === 0 && e.textContent.trim() !== "").map((e) => e.textContent.trim());
    const trigger = () => near((box) => [...box.querySelectorAll('button, [role="button"]')].find((b) => b.getAttribute("aria-label") && b.textContent.trim() !== "") ?? null);
    const privateMark = () => near((box) => [...box.querySelectorAll("*")].find((e) => e.children.length === 0 && e.textContent.trim() === "Private" && !e.closest('button, [role="button"]')) ?? null);
    const menus = () => [...document.querySelectorAll('[role="menu"]')];
    const rowsOf = (menu) => [...menu.querySelectorAll('[role="menuitem"]')].filter((r) => r.closest('[role="menu"]') === menu);
    const openMenu = async () => { const t = trigger(); if (!t) return null; if (menus().length === 0) t.click(); return wait(() => menus()[0] ?? null); };
    const openMore = async (menu) => { const sub = rowsOf(menu).find((r) => r.textContent.trim() === "Models"); if (!sub) return null; sub.click(); return wait(() => menus().find((m) => m !== menu) ?? null); };
    const closeMenu = () => { if (menus().length > 0) trigger()?.click(); };
    // A model row: its name first, X's tags, then its description; "Go to grok.com" leaves X.
    const modelRows = (menu, more) => rowsOf(menu).filter((r) => !["Models", "Go to grok.com"].includes(r.textContent.trim())).map((r) => {
      const words = leaves(r);
      const title = words[0] ?? "";
      return {
        el: r,
        row: {
          title,
          badge: words.slice(1, -1).join(" ") || null,
          description: words.length > 1 ? words.at(-1) : null,
          state: r.matches('a[href*="premium_sign_up"]') || r.querySelector('a[href*="premium_sign_up"]') ? "upgrade" : r.getAttribute("aria-disabled") === "true" ? "disabled" : title === trigger()?.textContent.trim() ? "selected" : "select",
          more,
        },
      };
    });`;

const LegacyBar = Schema.Struct({
  /** The model X's button names; null while X draws none. */
  model: Schema.NullOr(Schema.String),
  /** X's chat is private; null when X offers no Private here. */
  private: Schema.NullOr(Schema.Boolean),
});
export type GrokLegacyBar = typeof LegacyBar.Type;
const decodeBar = Schema.decodeUnknownOption(LegacyBar);

/**
 * X's older Grok page's model and Private as X draws them for `chat` (null: a new chat); null off
 * X's older page or once X shows another chat.
 */
export const xGrokLegacyBar = async (chat: string | null) =>
  Option.getOrNull(
    decodeBar(
      await xRun(`(async () => {
    ${LEGACY}
    if (!onGrok || new URLSearchParams(location.search).get("conversation") !== ${JSON.stringify(chat)} || !(await wait(field))) return null;
    // X draws its model button once it has its list.
    await wait(trigger, 10);
    const head = column()?.querySelector('[aria-label="Private"]');
    return { model: trigger()?.textContent.trim() || null, private: privateMark() ? true : head ? false : null };
  })()`),
    ),
  );

/**
 * X's older client's model menu, read from X's own menu for the user's click: its rows and its
 * "Models" submenu, then closed again. Presses nothing else. Null when X draws no model button.
 */
export const xGrokLegacyModels = async () =>
  Option.getOrNull(
    decodeModels(
      await xRun(`(async () => {
    ${LEGACY}
    if (!onGrok || !field()) return null;
    const menu = await openMenu();
    if (!menu) return null;
    const top = modelRows(menu, false);
    const sub = await openMore(menu);
    const rows = [...top, ...(sub ? modelRows(sub, true) : [])].map((r) => r.row);
    closeMenu();
    return rows;
  })()`),
    ),
  );

/**
 * Picks model `title` in X's older client's own menu for the user's click. An upgrade row is X's
 * upsell page, shown over the main area while X is off its Grok page. "done" once X's button
 * names it; null when X lists no such row.
 */
export const xGrokLegacyPickModel = async (title: string, over: (shown: boolean) => void) => {
  const answer = await xPressOver(
    (mine) => `(async () => {
    ${LEGACY}
    if (!onGrok || !field() || !${mine}) return null;
    const menu = await openMenu();
    if (!menu) return null;
    const title = ${JSON.stringify(title)};
    let row = modelRows(menu, false).find((r) => r.row.title === title);
    if (!row) { const sub = await openMore(menu); row = sub ? modelRows(sub, true).find((r) => r.row.title === title) : undefined; }
    if (!row || row.row.state === "disabled" || !${mine}) return (closeMenu(), null);
    row.el.click();
    // X's button takes the model's name once X has it.
    if (row.row.state !== "upgrade") return (await wait(() => trigger()?.textContent.trim() === title, 30)) ? "done" : null;
    return (await wait(() => location.pathname !== "/i/grok", 10)) ? "over" : "done";
  })()`,
    `location.pathname !== "/i/grok"`,
    over,
  );
  return answer === "done" || answer === "over" || answer === "cancelled" ? answer : null;
};

/** Presses X's own "Private" on a new chat for the user's click. "done" once X's mark turned. */
export const xGrokLegacyPrivate = async () =>
  (await xPressOver(
    (mine) => `(async () => {
    ${LEGACY}
    const button = column()?.querySelector('[aria-label="Private"]');
    if (!onGrok || !field() || !button || !${mine}) return null;
    const was = !!privateMark();
    button.click();
    return (await wait(() => !!privateMark() !== was)) ? "done" : null;
  })()`,
    "false",
    () => {},
  )) === "done"
    ? "done"
    : null;

/**
 * Renames (to `title`) or deletes conversation `id` for the user's click through X's own row in
 * its "Chat history" drawer: X's More, then X's Rename (its field, saved as X saves it, on leaving
 * the field) or X's Delete, which X does at once. "done" once X's row shows it; the drawer closes
 * again if it was opened for this. Null when X draws no such row or control.
 */
export const xGrokLegacyHistoryPress = async (
  id: string,
  action: "rename" | "delete",
  title = "",
) =>
  (await xPressOver(
    (mine) => `(async () => {
    ${LEGACY}
    const href = "/i/grok?conversation=" + ${JSON.stringify(id)};
    const link = () => [...document.querySelectorAll("a[href]")].find((a) => a.getAttribute("href") === href) ?? null;
    if (!onGrok || !${mine}) return null;
    // X's drawer, as X draws it now: its rows may be drawn anew after a change, or be its empty line.
    const drawer = () => [...document.querySelectorAll('[role="dialog"]')].find((d) => d.querySelector('a[href^="/i/grok?conversation="]') || d.textContent.includes("No chat history available")) ?? null;
    let opened = false;
    if (!link()) {
      const open = column()?.querySelector('[aria-label="Chat history"]');
      if (!open) return null;
      open.click();
      opened = !!(await wait(link, 30));
    }
    const done = (answer) => (opened && drawer()?.querySelector('[aria-label="Close"]')?.click(), answer);
    // X's row: the nearest box around its link that holds X's More.
    let row = link();
    while (row && !row.querySelector('[aria-label="More"]')) row = row.parentElement;
    if (!row || row === document.body || !${mine}) return done(null);
    const slot = row.parentElement;
    row.querySelector('[aria-label="More"]').click();
    const label = ${JSON.stringify(action === "rename" ? "Rename" : "Delete")};
    const item = await wait(() => [...document.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent.trim() === label) ?? null);
    if (!item || !${mine}) return done(null);
    item.click();
    if (label === "Delete") return done((await wait(() => !link(), 50)) ? "done" : null);
    const input = await wait(() => slot.querySelector("textarea, input"));
    if (!input) return done(null);
    const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    input.focus();
    Object.getOwnPropertyDescriptor(proto, "value").set.call(input, ${JSON.stringify(title)});
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.blur();
    return done((await wait(() => link()?.textContent.trim() === ${JSON.stringify(title)}, 50)) ? "done" : null);
  })()`,
    "false",
    () => {},
  )) === "done"
    ? "done"
    : null;
