import { afterAll, beforeAll, expect, test } from "vite-plus/test";

import { type Engine, startEngine } from "./harness.ts";

/**
 * X's older Grok client streams its answers from add_response.json, one JSON line per chunk.
 * The desktop's capture hands each line to the window as X's page receives it, not once the
 * stream ends.
 */

let e: Engine;
beforeAll(async () => {
  e = await startEngine({ grokLegacy: true });
});
afterAll(() => e?.close());

interface Heard {
  readonly kind: string;
  readonly conversation?: string | null;
  readonly line?: string;
  readonly at: number;
}

test("X's streamed Grok answer reaches the window line by line, as X's page receives it", async () => {
  await expect.poll(() => e.engine<number>("1"), { timeout: 20_000 }).toBe(1);
  await e.app.evaluate(() => {
    const heard: Array<unknown> = [];
    Reflect.set(window, "__grok", heard);
    Reflect.get(window, "desktopBridge").onGrok((capture: object) =>
      heard.push({ ...capture, at: Date.now() }),
    );
  });
  const heard = () => e.app.evaluate(() => Reflect.get(window, "__grok") as ReadonlyArray<Heard>);
  // X's page asks as X's older client does: one POST, its answer read as it streams.
  await e.engine(
    `void fetch("/i/api/2/grok/add_response.json", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ responses: [{ message: "hi", sender: 1 }], conversationId: "c-legacy" }) }).then((r) => r.text()), true`,
  );
  const expected = e.mock.state.grok.streamFor("hi").map((l) => JSON.stringify(l));
  // The first line is in the window while X is still sending the rest, a chunk every 300ms.
  await expect.poll(async () => (await heard()).length).toBeGreaterThanOrEqual(1);
  const first = await heard();
  expect(first.some((h) => h.kind === "end")).toBe(false);
  await expect.poll(async () => (await heard()).at(-1)?.kind, { timeout: 10_000 }).toBe("end");
  const all = await heard();
  // The conversation comes from X's ask; X's lines name only the items.
  expect(all[0]).toMatchObject({ kind: "start", conversation: "c-legacy" });
  expect(all.filter((h) => h.kind === "chunk").map((h) => h.line)).toEqual(expected);
  // Lines came apart in time, as X sent them, not all at the end.
  const chunks = all.filter((h) => h.kind === "chunk");
  expect(chunks.at(-1)!.at - chunks[0]!.at).toBeGreaterThanOrEqual(600);
});

test("X's older Grok: its model, Private, Focus Mode, Rename and Delete press only X's own controls", async () => {
  const { grok } = e.mock.state;
  await e.app.evaluate(() => void (location.hash = "#/grok"));
  await expect.poll(() => e.engine<string>("location.pathname")).toBe("/i/grok");
  const rail = e.app.getByRole("complementary", { name: "Grok rail" });
  const rows = rail.locator('[data-x="grok-history-row"]');
  // The rail lists X's history from X's own GrokHistory answer.
  await expect.poll(() => rows.count()).toBe(grok.conversations.length);
  expect(grok.writes).toEqual([]);

  // X's model menu: X's rows, its "Models" submenu and its upsell; X's pick.
  await e.app.getByRole("button", { name: "Auto" }).click();
  await e.app.getByRole("menuitem", { name: /Heavy.*Upgrade/ }).waitFor();
  expect(grok.writes).toEqual([]);
  await e.app.getByRole("menuitem", { name: /^Expert/ }).click();
  await expect.poll(() => grok.writes.at(-1)).toBe("model Expert");
  await e.app.getByRole("button", { name: "Expert" }).waitFor();

  // X's Private on a new chat, on and off again, as X's own mark shows it.
  const privately = e.app.getByRole("button", { name: "Private" });
  await privately.click();
  await expect.poll(() => grok.writes.at(-1)).toBe("private true");
  await expect.poll(() => privately.getAttribute("aria-pressed")).toBe("true");
  await privately.click();
  await expect.poll(() => grok.writes.at(-1)).toBe("private false");
  await expect.poll(() => privately.getAttribute("aria-pressed")).toBe("false");

  // Focus Mode is the screen's own: the rail steps aside and comes back, nothing sent to X.
  const writes = grok.writes.length;
  await e.app.getByRole("button", { name: "Focus Mode" }).click();
  await expect.poll(() => rail.isVisible()).toBe(false);
  await e.app.getByRole("button", { name: "Exit Focus Mode" }).click();
  await expect.poll(() => rail.isVisible()).toBe(true);
  expect(grok.writes.length).toBe(writes);

  // Rename through X's More and X's field, saved as X saves it; X's drawer closes again.
  const row = (title: string) => rows.filter({ hasText: title });
  await row("Weekly niche recap").hover();
  await row("Weekly niche recap").getByRole("button", { name: "More" }).click();
  await e.app.getByRole("menuitem", { name: "Rename" }).click();
  await rail.getByRole("textbox", { name: "Rename" }).fill("Niche recap");
  await rail.getByRole("textbox", { name: "Rename" }).press("Enter");
  await expect.poll(() => grok.writes.at(-1)).toBe("rename c-recap");
  await row("Niche recap").waitFor();
  await expect
    .poll(() => e.engine<boolean>('!!document.querySelector("[data-mock-legacy-drawer]")'))
    .toBe(false);

  // Delete is X's at once, from X's More, as X's own row does it.
  await row("Niche recap").hover();
  await row("Niche recap").getByRole("button", { name: "More" }).click();
  await e.app.getByRole("menuitem", { name: "Delete" }).click();
  await expect.poll(() => grok.writes.at(-1)).toBe("delete c-recap");
  await expect.poll(() => rows.count()).toBe(grok.conversations.length);
  expect(grok.conversations.some((c) => c.id === "c-recap")).toBe(false);
});
