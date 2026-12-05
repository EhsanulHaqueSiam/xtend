import { afterAll, beforeAll, expect, test } from "vite-plus/test";

import { type Engine, startEngine } from "./harness.ts";

/**
 * Xtend's Chat on the desktop, with mock X's chat embed as the engine: an open shadow root in
 * X's markup that the engine reads, and X's passcode screen, which only the user answers in X.
 */

let e: Engine;
beforeAll(async () => {
  e = await startEngine();
});
afterAll(() => e?.close());

const go = (route: string) => e.app.evaluate((hash) => void (location.hash = hash), `#${route}`);
const enginePath = () => e.engine<string>("location.pathname");
const rows = (engine = e) => engine.app.locator('main [data-x="chat-row"]');
const pane = (engine = e) =>
  engine.app.locator('section[aria-label="x.com"]').getAttribute("data-mode");
const link = (id: string) => `/i/chat/${id.replace(":", "-")}`;

test("Chat lists X's inbox from X's page and opens a conversation only for the user's click", async () => {
  const { conversations } = e.mock.state.chat;
  const chat = e.app.getByRole("button", { name: "Chat", exact: true });
  await expect.poll(() => chat.getAttribute("aria-description")).toBe("1 unread");
  await chat.click();
  await expect.poll(enginePath).toBe("/i/chat");
  await expect.poll(() => rows().count()).toBe(conversations.length);
  expect(await rows().allTextContents()).toEqual(
    conversations.map((c) => expect.stringContaining(c.name)),
  );
  await e.app.getByText("Message Requests").waitFor();
  // The inbox alone opens nothing: X marks a conversation read once it is open.
  expect(e.mock.state.chat.opened).toEqual([]);

  const [first] = conversations;
  await rows().first().click();
  await expect.poll(enginePath).toBe(link(first!.id));
  const messages = e.app.locator('main [data-x="chat-message"]');
  await expect.poll(() => messages.count()).toBe(first!.messages.length);
  expect(await messages.first().textContent()).toContain(first!.messages[0]!.text);
  await e.app.getByText("Photo").waitFor();
  await e.app.getByText("👍 2").waitFor();
  expect(e.mock.state.chat.opened).toEqual([link(first!.id)]);
  await expect.poll(() => chat.getAttribute("aria-description")).toBeNull();

  // Back on the inbox, X leaves the conversation for its inbox.
  await e.app.getByRole("tab", { name: "All" }).click();
  await expect.poll(enginePath).toBe("/i/chat");
  // X's own search lists X's matches.
  await e.app.getByRole("textbox", { name: "Search" }).fill(conversations[2]!.name);
  await expect
    .poll(() => rows().allTextContents())
    .toEqual([expect.stringContaining(conversations[2]!.name)]);
  await e.app.getByRole("textbox", { name: "Search" }).fill("");
  await expect.poll(() => rows().count()).toBe(conversations.length);
  expect(e.mock.state.chat.opened).toEqual([link(first!.id)]);
  // A result opened ends the search: its conversation opens, and the inbox shows again.
  await e.app.getByRole("textbox", { name: "Search" }).fill(conversations[2]!.name);
  await expect.poll(() => rows().count()).toBe(1);
  await rows().first().click();
  await expect.poll(enginePath).toBe(link(conversations[2]!.id));
  await expect.poll(() => rows().count()).toBe(conversations.length);
  expect(await e.app.getByRole("textbox", { name: "Search" }).inputValue()).toBe("");
  expect(e.mock.state.chat.opened).toEqual([link(first!.id), link(conversations[2]!.id)]);
  // From the open conversation, whose page has no search in X, X's inbox searches.
  await e.app.getByRole("textbox", { name: "Search" }).fill(conversations[1]!.name);
  await expect.poll(enginePath).toBe("/i/chat");
  await expect
    .poll(() => rows().allTextContents())
    .toEqual([expect.stringContaining(conversations[1]!.name)]);
});

test("a reload that brings a conversation back opens nothing in X: X shows its inbox", async () => {
  const { conversations, opened } = e.mock.state.chat;
  const before = [...opened];
  await go(`/chat?c=${encodeURIComponent(link(conversations[1]!.id))}`);
  await e.app.reload();
  await expect.poll(() => rows().count()).toBe(conversations.length);
  await e.app.getByRole("heading", { name: "Select a message" }).waitFor();
  expect([await enginePath(), opened]).toEqual(["/i/chat", before]);
});

