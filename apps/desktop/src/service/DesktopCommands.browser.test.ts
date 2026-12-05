import type { DesktopCommand } from "@xtend/contracts";
import { expect, it, vi } from "vite-plus/test";

import { fakeTimers } from "../testing/fakeTimers.ts";
import { createRequests, editThroughComposer, postThroughComposer } from "./DesktopCommands.ts";

// Deadlines count from this fixed instant on the faked clock.
const T0 = Date.parse("2026-11-02T12:00:00.000Z");

// x.com/compose/post as read live on 2026-11-02, trimmed to the controls the driver presses:
// the modal in the react root, X's popovers in #layers after it.
const COMPOSER = `
<div id="react-root">
  <div data-testid="tweetTextarea_0" contenteditable="true" role="textbox" style="width:200px;height:24px"></div>
  <div data-x="poll"></div>
  <div data-x="media" data-testid="attachments"></div>
  <button role="button" aria-label="Everyone can reply"><span>Everyone can reply</span></button>
  <button aria-label="Choose audience"><span>Everyone</span></button>
  <div data-testid="toolBar">
    <input data-testid="fileInput" type="file" />
    <button data-testid="createPollButton" aria-label="Add poll">Poll</button>
    <button data-testid="gifSearchButton" aria-label="Add a GIF">GIF</button>
    <button data-testid="tweetButton">Post</button>
  </div>
</div>
<div id="layers"></div>`;

/** X's reply rows in its order, and the label its button takes once each is picked. */
const X_REPLY_LABELS: Record<string, string> = {
  Everyone: "Everyone can reply",
  "Accounts you follow": "Accounts you follow can reply",
  "Accounts you follow and who they follow": "Accounts you follow and who they follow can reply",
  "Only accounts you mention": "Only accounts you mention can reply",
  "Verified accounts": "Only Verified accounts can reply",
};

const select = (testid: string, max: number, selected: number) =>
  `<select data-testid="${testid}">${Array.from({ length: max + 1 }, (_, n) => `<option value="${n}"${n === selected ? " selected" : ""}>${n}</option>`).join("")}</select>`;

interface FakeOptions {
  /** The reply popover ignores presses outside it. */
  readonly sticky?: boolean;
  /** A label X might change to, for every row but Everyone. */
  readonly relabel?: string;
  /** The poll editor X draws: no + for a third choice, or no Remove poll. */
  readonly noAddChoice?: boolean;
  readonly noRemovePoll?: boolean;
  /** Post stays disabled, as while an upload never finishes. */
  readonly postDisabled?: boolean;
  /** X's compact layout (the engine's width): the GIF search is a page with the only Back. */
  readonly compact?: boolean;
  /** How long X takes to take a Back in its GIF search, and to remove the search after leaving. */
  readonly backMs?: number;
  readonly lingerMs?: number;
  /** History entries X pushes for each query searched (X's own count is one), the rest by URL. */
  readonly entriesPerQuery?: number;
  /** X lets the account format (its claim for Premium): X's ⌘B and ⌘I style what is typed next. */
  readonly formatting?: boolean;
  /** The nth command key (from 1) X misses, as when its editor is busy. */
  readonly missedKey?: number;
  /** X draws no "Also share with followers" once a Community is picked. */
  readonly noShare?: boolean;
  /** A second Community the user is in is also "Indie Hackers", its banner's media id `twin`. */
  readonly twin?: string;
  /** X draws that second row a moment after the others. */
  readonly twinLate?: boolean;
  /** X's media editor has no ALT tab. */
  readonly noAltTab?: boolean;
}

/** X's composer page and its GIF search route, on this document's URL. */
const COMPOSE_PATH = "/compose/post";
const GIF_PATH = "/i/foundmedia/search";

/** X's GIF search for "cat", page by page: X adds the next as its list scrolls to the end. */
const CAT_PAGES = [["g1", "g2"], ["g3"]];
const tile = (id: string) =>
  `<button><div data-testid="gifSearchGifImage" aria-label="Cat GIF" style="display:block;width:80px;height:40px;background-image:url(/media/${id}/200_d.gif)"></div></button>`;

/**
 * X's composer as the driver meets it. The reply button opens a HoverCard in #layers holding a
 * radiogroup of labels; a pick relabels the button and leaves the popover open until a press
 * outside it. Attachments carry X's remove button.
 */
