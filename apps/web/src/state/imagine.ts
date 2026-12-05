import * as Schema from "effect/Schema";

import { watchPage } from "./grok";
import { xPressOver, xRun } from "./x";

/**
 * X's Imagine (bundle.Imagine, /i/imagine): Grok makes or edits a picture from the user's words.
 * Opened from Edit profile's "Edit with Imagine", X's button hands the picture back to Edit
 * profile, whose Save stays X's. Read from X's page by X's English words; nothing is kept.
 */

const ImagineRead = Schema.Struct({
  path: Schema.String,
  /** X's box's words for what it takes now ("Describe your image...", "Edit image"); null without one. */
  prompt: Schema.NullOr(Schema.String),
  /** X's box takes no words now. */
  busy: Schema.Boolean,
  /** The picture X shows in the middle of its carousel: the user's own, or one Grok made. */
  image: Schema.NullOr(Schema.String),
  /** X's progress on it: "Preparing..." or "42%". */
  progress: Schema.NullOr(Schema.String),
  /** X's words over it when Grok could not make it (X's limit, a lost connection). */
  line: Schema.NullOr(Schema.String),
  retry: Schema.Boolean,
  upgrade: Schema.Boolean,
  previous: Schema.Boolean,
  next: Schema.Boolean,
  download: Schema.Boolean,
  /** X's button for the picture: "Update Profile", "Attach" or "Compose post". */
  action: Schema.NullOr(Schema.String),
});
export type ImagineRead = typeof ImagineRead.Type;
const decodeRead = Schema.decodeUnknownOption(ImagineRead);

/**
 * Reads X's Imagine page. Runs in X's page (`watchPage`), so it stands alone. X draws it as a
 * dialog on a wide window and as the page itself in its compact layout, its pictures side by side
 * in a scroller: the one X shows is the one most in view.
 */
export function readImagine(doc: Document, path: string): ImagineRead {
  const PROMPTS = ["Describe your image...", "Edit image"];
  const ACTIONS = ["Update Profile", "Attach", "Compose post"];
  const BAR = '[data-testid="app-bar-close"], [data-testid="app-bar-back"]';
  const win = doc.defaultView ?? window;
  const field =
    [...doc.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>("textarea, input")].find((f) =>
      PROMPTS.includes(f.getAttribute("placeholder") ?? ""),
    ) ?? null;
  // X's Imagine itself: its dialog, or the box around the field that holds X's own Close or Back.
  let scope: Element = doc.body;
  for (let el = field?.parentElement; el; el = el.parentElement)
    if (el.matches('[role="dialog"]') || el.querySelector(BAR) !== null) {
      scope = el;
      break;
    }
  // How much of `el` shows: its box, clipped by every box around it that clips, and the window.
  const shown = (el: Element) => {
    let { left, right, top, bottom } = el.getBoundingClientRect();
    for (let p = el.parentElement; p !== null; p = p.parentElement) {
      const style = win.getComputedStyle(p);
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const c = p.getBoundingClientRect();
      left = Math.max(left, c.left);
      right = Math.min(right, c.right);
      top = Math.max(top, c.top);
      bottom = Math.min(bottom, c.bottom);
    }
    const w = Math.min(right, win.innerWidth) - Math.max(left, 0);
    const h = Math.min(bottom, win.innerHeight) - Math.max(top, 0);
    return w > 0 && h > 0 ? w * h : 0;
  };
  const enabled = (b: Element) =>
    !b.hasAttribute("disabled") && b.getAttribute("aria-disabled") !== "true";
  const labelled = (label: string) => {
    const b = scope.querySelector(`[aria-label="${label}"]`);
    return b !== null && enabled(b) && shown(b) > 0;
  };
  const text = (e: Element) => (e.textContent ?? "").trim();
  const leaves = (el: Element) =>
    [...el.querySelectorAll("*")].filter((e) => e.childElementCount === 0 && text(e) !== "");
  // Words first: a box's place is costly to work out, and only a few hold the words.
  const worded = (word: string) =>
    [...scope.querySelectorAll('button, [role="button"], a')].find(
      (b) => text(b) === word && enabled(b) && shown(b) > 0,
    ) ?? null;
  // X's pictures; its thumbnails are backgrounds, not pictures, and an avatar is too small.
  let image: string | null = null;
  let most = 100 * 100;
  for (const img of scope.querySelectorAll("img")) {
    const area = shown(img);
    if (area <= most) continue;
    most = area;
    image = img.currentSrc || img.getAttribute("src") || null;
  }
  const pill = leaves(scope).find(
    (e) => /^(\d{1,3}%|Preparing\.\.\.)$/.test(text(e)) && shown(e) > 0,
  );
  const retry = worded("Retry");
  const upgrade = worded("Upgrade now");
  // X's words beside its Retry or Upgrade now, in the box they share.
  let line: string | null = null;
  const control = retry ?? upgrade;
  for (let box = control?.parentElement; box && box !== scope; box = box.parentElement) {
    const said = leaves(box)
      .map(text)
      .filter((w) => w !== "Retry" && w !== "Upgrade now");
    if (said.length > 0) {
      line = said.join(" ");
      break;
    }
  }
  return {
    path,
    prompt: field?.getAttribute("placeholder") ?? null,
    busy: field === null || field.readOnly || field.disabled,
    image,
    progress: pill === undefined ? null : text(pill),
    line,
    retry: retry !== null,
    upgrade: upgrade !== null,
    previous: labelled("Previous"),
    next: labelled("Next"),
    download: labelled("Download image"),
    action: ACTIONS.find((a) => worded(a) !== null) ?? null,
  };
}

