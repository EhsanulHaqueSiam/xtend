import { Engage_METHODS, type EngineSpace, type EngineSpacePerson } from "@xtend/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Atom from "effect/reactivity/Atom";
import * as Schema from "effect/Schema";

import { clientRuntime, XtendClient } from "../rpc/client";
import { xGo, xKeepPage, xPressOver, xRun, xRunHeld } from "./x";

/**
 * X's Spaces in Xtend: the dock beside X's screens shows one Space, opened from its card. Opening
 * it reads X's answer for the Space and joins nothing; only the user's click on Start listening
 * makes them a listener, through X's own button on X's own page. X plays the audio in its page,
 * from its own dock, which X keeps across its routes; every control presses X's own.
 */

/** The Space the dock shows; null when it is closed. Kept across screens, as X keeps its dock. */
export const spaceDockAtom = Atom.make<string | null>(null).pipe(Atom.keepAlive);

/** The reminders X's own Set reminder answered with this session, by Space: true once set. */
export const spaceRemindersAtom = Atom.make<ReadonlyMap<string, boolean>>(new Map()).pipe(
  Atom.keepAlive,
);

/** X's word for where a Space is: live, scheduled, or over (with or without its recording). */
export const spacePhase = (space: Pick<EngineSpace, "state" | "recorded">) =>
  space.state === "Running"
    ? "live"
    : space.state === "NotStarted" || space.state === "PrePublished"
      ? "scheduled"
      : space.recorded
        ? "recorded"
        : "ended";

/**
 * The authors of the account's reply targets, read once per open dock: Engage's own list follows
 * every observation, which a Space beside the screen has no use for. Free (no refresh).
 */
export const spaceTargetsAtom = clientRuntime.atom(
  Effect.gen(function* () {
    const client = yield* XtendClient;
    const targets = yield* client[Engage_METHODS.targets]({});
    return new Set(targets.map((t) => t.post.author.handle.toLowerCase()));
  }),
);

const Caption = Schema.Struct({ name: Schema.String, handle: Schema.String, text: Schema.String });
type Caption = typeof Caption.Type;

/** What X's own dock shows of the Space X plays; X draws it only once the user is in one. */
const SpaceDockRead = Schema.Struct({
  /** X's header button: Leave for a listener or speaker, End for the host, Close for a recording. */
  word: Schema.Literals(["Leave", "End", "Close"]),
  /** X's request button as it reads now: "Request to speak", "Request sent"; null when X draws none. */
  request: Schema.NullOr(Schema.String),
  /** X's mic, for a speaker: "Mute" while it is on, "Unmute" while off; null for a listener. */
  mic: Schema.NullOr(Schema.Literals(["Mute", "Unmute"])),
  react: Schema.Boolean,
  /** X's Requested (N), for a host or co-host: requests to speak waiting on them; 0 when X draws none. */
  requested: Schema.Number,
  /** X's captions panel, the lines X shows in it; null while captions are off. */
  captions: Schema.NullOr(Schema.Array(Caption)),
  /** X's player for a recording: where it is and how long it runs (ms), from X's own times. */
  player: Schema.NullOr(
    Schema.Struct({
      at: Schema.Number,
      length: Schema.Number,
      playing: Schema.Boolean,
      /** X's speed button's label ("Speed 1.5x"). */
      speed: Schema.NullOr(Schema.String),
    }),
  ),
});
export type SpaceDockRead = typeof SpaceDockRead.Type;

/**
 * X's dock in X's page: the box under X's layout that holds its header's text button (Leave, End or
 * Close, no label) beside its Collapse. X draws it next to its main column, so the box is the
 * largest one around that button that does not hold the main column. Runs in X's page as source.
 */
function spaceDockRoot(
  doc: Document,
): { readonly box: Element; readonly word: "Leave" | "End" | "Close" } | null {
  for (const b of doc.querySelectorAll('[role="button"], button')) {
    const word = (b.textContent ?? "").trim();
    if (b.hasAttribute("aria-label") || (word !== "Leave" && word !== "End" && word !== "Close"))
      continue;
    let box: Element | null = b.parentElement;
    while (box !== null && box.querySelector('[aria-label="Collapse"]') === null)
      box = box.parentElement;
    if (box === null) continue;
    while (
      box.parentElement !== null &&
      box.parentElement.querySelector('main, [role="main"]') === null
    )
      box = box.parentElement;
    return { box, word };
  }
  return null;
}