function fakeX(markup: string, log: Array<string>, options: FakeOptions = {}) {
  document.body.innerHTML = markup;
  const reply = document.querySelector<HTMLElement>('button[aria-label$="can reply"]');
  const layers = document.getElementById("layers");
  // Body outlives a test with its listeners, so what one draws goes in this markup's own nodes.
  const root = document.getElementById("react-root");
  const pollBox = document.querySelector<HTMLElement>('[data-x="poll"]');
  const mediaBox = document.querySelector<HTMLElement>('[data-x="media"]');
  if (options.postDisabled === true)
    document.querySelector('[data-testid="tweetButton"]')?.setAttribute("aria-disabled", "true");
  let choices = 0;
  const addChoice = () => {
    choices++;
    pollBox
      ?.querySelector("[data-x=choices]")
      ?.insertAdjacentHTML(
        "beforeend",
        `<label><span>Choice ${choices}</span><input name="Choice${choices}" /></label>`,
      );
  };
  history.replaceState(null, "", COMPOSE_PATH);
  // X's editor (Draft.js): its command key per its user agent toggles the style of what is typed
  // next, drawn as a styled leaf; for an account X does not let format, the keys do nothing.
  const box = document.querySelector<HTMLElement>('[data-testid="tweetTextarea_0"]');
  const typing = { Bold: false, Italic: false };
  let keys = 0;
  box?.addEventListener("keydown", (event) => {
    const command = /Mac OS X/.test(navigator.userAgent) ? event.metaKey : event.ctrlKey;
    const style = command ? ({ b: "Bold", i: "Italic" } as const)[event.key] : undefined;
    if (style === undefined || options.formatting !== true || ++keys === options.missedKey) return;
    event.preventDefault();
    typing[style] = !typing[style];
    log.push(`${style} ${typing[style] ? "on" : "off"}`);
  });
  box?.addEventListener("beforeinput", (event) => {
    if (!typing.Bold && !typing.Italic) return;
    event.preventDefault();
    const leaf = document.createElement("span");
    leaf.dataset.offsetKey = "leaf";
    leaf.style.fontWeight = typing.Bold ? "700" : "400";
    leaf.style.fontStyle = typing.Italic ? "italic" : "normal";
    leaf.textContent = event.data;
    box.append(leaf);
  });
  document.body.addEventListener("click", (event) => {
    // An earlier test's X, still listening on body, is gone.
    if (root?.isConnected !== true) return;
    const target = event.target as HTMLElement;
    const popover = layers?.querySelector('[data-testid="HoverCard"]') ?? null;
    const row = target.closest<HTMLElement>('[role="radiogroup"] label');
    if (popover !== null && !popover.contains(target) && options.sticky !== true) popover.remove();
    // X's audience card: Everyone, then the user's Communities, a row each "<name> <N> Members".
    const audience = document.querySelector<HTMLElement>('button[aria-label="Choose audience"]');
    const pick = target.closest<HTMLElement>('[data-testid="HoverCard"] [role="menuitem"]');
    if (target.closest("button") === audience && audience !== null && popover === null) {
      // As live: a banner by its media id, the name, "<N> Members"; no Community id or link.
      const row = (media: string, name: string, members: string) =>
        `<div role="menuitem"><img src="https://pbs.twimg.com/community_banner_img/${media}/b.jpg"><span>${name}</span><span>${members} Members</span></div>`;
      layers?.insertAdjacentHTML(
        "beforeend",
        `<div data-testid="HoverCard"><div role="group"><h2>Choose audience</h2><div role="menuitem">Everyone</div><h3>My Communities</h3>${[
          row("1790000000000000003", "Indie Hackers Club", "88"),
          row("1790000000000000001", "Indie Hackers", "1,204"),
          row("1790000000000000004", "Design &amp; Code", "1.2K"),
          ...(options.twin === undefined || options.twinLate === true
            ? []
            : [row(options.twin, "Indie Hackers", "12")]),
        ].join("")}</div></div>`,
      );
      if (options.twin !== undefined && options.twinLate === true)
        setTimeout(
          () =>
            layers
              ?.querySelector('[data-testid="HoverCard"] [role="group"]')
              ?.insertAdjacentHTML("beforeend", row(options.twin!, "Indie Hackers", "12")),
          400,
        );
      return;
    }
    if (pick !== null && audience !== null) {
      const name = pick.querySelector("span")?.textContent ?? pick.textContent ?? "";
      audience.textContent = name;
      log.push(`audience ${name}`);
      pick.closest('[data-testid="HoverCard"]')?.remove();
      root?.querySelector("[data-x=share]")?.remove();
      if (name !== "Everyone" && options.noShare !== true) {
        audience.insertAdjacentHTML(
          "afterend",
          '<label data-x="share" style="display:block"><input type="checkbox" />Also share with followers</label>',
        );
        const box = root?.querySelector<HTMLInputElement>("[data-x=share] input");
        box?.addEventListener("change", () => log.push(`share ${box.checked ? "on" : "off"}`));
      }
      return;
    }
    if (target.closest("button") === reply && reply !== null && popover === null) {
      const current = reply.getAttribute("aria-label");
      layers?.insertAdjacentHTML(
        "beforeend",
        `<div data-testid="HoverCard"><div role="radiogroup">${Object.entries(X_REPLY_LABELS)
          .map(
            ([text, label]) =>
              `<label style="display:block"><input type="radio"${label === current ? " checked" : ""} /><span>${text}</span></label>`,
          )
          .join("")}</div></div>`,
      );
    } else if (row !== null && reply !== null) {
      const text = row.textContent?.trim() ?? "";
      const label = text === "Everyone" ? undefined : options.relabel;
      reply.setAttribute("aria-label", label ?? X_REPLY_LABELS[text] ?? "");
      reply.textContent = label ?? X_REPLY_LABELS[text] ?? "";
    } else if (target.dataset.testid === "createPollButton" && pollBox !== null) {
      pollBox.innerHTML = `<div data-x="choices"></div>${options.noAddChoice === true ? "" : '<button data-testid="addPollChoice" aria-label="Add a choice">+</button>'}${select("selectPollDays", 7, 1)}${select("selectPollHours", 23, 0)}${select("selectPollMinutes", 59, 0)}${options.noRemovePoll === true ? "" : '<button data-testid="removePollButton">Remove poll</button>'}`;
      addChoice();
      addChoice();
    } else if (target.dataset.testid === "addPollChoice") addChoice();
    else if (target.dataset.testid === "removePollButton" && pollBox !== null) {
      pollBox.innerHTML = "";
      choices = 0;
    } else if (target.closest('[aria-label="Remove media"]') !== null)
      target.closest("[data-x=attachment]")?.remove();
    else if (target.closest('[data-testid="gifSearchButton"]') !== null) {
      // X's GIF search on its own route over the composer: the tiles for what is typed, the next
      // page on scroll, and a history entry for each query searched, which one Back steps out of.
      history.replaceState(null, "", GIF_PATH);
      const search = `<div class="bar"><button data-testid="app-bar-back">Back</button></div><div><input placeholder="Search for GIFs" /></div><div data-x="tiles"></div>`;
      const page = document.createElement(options.compact === true ? "main" : "div");
      page.dataset.x = "gif-search";
      if (options.compact !== true) page.setAttribute("role", "dialog");
      page.innerHTML = search;
      (options.compact === true ? root : layers)?.append(page);
      const field = page.querySelector("input")!;
      const tiles = page.querySelector<HTMLElement>("[data-x=tiles]")!;
      let pages = 0;
      // The entries after the one the search opened on, each with the query it shows.
      const entries: Array<{ readonly url: string; readonly value: string }> = [];
      field.addEventListener("input", () => {
        log.push(`search ${field.value}`);
        for (let i = 0; i < (options.entriesPerQuery ?? 1); i++)
          entries.push({ url: i === 0 ? GIF_PATH : `${GIF_PATH}?n=${i}`, value: field.value });
        pages = field.value === "cat" ? 1 : 0;
        tiles.innerHTML = pages === 0 ? "" : CAT_PAGES[0]!.map(tile).join("");
      });
      tiles.addEventListener("scroll", () => {
        if (pages === 0 || pages >= CAT_PAGES.length) return;
        tiles.insertAdjacentHTML("beforeend", CAT_PAGES[pages++]!.map(tile).join(""));
      });
      page.querySelector("button")!.addEventListener("click", () => {
        log.push("gif search back");
        setTimeout(() => {
          if (entries.pop() !== undefined) {
            const now = entries.at(-1) ?? { url: GIF_PATH, value: "" };
            history.replaceState(null, "", now.url);
            field.value = now.value;
          } else {
            history.replaceState(null, "", COMPOSE_PATH);
            setTimeout(() => page.remove(), options.lingerMs ?? 0);
          }
        }, options.backMs ?? 100);
      });
    } else if (target.dataset.testid === "gifSearchGifImage") {
      log.push(`gif ${/\/media\/(\w+)\//.exec(target.getAttribute("style") ?? "")?.[1]}`);
      history.replaceState(null, "", COMPOSE_PATH);
      target.closest("[data-x=gif-search]")?.remove();
      mediaBox?.insertAdjacentHTML(
        "beforeend",
        '<div data-x="attachment"><button aria-label="Remove media">x</button></div>',
      );
    } else if (target.closest("[data-x=attachment]") !== null && target.textContent === "Edit") {
      // X's media editor over the composer, for that image; its ALT tab holds the Description.
      const n = [...(mediaBox?.children ?? [])].indexOf(target.closest("[data-x=attachment]")!);
      layers?.insertAdjacentHTML(
        "beforeend",
        `<div role="dialog" data-x="editor" data-n="${n + 1}"><button role="tab">Crop</button>${options.noAltTab === true ? "" : '<button role="tab">ALT</button>'}<div data-x="pane"></div><button>Save</button></div>`,
      );
    } else if (target.getAttribute("role") === "tab" && target.textContent === "ALT") {
      target.closest("[data-x=editor]")!.querySelector("[data-x=pane]")!.innerHTML =
        '<textarea placeholder="Description"></textarea>';
    } else if (target.closest("[data-x=editor]") !== null && target.textContent === "Save") {
      const editor = target.closest<HTMLElement>("[data-x=editor]")!;
      log.push(`alt ${editor.dataset.n} ${editor.querySelector("textarea")?.value ?? ""}`);
      editor.remove();
    } else if (target.dataset.testid === "tweetButton") {
      if (layers?.querySelector('[data-testid="HoverCard"]') !== null) log.push("popover open");
      log.push(`press Post, ${reply?.getAttribute("aria-label")}`);
    }
  });
}

