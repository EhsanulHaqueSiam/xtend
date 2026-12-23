import * as Atom from "effect/reactivity/Atom";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { xPressOver, xRun, xRunHeld } from "./x";

/**
 * X's Chat through X's own page: its messages are end-to-end encrypted, so only X's chat embed
 * draws them, in open shadow roots on x.com, read while Chat is open and written through X's own
 * controls for the user's click. What it reads stays in this module's atom: never an engine
 * batch, the service, a log or the bench.
 */

const ChatRow = Schema.Struct({
  /** X's conversation id, from its test id: `<low user id>:<high user id>`, or `g<id>` for a group. */
  id: Schema.String,
  /** X's own link to the conversation, which opens it in X's router. */
  href: Schema.String,
  name: Schema.String,
  avatars: Schema.Array(Schema.String),
  preview: Schema.String,
  /** X's narrow time, as drawn ("2h"). */
  time: Schema.String,
  unread: Schema.Boolean,
  muted: Schema.Boolean,
  pinned: Schema.Boolean,
  group: Schema.Boolean,
});
export type ChatRow = typeof ChatRow.Type;

const ChatMessage = Schema.Struct({
  kind: Schema.Literal("message"),
  id: Schema.String,
  mine: Schema.Boolean,
  /** X's label for who sent it: their name, or "You". */
  sender: Schema.String,
  text: Schema.String,
  time: Schema.NullOr(Schema.String),
  /** X's word for an attachment (Photo, Video, GIF, Voice message, Attachment), shown in its place. */
  media: Schema.NullOr(Schema.String),
  reactions: Schema.Array(Schema.Struct({ emoji: Schema.String, count: Schema.Number })),
  /** X's own mark: "pending" until X's page has sent it, "failed" when it could not. */
  status: Schema.Literals(["sent", "pending", "failed"]),
});
export type ChatMessage = typeof ChatMessage.Type;
/** X's lines between messages: a day, "You accepted the request". */
const ChatInfo = Schema.Struct({
  kind: Schema.Literal("info"),
  id: Schema.String,
  text: Schema.String,
});
const ChatItem = Schema.Union([ChatMessage, ChatInfo]);
export type ChatItem = typeof ChatItem.Type;

/**
 * X's passcode screens (its welcome, then Create, Confirm, Enter, Change), in X's words. Counts
 * only: the digits stay in X's own field, never here.
 */
const ChatPasscode = Schema.Struct({
  title: Schema.String,
  subtitle: Schema.String,
  /** X's welcome lists what the passcode is for, each X's icon and a title over a line. */
  notes: Schema.Array(
    Schema.Struct({ icon: Schema.String, title: Schema.String, text: Schema.String }),
  ),
  /** How many digits X's field takes (0 on a screen with none), and how many it holds now. */
  digits: Schema.Number,
  filled: Schema.Number,
  error: Schema.NullOr(Schema.String),
  /** X's buttons there: its test id where it has one, else "", and its words. */
  buttons: Schema.Array(Schema.Struct({ id: Schema.String, label: Schema.String })),
});
export type ChatPasscode = typeof ChatPasscode.Type;

/**
 * X's conversation info (its More, or its title), by the page X shows in it. `other` is a page
 * Xtend does not draw (a group's, Block Screenshots, a theme): X's own shows over the main area.
 */