/**
 * What X's dock draws now, by X's own labels; null when X draws no dock. Captions are X's panel's
 * lines, each X's name, @handle, then what they said. Runs in X's page as its own source.
 */
function readSpaceDock(doc: Document, root: typeof spaceDockRoot): SpaceDockRead | null {
  const dock = root(doc);
  if (dock === null) return null;
  const labelled = (...labels: ReadonlyArray<string>) =>
    labels.find((l) => dock.box.querySelector(`[aria-label="${l}"]`) !== null) ?? null;
  const panel = dock.box.querySelector('[role="listbox"]');
  const captions: Array<Caption> = [];
  if (panel instanceof HTMLElement) {
    const lines = panel.innerText
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l !== "");
    for (let i = 0; i < lines.length; i++) {
      if (lines[i + 1]?.startsWith("@") === true) {
        captions.push({ name: lines[i]!, handle: lines[i + 1]!.slice(1), text: "" });
        i++;
      } else if (captions.length > 0) {
        const last = captions[captions.length - 1]!;
        captions[captions.length - 1] = {
          ...last,
          text: last.text === "" ? lines[i]! : `${last.text} ${lines[i]}`,
        };
      }
    }
  }
  const mic = labelled("Mute", "Unmute");
  // X's seek slider writes the time played, then the time left with a minus.
  const times = [...dock.box.querySelectorAll("*")].flatMap((e) => {
    const t = e.childElementCount === 0 ? (e.textContent ?? "").trim() : "";
    return /^-?\d{1,2}(:\d{2}){1,2}$/.test(t) ? [t] : [];
  });
  const ms = (t: string) =>
    t
      .replace("-", "")
      .split(":")
      .reduce((n, part) => n * 60 + Number(part), 0) * 1000;
  const played = times.find((t) => !t.startsWith("-"));
  const left = times.find((t) => t.startsWith("-"));
  const speed = dock.box.querySelector('[aria-label^="Speed "]');
  const asks = [...dock.box.querySelectorAll('[role="button"], button')]
    .map((b) => /^Requested \((\d+)\)$/.exec((b.textContent ?? "").trim()))
    .find((m) => m !== null);
  return {
    player:
      played === undefined || left === undefined
        ? null
        : {
            at: ms(played),
            length: ms(played) + ms(left),
            playing: labelled("Pause") !== null,
            speed: speed?.getAttribute("aria-label") ?? null,
          },
    word: dock.word,
    request: labelled("Request to speak", "Request sent", "Join as speaker"),
    mic: mic === "Mute" || mic === "Unmute" ? mic : null,
    react: labelled("React") !== null,
    requested: asks === undefined ? 0 : Number(asks[1]),
    captions: panel === null ? null : captions,
  };
}

/** X's dock as Xtend last read it, and the Space the user joined from Xtend (X's dock names none). */
export interface SpaceLive {
  readonly read: SpaceDockRead | null;
  readonly joined: string | null;
}
export const spaceLiveAtom = Atom.make<SpaceLive>({ read: null, joined: null }).pipe(
  Atom.keepAlive,
);

const decodeRead = Schema.decodeUnknownOption(
  Schema.Struct({ hash: Schema.String, read: Schema.NullOr(SpaceDockRead) }),
);
const READ = `(() => { const read = ${readSpaceDock.toString()}; const root = ${spaceDockRoot.toString()}; return () => read(document, root); })()`;

const decodeDock = Schema.decodeUnknownOption(Schema.NullOr(SpaceDockRead));

/**
 * X's Guests view (its Manage Space), which X draws in its dock's place, its header included, with
 * its own Back. Runs in X's page as source.
 */
function spaceGuestsPanel(doc: Document): Element | null {
  const title = [...doc.querySelectorAll("h2")].find(
    (h) =>
      (h.textContent ?? "").trim() === "Guests" &&
      h.parentElement?.querySelector('[aria-label="Back"]') != null,
  );
  return title?.parentElement?.parentElement ?? null;
}
const GUESTS_UP = `(${spaceGuestsPanel.toString()})(document) !== null`;

/**
 * In X's page: X's Guests view through its Manage Space unless it is up already, with `wait`
 * (X draws in a moment) and `back`, which closes the view only if this opened it.
 */
