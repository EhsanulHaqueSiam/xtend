import { expect, it } from "vite-plus/test";

import {
  forgetSpaceRead,
  spaceGuestRows,
  xSpaceAnswer,
  xSpaceGuest,
  xSpacePlay,
  xSpaceRead,
  xSpaceRemind,
  xSpaceRequests,
} from "./spaces";
import { markXReady, registerXWebview, type XWebview } from "./x";

it("counts a recording as playing only once X's player holds it, never while another one plays", async () => {
  const b = "900000700005";
  history.replaceState(null, "", `/i/spaces/${b}/peek`);
  // X's player plays recording A; B's page offers Play recording, which X has not taken yet.
  document.body.innerHTML = `<main role="main"></main>
    <div id="dock"><div role="button" aria-label="Collapse"></div><div role="button">Close</div><div id="title">Recording A</div></div>
    <div role="button" aria-label="Play recording" id="play"></div>`;
  // The engine's scripts run in X's page; here, in this document, on B's page.
  registerXWebview({
    loadURL: async () => {},
    getURL: () => `https://x.com/i/spaces/${b}/peek`,
    executeJavaScript: (code: string) => Promise.resolve(new Function(`return ${code}`)()),
  } as unknown as XWebview);
  markXReady();
  try {
    expect(await xSpacePlay(b, "Recording B")).toBeNull();
    expect(document.getElementById("title")!.textContent).toBe("Recording A");

    // X takes it: its player now holds B.
    document.getElementById("play")!.addEventListener("click", () => {
      document.getElementById("title")!.textContent = "Recording B";
    });
    expect(await xSpacePlay(b, "Recording B")).toBe(true);
  } finally {
    registerXWebview(null);
    history.replaceState(null, "", "/");
  }
});

it("tells recordings apart by X's title in its dock and, for a title they share, by X's player starting over", async () => {
  const b = "900000700006";
  history.replaceState(null, "", `/i/spaces/${b}/peek`);
  const page = (title: string, caption: string) => {
    document.body.innerHTML = `<main role="main"></main>
      <div id="dock"><div role="button" aria-label="Collapse"></div><div role="button">Close</div><div id="title">${title}</div>
        <div role="listbox"><div><div>Ana</div><div>@ana</div><div>${caption}</div></div></div>
        <div><span id="played">12:00</span><span>-30:00</span></div></div>
      <div role="button" aria-label="Play recording" id="play"></div>`;
  };
  registerXWebview({
    loadURL: async () => {},
    getURL: () => `https://x.com/i/spaces/${b}/peek`,
    executeJavaScript: (code: string) => Promise.resolve(new Function(`return ${code}`)()),
  } as unknown as XWebview);
  markXReady();
  try {
    // A plays on; a caption naming B's title comes in, which is no sign X's player holds B.
    page("Recording A", "Welcome in.");
    document.getElementById("play")!.addEventListener("click", () => {
      document
        .querySelector('[role="listbox"]')!
        .append(Object.assign(document.createElement("div"), { textContent: "Recording B" }));
    });
    expect(await xSpacePlay(b, "Recording B")).toBeNull();

    // A and B share a title: X refuses B, then draws A's dock anew at the same 12:00. A dock drawn
    // anew is no sign X's player holds B, so Xtend never claims it.
    page("Weekly office hours", "Welcome in.");
    document.getElementById("play")!.addEventListener("click", () => {
      const dock = document.getElementById("dock")!;
      dock.replaceWith(dock.cloneNode(true));
    });
    expect(await xSpacePlay(b, "Weekly office hours")).toBe("unsure");
    // X refuses B while A plays on: its clock ticks 12:00 to 12:01 with -30:00 left, the second
    // X's display rounds away, which is no other length.
    page("Weekly office hours", "Welcome in.");
    document.getElementById("play")!.addEventListener("click", () => {
      document.getElementById("played")!.textContent = "12:01";
    });
    expect(await xSpacePlay(b, "Weekly office hours")).toBe("unsure");
    // X's player holding B shows as X starting it over.
    page("Weekly office hours", "Welcome in.");
    document.getElementById("play")!.addEventListener("click", () => {
      document.getElementById("played")!.textContent = "0:00";
    });
    expect(await xSpacePlay(b, "Weekly office hours")).toBe(true);
  } finally {
    registerXWebview(null);
    history.replaceState(null, "", "/");
  }
});