/** What X's composer holds now: what a refusal must have taken back out. */
const composer = () => ({
  audience: document.querySelector('button[aria-label="Choose audience"]')?.textContent,
  text: document.querySelector('[data-testid="tweetTextarea_0"]')?.textContent,
  reply: document.querySelector('button[aria-label$="can reply"]')?.getAttribute("aria-label"),
  popover: document.querySelector('[data-testid="HoverCard"]') !== null,
  poll: document.querySelector("input[name^=Choice]") !== null,
  media: document.querySelectorAll("[data-x=attachment]").length,
  gifSearch: document.querySelector('input[placeholder="Search for GIFs"]') !== null,
});

const EMPTY = {
  audience: "Everyone",
  text: "",
  reply: "Everyone can reply",
  popover: false,
  poll: false,
  media: 0,
  gifSearch: false,
};

/** Chromium's DevTools protocol over this page's DOM: the subset the driver sends. */
function domCdp(log: Array<string>) {
  // Chromium's node ids: new ones only, and DOM.getDocument drops every one handed out before.
  let ids = new Map<Element, number>();
  let last = 0;
  // What a select-all command selected, for the Backspace after it.
  let selected: Element | null = null;
  const idOf = (el: Element) => ids.get(el) ?? (ids.set(el, ++last), last);
  const at = (params: Record<string, unknown>) => {
    const id = Number(params.nodeId ?? params.objectId);
    for (const [el, known] of ids) if (known === id) return el;
    throw new Error("Could not find node with given id");
  };
  return async (method: string, params: Record<string, unknown> = {}): Promise<unknown> => {
    switch (method) {
      case "DOM.getDocument":
        ids = new Map();
        return { root: { nodeId: idOf(document.documentElement) } };
      case "DOM.querySelectorAll":
        return {
          nodeIds: Array.from(at(params).querySelectorAll(String(params.selector)), idOf),
        };
      case "DOM.getAttributes":
        return {
          attributes: at(params)
            .getAttributeNames()
            .flatMap((n) => [n, at(params).getAttribute(n)]),
        };
      case "DOM.getOuterHTML":
        return { outerHTML: at(params).outerHTML };
      case "DOM.getBoxModel": {
        const r = at(params).getBoundingClientRect();
        return {
          model: { content: [r.left, r.top, r.right, r.top, r.right, r.bottom, r.left, r.bottom] },
        };
      }
      case "DOM.scrollIntoViewIfNeeded":
        at(params).scrollIntoView();
        // The scroll X's list sees.
        at(params).closest("[data-x=tiles]")?.dispatchEvent(new Event("scroll"));
        return {};
      case "DOM.resolveNode":
        return { object: { objectId: String(params.nodeId) } };
      case "Runtime.callFunctionOn": {
        // oxlint-disable-next-line no-eval -- runs the declaration the driver sends, as Chromium would.
        const fn = (0, eval)(`(${String(params.functionDeclaration)})`) as (
          ...values: Array<unknown>
        ) => unknown;
        const args = (params.arguments as Array<{ value: unknown }> | undefined) ?? [];
        const value = fn.apply(
          at(params),
          args.map((a) => a.value),
        );
        // A node handed back by reference, as Chromium answers without returnByValue.
        return params.returnByValue === false
          ? { result: value instanceof Element ? { objectId: String(idOf(value)) } : {} }
          : { result: { value } };
      }
      case "Runtime.evaluate":
        // oxlint-disable-next-line no-eval -- runs the expression the driver sends, as Chromium would.
        return { result: { value: (0, eval)(String(params.expression)) as unknown } };
      case "DOM.requestNode":
        return { nodeId: Number(params.objectId) };
      case "Input.dispatchMouseEvent": {
        if (params.type !== "mouseReleased") return {};
        const el = document.elementFromPoint(Number(params.x), Number(params.y)) as HTMLElement;
        el.focus();
        el.click();
        return {};
      }
      case "DOM.setFileInputFiles":
        for (const _ of params.files as Array<string>)
          document
            .querySelector("[data-x=media]")
            ?.insertAdjacentHTML(
              "beforeend",
              '<div data-x="attachment"><button>Edit</button><button aria-label="Remove media">x</button></div>',
            );
        return {};
      case "Input.dispatchKeyEvent": {
        const el = document.activeElement as HTMLElement;
        const modifiers = Number(params.modifiers ?? 0);
        if (params.type === "rawKeyDown" && modifiers > 0)
          el.dispatchEvent(
            new KeyboardEvent("keydown", {
              key: String(params.key),
              code: String(params.code),
              metaKey: (modifiers & 4) !== 0,
              ctrlKey: (modifiers & 2) !== 0,
              bubbles: true,
              cancelable: true,
            }),
          );
        if ((params.commands as Array<string> | undefined)?.includes("selectAll")) selected = el;
        if (params.type === "rawKeyDown" && params.key === "Backspace" && selected === el) {
          if (el instanceof HTMLInputElement) el.value = "";
          else el.textContent = "";
        }
        return {};
      }
      case "Input.insertText": {
        const el = document.activeElement as HTMLElement;
        log.push(`type ${String(params.text)}`);
        // The page may type it itself, as X's editor does.
        const typed = new InputEvent("beforeinput", {
          data: String(params.text),
          inputType: "insertText",
          bubbles: true,
          cancelable: true,
        });
        if (!el.dispatchEvent(typed)) return {};
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
          el.value += String(params.text);
        else el.append(String(params.text));
        return {};
      }
      default:
        throw new Error(`unexpected ${method}`);
    }
  };
}