const GUESTS_OPEN = `
    const panel = ${spaceGuestsPanel.toString()};
    const wait = async (find) => { for (let i = 0; i < 20 && !find(); i++) await new Promise((r) => setTimeout(r, 100)); return find(); };
    let opened = false;
    if (!panel(document)) {
      const open = (${spaceDockRoot.toString()})(document)?.box.querySelector('[aria-label="Manage Space"]');
      if (!open) return null;
      open.click();
      opened = true;
    }
    const back = () => { if (opened) panel(document)?.querySelector('[aria-label="Back"]')?.click(); };`;

/** X's dock as X's page draws it now; null for none (or no engine). */
export const xSpaceDockNow = async () =>
  Option.getOrNull(decodeDock(await xRun(`${READ}()`))) ?? null;

/**
 * Reads X's dock into `onRead` until `signal` ends it, each time X redraws it: X's page watches
 * itself and answers once the dock reads differently, or after a while with what it has.
 */
export const watchSpaceDock = (signal: AbortSignal, onRead: (read: SpaceDockRead | null) => void) =>
  void (async () => {
    let last = "";
    while (!signal.aborted) {
      const answer = await xRunHeld(
        `(async () => {
        const read = ${READ};
        const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return String(h); };
        // X's Guests view hides its dock's header for a moment, not the Space: the last read holds.
        const look = () => { const r = read(); return { hash: r === null && ${GUESTS_UP} ? ${JSON.stringify(last)} : hash(JSON.stringify(r)), read: r }; };
        const now = look();
        if (now.hash !== ${JSON.stringify(last)}) return now;
        return new Promise((done) => {
          let quiet;
          const finish = () => { observer.disconnect(); clearTimeout(quiet); clearTimeout(cap); done(look()); };
          // X redraws its page in bursts: one look once it settles.
          const observer = new MutationObserver(() => {
            clearTimeout(quiet);
            quiet = setTimeout(() => { if (look().hash !== ${JSON.stringify(last)}) finish(); }, 150);
          });
          observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["aria-label"] });
          const cap = setTimeout(finish, 15000);
        });
      })()`,
        signal,
      );
      if (signal.aborted) return;
      const next = Option.getOrNull(decodeRead(answer));
      if (next === null) await new Promise((r) => setTimeout(r, 1000));
      else if (next.hash !== last) {
        last = next.hash;
        // A full load of X's page ends the Space X plays: while it plays, the engine moves only
        // through X's router.
        xKeepPage(next.read !== null);
        onRead(next.read);
      }
    }
  })();

/** What X's own page for a Space says when X has no Space to show (ended, removed, an error). */
export const SPACE_ERROR = "Something went wrong. Please try again later.";
const readOnce = new Set<string>();
/** The user opened the Space again (its card): X may be asked for it anew. */
export const forgetSpaceRead = (spaceId: string) => void readOnce.delete(spaceId);

// A Space id goes into scripts run in X's page.
export const validSpace = (id: string) => /^[A-Za-z0-9]{8,20}$/.test(id);
const peekUrl = (id: string) => `https://x.com/i/spaces/${id}/peek`;
const ON_PEEK = (id: string) => `location.pathname === ${JSON.stringify(`/i/spaces/${id}/peek`)}`;

/**
 * Opens X's own page for Space `spaceId` so X answers for it (AudioSpaceById), then goes Back to
 * where the engine was. X's page joins nothing there: only its Start listening does.
 */
export const xSpaceRead = async (spaceId: string) => {
  // Once per Space: the dock mounts with every X screen, and X's answer (or its error) stays.
  if (!validSpace(spaceId) || readOnce.has(spaceId)) return;
  readOnce.add(spaceId);
  // A move that did not happen asked X nothing: the next mount may ask.
  if (!(await xGo(peekUrl(spaceId)))) return void readOnce.delete(spaceId);
  await xRun(`(async () => {
    for (let i = 0; i < 40 && ${ON_PEEK(spaceId)} && !document.querySelector('[aria-label="Start listening"], [aria-label="Play recording"], [aria-label="Set reminder"]') && !document.body.innerText.includes(${JSON.stringify(SPACE_ERROR)}); i++)
      await new Promise((r) => setTimeout(r, 150));
    if (${ON_PEEK(spaceId)}) history.back();
    return true;
  })()`);
};

/**
 * Presses X's own Start listening on Space `spaceId`'s page for the user's click: the user joins as
 * a listener, in public, as on X. Then the engine goes Back where it was; X's dock stays and plays.
 * True once X drew its dock; null when X offered no Start listening there (X's page says why).
 */