it("asks X for a Space it holds none of once per opening of the dock, and again when the move to X's page did not happen", async () => {
  const id = "900000700009";
  let at = `https://x.com/i/spaces/${id}/peek`;
  const moves: Array<string> = [];
  registerXWebview({
    loadURL: async () => {},
    getURL: () => at,
    executeJavaScript: (code: string) => {
      if (code.includes("history.pushState")) moves.push(code);
      return Promise.resolve(true);
    },
  } as unknown as XWebview);
  markXReady();
  try {
    // X's page already shows it: the engine did not move, so the read is not used up.
    await xSpaceRead(id);
    at = "https://x.com/home";
    await xSpaceRead(id);
    expect(moves).toHaveLength(1);
    // The dock mounting again on the next screen asks nothing more.
    await xSpaceRead(id);
    expect(moves).toHaveLength(1);
    // The user opening the Space again does.
    forgetSpaceRead(id);
    await xSpaceRead(id);
    expect(moves).toHaveLength(2);
  } finally {
    registerXWebview(null);
  }
});

/** The engine's scripts run in this document, as X's page at `url`. */
const inThisPage = (url: string) => {
  registerXWebview({
    loadURL: async () => {},
    getURL: () => url,
    executeJavaScript: (code: string) => Promise.resolve(new Function(`return ${code}`)()),
  } as unknown as XWebview);
  markXReady();
};

it("presses X's Set reminder or Reminder set only while X's button reads the other way, and answers with X's reminder", async () => {
  const id = "900000700010";
  history.replaceState(null, "", `/i/spaces/${id}/peek`);
  // X's full-width button writes its word and labels nothing.
  document.body.innerHTML = `<main role="main"></main><div role="button" id="remind">Set reminder</div>`;
  const button = document.getElementById("remind")!;
  let presses = 0;
  button.addEventListener("click", () => {
    presses++;
    button.textContent = button.textContent === "Set reminder" ? "Reminder set" : "Set reminder";
  });
  inThisPage(`https://x.com/i/spaces/${id}/peek`);
  try {
    expect(await xSpaceRemind(id, true)).toBe(true);
    expect(presses).toBe(1);
    // Set already (another device, a stale screen): X's word says so, and nothing is pressed.
    expect(await xSpaceRemind(id, true)).toBe(true);
    expect(presses).toBe(1);
    expect(await xSpaceRemind(id, false)).toBe(false);
    expect(presses).toBe(2);
  } finally {
    registerXWebview(null);
    history.replaceState(null, "", "/");
  }
});