const post = (extra: Partial<Extract<DesktopCommand, { type: "sessionPost" }>>) =>
  ({ type: "sessionPost", text: "which?", mediaPaths: [], ...extra }) as const;

const run = async (
  markup: string,
  command: Extract<DesktopCommand, { type: "sessionPost" }>,
  options?: FakeOptions,
) => {
  using _timers = fakeTimers({ now: T0 });
  const start = location.href;
  const log: Array<string> = [];
  fakeX(markup, log, options);
  // X's create for the press of Post, as the capture hands it over, then X's answer.
  const creates = createRequests();
  const press = (event: Event) => {
    if (!(event.target as HTMLElement).closest('[data-testid="tweetButton"]')) return;
    const reply =
      command.replyToPostId === undefined
        ? undefined
        : { in_reply_to_tweet_id: command.replyToPostId };
    creates.request(
      "r1",
      Promise.resolve(JSON.stringify({ variables: { tweet_text: command.text, reply } })),
    );
    void Promise.resolve().then(() => creates.answered("r1", "777"));
  };
  document.body.addEventListener("click", press);
  const posting = postThroughComposer(
    { loadURL: async () => {} },
    domCdp(log),
    command,
    creates,
    T0 + 60_000,
  )
    .catch((error: unknown) => error)
    .finally(() => document.body.removeEventListener("click", press));
  await vi.runAllTimersAsync();
  const path = location.pathname;
  history.replaceState(null, "", start);
  return { log, result: await posting, path };
};

it("fills X's poll and picks who can reply in X's own composer before typing and pressing Post", async () => {
  const { log, result } = await run(
    COMPOSER,
    post({
      replySettings: "following",
      poll: { options: ["tea", "coffee", "both"], durationMinutes: 4380 },
    }),
  );
  expect(result).toBe("777");
  // The row is "Accounts you follow" itself, not the longer one that starts with it, and the
  // popover is closed by the press into the text before Post.
  expect(log).toEqual([
    "type tea",
    "type coffee",
    "type both",
    "type which?",
    "press Post, Accounts you follow can reply",
  ]);
  const value = (selector: string) => document.querySelector<HTMLSelectElement>(selector)?.value;
  // 3 days, 1 hour and 0 minutes.
  expect(
    ["Days", "Hours", "Minutes"].map((u) => value(`select[data-testid="selectPoll${u}"]`)),
  ).toEqual(["3", "1", "0"]);
  expect(
    Array.from(
      document.querySelectorAll("input[name^=Choice]"),
      (i) => (i as HTMLInputElement).value,
    ),
  ).toEqual(["tea", "coffee", "both"]);
});

it('waits for X\'s odd one out, "Only Verified accounts can reply", before Post', async () => {
  const { log, result } = await run(COMPOSER, post({ replySettings: "verified" }));
  expect(result).toBe("777");
  expect(log).toEqual(["type which?", "press Post, Only Verified accounts can reply"]);
});