export const xSpaceListen = (spaceId: string, title: string) =>
  pressOnPage(spaceId, title, "Start listening");

/**
 * Presses X's own Play recording on Space `spaceId`'s page for the user's click: X's player for the
 * recording takes X's dock. True once X's dock holds it; null when X offered no recording there,
 * or kept playing what it played.
 */
export const xSpacePlay = (spaceId: string, title: string) =>
  pressOnPage(spaceId, title, "Play recording");

/**
 * X's dock names no Space, only its title: one that held another Space before the press holds this
 * one once X's title element there shows this Space's title. When the two share a title (or have
 * none), only X's player says so (starting over, or another length); without that, "unsure".
 */
const pressOnPage = async (
  spaceId: string,
  title: string,
  label: "Start listening" | "Play recording",
) => {
  if (!validSpace(spaceId)) return null;
  const moved = await xGo(peekUrl(spaceId));
  const answer = await xPressOver(
    (mine) => `(async () => {
    const root = ${spaceDockRoot.toString()};
    const find = () => document.querySelector(${JSON.stringify(`[role="button"][aria-label="${label}"], button[aria-label="${label}"]`)});
    for (let i = 0; i < 50 && ${ON_PEEK(spaceId)} && !find(); i++) await new Promise((r) => setTimeout(r, 100));
    const button = find();
    if (!button || !(${ON_PEEK(spaceId)}) || !${mine}) return null;
    const title = ${JSON.stringify(title.trim())};
    // X's title in its dock is an element of its own; a caption that names it is no title.
    const titled = (box) => [...box.querySelectorAll("*")].find((e) => e.childElementCount === 0 && e.closest('[role="listbox"]') === null && (e.textContent ?? "").trim() === title) ?? null;
    // X's player writes the time played, then the time left with a minus: both in ms.
    const times = (box) => [...box.querySelectorAll("*")].flatMap((e) => { const t = e.childElementCount === 0 ? (e.textContent ?? "").trim() : ""; return /^-?\\d{1,2}(:\\d{2}){1,2}$/.test(t) ? [t] : []; });
    const ms = (t) => t.replace("-", "").split(":").reduce((n, p) => n * 60 + Number(p), 0) * 1000;
    const player = (box) => { const t = times(box); const at = t.find((x) => !x.startsWith("-")); const left = t.find((x) => x.startsWith("-")); return at === undefined ? null : { at: ms(at), length: left === undefined ? null : ms(at) + ms(left) }; };
    const before = root(document);
    const was = before === null ? null : { title: title === "" ? null : titled(before.box), player: player(before.box) };
    button.click();
    const taken = () => {
      const now = root(document);
      if (now === null) return false;
      if (was === null) return title === "" || titled(now.box) !== null;
      // Another title: X's dock shows this one now.
      if (title !== "" && was.title === null) return titled(now.box) !== null;
      // The same title, or none: X's dock names no recording, so only its player says it switched,
      // starting over from well into the other one, or running another length (past the 2 s its
      // two rounded clocks may drift). A dock drawn anew is no such sign.
      const p = player(now.box);
      return was.player !== null && p !== null && ((was.player.at > 15000 && p.at <= 5000) || (was.player.length !== null && p.length !== null && Math.abs(p.length - was.player.length) > 2000));
    };
    for (let i = 0; i < 50 && !taken(); i++) await new Promise((r) => setTimeout(r, 100));
    if (taken()) return "joined";
    // X's dock still shows a Space of this title: maybe this one, maybe the other. Never claimed.
    const now = root(document);
    return was !== null && now !== null && (title === "" || titled(now.box) !== null) ? "unsure" : null;
  })()`,
    "false",
    () => {},
  );
  // X closes its page as it joins; one still up (it refused) goes, back to where the engine was.
  if (moved) await xRun(`${ON_PEEK(spaceId)} && history.back(), true`);
  return answer === "joined" ? true : answer === "unsure" ? ("unsure" as const) : null;
};

/**
 * Presses X's own Set reminder (`on`) or Reminder set (off) on scheduled Space `spaceId`'s page for
 * the user's click, only while X's button reads the other way. X's reminder after the press (true:
 * set), whether pressed or already so; null when X's page offered no reminder button.
 */