test("Requests lists X's message requests, and Other the ones X files away", async () => {
  await go("/chat?tab=requests");
  await expect.poll(enginePath).toBe("/i/chat/requests");
  await expect
    .poll(() => rows().allTextContents())
    .toEqual(e.mock.state.chat.requests.map((r) => expect.stringContaining(r.name)));
  await e.app.getByRole("tab", { name: "Other" }).click();
  await expect.poll(enginePath).toBe("/i/chat/requests/other");
  await expect
    .poll(() => rows().allTextContents())
    .toEqual(e.mock.state.chat.other.map((r) => expect.stringContaining(r.name)));
});

/** Types `keys` on the app's keyboard into Xtend's own passcode field, as the user does. */
const typePasscode = async (engine: Engine, title: string, keys: string) => {
  const field = engine.app.getByRole("textbox", { name: new RegExp(`^${title},`) });
  await field.focus();
  await engine.app.keyboard.type(keys);
};
const presses = (engine: Engine) => engine.mock.state.presses.map((p) => p.name);

test("Chat draws X's passcode screen itself: each key goes into X's own field, X's error shows, and X opens its chats", async () => {
  const locked = await startEngine({ chatLocked: true });
  try {
    await locked.app.evaluate(() => void (location.hash = "#/chat"));
    await locked.app.getByRole("heading", { name: "Enter Passcode" }).waitFor();
    // Xtend's own screen: X's page stays off screen.
    expect(await pane(locked)).not.toBe("main");
    await typePasscode(locked, "Enter Passcode", "1111");
    await locked.app
      .getByRole("alert")
      .filter({ hasText: "The passcode you entered was incorrect" })
      .waitFor();
    await typePasscode(locked, "Enter Passcode", "2468");
    await expect.poll(() => rows(locked).count()).toBe(locked.mock.state.chat.conversations.length);
    expect([locked.mock.state.chat.writes, locked.mock.state.chat.opened]).toEqual([
      ["passcode entered"],
      [],
    ]);
    // The digits went to X's page alone: Xtend's field holds none.
    expect(locked.mock.state.presses.some((p) => /\d{4}/.test(p.name))).toBe(false);
  } finally {
    await locked.close();
  }
});

test("A new account creates its passcode on X's own screens, drawn by Xtend: welcome, create, confirm", async () => {
  const fresh = await startEngine({ chatNoPasscode: true });
  try {
    await fresh.app.evaluate(() => void (location.hash = "#/chat"));
    await fresh.app.getByRole("heading", { name: "Welcome to the new X Chat" }).waitFor();
    await fresh.app
      .getByText("Messages are end-to-end encrypted across all your devices.")
      .waitFor();
    await fresh.app.getByRole("button", { name: "Create Passcode" }).click();
    await fresh.app.getByRole("heading", { name: "Create Passcode" }).waitFor();
    await typePasscode(fresh, "Create Passcode", "1357");
    await fresh.app.getByRole("heading", { name: "Confirm Passcode" }).waitFor();
    // X starts over when the two do not match.
    await typePasscode(fresh, "Confirm Passcode", "1358");
    await fresh.app.getByRole("alert").filter({ hasText: "did not match" }).waitFor();
    await typePasscode(fresh, "Create Passcode", "1357");
    await typePasscode(fresh, "Confirm Passcode", "1357");
    await expect.poll(() => rows(fresh).count()).toBe(fresh.mock.state.chat.conversations.length);
    expect(fresh.mock.state.chat.writes).toEqual(["passcode created"]);
  } finally {
    await fresh.close();
  }
});

const messages = () => e.app.locator('main [data-x="chat-message"]');
/** Runs `step` on X's own chat root in the engine page, as the user's hand there does. */
const inX = (step: string) =>
  e.engine(`(() => {
    const root = document.querySelector('[data-testid="xchatEmbedRoute"]').shadowRoot;
    ${step}
    return true;
  })()`);