it("refuses the post untouched when X draws no poll or reply control, and never presses Post", async () => {
  const noPoll = await run(
    COMPOSER.replace(/<button data-testid="createPollButton"[^]*?<\/button>/, ""),
    post({ poll: { options: ["a", "b"], durationMinutes: 60 } }),
  );
  expect(noPoll.result).toMatchObject({
    message: "x.com's composer has no Add poll; nothing was posted",
    notAttempted: true,
  });
  expect(noPoll.log).toEqual([]);

  // Who can reply is set first, so a missing reply control fails before the poll is filled.
  const noReply = await run(
    COMPOSER.replace(/<button role="button" aria-label="Everyone can reply">[^]*?<\/button>/, ""),
    post({ replySettings: "verified", poll: { options: ["a", "b"], durationMinutes: 60 } }),
  );
  expect(noReply.result).toMatchObject({ notAttempted: true });
  expect(noReply.log).toEqual([]);
  expect(composer().poll).toBe(false);
});

it("takes back the reply setting and the poll it filled when a later poll control is missing", async () => {
  const { log, result } = await run(
    COMPOSER,
    post({
      replySettings: "mentionedUsers",
      poll: { options: ["a", "b", "c"], durationMinutes: 60 },
    }),
    { noAddChoice: true },
  );
  expect(result).toMatchObject({
    message: "x.com's composer has no Add a choice; nothing was posted",
    notAttempted: true,
  });
  expect(log).toEqual(["type a", "type b"]);
  expect(composer()).toEqual({ ...EMPTY, text: "" });
});

it("takes back the text, media and reply setting when Post never enables", async () => {
  const { log, result } = await run(
    COMPOSER,
    post({ replySettings: "following", mediaPaths: ["/tmp/a.png", "/tmp/b.png"] }),
    { postDisabled: true },
  );
  // Post was never pressed, so the service may say so instead of "may already be on X".
  expect(result).toMatchObject({
    message: 'composer element not ready: button[data-testid="tweetButton"]; nothing was posted',
    notAttempted: true,
  });
  expect(log.some((l) => l.startsWith("press Post"))).toBe(false);
  expect(composer()).toEqual(EMPTY);
});

it("refuses before Post when X names another setting or its popover stays open, and says what it could not take back", async () => {
  const renamed = await run(COMPOSER, post({ replySettings: "mentionedUsers" }), {
    relabel: "Mentioned accounts can reply",
  });
  expect(renamed.result).toMatchObject({
    message: 'x.com\'s composer has no "Only accounts you mention can reply"; nothing was posted',
    notAttempted: true,
  });
  expect(renamed.log).toEqual([]);
  expect(composer()).toEqual(EMPTY);

  const stuck = await run(COMPOSER, post({ replySettings: "following" }), { sticky: true });
  expect(stuck.result).toMatchObject({
    message:
      "x.com's reply settings stayed open; nothing was posted; X's composer may still hold an open reply popover, the reply setting",
    notAttempted: true,
  });
  expect(stuck.log.some((l) => l.startsWith("press Post"))).toBe(false);

  const keeps = await run(
    COMPOSER,
    post({ poll: { options: ["a", "b", "c"], durationMinutes: 60 } }),
    { noAddChoice: true, noRemovePoll: true },
  );
  expect(keeps.result).toMatchObject({
    message:
      "x.com's composer has no Add a choice; nothing was posted; X's composer may still hold the poll",
  });
});

it("picks the GIF in X's own search, paging X's list to reach it, before typing and pressing Post", async () => {
  const { log, result } = await run(
    COMPOSER,
    post({ text: "meow", gif: { query: "cat", id: "giphy_g3" } }),
  );
  expect(result).toBe("777");
  expect(log).toEqual(["search cat", "gif g3", "type meow", "press Post, Everyone can reply"]);
  expect(composer()).toEqual({ ...EMPTY, text: "meow", media: 1 });
});

it("describes each image in X's own media editor, its ALT tab and Save, before pressing Post", async () => {
  const { log, result } = await run(
    COMPOSER,
    post({
      text: "pets",
      mediaPaths: ["/tmp/a.png", "/tmp/b.png", "/tmp/c.png"],
      alts: ["A cat asleep", "", "A dog & a ball"],
    }),
  );
  expect(result).toBe("777");
  expect(log).toEqual([
    "type pets",
    "type A cat asleep",
    "alt 1 A cat asleep",
    "type A dog & a ball",
    "alt 3 A dog & a ball",
    "press Post, Everyone can reply",
  ]);
  expect(composer()).toEqual({ ...EMPTY, text: "pets", media: 3 });
});

it("refuses before Post when X's media editor has no ALT tab, and says the editor may still be open", async () => {
  const { log, result } = await run(
    COMPOSER,
    post({ mediaPaths: ["/tmp/a.png"], alts: ["A cat"] }),
    { noAltTab: true },
  );
  expect(result).toMatchObject({
    message:
      "x.com's composer has no ALT tab for image 1; nothing was posted; X's composer may still hold X's media editor",
    notAttempted: true,
  });
  expect(log.some((l) => l.startsWith("press Post"))).toBe(false);
  expect(composer()).toEqual(EMPTY);
});

it("leaves X's GIF search a query at a time, only while X is on it, and refuses before Post when the picked GIF is not in it", async () => {
  // As at the engine's width, where X's GIF search is a page: X takes a while to take each Back,
  // and draws its search a while longer once it has left it.
  const { log, result, path } = await run(
    COMPOSER,
    post({ replySettings: "following", gif: { query: "cat", id: "giphy_g9" } }),
    { compact: true, backMs: 400, lingerMs: 2_000 },
  );
  expect(result).toMatchObject({
    message: 'x.com\'s composer has no GIF "giphy_g9" in its search for "cat"; nothing was posted',
    notAttempted: true,
  });
  // "cat", then the search X opened on: never a Back once X is back in its composer.
  expect([log, path]).toEqual([["search cat", "gif search back", "gif search back"], COMPOSE_PATH]);
  expect(composer()).toEqual(EMPTY);
});