export const xSpaceRemind = async (spaceId: string, on: boolean) => {
  if (!validSpace(spaceId)) return null;
  const moved = await xGo(peekUrl(spaceId));
  const answer = await xPressOver(
    (mine) => `(async () => {
    // X labels its icon-only button, and writes the word in its full one.
    const word = (b) => b.getAttribute("aria-label") ?? (b.textContent ?? "").trim();
    const find = () => [...document.querySelectorAll('[role="button"], button')].find((b) => word(b) === "Set reminder" || word(b) === "Reminder set");
    for (let i = 0; i < 50 && ${ON_PEEK(spaceId)} && !find(); i++) await new Promise((r) => setTimeout(r, 100));
    const button = find();
    if (!button || !(${ON_PEEK(spaceId)})) return null;
    const set = () => word(find() ?? button) === "Reminder set";
    if (set() === ${on}) return set() ? "set" : "unset";
    if (!${mine}) return null;
    button.click();
    for (let i = 0; i < 30 && set() !== ${on}; i++) await new Promise((r) => setTimeout(r, 100));
    return set() ? "set" : "unset";
  })()`,
    "false",
    () => {},
  );
  if (moved) await xRun(`${ON_PEEK(spaceId)} && history.back(), true`);
  return answer === "set" ? true : answer === "unset" ? false : null;
};

/** The rows of X's Manage menu on a guest in its Guests view, as X words them. */
export type SpaceGuestRow =
  | "Invite to Speak"
  | "Mute"
  | "Invite to Co-host"
  | "Remove from Co-hosts"
  | "Remove from Speakers"
  | "Remove";

/**
 * What X's Manage menu offers `me` (the user's role) for guest `them`, by X's own rules: a host or
 * co-host invites listeners to speak, mutes speakers whose mic is on, and removes listeners and
 * speakers; only the host invites a speaker to co-host, and mutes or removes a co-host. None for
 * the host, or for anyone else.
 */
export const spaceGuestRows = (
  me: EngineSpacePerson["role"] | undefined,
  { role: them, muted }: Pick<EngineSpacePerson, "role" | "muted">,
): ReadonlyArray<SpaceGuestRow> => {
  if (me !== "host" && me !== "cohost") return [];
  const host = me === "host";
  return [
    ...(them === "listener" ? (["Invite to Speak"] as const) : []),
    ...((them === "speaker" || (host && them === "cohost")) && !muted ? (["Mute"] as const) : []),
    ...(host && them === "speaker" ? (["Invite to Co-host"] as const) : []),
    ...(host && them === "cohost" ? (["Remove from Co-hosts"] as const) : []),
    ...(them === "speaker" ? (["Remove from Speakers"] as const) : []),
    ...(them === "listener" || them === "speaker" || (host && them === "cohost")
      ? (["Remove"] as const)
      : []),
  ];
};

/**
 * Picks row `row` of X's own Manage menu on guest `handle` in X's Guests view, for the user's
 * click while they host or co-host: X's Manage Space opens the view, and X's Back closes it again.
 * "done" once pressed; null when X draws no such guest or row (X invited them already, say).
 */
export const xSpaceGuest = async (handle: string, row: SpaceGuestRow) =>
  /^[A-Za-z0-9_]{1,15}$/.test(handle) &&
  ((await xPressOver(
    (mine) => `(async () => {
    ${GUESTS_OPEN}
    // X's row for the guest: their @handle, beside X's Manage on it.
    const manage = () => {
      const box = panel(document);
      const at = box && [...box.querySelectorAll("*")].find((e) => e.childElementCount === 0 && (e.textContent ?? "").trim().toLowerCase() === ${JSON.stringify(`@${handle.toLowerCase()}`)});
      for (let r = at?.parentElement; r && r !== box; r = r.parentElement) {
        const b = r.querySelector('[aria-label="Manage"]');
        if (b) return b;
      }
      return null;
    };
    const escape = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    const button = await wait(manage);
    if (!button) return (back(), null);
    button.click();
    const item = await wait(() => [...document.querySelectorAll('[role="menuitem"]')].find((m) => (m.textContent ?? "").trim() === ${JSON.stringify(row)} && m.getAttribute("aria-disabled") !== "true" && !m.hasAttribute("data-disabled")));
    if (!item || !${mine}) return (escape(), back(), null);
    item.click();
    back();
    return "done";
  })()`,
    "false",
    () => {},
  )) === "done" ||
    null);