// Mock X changes the URL before it mounts the next chat root. Let its Back render before clicking.
const backInX = () =>
  e.engine<boolean>(`new Promise((resolve) => {
    const clickBack = () => {
      const back = document.querySelector('[data-testid="xchatEmbedRoute"]')?.shadowRoot
        ?.querySelector('[data-mock-info-dialog] [data-mock-info="back"]');
      if (!back) return;
      observer.disconnect();
      back.click();
      resolve(true);
    };
    const observer = new MutationObserver(clickBack);
    observer.observe(document, { childList: true, subtree: true });
    clickBack();
  })`);
const openConversation = async (name: string, list = "/chat") => {
  await go(list);
  await rows().filter({ hasText: name }).click();
  await messages().first().waitFor();
};

test("Send types into X's own composer and presses X's Send: X's sent message shows, and the composer empties", async () => {
  const c = e.mock.state.chat.conversations[1]!;
  await openConversation(c.name);
  await expect.poll(enginePath).toBe(link(c.id));
  const box = e.app.getByRole("textbox", { name: "Message" });
  await box.fill("On my way");
  await e.app.getByRole("button", { name: "Send", exact: true }).click();
  await messages().filter({ hasText: "On my way" }).waitFor();
  expect(await box.inputValue()).toBe("");
  expect([e.mock.state.chat.writes.at(-1), c.messages.at(-1)]).toEqual([
    "send s1",
    expect.objectContaining({ mine: true, text: "On my way" }),
  ]);
});

test("React lists X's own quick reactions from X's picker, and the one picked is X's", async () => {
  const c = e.mock.state.chat.conversations[0]!;
  await openConversation(c.name);
  const target = messages().filter({ hasText: "See you at 6 then" });
  await target.hover();
  await target.getByRole("button", { name: "React", exact: true }).click();
  const picker = e.app.getByRole("dialog");
  await expect
    .poll(() => picker.getByRole("button").allTextContents())
    .toEqual(["👍", "👎", "❤️", "😂", "🎉", "😮"]);
  // Reading X's picker presses nothing: it closed again in X's page.
  expect(await inX(`if (root.querySelector('[role="dialog"]')) throw new Error("open");`)).toBe(
    true,
  );
  await picker.getByRole("button", { name: "❤️" }).click();
  await target.getByText("❤️").waitFor();
  expect(e.mock.state.chat.writes.at(-1)).toBe("react m4");
});

test("Delete is X's own: X's confirm shows over the main area, and once the user confirms it there the message goes", async () => {
  const c = e.mock.state.chat.conversations[0]!;
  await openConversation(c.name);
  const target = messages().filter({ hasText: "Yes, after work" });
  await target.hover();
  await target.getByRole("button", { name: "More", exact: true }).click();
  await expect
    .poll(() => e.app.getByRole("menuitem").allTextContents())
    .toEqual([
      "Reply",
      "Forward",
      "Edit message",
      "Copy message text",
      "Info",
      "Delete for me",
      "Delete for all",
    ]);
  await e.app.getByRole("menuitem", { name: "Delete for me", exact: true }).click();
  await expect.poll(() => pane()).toBe("main");
  // Nothing is deleted until the user answers X's confirm, in X's page.
  expect(c.messages.map((m) => m.id)).toContain("m2");
  await inX(
    `[...root.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent === "Delete for me").click();`,
  );
  await expect.poll(() => pane()).not.toBe("main");
  await expect.poll(() => target.count()).toBe(0);
  expect(e.mock.state.chat.writes.at(-1)).toBe("delete m2");
});

test("Accept answers X's message request with X's own Accept, after which the conversation takes messages", async () => {
  const request = e.mock.state.chat.requests[0]!;
  await openConversation(request.name, "/chat?tab=requests");
  await e.app.getByText(`Accept message requests from @${request.handle}`).waitFor();
  expect(await e.app.getByRole("textbox", { name: "Message" }).count()).toBe(0);
  await e.app.getByRole("button", { name: "Accept", exact: true }).click();
  await e.app.getByRole("textbox", { name: "Message" }).waitFor();
  expect(e.mock.state.chat.writes.at(-1)).toBe(`accept ${request.id}`);
});