it("takes as many Backs as X's search holds entries, up to the last one it may press", async () => {
  // X kept 19 entries for the query: 20 Backs in all, the most the driver presses.
  const { log, result, path } = await run(
    COMPOSER,
    post({ gif: { query: "cat", id: "giphy_g9" } }),
    { compact: true, entriesPerQuery: 19 },
  );
  expect(result).toMatchObject({
    message: 'x.com\'s composer has no GIF "giphy_g9" in its search for "cat"; nothing was posted',
  });
  expect([log.filter((l) => l === "gif search back").length, path]).toEqual([20, COMPOSE_PATH]);
});

it("types bold and italic with X's own command keys where each run starts and ends, then presses Post", async () => {
  const { log, result } = await run(
    COMPOSER,
    post({
      text: "go big now",
      styles: [
        { start: 3, end: 6, style: "Bold" },
        { start: 7, end: 10, style: "Italic" },
      ],
    }),
    { formatting: true },
  );
  expect(result).toBe("777");
  expect(log).toEqual([
    "type go ",
    "Bold on",
    "type big",
    "Bold off",
    "type  ",
    "Italic on",
    "type now",
    "press Post, Everyone can reply",
  ]);
});

it("refuses before Post, and takes the text back, when X does not apply the formatting", async () => {
  // An account X does not let format: X's keys do nothing, and Post would send the text plain.
  const { log, result } = await run(
    COMPOSER,
    post({ text: "go big", styles: [{ start: 3, end: 6, style: "Bold" }] }),
  );
  expect(result).toMatchObject({
    message: "x.com's composer did not format the text as asked; nothing was posted",
    notAttempted: true,
  });
  expect(log.some((l) => l.startsWith("press Post"))).toBe(false);
  expect(composer()).toEqual(EMPTY);
});

it("refuses before Post when X styled other words than asked: a plain gap left bold, a run dropped", async () => {
  // "go" and "now" bold: X's keys are Bold on, off, on. A missed off leaves " big " bold; a missed
  // second on leaves "now" plain. Either way some text is bold, but not the text asked for.
  for (const missedKey of [2, 3]) {
    const { log, result } = await run(
      COMPOSER,
      post({
        text: "go big now",
        styles: [
          { start: 0, end: 2, style: "Bold" },
          { start: 7, end: 10, style: "Bold" },
        ],
      }),
      { formatting: true, missedKey },
    );
    expect(result).toMatchObject({
      message: "x.com's composer did not format the text as asked; nothing was posted",
      notAttempted: true,
    });
    expect(log.some((l) => l.startsWith("press Post"))).toBe(false);
    expect(composer()).toEqual(EMPTY);
  }
});

it("counts every character asked for: bold asked on a mention that X's editor shows plain refuses", async () => {
  // The account's gate was wrong (X formats nothing): "@alice" plain must not pass for bold.
  const { log, result } = await run(
    COMPOSER,
    post({ text: "go @alice now", styles: [{ start: 3, end: 9, style: "Bold" }] }),
  );
  expect(result).toMatchObject({
    message: "x.com's composer did not format the text as asked; nothing was posted",
    notAttempted: true,
  });
  expect(log.some((l) => l.startsWith("press Post"))).toBe(false);
});

it("reads a no-break space as a space on both sides, so pasted text X formatted posts", async () => {
  const { log, result } = await run(
    COMPOSER,
    post({ text: "go\u00a0big", styles: [{ start: 3, end: 6, style: "Bold" }] }),
    { formatting: true },
  );
  expect(result).toBe("777");
  expect(log.at(-1)).toBe("press Post, Everyone can reply");
});

const INDIE = { id: "1500000000000000001", name: "Indie Hackers", shareWithFollowers: true };

it("sets the audience in X's own card first: the Community's own row, X naming it, its share toggle as asked", async () => {
  const { log, result } = await run(COMPOSER, post({ text: "hello", community: INDIE }));
  expect(result).toBe("777");
  // "Indie Hackers Club" starts the same: the row is the one whose name is exactly the Community's.
  expect(log).toEqual([
    "audience Indie Hackers",
    "share on",
    "type hello",
    "press Post, Everyone can reply",
  ]);
  expect(composer().audience).toBe("Indie Hackers");
});

it("puts the audience back to Everyone, and refuses before Post, when X shows no share toggle either way", async () => {
  // Unseen, X's toggle could be on: sharing off is not taken for granted.
  for (const shareWithFollowers of [true, false]) {
    const { log, result } = await run(
      COMPOSER,
      post({ text: "hello", community: { ...INDIE, shareWithFollowers } }),
      { noShare: true },
    );
    expect(result).toMatchObject({
      message: 'x.com\'s composer has no "Also share with followers"; nothing was posted',
      notAttempted: true,
    });
    expect(log).toEqual(["audience Indie Hackers", "audience Everyone"]);
    expect(composer()).toEqual(EMPTY);
  }
});

it("refuses, guessing nothing, when two of the user's Communities share the name", async () => {
  // Even when a banner's media id happens to hold the Community's id: X's rows carry none.
  const blind = await run(COMPOSER, post({ text: "hello", community: INDIE }), {
    twin: `${INDIE.id}0`,
  });
  // X draws the second a moment late: the rows are read once their count holds.
  const late = await run(COMPOSER, post({ text: "hello", community: INDIE }), {
    twin: "1790000000000000009",
    twinLate: true,
  });
  expect(late.result).toMatchObject({ notAttempted: true });
  expect(blind.result).toMatchObject({
    message:
      'x.com\'s card lists more than one "Indie Hackers" and does not tell which; nothing was posted',
    notAttempted: true,
  });
  expect(blind.log.some((l) => l.startsWith("press Post"))).toBe(false);
});

it("reads a Community's name as X's page shows it, so an & in it matches", async () => {
  const { result } = await run(
    COMPOSER,
    post({
      text: "hello",
      community: { id: "1500000000000000004", name: "Design & Code", shareWithFollowers: true },
    }),
  );
  expect([result, composer().audience]).toEqual(["777", "Design & Code"]);
});