/** Reads X's Imagine page into `onRead` until `signal` ends it, each time X's page redraws. */
export const watchImagine = (signal: AbortSignal, onRead: (read: ImagineRead) => void) =>
  watchPage(readImagine, decodeRead, signal, onRead);

/** Script steps on X's Imagine page: its box by X's words for it, and X's controls by theirs. */
const IN_IMAGINE = `
    const wait = async (check, tries = 20) => { for (let i = 0; i < tries; i++) { const f = check(); if (f) return f; await new Promise((r) => setTimeout(r, 100)); } return check(); };
    const onImagine = () => location.pathname === "/i/imagine";
    const field = () => [...document.querySelectorAll("textarea, input")].find((f) => ["Describe your image...", "Edit image"].includes(f.getAttribute("placeholder") ?? "")) ?? null;
    const scope = () => { for (let el = field()?.parentElement; el; el = el.parentElement) if (el.matches('[role="dialog"]') || el.querySelector('[data-testid="app-bar-close"], [data-testid="app-bar-back"]')) return el; return document.body; };
    const enabled = (b) => !!b && !b.hasAttribute("disabled") && b.getAttribute("aria-disabled") !== "true";
    const labelled = (label) => [...scope().querySelectorAll("[aria-label]")].find((b) => b.getAttribute("aria-label") === label && enabled(b)) ?? null;
    const worded = (word) => [...scope().querySelectorAll('button, [role="button"], a')].find((b) => b.textContent.trim() === word && enabled(b)) ?? null;
    const progress = () => [...scope().querySelectorAll("*")].some((e) => e.childElementCount === 0 && /^(\\d{1,3}%|Preparing\\.\\.\\.)$/.test(e.textContent.trim()));`;

/**
 * Asks Grok for a picture from `text` for the user's click: typed into X's own box, then sent with
 * Enter, as X's box sends. "sent" once X starts on it or empties its box, "pending" when X shows
 * neither yet; null when X's Imagine takes no words here (nothing sent).
 */
export const xImagineSend = async (text: string) => {
  const answer = await xPressOver(
    (mine) => `(async () => {
    ${IN_IMAGINE}
    const box = field();
    if (!onImagine() || !box || box.readOnly || box.disabled || !${mine}) return null;
    const proto = box instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    box.focus();
    Object.getOwnPropertyDescriptor(proto, "value").set.call(box, ${JSON.stringify(text)});
    box.dispatchEvent(new Event("input", { bubbles: true }));
    // X turns its Enter on once it holds the words.
    await new Promise((r) => setTimeout(r, 100));
    if (!${mine} || field() !== box || box.value !== ${JSON.stringify(text)}) return null;
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
    return (await wait(() => progress() || field()?.value === "", 30)) ? "sent" : "pending";
  })()`,
    "false",
    () => {},
  );
  return answer === "sent" || answer === "pending" ? answer : null;
};

/** X's controls on its Imagine page that only move or keep the picture. */
type Step = "Previous" | "Next" | "Download image";

/** Presses X's own `step` on its Imagine page for the user's click; false when X draws none. */
export const xImagineStep = async (step: Step) =>
  (await xRun(`(() => {
    ${IN_IMAGINE}
    const button = onImagine() ? labelled(${JSON.stringify(step)}) : null;
    return button ? (button.click(), true) : false;
  })()`)) === true;

/**
 * X's pages Imagine hands on to, which the user finishes in X's page: Edit profile, Set up profile
 * and its composer, given the picture, and X's Premium page from Upgrade now.
 */
const HANDED = `/^\\/(settings\\/profile|compose\\/post|i\\/flow\\/setup_profile|i\\/premium_sign_up)/.test(location.pathname)`;

/**
 * Presses X's own `label` on its Imagine page for the user's click: "Retry", "Upgrade now", X's
 * button for the picture, or "Close" (X's back). "over" once the user finished a page X handed on
 * to (`HANDED`, over the main area meanwhile); "done" when X left for elsewhere or (Retry) took
 * it; null when X draws no such control or stayed.
 */
export const xImagineHand = async (label: string, over: (shown: boolean) => void) => {
  const answer = await xPressOver(
    (mine) => `(async () => {
    ${IN_IMAGINE}
    if (!onImagine() || !${mine}) return null;
    const label = ${JSON.stringify(label)};
    const button = label === "Close" ? document.querySelector('[data-testid="app-bar-close"], [data-testid="app-bar-back"]') : worded(label);
    if (!button) return null;
    button.click();
    if (label === "Retry") return "done";
    // X fetches the picture before it goes back.
    if (!(await wait(() => !onImagine(), 50))) return null;
    return ${HANDED} ? "over" : "done";
  })()`,
    HANDED,
    over,
  );
  return answer === "done" || answer === "over" || answer === "cancelled" ? answer : null;
};