/**
 * The requests in X's Requests to Speak, atop its Guests view `panel`: each one's @handle (lower
 * case) and X's row for it, which holds X's Approve and Deny. Runs in X's page as source.
 */
function spaceRequestRows(panel: Element) {
  const section = [...panel.querySelectorAll("h3")]
    .find((h) => (h.textContent ?? "").trim() === "Requests to Speak")
    ?.closest("section");
  return [...(section?.querySelectorAll("li") ?? [])].flatMap((row) => {
    const at = [...row.querySelectorAll("*")]
      .map((e) => (e.childElementCount === 0 ? (e.textContent ?? "").trim() : ""))
      .find((t) => /^@\w{1,15}$/.test(t));
    return at === undefined ? [] : [{ handle: at.slice(1).toLowerCase(), row }];
  });
}

const decodeHandles = Schema.decodeUnknownOption(Schema.Array(Schema.String));

/**
 * The @handles (lower case) in X's Requests to Speak, read from X's Guests view, which X's Manage
 * Space opens and X's Back closes again: X's answer for a Space does not carry its requests.
 * Presses nothing in them. Null when X offers no Manage Space (the user hosts nothing).
 */
export const xSpaceRequests = async () =>
  Option.getOrNull(
    decodeHandles(
      await xRun(`(async () => {
    ${GUESTS_OPEN}
    const box = await wait(() => panel(document));
    const handles = box ? (${spaceRequestRows.toString()})(box).map((r) => r.handle) : null;
    back();
    return handles;
  })()`),
    ),
  );

/**
 * Presses X's own Approve or Deny on `handle`'s request to speak in X's Guests view, for the user's
 * click while they host or co-host; X's Back closes the view again. True once pressed; null when
 * X lists no such request (answered already, say).
 */
export const xSpaceAnswer = async (handle: string, answer: "Approve" | "Deny") =>
  /^[A-Za-z0-9_]{1,15}$/.test(handle) &&
  ((await xPressOver(
    (mine) => `(async () => {
    ${GUESTS_OPEN}
    const rows = ${spaceRequestRows.toString()};
    const row = await wait(() => { const box = panel(document); return box && rows(box).find((r) => r.handle === ${JSON.stringify(handle.toLowerCase())})?.row; });
    // X writes Approve, and labels its icon-only Deny.
    const word = (b) => b.getAttribute("aria-label") ?? (b.textContent ?? "").trim();
    const button = row && [...row.querySelectorAll('[role="button"], button')].find((b) => word(b) === ${JSON.stringify(answer)});
    if (!button || !${mine}) return (back(), null);
    button.click();
    back();
    return "done";
  })()`,
    "false",
    () => {},
  )) === "done" ||
    null);

/** Takes the engine off Space `spaceId`'s page, where X goes once its host ended it. */
export const xSpaceLeavePage = (spaceId: string) =>
  validSpace(spaceId) ? xRun(`${ON_PEEK(spaceId)} && history.back(), true`) : Promise.resolve(null);

/** X's own dialogs and sheets, which X draws over its page until the user answers them. */
const ASKING = `!!document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')`;

/**
 * Presses the control labelled `label` in X's dock for the user's click, only while X's dock
 * draws it so (X may have turned it since): Leave, End, Request to speak and Request sent (which
 * cancels), Mute, Unmute, Share. What X asks next (End's confirm, Share's sheet) shows over the
 * main area until the user answers it. "done" once pressed; null when X's dock draws no such control.
 */
export const xSpaceDockPress = async (
  label:
    | "Leave"
    | "End"
    | "Close"
    | "Request to speak"
    | "Request sent"
    | "Mute"
    | "Unmute"
    | "Share"
    | "Play"
    | "Pause"
    | "Skip backward 15 seconds"
    | "Skip forward 15 seconds",
  over: (shown: boolean) => void,
  spaceId: string,
) => {
  if (!validSpace(spaceId)) return null;
  const header = label === "Leave" || label === "End" || label === "Close";
  // X's page for the ended Space, which X opens once End is confirmed, is no question for the user.
  // In X's compact layout (a narrow engine) End's confirm is a sheet with no dialog role: its own
  // "Yes, end" says it is up.
  const asking = `!(${ON_PEEK(spaceId)}) && (${ASKING} || [...document.querySelectorAll('[role="button"], button')].some((b) => b.textContent.trim() === "Yes, end"))`;
  const answer = await xPressOver(
    (mine) => `(async () => {
    const dock = (${spaceDockRoot.toString()})(document);
    const button = ${header ? `dock?.word === ${JSON.stringify(label)} ? [...dock.box.querySelectorAll('[role="button"], button')].find((b) => !b.hasAttribute("aria-label") && b.textContent.trim() === ${JSON.stringify(label)}) : null` : `dock?.box.querySelector(${JSON.stringify(`[aria-label="${label}"]`)})`};
    if (!button || !${mine}) return null;
    button.click();
    // Only End (its confirm) and Share (its sheet) answer with something for the user to answer.
    for (let i = 0; i < ${label === "End" || label === "Share" ? 10 : 0}; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (${asking}) return "over";
    }
    return "done";
  })()`,
    asking,
    over,
  );
  return answer === "over" || answer === "done" || answer === "cancelled" ? answer : null;
};