it("offers X's Manage rows by X's rules, and picks one on the right guest in X's Guests view, closing it again", async () => {
  const on = (role: "cohost" | "speaker" | "listener") => ({ role, muted: false });
  expect(spaceGuestRows("host", on("listener"))).toEqual(["Invite to Speak", "Remove"]);
  expect(spaceGuestRows("host", on("speaker"))).toEqual([
    "Mute",
    "Invite to Co-host",
    "Remove from Speakers",
    "Remove",
  ]);
  // X mutes only a mic that is on.
  expect(spaceGuestRows("host", { role: "speaker", muted: true })).toEqual([
    "Invite to Co-host",
    "Remove from Speakers",
    "Remove",
  ]);
  expect(spaceGuestRows("host", on("cohost"))).toEqual(["Mute", "Remove from Co-hosts", "Remove"]);
  expect(spaceGuestRows("cohost", on("speaker"))).toEqual([
    "Mute",
    "Remove from Speakers",
    "Remove",
  ]);
  expect(spaceGuestRows("cohost", on("cohost"))).toEqual([]);
  expect(spaceGuestRows("speaker", on("listener"))).toEqual([]);
  expect(spaceGuestRows(undefined, on("listener"))).toEqual([]);

  // X's dock for the host; its Manage Space swaps in X's Guests view, header and all.
  const dock = `<div role="button" aria-label="Collapse"></div><div role="button">End</div><div role="button" aria-label="Manage Space" id="open"></div>`;
  const guests = `<div><div role="button" aria-label="Back" id="back"></div><h2>Guests</h2></div>
    <div><div><span>Ana</span><span>@ana</span><div role="button" aria-label="Manage" data-guest="ana"></div></div>
    <div><span>Bo</span><span>@Bo_</span><div role="button" aria-label="Manage" data-guest="bo_"></div></div></div>`;
  document.body.innerHTML = `<main role="main"><span>@bo_</span></main><div id="dock">${dock}</div><div id="layers"></div>`;
  const box = document.getElementById("dock")!;
  const picked: Array<string> = [];
  document.addEventListener("click", (event) => {
    const el = event.target as HTMLElement;
    if (el.id === "open") box.innerHTML = guests;
    if (el.id === "back") box.innerHTML = dock;
    if (el.dataset.guest !== undefined)
      document.getElementById("layers")!.innerHTML =
        `<div role="menuitem" aria-disabled="true">Invite to Speak</div><div role="menuitem" data-row="${el.dataset.guest}">Remove from Speakers</div>`;
    if (el.dataset.row !== undefined) picked.push(`${el.textContent} ${el.dataset.row}`);
  });
  inThisPage("https://x.com/home");
  try {
    expect(await xSpaceGuest("bo_", "Remove from Speakers")).toBe(true);
    expect(picked).toEqual(["Remove from Speakers bo_"]);
    // X's dock is back as it was.
    expect(box.querySelector('[aria-label="Manage Space"]')).not.toBeNull();
    // A row X draws disabled (it invited them already) is no press.
    expect(await xSpaceGuest("ana", "Invite to Speak")).toBeNull();
    expect(picked).toHaveLength(1);
    expect(box.querySelector('[aria-label="Manage Space"]')).not.toBeNull();
  } finally {
    registerXWebview(null);
  }
});

it("reads X's Requests to Speak from its Guests view and presses Approve or Deny on the right request, closing the view again", async () => {
  const dock = `<div role="button" aria-label="Collapse"></div><div role="button">End</div><div role="button">Requested (2)</div><div role="button" aria-label="Manage Space" id="open"></div>`;
  // X's Guests view: its Requests to Speak section atop, then a listener named like one asking.
  const request = (name: string, handle: string) =>
    `<li><div><div><span><span>${name}</span></span><span>@${handle}</span></div><button data-answer="${handle}">Approve</button><button aria-label="Deny" data-answer="${handle}"></button></div></li>`;
  const guests = `<div><div role="button" aria-label="Back" id="back"></div><h2>Guests</h2></div>
    <div><section><div><div><h3>Requests to Speak</h3></div></div><ul>${request("Ana", "ana")}${request("Bo", "Bo_")}</ul></section>
    <section><h3>Listeners</h3><ul><li><span>Cy</span><span>@cy</span></li></ul></section></div>`;
  document.body.innerHTML = `<main role="main"></main><div id="dock">${dock}</div>`;
  const box = document.getElementById("dock")!;
  const answered: Array<string> = [];
  document.addEventListener("click", (event) => {
    const el = event.target as HTMLElement;
    if (el.id === "open") box.innerHTML = guests;
    if (el.id === "back") box.innerHTML = dock;
    if (el.dataset.answer !== undefined)
      answered.push(`${el.getAttribute("aria-label") ?? el.textContent} ${el.dataset.answer}`);
  });
  inThisPage("https://x.com/home");
  try {
    expect(await xSpaceRequests()).toEqual(["ana", "bo_"]);
    expect(answered).toEqual([]);
    expect(box.querySelector('[aria-label="Manage Space"]')).not.toBeNull();
    expect(await xSpaceAnswer("bo_", "Deny")).toBe(true);
    expect(await xSpaceAnswer("ana", "Approve")).toBe(true);
    expect(answered).toEqual(["Deny Bo_", "Approve ana"]);
    expect(box.querySelector('[aria-label="Manage Space"]')).not.toBeNull();
    // A listener who asks nothing has no request to answer.
    expect(await xSpaceAnswer("cy", "Approve")).toBeNull();
    expect(answered).toHaveLength(2);
    expect(box.querySelector('[aria-label="Manage Space"]')).not.toBeNull();
  } finally {
    registerXWebview(null);
  }
});