test("More draws X's conversation info itself: a time, the safety number and a nickname set through X's own controls", async () => {
  const c = e.mock.state.chat.conversations[0]!;
  await openConversation(c.name);
  await e.app.getByRole("button", { name: "More", exact: true }).first().click();
  await expect.poll(enginePath).toBe(`${link(c.id)}/info`);
  const info = e.app.getByRole("dialog");
  await info.getByText(`@${c.handle}`).waitFor();
  expect(await pane()).not.toBe("main");

  // Disappearing Messages: X's times, the one set checked.
  await info.getByRole("button", { name: /Disappearing Messages/ }).click();
  await expect
    .poll(() => info.getByRole("button").allTextContents())
    .toEqual(["", "None", "5 minutes", "1 hour", "8 hours", "1 day", "1 week", "4 weeks"]);
  await info.getByRole("button", { name: "1 hour" }).click();
  await info.getByRole("button", { name: /Disappearing Messages.*1 hour/ }).waitFor();
  expect([c.ttl, e.mock.state.chat.writes.at(-1)]).toEqual(["1 hour", `ttl ${c.id}`]);

  // Safety Number: X's twelve groups, and X's Mark as verified.
  await info.getByRole("button", { name: /Safety Number.*Unverified/ }).click();
  await info.getByText("compare numbers above with their device").waitFor();
  expect(await info.getByText(/^\d{5}( +\d{5}){3}$/).count()).toBe(3);
  await info.getByRole("button", { name: "Mark as verified" }).click();
  await info.getByRole("button", { name: "Mark as unverified" }).waitFor();
  await info.getByRole("button", { name: "Back" }).click();
  await info.getByRole("button", { name: /Safety Number.*Verified/ }).waitFor();

  // A nickname: typed in Xtend, put into X's own field on Save, where X keeps it.
  await info.getByRole("button", { name: "Edit nickname" }).click();
  await info.getByRole("textbox", { name: "Nickname" }).fill("Annie");
  await info.getByRole("button", { name: "Save" }).click();
  await info.getByText("Annie").waitFor();
  expect([c.nickname, e.mock.state.chat.writes.at(-1)]).toEqual(["Annie", `nickname ${c.id}`]);
  await e.app.getByRole("heading", { name: "Annie" }).waitFor();

  // Closed in Xtend, X's info closes too, back on the conversation.
  await e.app.keyboard.press("Escape");
  await expect.poll(enginePath).toBe(link(c.id));
  await expect.poll(() => info.count()).toBe(0);
});

test("Block Messages asks X's own confirm, drawn by Xtend; calls and pages Xtend does not draw are X's own", async () => {
  const c = e.mock.state.chat.conversations[1]!;
  await openConversation(c.name);
  await e.app.getByRole("button", { name: "More", exact: true }).first().click();
  const info = e.app.getByRole("dialog");
  await info.getByRole("button", { name: /Disappearing Messages/ }).waitFor();
  await info.getByRole("button", { name: "More", exact: true }).click();
  await e.app.getByRole("menuitem", { name: "Block Messages" }).click();
  await e.app
    .getByText("They will no longer be able to send you message requests or messages.")
    .waitFor();
  // Nothing is blocked until the user confirms.
  expect(c.blocked).toBeUndefined();
  await e.app.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect.poll(() => e.mock.state.chat.writes.at(-1)).toBe(`block ${c.id}`);
  expect(c.blocked).toBe(true);

  // X's Voice: X's info shows over the main area for the user to call from X; nothing pressed.
  await info.getByRole("button", { name: "Voice" }).click();
  await expect.poll(() => pane()).toBe("main");
  expect(presses(e)).not.toContain("chat:info:call");
  expect(await backInX()).toBe(true);
  await expect.poll(() => pane()).not.toBe("main");
  await expect.poll(enginePath).toBe(link(c.id));

  // Block Screenshots is X's own page: over the main area until X's Back returns to its info.
  await e.app.getByRole("button", { name: "More", exact: true }).first().click();
  await info.getByRole("button", { name: /Block Screenshots/ }).click();
  await expect.poll(() => pane()).toBe("main");
  expect(await backInX()).toBe(true);
  await expect.poll(() => pane()).not.toBe("main");
  await info.getByRole("button", { name: /Block Screenshots/ }).waitFor();
});