/** Opens X's "..." in its dock and finds its row `label`, in X's page. */
const dockMenuRow = (label: string) => `
    const dock = (${spaceDockRoot.toString()})(document);
    const more = dock?.box.querySelector('[aria-label="More"]');
    if (!more) return null;
    more.click();
    let row = null;
    for (let i = 0; i < 20 && !row; i++) {
      await new Promise((r) => setTimeout(r, 100));
      row = [...document.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent.trim() === ${JSON.stringify(label)});
    }`;

/**
 * Turns X's captions on (`on`) or off for the user's click, through the row of X's "..." in its
 * dock ("Show captions", "Hide captions"). Null when X offers no such row (X has none for the Space).
 */
export const xSpaceCaptions = async (on: boolean) =>
  (await xPressOver(
    (mine) => `(async () => {
    // A recording's player has its own captions button; a live Space has the row in its "...".
    const own = (${spaceDockRoot.toString()})(document)?.box.querySelector(${JSON.stringify(`[aria-label="${on ? "Show captions" : "Hide captions"}"]`)});
    if (own) return ${mine} ? (own.click(), "done") : null;
    ${dockMenuRow(on ? "Show captions" : "Hide captions")}
    if (!row || !${mine}) return (document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), null);
    row.click();
    return "done";
  })()`,
    "false",
    () => {},
  )) === "done" || null;

/** X's React in its dock and the picker it opens, in X's page. */
const REACTIONS = `
    const dock = (${spaceDockRoot.toString()})(document);
    const react = dock?.box.querySelector('[aria-label="React"]');
    if (!react) return null;
    react.click();
    let items = [];
    for (let i = 0; i < 20 && items.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 100));
      items = [...document.querySelectorAll('[aria-label^="React with "]')];
    }
    const close = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));`;

const decodeEmoji = Schema.decodeUnknownOption(Schema.Array(Schema.String));

/** X's reactions, read from X's own picker for the user's click on Xtend's. Presses none of them. */
export const xSpaceReactions = async () =>
  Option.getOrNull(
    decodeEmoji(
      await xRun(`(async () => {
    ${REACTIONS}
    const emoji = items.map((b) => b.getAttribute("aria-label").slice("React with ".length));
    close();
    return emoji.length === 0 ? null : emoji;
  })()`),
    ),
  );

/** Sends reaction `emoji` through X's own picker for the user's click. Null when X offers none such. */
export const xSpaceReact = async (emoji: string) =>
  (await xPressOver(
    (mine) => `(async () => {
    ${REACTIONS}
    const item = items.find((b) => b.getAttribute("aria-label") === ${JSON.stringify(`React with ${emoji}`)});
    if (!item || !${mine}) return (close(), null);
    item.click();
    return "done";
  })()`,
    "false",
    () => {},
  )) === "done" || null;

/** X's speeds for a recording, as its speed menu names them. */
export const SPACE_SPEEDS = ["0.5x speed", "Normal", "1.5x speed", "2x speed"] as const;

/** Picks speed `row` in X's speed menu on its player for the user's click. Null when X has none. */
export const xSpaceSpeed = async (row: (typeof SPACE_SPEEDS)[number]) =>
  (await xPressOver(
    (mine) => `(async () => {
    const button = (${spaceDockRoot.toString()})(document)?.box.querySelector('[aria-label^="Speed "]');
    if (!button || !${mine}) return null;
    button.click();
    let item = null;
    for (let i = 0; i < 20 && !item; i++) {
      await new Promise((r) => setTimeout(r, 100));
      item = [...document.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent.trim() === ${JSON.stringify(row)});
    }
    if (!item) return (document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), null);
    item.click();
    return "done";
  })()`,
    "false",
    () => {},
  )) === "done" || null;