interface EditPage {
  /** X's "..." on the post lists Edit post (inside X's hour, edits left). */
  readonly editable: boolean;
  /** The post's last edit: X confirms Update in a sheet of its own. */
  readonly lastEdit: boolean;
  /** Another post's menu, with its own Edit post, opens over the post's as Xtend's engine reads it. */
  readonly competing?: boolean;
  /** The post X's composer edits once the row is pressed: someone else's press moved it. */
  readonly editing?: string;
  /** X's composer moves on to another post's edit before X's last-edit sheet. */
  readonly movesBeforeConfirm?: boolean;
  /** A layer of X's sits on Update, so a press there would land on it. */
  readonly coveredUpdate?: boolean;
}

/**
 * X's page for the user's post 701 and, after it, a reply quoting it (its time links to 701 too).
 * The post's "..." opens the menu its aria-controls names, listing Edit post when `editable`; the
 * row opens X's composer on /compose/post, the post's id in the route's state as X's history keeps
 * it, with the post's text. Update sends at once, or after X's confirm on the last edit.
 */
function fakeEditPage(
  log: Array<string>,
  creates: ReturnType<typeof createRequests>,
  page: EditPage,
) {
  // The post's page fresh from its load: no menu hold left by an earlier edit.
  Reflect.deleteProperty(window, "__xtendMenuQueue");
  history.replaceState(null, "", "/you/status/701");
  document.body.innerHTML = `
<div id="react-root">
  <article><a href="/you/status/701"><time>1m</time></a><button data-testid="caret" data-of="701" aria-haspopup="menu" aria-expanded="false">…</button><div>first take</div></article>
  <article><a href="/ann/status/702"><time>1m</time></a><button data-testid="caret" data-of="702" aria-haspopup="menu" aria-expanded="false">…</button><div role="link"><a href="/you/status/701"><time>1m</time></a></div></article>
</div>
<div id="layers"></div>`;
  const root = document.getElementById("react-root");
  const layers = document.getElementById("layers")!;
  const editingAt = (postId: string) =>
    history.replaceState({ key: "k", state: { previousTweetId: postId } }, "", "/compose/post");
  const menu = (of: string) =>
    `<div role="menu" id="menu-${of}">${page.editable ? `<div role="menuitem" data-testid="edit" data-of="${of}">Edit post</div>` : ""}<div role="menuitem">Pin to your profile</div></div>`;
  const send = () => {
    const text = layers.querySelector('[data-testid="tweetTextarea_0"]')?.textContent;
    log.push(`create ${text}`);
    // X's create for what its composer edits (an earlier post's retry beside it), as the capture
    // hands them over, then X's answers.
    const previous = (history.state as { state: { previousTweetId: string } }).state
      .previousTweetId;
    const body = (variables: object) => Promise.resolve(JSON.stringify({ variables }));
    creates.request("r0", body({ tweet_text: "Earlier post" }));
    creates.request(
      "r1",
      body({ tweet_text: text, edit_options: { previous_tweet_id: previous } }),
    );
    void Promise.resolve().then(() => {
      creates.answered("r0", "900");
      creates.answered("r1", "703");
    });
  };
  document.body.addEventListener("click", (event) => {
    if (root?.isConnected !== true) return;
    const target = event.target as HTMLElement;
    const testid = target.closest<HTMLElement>("[data-testid]")?.dataset.testid;
    if (testid === "caret") {
      const of = target.dataset.of!;
      log.push(`menu ${of}`);
      target.setAttribute("aria-expanded", "true");
      target.setAttribute("aria-controls", `menu-${of}`);
      layers.innerHTML = menu(of) + (page.competing === true ? menu("702") : "");
    } else if (testid === "edit") {
      log.push(`edit row ${target.dataset.of}`);
      editingAt(page.editing ?? target.dataset.of!);
      const cover =
        page.coveredUpdate === true ? '<div style="position:absolute;inset:0"></div>' : "";
      layers.innerHTML = `<div role="dialog"><div data-testid="tweetTextarea_0" contenteditable="true" role="textbox" style="width:200px;height:24px">first take</div><div style="position:relative;width:fit-content"><button data-testid="tweetButton">Update</button>${cover}</div></div>`;
    } else if (testid === "tweetButton") {
      log.push("press Update");
      if (!page.lastEdit) return send();
      if (page.movesBeforeConfirm === true) editingAt("702");
      layers.insertAdjacentHTML(
        "beforeend",
        `<div role="alertdialog"><h1>This is your last edit</h1><button data-testid="confirmationSheetConfirm">Update</button></div>`,
      );
    } else if (testid === "confirmationSheetConfirm") {
      log.push("confirm Update");
      send();
    }
  });
}

type Cdp = (method: string, params?: Record<string, unknown>) => Promise<unknown>;

/** A DevTools answer the edit gets only `ms` after it asked, on the faked clock. */
const later = (answer: Promise<unknown>, ms: number) => {
  const late = Promise.withResolvers<unknown>();
  setTimeout(() => void answer.then(late.resolve), ms);
  return late.promise;
};

/** The edit on the fake page; `wrap` plays a slow or silent DevTools over the page's own. */
const edit = async (
  page: EditPage,
  { allowed = async () => true, wrap = (cdp: Cdp) => cdp } = {},
) => {
  using _timers = fakeTimers({ now: T0 });
  const start = location.href;
  const log: Array<string> = [];
  const loads: Array<string> = [];
  const creates = createRequests();
  fakeEditPage(log, creates, page);
  const editing = editThroughComposer(
    { loadURL: async (url: string) => void loads.push(url) },
    wrap(domCdp(log)),
    { type: "sessionEditPost", postId: "701", text: "second take", deadline: T0 + 60_000 },
    creates,
    T0 + 60_000,
    allowed,
  ).catch((error: unknown) => error);
  await vi.runAllTimersAsync();
  history.replaceState(null, "", start);
  return { log, loads, result: await editing };
};