const ChatInfoPage = Schema.Union([
  Schema.Struct({
    page: Schema.Literal("info"),
    name: Schema.String,
    /** X's line under the name: the @handle, or a group's members. */
    sub: Schema.String,
    avatars: Schema.Array(Schema.String),
    /** X's header pencil (Edit nickname, or a group's Edit Group), by its label. */
    edit: Schema.NullOr(Schema.String),
    /** X's round buttons (Voice, Video, Profile, More): `menu` opens X's list of the rest. */
    actions: Schema.Array(
      Schema.Struct({
        label: Schema.String,
        icon: Schema.String,
        disabled: Schema.Boolean,
        menu: Schema.Boolean,
        handle: Schema.NullOr(Schema.String),
      }),
    ),
    rows: Schema.Array(
      Schema.Struct({
        label: Schema.String,
        value: Schema.NullOr(Schema.String),
        icon: Schema.String,
        disabled: Schema.Boolean,
      }),
    ),
  }),
  Schema.Struct({
    page: Schema.Literal("vanishing"),
    title: Schema.String,
    note: Schema.String,
    options: Schema.Array(
      Schema.Struct({ label: Schema.String, selected: Schema.Boolean, disabled: Schema.Boolean }),
    ),
  }),
  Schema.Struct({
    page: Schema.Literal("safety"),
    title: Schema.String,
    /** X's safety number: its rows of five-digit groups. */
    numbers: Schema.Array(Schema.Array(Schema.String)),
    note: Schema.String,
    /** X's Mark as verified, or Mark as unverified once it is. */
    button: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({
    page: Schema.Literal("nickname"),
    title: Schema.String,
    note: Schema.String,
    label: Schema.String,
    /** What X's field holds: the nickname X keeps, end-to-end encrypted, visible only to the user. */
    value: Schema.String,
    /** X's line under the field: characters left, or that it is too long. */
    hint: Schema.NullOr(Schema.String),
    save: Schema.String,
    remove: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({ page: Schema.Literal("other"), title: Schema.String }),
]);
export type ChatInfoPage = typeof ChatInfoPage.Type;

/** X's confirm over its conversation info (Block Messages, Delete conversation), in X's words. */
const ChatConfirm = Schema.Struct({
  title: Schema.String,
  description: Schema.String,
  buttons: Schema.Array(Schema.String),
});
export type ChatConfirm = typeof ChatConfirm.Type;

/** One look at X's Chat. A null part is one X does not draw now (another page, still loading). */
const ChatRead = Schema.Struct({
  path: Schema.String,
  /** X shows its passcode screen: nothing else is readable until the user types it in X. */
  locked: Schema.Boolean,
  inbox: Schema.NullOr(Schema.Array(ChatRow)),
  /** X's "Message Requests" row atop the inbox: who asked, as X sums it up. */
  requestsRow: Schema.NullOr(Schema.Struct({ summary: Schema.String, unread: Schema.Boolean })),
  requests: Schema.NullOr(Schema.Array(ChatRow)),
  title: Schema.NullOr(Schema.String),
  items: Schema.NullOr(Schema.Array(ChatItem)),
  /** X draws its composer on the conversation: the user can write in it. */
  composer: Schema.Boolean,
  /** X asks the user to accept this conversation's request first, in its own words. */
  request: Schema.NullOr(Schema.String),
  search: Schema.NullOr(Schema.Array(ChatRow)),
  passcode: Schema.NullOr(ChatPasscode),
  info: Schema.NullOr(ChatInfoPage),
  confirm: Schema.NullOr(ChatConfirm),
});
export type ChatRead = typeof ChatRead.Type;

/**
 * What X's chat embed draws on X's page at `path`, by X's own test ids and markup. Runs in X's
 * page as its own source (`readChat.toString()`), so it uses nothing outside itself.
 */
export function readChat(doc: Document, path: string): ChatRead {
  const roots = [...doc.querySelectorAll('[data-testid^="xchatEmbed"]')].flatMap((host) =>
    host.shadowRoot === null ? [] : [host.shadowRoot],
  );
  const all = (selector: string) => roots.flatMap((r) => [...r.querySelectorAll(selector)]);
  const has = (selector: string) => all(selector).length > 0;
  const text = (el: Element | null | undefined) => el?.textContent?.trim() ?? "";
  // X's row (its inbox, requests and search results share it): face, then name and time over
  // preview, then muted and unread marks.
  const row = (item: Element, id: string): ChatRow | null => {
    const link = item.matches("a[href]") ? item : item.querySelector("a[href]");
    const body = item.querySelector("[data-inbox-row]")?.children[1];
    const [head, sub] = [...(body?.children ?? [])];
    if (link === null || head === undefined) return null;
    return {
      id,
      href: link.getAttribute("href") ?? "",
      name: text(head.firstElementChild),
      avatars: [...item.querySelectorAll("img")].map((i) => i.getAttribute("src") ?? ""),
      preview: text(sub?.firstElementChild),
      time: text(head.children[1]),
      unread: sub?.querySelector('[data-icon="icon-circle-fill"]') != null,
      muted: sub?.querySelector('[data-icon="icon-bell-off"]') != null,
      pinned: head.querySelector('[data-icon="icon-pin"]') != null,
      group: id.startsWith("g"),
    };
  };
  const rows = (selector: string, prefix: string, empty: string) => {
    const found = all(selector).flatMap((el) => {
      const r = row(el, (el.getAttribute("data-testid") ?? "").slice(prefix.length));
      return r === null ? [] : [r];
    });
    return found.length > 0 || has(empty) ? found : null;
  };
  // A message's words without X's footer (its time and ticks) or Show more.
  const words = (el: Element | null) => {
    if (el === null) return "";
    const copy = el.cloneNode(true) as Element;
    for (const extra of copy.querySelectorAll('[aria-hidden="true"], .absolute, button'))
      extra.remove();
    return text(copy);
  };
  const item = (el: Element): ChatItem => {
    const testid = el.getAttribute("data-testid") ?? "";
    if (testid.startsWith("dm-informational-item-"))
      return { kind: "info", id: testid.slice(22), text: text(el) };
    const id = testid.slice("message-".length);
    return {
      kind: "message",
      id,
      mine: el.classList.contains("justify-end"),
      sender: text(el.querySelector('span[hidden][id$="-sender"]')),
      text: words(el.querySelector(`[data-testid="message-text-${CSS.escape(id)}"]`)),
      time: text(el.querySelector('span[hidden][id$="-time"]')) || null,
      media: text(el.querySelector('span[hidden][id$="-kind"]')) || null,
      reactions: [...el.querySelectorAll('[style*="message-info"] button')].map((b) => ({
        emoji: text(b.children[0]),
        count: Number(text(b.children[1]) || "1") || 1,
      })),
      status:
        (["pending", "failed"] as const).find((s) => s === el.getAttribute("data-send-status")) ??
        "sent",
    };
  };
  const list = all('[data-testid="dm-message-list"]')[0];
  const items =
    list === undefined
      ? []
      : [
          ...list.querySelectorAll(
            '[data-testid^="message-"][data-send-status], [data-testid^="dm-informational-item-"]',
          ),
        ].map(item);
  const requestsRow = all('[data-testid="dm-message-requests-inbox-row"]')[0];
  const composer = has('[data-testid="dm-composer-textarea"]');
  const request = has('[data-testid="dm-message-request-prompt"]')
    ? text(all('[data-testid="dm-message-request-description"]')[0])
    : null;
  const searching = all('[data-testid="dm-search-input"]').some(
    (i) => i instanceof HTMLInputElement && i.value.trim() !== "",
  );
  const options = all('[id^="dm-search-conversation-option-"]').flatMap((el) => {
    const [face, title, line] = [...el.children];
    const href = el.getAttribute("href") ?? "";
    // X's results name the conversation in the link; its row id is the result's own.
    const id = href.split("/").at(-1)?.replaceAll("-", ":") ?? "";
    return [
      {
        id,
        href,
        name: text(title),
        avatars: [...(face?.querySelectorAll("img") ?? [])].map((i) => i.getAttribute("src") ?? ""),
        preview: text(line),
        time: "",
        unread: false,
        muted: false,
        pinned: false,
        group: id.startsWith("g"),
      },
    ];
  });
  // X's passcode screens: its welcome over its notes, or a title over X's digit field, one input
  // over a box per digit. Only how many boxes X has filled is read, never what is in them.
  const welcome = all('[data-testid="pin-onboarding-title"]')[0];
  const pinTitle = all('[data-testid="pin-title"]')[0];
  const pinField = '[data-testid="pin-code-input-container"]';
  const withField = (el: Element | null | undefined): Element | null =>
    el == null || el.querySelector(pinField) !== null ? (el ?? null) : withField(el.parentElement);
  const pinScreen =
    welcome?.parentElement ?? withField(pinTitle) ?? pinTitle?.parentElement?.parentElement ?? null;
  const pinBoxes = [
    ...(pinScreen?.querySelectorAll(`${pinField} > [aria-hidden="true"] > div`) ?? []),
  ];
  const passcode =
    pinScreen === null
      ? null
      : {
          title: text(welcome ?? pinTitle),
          subtitle:
            welcome === undefined
              ? text(pinTitle?.nextElementSibling ?? pinTitle?.parentElement?.nextElementSibling)
              : "",
          notes:
            welcome === undefined
              ? []
              : [...(welcome.nextElementSibling?.children ?? [])].map((note) => {
                  const [title, line] = [...(note.lastElementChild?.children ?? [])];
                  return {
                    icon: note.querySelector("svg[data-icon]")?.getAttribute("data-icon") ?? "",
                    title: text(title),
                    text: text(line),
                  };
                }),
          digits: pinBoxes.length,
          filled: pinBoxes.filter((b) => b.childElementCount > 0).length,
          error: text(pinScreen.querySelector('[data-testid="pin-error"]')) || null,
          buttons: [...pinScreen.querySelectorAll("button")].map((b) => ({
            id: b.getAttribute("data-testid") ?? "",
            label: text(b),
          })),
        };
  // X's conversation info is its dialog titled out of sight; a confirm over it is one titled in
  // view. X draws them in its chat roots or in its document.
  const dialogs = [...doc.querySelectorAll('[role="dialog"]'), ...all('[role="dialog"]')];
  const heading = (d: Element) => d.querySelector("h1, h2, h3");
  const infoBox = dialogs.find((d) => heading(d)?.classList.contains("sr-only")) ?? null;
  const iconOf = (el: Element | null | undefined) =>
    el?.querySelector("svg[data-icon]")?.getAttribute("data-icon") ?? "";
  const listButtons = (scope: Element) => [
    ...scope.querySelectorAll('[role="list"] > li > button'),
  ];
  const labelOf = (b: Element) => text(b.querySelector('[data-slot="xds-list-label"]'));
  const disabled = (b: Element | null | undefined) =>
    b != null && (b.hasAttribute("disabled") || b.getAttribute("aria-disabled") === "true");
  // Every page starts with X's header: its Back first, then a title, or the info's own buttons.
  const head = infoBox?.querySelector("button")?.parentElement ?? null;
  const readInfo = (box: Element, header: Element): ChatInfoPage => {
    const body = header.nextElementSibling;
    if (header.children.length === 2 && text(header.children[1]) === "") {
      const [avatar, names] = [...(body?.children ?? [])];
      const [actionsRow, lists] = [
        ...(body?.nextElementSibling?.firstElementChild?.children ?? []),
      ];
      return {
        page: "info",
        name: text(names?.children[0]),
        sub: text(names?.children[1]),
        avatars: [...(avatar?.querySelectorAll("img") ?? [])].map(
          (i) => i.getAttribute("src") ?? "",
        ),
        edit: header.children[1]?.querySelector("button")?.getAttribute("aria-label") ?? null,
        actions: [...(actionsRow?.children ?? [])].flatMap((item) => {
          const control = item.querySelector("a[aria-label], button[aria-label]");
          if (control === null) return [];
          const href = /^https:\/\/x\.com\/([A-Za-z0-9_]{1,15})$/.exec(
            control.getAttribute("href") ?? "",
          );
          return [
            {
              label: control.getAttribute("aria-label") ?? "",
              icon: iconOf(control),
              disabled: disabled(control),
              menu: iconOf(control) === "icon-more",
              handle: href?.[1] ?? null,
            },
          ];
        }),
        rows: (lists === undefined ? [] : listButtons(lists)).flatMap((b) =>
          b.querySelector('[data-slot="xds-list-leading"]') === null
            ? []
            : [
                {
                  label: labelOf(b),
                  value:
                    text(b.querySelector('[data-slot="xds-list-label"]')?.nextElementSibling) ||
                    null,
                  icon: iconOf(b.querySelector('[data-slot="xds-list-leading"]')),
                  disabled: disabled(b),
                },
              ],
        ),
      };
    }
    const title = text(header.children[1]);
    if (box.querySelector('svg[data-icon="icon-stopwatch"]') !== null)
      return {
        page: "vanishing",
        title,
        note: text(box.querySelector('svg[data-icon="icon-stopwatch"]')?.parentElement),
        options: listButtons(box).map((b) => ({
          label: labelOf(b),
          // X marks the time set with a check after its label.
          selected:
            b
              .querySelector('[data-slot="xds-list-label"]')
              ?.nextElementSibling?.querySelector("svg") != null,
          disabled: disabled(b),
        })),
      };
    // X's nickname page: its note (an info icon), then a label over X's field and X's hint.
    const field = box.querySelector('input:not([type]), input[type="text"]');
    const column = body?.firstElementChild;
    if (
      field instanceof HTMLInputElement &&
      column?.firstElementChild?.querySelector('svg[data-icon="icon-information-circle"]') != null
    ) {
      const block = column.children[1];
      return {
        page: "nickname",
        title,
        note: text(column.firstElementChild),
        label: text(block?.firstElementChild),
        value: field.value,
        hint: text(block?.children[2]) || null,
        save: text(header.children[2]),
        remove: text(column.querySelector(":scope > button")) || null,
      };
    }
    // X's safety number sits in a plain list row (no button), in rows of five-digit groups; X's
    // placeholder while it loads wraps each group alone.
    if (
      [...box.querySelectorAll('[role="list"] > li')].some(
        (li) => li.firstElementChild?.tagName === "DIV",
      )
    ) {
      const groups = [...box.querySelectorAll("*")].filter(
        (e) => e.children.length === 0 && /^\d{5}$/.test(text(e)),
      );
      const lines = [...new Set(groups.map((g) => g.parentElement))].filter(
        (line) => line !== null && line.children.length > 1,
      );
      return {
        page: "safety",
        title,
        numbers: lines.map((line) => [...(line?.children ?? [])].map((g) => text(g))),
        note: text(body?.children[1]),
        button: text(body?.querySelector(":scope > button")) || null,
      };
    }
    return { page: "other", title };
  };
  const info = infoBox === null || head === null ? null : readInfo(infoBox, head);
  const confirmBox =
    info === null
      ? undefined
      : dialogs.find(
          (d) => d !== infoBox && heading(d) !== null && !heading(d)!.classList.contains("sr-only"),
        );
  return {
    path,
    locked: has('[data-testid="pin-code-input-container"], [data-testid="pin-title"]'),
    inbox: has('[data-testid="dm-inbox-panel"]')
      ? rows(
          '[data-testid^="dm-conversation-item-"]',
          "dm-conversation-item-",
          '[data-testid="dm-empty-inbox"]',
        )
      : null,
    requestsRow:
      requestsRow === undefined
        ? null
        : {
            summary: text(requestsRow.querySelector("[data-inbox-row]")?.children[1]?.children[1]),
            unread:
              requestsRow.querySelector('[data-testid="dm-message-requests-inbox-row-unread"]') !=
              null,
          },
    requests: rows(
      '[data-testid^="dm-message-request-item-"]',
      "dm-message-request-item-",
      '[data-testid="dm-message-requests-empty"]',
    ),
    title: text(all('[data-testid="dm-conversation-username"]')[0]) || null,
    // A conversation with no messages yet (one just started) is drawn once X draws its composer.
    items: items.length > 0 || composer || request !== null ? items : null,
    composer,
    request,
    search: searching ? options : null,
    passcode,
    info,
    confirm:
      confirmBox === undefined
        ? null
        : {
            title: text(heading(confirmBox)),
            description: text(confirmBox.querySelector("p")),
            buttons: [...confirmBox.querySelectorAll("button")].map((b) => text(b)),
          },
  };
}

/** The Chat screen's copy of X's Chat; in memory only, so an account switch (a new window) drops it. */
export interface ChatState {
  readonly path: string | null;
  readonly locked: boolean;
  readonly inbox: ReadonlyArray<ChatRow> | null;
  readonly requestsRow: ChatRead["requestsRow"];
  readonly requests: { readonly path: string; readonly rows: ReadonlyArray<ChatRow> } | null;
  /**
   * The conversation X last drew, by X's path. `first` is its first item's list index: it drops
   * by as many as X drew above it, so a list keeps its place when older messages arrive.
   */
  readonly conversation: {
    readonly path: string;
    readonly title: string | null;
    readonly items: ReadonlyArray<ChatItem>;
    readonly first: number;
    readonly composer: boolean;
    readonly request: string | null;
  } | null;
  readonly search: ReadonlyArray<ChatRow> | null;
  readonly passcode: ChatPasscode | null;
  readonly info: ChatInfoPage | null;
  readonly confirm: ChatConfirm | null;
}

export const emptyChat: ChatState = {
  path: null,
  locked: false,
  inbox: null,
  requestsRow: null,
  requests: null,
  conversation: null,
  search: null,
  passcode: null,
  info: null,
  confirm: null,
};

export const chatAtom = Atom.make(emptyChat).pipe(Atom.keepAlive);

/**
 * `known` with X's window `read` laid over it. X draws only the rows near its scroll, so a read is
 * a window: what X draws between two of its rows is all there is there (a row gone was deleted),
 * a row X moved (a new message lifts a conversation) moves, and what lies outside the window stays.
 */
export const mergeWindow = <A extends { readonly id: string }>(
  known: ReadonlyArray<A>,
  read: ReadonlyArray<A>,
): ReadonlyArray<A> => {
  const at = new Map(known.map((k, i) => [k.id, i]));
  const shown = new Set(read.map((r) => r.id));
  const first = known.findIndex((k) => shown.has(k.id));
  if (first === -1) return read;
  const gone = new Set<number>();
  for (let i = 1; i < read.length; i++) {
    const from = at.get(read[i - 1]!.id);
    const to = at.get(read[i]!.id);
    if (from !== undefined && to !== undefined) for (let j = from + 1; j < to; j++) gone.add(j);
  }
  const rest = known.filter((k, i) => !shown.has(k.id) && !gone.has(i));
  return [...rest.slice(0, first), ...read, ...rest.slice(first)];
};

/** Where a conversation's list starts counting, so older items can take the indexes before it. */
const FIRST = 1_000_000;

/** The Chat screen's state after one read of X's page. */
export const mergeChat = (state: ChatState, read: ChatRead): ChatState => {
  const was = state.conversation?.path === read.path ? state.conversation : null;
  const items = read.items === null ? null : mergeWindow(was?.items ?? [], read.items);
  const top = was?.items[0];
  const lifted = top === undefined || items === null ? 0 : items.findIndex((i) => i.id === top.id);
  return {
    path: read.path,
    locked: read.locked,
    inbox:
      read.inbox !== null
        ? mergeWindow(state.inbox ?? [], read.inbox)
        : state.inbox?.some((r) => r.href === read.path && r.unread)
          ? // X marks the conversation it shows read: so does the inbox kept while X draws none.
            state.inbox.map((r) => (r.href === read.path ? { ...r, unread: false } : r))
          : state.inbox,
    requestsRow: read.inbox === null ? state.requestsRow : read.requestsRow,
    requests: read.requests === null ? state.requests : { path: read.path, rows: read.requests },
    conversation:
      items === null
        ? state.conversation
        : {
            path: read.path,
            title: read.title ?? was?.title ?? null,
            items,
            first: (was?.first ?? FIRST) - Math.max(0, lifted),
            composer: read.composer,
            request: read.request,
          },
    search: read.search,
    passcode: read.passcode,
    info: read.info,
    confirm: read.confirm,
  };
};

const decodeRead = Schema.decodeUnknownOption(
  Schema.Struct({ hash: Schema.String, read: ChatRead }),
);

/**
 * The next look at X's Chat that differs from the one hashed `last`: X's page watches its chat
 * roots and answers once they change, or after a while with what it has. Null when the page could
 * not answer (none, or loading anew).
 */
const nextRead = async (last: string, token: number, signal: AbortSignal) => {
  const answer = await xRunHeld(
    `(async () => {
    const read = ${readChat.toString()};
    const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); };
    // X's info on a conversation (its path plus /info) is a dialog over that conversation.
    const look = () => { const read_ = read(document, location.pathname.replace(/\\/info$/, "")); return { hash: hash(JSON.stringify(read_)), read: read_ }; };
    const now = look();
    if (now.hash !== ${JSON.stringify(last)}) return now;
    return new Promise((done) => {
      let quiet;
      const end = () => {
        observer.disconnect(); clearTimeout(quiet); clearTimeout(cap);
        if (window.__xtendChatWatch?.token === ${token}) delete window.__xtendChatWatch;
      };
      const finish = () => { end(); done(look()); };
      const watch = () => {
        for (const host of document.querySelectorAll('[data-testid^="xchatEmbed"]'))
          // X marks a message sent or failed by its attribute alone.
          if (host.shadowRoot) observer.observe(host.shadowRoot, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["data-send-status"] });
      };
      // X draws a burst of changes at once: one look once it settles.
      const observer = new MutationObserver(() => {
        watch();
        clearTimeout(quiet);
        quiet = setTimeout(() => { if (look().hash !== ${JSON.stringify(last)}) finish(); }, 120);
      });
      // X may draw its dialogs (the conversation info) in its document, where a value redraws as text.
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      watch();
      const cap = setTimeout(finish, 20000);
      window.__xtendChatWatch = { token: ${token}, stop: () => { end(); done(null); } };
    });
  })()`,
    signal,
  );
  return Option.getOrNull(decodeRead(answer));
};

let watches = 0;

/**
 * Reads X's Chat into `onRead` until `signal` ends it: each time X's chat redraws. Only for the
 * Chat screen while it is open; a page that could not answer is asked again a second later.
 */
export const watchChat = (signal: AbortSignal, onRead: (read: ChatRead) => void) => {
  const token = ++watches;
  // X's page holds its own watch until told: ending here ends it there too, reading nothing more.
  signal.addEventListener(
    "abort",
    () =>
      void xRun(
        `window.__xtendChatWatch?.token === ${token} && window.__xtendChatWatch.stop(), true`,
      ),
    { once: true },
  );
  void (async () => {
    let last = "";
    while (!signal.aborted) {
      const next = await nextRead(last, token, signal);
      if (signal.aborted) return;
      if (next === null) await new Promise((r) => setTimeout(r, 1000));
      else {
        last = next.hash;
        onRead(next.read);
      }
    }
  })();
};

/**
 * Scrolls X's own list one screen, so X draws what lies past it: the inbox down to older
 * conversations, a conversation up to older messages. Reads nothing and presses nothing.
 */
export const xChatScroll = (list: "inbox" | "messages") =>
  xRun(`(() => {
    const testid = ${JSON.stringify(list === "inbox" ? "dm-conversation-scroller" : "dm-message-list")};
    const roots = [...document.querySelectorAll('[data-testid^="xchatEmbed"]')].flatMap((h) => (h.shadowRoot ? [h.shadowRoot] : []));
    const box = roots.map((r) => r.querySelector('[data-testid="' + testid + '"]')).find(Boolean);
    const scroller = box && [box, ...box.querySelectorAll("*")].find((e) => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY));
    if (!scroller) return false;
    scroller.scrollBy(0, ${list === "inbox" ? 1 : -1} * scroller.clientHeight * 0.8);
    return true;
  })()`);

/**
 * Types `query` into the search of X's Chat page (never a chat drawer) as a keystroke does; "" closes
 * it, only while X's field still holds the query Xtend typed. `wait`: X was just moved, so its field
 * gets a moment. False when X draws none (its conversation and requests pages). Nothing is sent.
 */
export const xChatSearch = (query: string, wait = false) =>
  xRun(`(async () => {
    const query = ${JSON.stringify(query)};
    // Each call is the latest: a later one (the screen's own close when it goes) ends this wait.
    const run = (window.__xtendChatSearchRun = (window.__xtendChatSearchRun ?? 0) + 1);
    const field = () => {
      const onChat = location.pathname === "/i/chat" || location.pathname.startsWith("/i/chat/");
      const input = onChat ? document.querySelector('[data-testid="xchatEmbedRoute"]')?.shadowRoot?.querySelector('[data-testid="dm-search-input"]') : null;
      return input instanceof HTMLInputElement ? input : null;
    };
    for (let i = 0; i < ${wait ? 20 : 0} && field() === null; i++) await new Promise((r) => setTimeout(r, 150));
    if (window.__xtendChatSearchRun !== run) return false;
    const input = field();
    if (input === null) return false;
    const root = input.getRootNode();
    const mine = window.__xtendChatQuery;
    if (query === "") {
      delete window.__xtendChatQuery;
      if (mine !== undefined && input.value === mine) root.querySelector('[data-testid="dm-search-close"]')?.click();
      return true;
    }
    // React keeps the field's value itself: its native setter and an input event are a keystroke.
    input.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, query);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    window.__xtendChatQuery = query;
    return true;
  })()`);

/** X's paths a Chat screen may open: X's own row links, never anything else. */
export const isChatPath = (path: string) =>
  /^\/i\/chat(\/requests(\/other)?)?(\/[A-Za-z0-9_-]{1,80})?$/.test(path);

/**
 * Script steps in X's page: X's chat roots, a lookup in them, a short wait for a check, an
 * element's words as X shows them, and whether X now asks the user something of its own (a
 * dialog, a menu X keeps open on a choice, its editor on an edit). A closing popup asks nothing.
 */
const IN_CHAT = `
    const roots = () => [...document.querySelectorAll('[data-testid^="xchatEmbed"]')].flatMap((h) => (h.shadowRoot ? [h.shadowRoot] : []));
    const find = (s) => roots().map((r) => r.querySelector(s)).find(Boolean) ?? null;
    const wait = async (check, tries = 20) => {
      for (let i = 0; i < tries; i++) {
        const found = check();
        if (found) return found;
        await new Promise((r) => setTimeout(r, 100));
      }
      return check();
    };
    const words = (el) => {
      const copy = el.cloneNode(true);
      for (const hidden of copy.querySelectorAll(".sr-only")) hidden.remove();
      return copy.textContent.trim();
    };
    const asks = () => {
      const up = ':is([role="dialog"], [role="alertdialog"]):not([data-ending-style])';
      return !!document.querySelector(up) || roots().some((r) => r.querySelector(up + ', [role="menu"]:not([data-ending-style]), [data-testid="dm-composer-edit-mode"]'));
    };`;

/** X still asks the user something in its chat. */
const asking = () => `(() => { ${IN_CHAT} return asks(); })()`;

/**
 * Steps on message `id` in X's open conversation: `hover` shows X's hover bar on it as a pointer
 * over it does, `menu` opens X's "..." there and answers its own rows, `reactions` opens X's
 * reaction picker there and answers its emoji buttons. Each is null when X draws none.
 */
const onMessage = (id: string) => `
    const testid = (name) => '[data-testid="' + name + CSS.escape(${JSON.stringify(id)}) + '"]';
    const hover = async () => {
      const bubble = find(testid("message-"))?.querySelector('[role="group"], [role="article"]');
      if (!bubble) return null;
      const box = bubble.getBoundingClientRect();
      const at = { bubbles: true, composed: true, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
      bubble.dispatchEvent(new MouseEvent("mouseover", at));
      bubble.dispatchEvent(new MouseEvent("mousemove", at));
      return wait(() => find(testid("message-overflow-button-")));
    };
    const menu = async () => {
      const more = await hover();
      if (!more) return null;
      if (more.getAttribute("aria-expanded") !== "true") more.click();
      const open = await wait(() => {
        const menus = roots().flatMap((r) => [...r.querySelectorAll('[role="menu"]')]);
        return menus.length === 1 && menus[0].querySelector('[role="menuitem"]') ? menus[0] : null;
      });
      if (!open) return null;
      const rows = [...open.querySelectorAll('[role="menuitem"]')].filter((r) => r.closest('[role="menu"]') === open);
      return { more, open, rows };
    };
    const reactions = async () => {
      const react = (await hover()) && find(testid("message-reaction-button-"));
      if (!react) return null;
      if (react.getAttribute("aria-expanded") !== "true") react.click();
      const buttons = await wait(() => {
        const found = roots().flatMap((r) => [...r.querySelectorAll('[role="dialog"] button[aria-pressed]')]);
        return found.length > 0 ? found : null;
      });
      return buttons ? { react, buttons } : null;
    };`;

/** X's "..." on a message: each row in X's words, with its icon (the same in every language). */
const ChatMenu = Schema.Struct({
  rows: Schema.Array(Schema.Struct({ label: Schema.String, icon: Schema.String })),
  /** What X says about the message there (when it was sent, who saw it), not pressable. */
  info: Schema.Array(Schema.String),
});
export type ChatMenu = typeof ChatMenu.Type;
const decodeMenu = Schema.decodeUnknownOption(ChatMenu);

/**
 * X's "..." on message `id` in X's conversation `path`, read for the user's click on Xtend's.
 * Presses nothing: X's menu closes again. Null when X draws no such message or menu there.
 */
export const xChatMenu = async (path: string, id: string) =>
  Option.getOrNull(
    decodeMenu(
      await xRun(`(async () => {
    ${IN_CHAT}
    ${onMessage(id)}
    if (location.pathname !== ${JSON.stringify(path)}) return null;
    const shown = await menu();
    if (!shown) return null;
    // A row opening a list of its own (who saw it) is a line about the message, as X's plain lines are.
    const rows = shown.rows.filter((r) => !r.hasAttribute("aria-haspopup")).map((r) => ({ label: words(r), icon: r.querySelector("svg[data-icon]")?.getAttribute("data-icon") ?? "" }));
    const info = [...shown.open.querySelectorAll('[role="none"], [role="menuitem"][aria-haspopup]')].map(words).filter((w) => w !== "");
    shown.more.click();
    return { rows, info };
  })()`),
    ),
  );

/**
 * Presses row `label` of X's "..." on message `id` for the user's click. What X asks next (Delete's
 * confirm, Forward's picker, Info) shows over the main area until the user answers it there.
 * "done" once X took it; null when X draws no such message or row, and nothing was pressed.
 */
export const xChatMenuPress = async (
  path: string,
  id: string,
  label: string,
  over: (shown: boolean) => void,
) => {
  const answer = await xPressOver(
    (mine) => `(async () => {
    ${IN_CHAT}
    ${onMessage(id)}
    if (location.pathname !== ${JSON.stringify(path)} || !${mine}) return null;
    const shown = await menu();
    const row = shown?.rows.find((r) => words(r) === ${JSON.stringify(label)});
    if (location.pathname !== ${JSON.stringify(path)}) return null;
    if (!row || !${mine}) return (shown?.more.click(), null);
    row.click();
    await new Promise((r) => setTimeout(r, 300));
    return (await wait(asks, 5)) ? "over" : "done";
  })()`,
    asking(),
    over,
  );
  return answer === "over" || answer === "done" || answer === "cancelled" ? answer : null;
};

const Reactions = Schema.Array(Schema.Struct({ emoji: Schema.String, selected: Schema.Boolean }));
const decodeReactions = Schema.decodeUnknownOption(Reactions);

/**
 * X's quick reactions on message `id`, read from X's own picker for the user's click on Xtend's:
 * each emoji, and whether it is the user's reaction now. Presses nothing; null when X offers none.
 */
export const xChatReactions = async (path: string, id: string) =>
  Option.getOrNull(
    decodeReactions(
      await xRun(`(async () => {
    ${IN_CHAT}
    ${onMessage(id)}
    if (location.pathname !== ${JSON.stringify(path)}) return null;
    const picker = await reactions();
    if (!picker) return null;
    const quick = picker.buttons.map((b) => ({ emoji: b.getAttribute("aria-label") ?? "", selected: b.getAttribute("aria-pressed") === "true" }));
    picker.react.click();
    return quick;
  })()`),
    ),
  );

/**
 * Picks `emoji` in X's reaction picker on message `id` for the user's click; picking the user's
 * own reaction again takes it back, as in X. Null when X offers no such reaction there.
 */
export const xChatReact = async (path: string, id: string, emoji: string) =>
  (await xPressOver(
    (mine) => `(async () => {
    ${IN_CHAT}
    ${onMessage(id)}
    if (location.pathname !== ${JSON.stringify(path)} || !${mine}) return null;
    const picker = await reactions();
    const button = picker?.buttons.find((b) => b.getAttribute("aria-label") === ${JSON.stringify(emoji)});
    if (location.pathname !== ${JSON.stringify(path)}) return null;
    if (!button || !${mine}) return (picker?.react.click(), null);
    button.click();
    return "done";
  })()`,
    asking(),
    () => {},
  )) === "done" || null;

/** What the user writes in a conversation: a new message, a reply to one, or an edit of their own. */
export interface ChatDraft {
  readonly text: string;
  readonly mode:
    | { readonly kind: "reply"; readonly item: ChatMessage }
    /** `old`: the text X loaded into its own editor for it, all of it, not what X displays. */
    | { readonly kind: "edit"; readonly item: ChatMessage; readonly old: string }
    | null;
}
export const emptyDraft: ChatDraft = { text: "", mode: null };

/**
 * What the user writes in X's Chat: each conversation's draft by X's path, and the one send in
 * flight, whose draft stays until X marks the message it pinned (`id`, null until X draws it).
 * In memory like `chatAtom`, so an account (a window of its own) never sees another's.
 */
export interface ChatWrite {
  readonly drafts: ReadonlyMap<string, ChatDraft>;
  readonly send: {
    readonly path: string;
    readonly text: string;
    /** An edit's message as it read before. */
    readonly old: string | null;
    readonly id: string | null;
  } | null;
}
export const chatWriteAtom = Atom.make<ChatWrite>({ drafts: new Map(), send: null }).pipe(
  Atom.keepAlive,
);

/** `write` once its send ends: a sent one takes its draft with it; otherwise the draft stays. */
export const endSend = (write: ChatWrite, sent: boolean): ChatWrite => {
  const drafts = new Map(write.drafts);
  if (sent && write.send !== null) drafts.delete(write.send.path);
  return { drafts, send: null };
};

/** Whether X shows `a` as `b`: the same words, however X lays out their spaces and lines. */
export const sameWords = (a: string, b: string) =>
  a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/**
 * X's mark, in `read`, on the message the send in flight pinned: "sent" once X marks it so with the
 * sent text (an edit's new text, no longer its old), "failed", or null while X has neither.
 */
export const sendMark = ({ send }: ChatWrite, read: ChatRead) => {
  if (send?.id == null || read.path !== send.path) return null;
  const message = read.items?.find((i) => i.id === send.id);
  if (message?.kind !== "message") return null;
  if (message.status === "failed") return "failed";
  const shows =
    sameWords(message.text, send.text) && !(send.old !== null && sameWords(message.text, send.old));
  return message.status === "sent" && shows ? "sent" : null;
};

const Sent = Schema.Struct({
  status: Schema.Literals(["sent", "pending", "failed", "draft"]),
  /** X's id for the message this send pinned; null when X drew none. */
  id: Schema.NullOr(Schema.String),
});
const decodeSent = Schema.decodeUnknownOption(Sent);

/**
 * Script steps in X's page on X's composer for conversation `path`, whose messages Xtend knows by
 * `known`, about message `target`: the checks every press needs, and `back`, which takes back what
 * the click put there. Starts by answering null, or "draft", when X's composer is not plainly free.
 */
const inComposer = (path: string, known: ReadonlyArray<string>, target: string, mine: string) => `
    ${IN_CHAT}
    ${onMessage(target)}
    const read = ${readChat.toString()};
    const path = ${JSON.stringify(path)};
    const same = (a, b) => a.replace(/\\s+/g, " ").trim() === b.replace(/\\s+/g, " ").trim();
    const route = () => document.querySelector('[data-testid="xchatEmbedRoute"]')?.shadowRoot ?? null;
    const inRoute = (s) => route()?.querySelector(s) ?? null;
    const messages = () => (read(document, path).items ?? []).filter((i) => i.kind === "message");
    // X's markup names no conversation, but each message id is one conversation's own.
    const known = new Set(${JSON.stringify(known)});
    const showsIt = () => messages().some((m) => known.has(m.id));
    const field = inRoute('[data-testid="dm-composer-textarea"]');
    if (location.pathname !== path || !${mine} || !field || !showsIt()) return null;
    const box = field.closest('[data-testid="dm-composer-container"]') ?? route();
    // This composer, still in X's route, on the conversation the user wrote in; a press also needs
    // the click to be the user's latest.
    const pinned = () => location.pathname === path && field.isConnected && !!route()?.contains(field) && showsIt();
    const ours = () => pinned() && ${mine};
    const replyBar = '[data-testid="dm-composer-reply-bar"]';
    const editMode = '[data-testid="dm-composer-edit-mode"]';
    // Whatever X's composer holds already (text, a reply, an edit) is the user's own, in X.
    if (field.value !== "" || inRoute(replyBar + ", " + editMode)) return { status: "draft", id: null };
    // React keeps the field's value itself: its native setter and an input event are a keystroke.
    const type = (value) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(field, value);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    };
    // Stopping short, even superseded, the click takes back what it put into its own composer (the
    // text it left there, its reply or edit), while X's composer still holds exactly that.
    let left = "";
    let mode = null;
    const back = () => {
      if (!pinned() || field.value !== left) return null;
      if (mode === "edit") inRoute('[data-testid="dm-composer-discard-edit-button"]')?.click();
      if (mode === "reply") [...(inRoute(replyBar)?.querySelectorAll("button") ?? [])].at(-1)?.click();
      if (field.value !== "") type("");
      return null;
    };
    const pick = async (icon, shows) => {
      const shown = await menu();
      const row = shown?.rows.find((r) => r.querySelector('svg[data-icon="' + icon + '"]'));
      if (!ours()) return null;
      if (!row) return (shown?.more.click(), null);
      row.click();
      return wait(() => inRoute(shows));
    };
    // X's own Edit on the target, and the text X loads into its editor for it: all of the message.
    const openEdit = async () => {
      mode = "edit";
      if (!(await pick("icon-pencil-stroke", editMode))) return null;
      await wait(() => field.value !== "");
      left = field.value;
      return left === "" ? null : left;
    };`;

const decodeEdit = Schema.decodeUnknownOption(Schema.Struct({ text: Schema.String }));

/**
 * The text X loads into its own editor when the user edits message `id`, read through X's Edit and
 * then taken back with X's Discard edit, so X's composer is as it was. What the display clips (past
 * X's length, its hidden markdown) is in it. "draft" when X's composer holds the user's; "unread"
 * when X showed no editor text.
 */
export const xChatEditText = async (path: string, id: string, known: ReadonlyArray<string>) => {
  const answer = await xPressOver(
    (mine) => `(async () => {
    ${inComposer(path, known, id, mine)}
    const text = await openEdit();
    back();
    return text === null ? null : { text };
  })()`,
    asking(),
    () => {},
  );
  const text = decodeEdit(answer);
  if (Option.isSome(text)) return text.value;
  return Option.getOrNull(decodeSent(answer))?.status === "draft" ? "draft" : "unread";
};

/**
 * Sends `text` in X's conversation `path` (its read messages: `known`) for the user's click, through
 * X's own composer and Send, after X's own Reply, or Edit, which types only over its `old` text.
 * X's mark on the message it pins answers "sent", "failed", or "pending" while X still sends;
 * "draft" when X's composer already holds something of the user's. Null when nothing was sent.
 */
export const xChatSend = async (
  path: string,
  text: string,
  known: ReadonlyArray<string>,
  to: {
    readonly reply?: string;
    readonly edit?: { readonly id: string; readonly old: string };
  } = {},
) =>
  Option.getOrNull(
    decodeSent(
      await xPressOver(
        (mine) => `(async () => {
    ${inComposer(path, known, to.reply ?? to.edit?.id ?? "", mine)}
    const text = ${JSON.stringify(text)};
    if (${to.reply !== undefined}) {
      const reply = (await hover()) && find(testid("message-reply-button-"));
      if (!ours()) return back();
      mode = "reply";
      reply?.click();
      if (!(reply ? await wait(() => inRoute(replyBar)) : await pick("icon-reply-arrow", replyBar))) return back();
    }
    const edited = ${JSON.stringify(to.edit?.id ?? null)};
    const was = messages().find((m) => m.id === edited)?.text ?? null;
    // Never over unseen text: X's editor must hold just what the user's edit began from.
    if (edited !== null && (await openEdit()) !== ${JSON.stringify(to.edit?.old ?? null)}) return back();
    const before = new Set(messages().map((m) => m.id));
    if (!ours()) return back();
    type(text);
    left = text;
    const send = await wait(() => {
      const button = box.querySelector('[data-testid="dm-composer-send-button"]');
      return button && !button.disabled ? button : null;
    });
    if (!send || !ours()) return back();
    send.click();
    // X's answer, pinned once: the edited message, or the first new one of the user's with this text.
    const id = edited ?? (await wait(() => messages().find((m) => m.mine && !before.has(m.id) && same(m.text, text))?.id, 100));
    if (!id) return { status: "pending", id: null };
    const mark = () => {
      const m = messages().find((x) => x.id === id);
      if (m?.status === "failed") return "failed";
      return m?.status === "sent" && same(m.text, text) && !(was !== null && same(m.text, was)) ? "sent" : null;
    };
    return { status: (await wait(mark, 150)) ?? "pending", id };
  })()`,
        asking(),
        () => {},
      ),
    ),
  );

/**
 * X's own conversation `path` over the main area, for the user to write its first message in X's
 * composer: Xtend writes only where X already draws a message it read, the conversation's sign.
 * True once X draws one (or the user leaves it in X), false when they move on first.
 */
export const xChatFirst = (path: string, over: (shown: boolean) => void) =>
  xPressOver(
    (mine) => `location.pathname === ${JSON.stringify(path)} && ${mine} ? "over" : null`,
    `(() => { ${IN_CHAT} return asks() || (location.pathname === ${JSON.stringify(path)} && !roots().some((r) => r.querySelector('[data-testid^="message-"][data-send-status]'))); })()`,
    over,
  ).then((answer) => (answer === "over" ? true : answer === "cancelled" ? false : null));

/**
 * Answers X's message request on conversation `path` for the user's click with X's own Accept, or
 * its Delete, whose confirm shows over the main area for the user to answer. Null when X asks
 * nothing there.
 */
export const xChatRequest = async (
  path: string,
  answer: "accept" | "delete",
  over: (shown: boolean) => void,
) => {
  const done = await xPressOver(
    (mine) => `(async () => {
    ${IN_CHAT}
    const button = find(${JSON.stringify(`[data-testid="dm-message-request-${answer}-button"]`)});
    if (location.pathname !== ${JSON.stringify(path)} || !button || !${mine}) return null;
    button.click();
    await new Promise((r) => setTimeout(r, 300));
    return (await wait(asks, 5)) ? "over" : "done";
  })()`,
    asking(),
    over,
  );
  return done === "over" || done === "done" || done === "cancelled" ? done : null;
};

/**
 * X's own New message on its inbox, for the user's click: X's dialog to start a chat or a group
 * shows over the main area until the user is done with it (true), or moves on first (false).
 * Null when X drew none.
 */
export const xChatNew = (over: (shown: boolean) => void) =>
  xPressOver(
    (mine) => `(async () => {
    ${IN_CHAT}
    const button = await wait(() => location.pathname === "/i/chat" && find('[data-testid="dm-new-chat-button"]'), 40);
    if (!button || !${mine}) return null;
    button.click();
    return (await wait(asks, 20)) ? "over" : null;
  })()`,
    asking(),
    over,
  ).then((answer) => (answer === "over" ? true : answer === "cancelled" ? false : null));

/**
 * Script steps in X's page on X's conversation info (`IN_CHAT` first): X's dialogs, its info (the
 * one titled out of sight), its header (Back first), its More's list, and a confirm over it.
 */
const IN_INFO = `
    const dialogs = () => [...document.querySelectorAll('[role="dialog"]'), ...roots().flatMap((r) => [...r.querySelectorAll('[role="dialog"]')])];
    const titled = (d) => d.querySelector("h1, h2, h3");
    const infoBox = () => dialogs().find((d) => titled(d)?.classList.contains("sr-only")) ?? null;
    const header = () => infoBox()?.querySelector("button")?.parentElement ?? null;
    const more = () => infoBox()?.querySelector('svg[data-icon="icon-more"]')?.closest("button") ?? null;
    const list = () => dialogs().find((d) => d !== infoBox() && !titled(d)) ?? null;
    const confirmBox = () => dialogs().find((d) => d !== infoBox() && titled(d) && !titled(d).classList.contains("sr-only")) ?? null;
    const named = (els, label) => [...els].find((el) => (el.getAttribute("aria-label") ?? words(el)) === label || words(el) === label) ?? null;
    const openList = async () => {
      const trigger = more();
      if (!trigger) return null;
      if (trigger.getAttribute("aria-expanded") !== "true") trigger.click();
      return wait(() => (list()?.querySelector("button, a") ? list() : null));
    };`;

/** One of X's own controls in its conversation info, pressed for the user's click. */
export type ChatInfoStep =
  /** X's More (or its title) on the conversation, which opens X's info. */
  | { readonly kind: "open" }
  /** X's Back: to X's info from a page in it, or out of X's info. */
  | { readonly kind: "back" }
  /** X's Back until X's info is closed. */
  | { readonly kind: "close" }
  /** X's header pencil: Edit nickname. */
  | { readonly kind: "edit" }
  /** A round button, a row, a page's own button, a row of X's More, or a button of X's confirm. */
  | {
      readonly kind: "action" | "row" | "button" | "menu" | "confirm";
      readonly label: string;
    }
  /** The user's nickname typed into X's own field, then X's Save. */
  | { readonly kind: "save"; readonly text: string };

/**
 * Presses `step` in X's info on conversation `path` for the user's click: "done" once pressed,
 * "refused" when X kept its Save off for the nickname typed, null when X drew no such control.
 * What X draws next is read by the chat's watch.
 */
export const xChatInfoStep = async (path: string, step: ChatInfoStep) => {
  const answer = await xPressOver(
    (mine) => `(async () => {
    ${IN_CHAT}
    ${IN_INFO}
    const path = ${JSON.stringify(path)};
    const step = ${JSON.stringify(step)};
    const here = () => location.pathname === path || location.pathname.startsWith(path + "/");
    if (!here() || !${mine}) return null;
    if (step.kind === "open") {
      const button = find('[data-testid="dm-conversation-more-button"]') ?? find('[data-testid="dm-conversation-username"]');
      if (!button) return null;
      button.click();
      return (await wait(infoBox, 20)) ? "done" : null;
    }
    const box = infoBox();
    if (!box) return null;
    const page = () => infoBox()?.textContent ?? null;
    if (step.kind === "close") {
      for (let i = 0; i < 4 && infoBox() && ${mine}; i++) {
        const before = page();
        infoBox().querySelector("button")?.click();
        await wait(() => page() !== before, 10);
      }
      return infoBox() ? null : "done";
    }
    if (step.kind === "back") return (box.querySelector("button")?.click(), "done");
    if (step.kind === "edit") {
      const edit = header()?.children[1]?.querySelector("button");
      return edit ? (edit.click(), "done") : null;
    }
    if (step.kind === "save") {
      const field = box.querySelector('input:not([type]), input[type="text"]');
      const save = header()?.children[2];
      if (!(field instanceof HTMLInputElement) || !save) return null;
      // React keeps the field's value itself: its native setter and an input event are a keystroke.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, step.text);
      field.dispatchEvent(new Event("input", { bubbles: true }));
      const ready = await wait(() => !header()?.children[2]?.disabled, 10);
      if (!ready || !${mine}) return "refused";
      header().children[2].click();
      return "done";
    }
    if (step.kind === "menu") {
      const shown = await openList();
      const row = shown && named(shown.querySelectorAll("button, a"), step.label);
      if (!row || !${mine}) return (more()?.click(), null);
      row.click();
      return "done";
    }
    const control =
      step.kind === "action" ? named(box.querySelectorAll("a[aria-label], button[aria-label]"), step.label)
      : step.kind === "row" ? [...box.querySelectorAll('[role="list"] > li > button')].find((b) => words(b.querySelector('[data-slot="xds-list-label"]') ?? b) === step.label)
      : step.kind === "confirm" ? named(confirmBox()?.querySelectorAll("button") ?? [], step.label)
      : named(box.querySelectorAll("button"), step.label);
    if (!control || control.disabled) return null;
    control.click();
    return "done";
  })()`,
    asking(),
    () => {},
  );
  return answer === "done" || answer === "refused" ? answer : null;
};

const InfoMenu = Schema.Array(
  Schema.Struct({ label: Schema.String, icon: Schema.String, destructive: Schema.Boolean }),
);
const decodeInfoMenu = Schema.decodeUnknownOption(InfoMenu);

/**
 * The rows of X's More in its info on conversation `path` (Mute, Block Messages, Delete
 * conversation...), read from X's own list for the user's click on Xtend's, then closed again.
 * Presses no row; null when X draws none.
 */
export const xChatInfoMenu = async (path: string) =>
  Option.getOrNull(
    decodeInfoMenu(
      await xRun(`(async () => {
    ${IN_CHAT}
    ${IN_INFO}
    if (!location.pathname.startsWith(${JSON.stringify(path)})) return null;
    const shown = await openList();
    if (!shown) return null;
    const rows = [...shown.querySelectorAll("button, a")].map((r) => ({ label: words(r), icon: r.querySelector("svg[data-icon]")?.getAttribute("data-icon") ?? "", destructive: r.classList.contains("text-red-500") }));
    more()?.click();
    return rows;
  })()`),
    ),
  );

/**
 * X's own info shown over the main area for the user to finish there (its calls: X runs them in a
 * window of its own on call.x.com, which the session view never hosts). True once X's info closes,
 * false when the user moved on first.
 */
export const xChatInfoInX = (over: (shown: boolean) => void) =>
  xPressOver(
    (mine) => `${mine} ? "over" : null`,
    `(() => { ${IN_CHAT} ${IN_INFO} return infoBox() !== null; })()`,
    over,
  ).then((answer) => (answer === "over" ? true : answer === "cancelled" ? false : null));

/** Keys go to X's field one at a time, each once X drew the one before. */
let passcodeKeys: Promise<unknown> = Promise.resolve();

/**
 * Types one key of the user's passcode (a digit, or Backspace) into X's own passcode field, as a
 * keystroke there does. The digit goes from the keystroke to X's page and nowhere else: never
 * kept here, logged or sent. Resolves once X drew it (or moved on to its next screen).
 */
export const xChatPasscodeKey = (key: string) => {
  if (!/^[0-9]$/.test(key) && key !== "Backspace") return Promise.resolve(null);
  const typed = passcodeKeys.then(() =>
    xRun(`(async () => {
    ${IN_CHAT}
    const box = find('[data-testid="pin-code-input-container"]');
    if (!box) return null;
    const input = box.querySelector("input");
    if (!input) return null;
    const filled = () => [...box.querySelectorAll(':scope > [aria-hidden="true"] > div')].filter((b) => b.childElementCount > 0).length;
    const was = filled();
    if (${key === "Backspace"}) {
      if (was === 0) return true;
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
    } else {
      // X adds the digit to what it holds, and takes none past its last box.
      // React keeps the field's value itself: its native setter and an input event are a keystroke.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(key)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    await wait(() => !box.isConnected || filled() !== was, 10);
    return true;
  })()`),
  );
  passcodeKeys = typed.catch(() => null);
  return typed;
};

/**
 * Presses one of X's buttons on its passcode screen (its welcome's Create Passcode, Forgot
 * passcode...) for the user's click, by X's test id, or by its words where it has none.
 */
export const xChatPasscodePress = async (button: ChatPasscode["buttons"][number]) =>
  (await xPressOver(
    (mine) => `(async () => {
    ${IN_CHAT}
    const screen = (find('[data-testid="pin-onboarding-title"]') ?? find('[data-testid="pin-title"]')?.parentElement)?.parentElement;
    const id = ${JSON.stringify(button.id)};
    const button = [...(screen?.querySelectorAll("button") ?? [])].find((b) => id !== "" ? b.getAttribute("data-testid") === id : words(b) === ${JSON.stringify(button.label)});
    if (!button || !${mine}) return null;
    button.click();
    return "done";
  })()`,
    asking(),
    () => {},
  )) === "done" || null;