/**
 * Moves X's player to `fraction` of the recording for the user's click, through X's own seek
 * slider: a pointer's press and release at that point of it, as a click there is.
 */
export const xSpaceSeek = async (fraction: number) =>
  Number.isFinite(fraction) &&
  ((await xPressOver(
    (mine) => `(async () => {
    const slider = (${spaceDockRoot.toString()})(document)?.box.querySelector('[role="slider"]');
    if (!slider || !${mine}) return null;
    const box = slider.getBoundingClientRect();
    const at = { clientX: box.left + box.width * ${Math.min(1, Math.max(0, fraction))}, clientY: box.top + box.height / 2, bubbles: true, button: 0 };
    for (const [Kind, type] of [[PointerEvent, "pointerdown"], [MouseEvent, "mousedown"], [PointerEvent, "pointerup"], [MouseEvent, "mouseup"], [MouseEvent, "click"]])
      slider.dispatchEvent(new Kind(type, { ...at, pointerId: 1, isPrimary: true }));
    return "done";
  })()`,
    "false",
    () => {},
  )) === "done" ||
    null);

const START = "/i/spaces/start";

/**
 * Opens X's own Create your Space for the user's click, over the main area until X is off it with
 * no dialog up: started (X's dock then plays it), or closed. False when X showed none.
 */
export const xSpaceStart = async (over: (shown: boolean) => void) => {
  await xGo(`https://x.com${START}`);
  const answer = await xPressOver(
    () => `(async () => {
    for (let i = 0; i < 30 && location.pathname !== ${JSON.stringify(START)}; i++) await new Promise((r) => setTimeout(r, 100));
    return location.pathname === ${JSON.stringify(START)} ? "over" : null;
  })()`,
    `location.pathname === ${JSON.stringify(START)} || !!document.querySelector('[role="dialog"], [role="alertdialog"]')`,
    over,
  );
  return answer === "over";
};

export const SPACES_ANALYTICS = "/i/account_analytics/spaces";

/**
 * What X's Space analytics page shows the account once X drew it: true for X's upsell (its
 * "Upgrade to continue", or the Premium sign-up X sends to), false for X's list of Spaces, null
 * when X shows neither in time. Reads only.
 */
export const xSpacesUpsell = async (loaded: Promise<unknown>, signal: AbortSignal) => {
  await loaded;
  const seen = await xRunHeld(
    `(async () => {
    for (let i = 0; i < 100; i++) {
      if (location.pathname.startsWith("/i/premium_sign_up") || document.body.innerText.includes("Upgrade to continue")) return true;
      if (location.pathname.startsWith(${JSON.stringify(SPACES_ANALYTICS)}) && (document.querySelector('[aria-label="Filter spaces"], a[href^="${SPACES_ANALYTICS}/"]') || document.body.innerText.includes("No spaces available for the selected filter"))) return false;
      await new Promise((r) => setTimeout(r, 150));
    }
    return null;
  })()`,
    signal,
  );
  return typeof seen === "boolean" ? seen : null;
};

/**
 * Asks X's Space analytics page for its next page of the user's Spaces, as X's own list does when
 * its end comes into view: scrolls the box X lists them in to its end until X adds a row (each has
 * X's "View Space Analytics" button) or gives up, then puts the box back where it was, so X asks
 * for no more by itself. X loading anew or `signal` ends it.
 */
export const xMoreSpaces = (signal: AbortSignal) =>
  xRunHeld(
    `(async () => {
    const here = () => location.pathname === ${JSON.stringify(SPACES_ANALYTICS)};
    const rows = () => document.querySelectorAll('button[title="View Space Analytics"]');
    const last = rows()[rows().length - 1];
    if (!here() || last === undefined) return false;
    let box = last.parentElement;
    while (box !== null && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    box ??= document.scrollingElement;
    const before = rows().length;
    const from = box.scrollTop;
    try {
      for (let i = 0; i < 40 && here(); i++) {
        box.scrollTop = box.scrollHeight;
        await new Promise((r) => setTimeout(r, 150));
        if (rows().length > before) return true;
      }
      return false;
    } finally {
      box.scrollTop = from;
    }
  })()`,
    signal,
  );