it("edits the post through the Edit row of the menu its own press opened, though another opens over it, and X's confirm on the last edit", async () => {
  const { log, result } = await edit({ editable: true, lastEdit: true, competing: true });
  // X's id for this edit, not for the creates X answered before it.
  expect(result).toBe("703");
  // The post's own "...", never the quoting reply's; its own menu's row; the new text in place of
  // X's, not after it.
  expect(log).toEqual([
    "menu 701",
    "edit row 701",
    "type second take",
    "press Update",
    "confirm Update",
    "create second take",
  ]);
});

it("refuses untouched when X offers no Edit post on the post, and never presses Update", async () => {
  const { log, result } = await edit({ editable: false, lastEdit: false });
  expect(result).toMatchObject({
    message:
      "X offers no Edit post on it now (an hour after posting, 5 edits); the post was not changed",
    notAttempted: true,
  });
  expect(log).toEqual(["menu 701"]);
});

it("presses neither Update nor X's last-edit confirm unless X's composer is editing the post and session actions are still on", async () => {
  const other = await edit({ editable: true, lastEdit: false, editing: "702" });
  expect(other.result).toMatchObject({
    message: "x.com's composer is not editing this post; the post was not changed",
    notAttempted: true,
  });
  expect(other.log).toEqual(["menu 701", "edit row 701"]);

  const moved = await edit({ editable: true, lastEdit: true, movesBeforeConfirm: true });
  expect(moved.result).toMatchObject({
    message: "x.com's composer is not editing this post; the post was not changed",
    notAttempted: true,
  });
  expect(moved.log).not.toContain("confirm Update");

  // Turned off while the edit ran (the runner asked before it started): asked again at the press.
  const off = await edit({ editable: true, lastEdit: false }, { allowed: async () => false });
  expect(off.result).toMatchObject({
    message: "session posting is off in Settings; the post was not changed",
    notAttempted: true,
  });
  expect(off.log).not.toContain("press Update");

  // The setting's answer came only after the deadline, or a layer covers Update: no press.
  const slow = () => {
    // On the faked clock, a minute past the edit's deadline.
    const answer = Promise.withResolvers<boolean>();
    setTimeout(() => answer.resolve(true), 120_000);
    return answer.promise;
  };
  for (const late of [
    await edit({ editable: true, lastEdit: false }, { allowed: slow }),
    await edit({ editable: true, lastEdit: false, coveredUpdate: true }),
  ]) {
    expect(late.result).toMatchObject({ notAttempted: true });
    expect(late.log).not.toContain("press Update");
  }
});

it("ends by the deadline whatever DevTools does: a late answer lets no input go, a press that may have gone says so, and X's page loads again", async () => {
  const PAGE = "https://x.com/i/web/status/701";
  // The first box asked for (the post's "...") comes after the deadline: nothing is pressed.
  let boxes = 0;
  const lateBox = await edit(
    { editable: true, lastEdit: false },
    {
      wrap: (cdp) => (method, params) =>
        method === "DOM.getBoxModel" && boxes++ === 0
          ? later(cdp(method, params), 70_000)
          : cdp(method, params),
    },
  );
  expect(lateBox.result).toMatchObject({ notAttempted: true });
  expect(lateBox.log).toEqual([]);
  expect(lateBox.loads).toEqual([PAGE, PAGE]);

  // The same, but the user took X to Explore meanwhile: X stays where they put it.
  let asked = 0;
  const moved = await edit(
    { editable: true, lastEdit: false },
    {
      wrap: (cdp) => (method, params) => {
        if (method !== "DOM.getBoxModel" || asked++ > 0) return cdp(method, params);
        history.replaceState(null, "", "/explore");
        return later(cdp(method, params), 70_000);
      },
    },
  );
  expect(moved.result).toMatchObject({ notAttempted: true });
  expect(moved.loads).toEqual([PAGE]);

  // DevTools stops answering while the composer is open: refused untouched, the queue moves on.
  let opened = false;
  const silent = await edit(
    { editable: true, lastEdit: false },
    {
      wrap: (cdp) => (method, params) => {
        if (method === "DOM.getBoxModel" && document.querySelector('[role="dialog"]'))
          opened = true;
        return opened ? new Promise<unknown>(() => {}) : cdp(method, params);
      },
    },
  );
  expect(silent.result).toMatchObject({ notAttempted: true });
  expect(silent.log).not.toContain("press Update");
  expect(silent.loads).toEqual([PAGE, PAGE]);

  // X's page acks the press on Update only after the deadline: it may have gone through. Its
  // move off Update is never acked either; the release still goes.
  const sent: Array<string> = [];
  const slow = await edit(
    { editable: true, lastEdit: false },
    {
      wrap: (cdp) => (method, params) => {
        if (params?.type === "mouseMoved" || params?.type === "mouseReleased")
          sent.push(`${String(params.type)} ${String(params.x)},${String(params.y)}`);
        if (params?.type === "mouseMoved") return new Promise<unknown>(() => {});
        return params?.type === "mousePressed" &&
          document
            .elementFromPoint(Number(params.x), Number(params.y))
            ?.closest('[data-testid="tweetButton"]')
          ? later(cdp(method, params), 120_000)
          : cdp(method, params);
      },
    },
  );
  expect(sent.slice(-2)).toEqual(["mouseMoved 0,0", "mouseReleased 0,0"]);
  expect([
    (slow.result as Error).message,
    (slow.result as { notAttempted?: boolean }).notAttempted,
  ]).toEqual(["the edit ran out of its time after its press; it may have gone through", undefined]);
  expect(slow.loads).toEqual([PAGE, PAGE]);
  // The press held down is let go off Update, so it never completes into a click there.
  expect(slow.log.filter((l) => l === "press Update" || l.startsWith("create"))).toEqual([]);
});
