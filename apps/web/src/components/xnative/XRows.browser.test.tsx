import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";

import { installFakeBridge } from "../../../test/fakeBridge";
import { fakeTimers, render } from "../../../test/render";
import type { XWebview } from "../../state/x";

// XEmpty reads the bridge at module load (env.ts), so it is imported after it exists.
installFakeBridge();
const { markXReady, registerXWebview, xOverAtom, xUrlAtom } = await import("../../state/x");
const { xPageBarAtom } = await import("../../state/xSettings");
const { XColumn } = await import("./XColumn");
const { useMore, XEmpty, XRows } = await import("./XRows");

/** A column `tall` px high in a 400 px window, and a button that plays the list reaching its end. */
function Column({ tall, high = 400 }: { readonly tall: number; readonly high?: number }) {
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const more = useMore(scroller, "search", 20);
  return (
    <>
      <div ref={setScroller} style={{ height: high, overflowY: "auto" }}>
        <div style={{ height: tall }} />
      </div>
      <button type="button" onClick={more}>
        end reached
      </button>
    </>
  );
}

it("asks X for more at the list's end only while the column has nothing to scroll, never on its own past that", async () => {
  const asks: Array<string> = [];
  registerXWebview({
    loadURL: async () => {},
    getURL: () => "https://x.com/search?q=a",
    executeJavaScript: (code: string) => (
      code.includes("__xtendScroll") && asks.push(code),
      Promise.resolve(false)
    ),
  } as unknown as XWebview);
  markXReady();
  try {
    // A list past the screen: reaching its end with no scroll of the reader's asks nothing.
    {
      await using screen = await render(<Column tall={3000} />, { service: {} });
      using _timers = fakeTimers();
      await screen.getByRole("button", { name: "end reached" }).click();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(asks).toEqual([]);
    }
    // The window grows past the list: the end held back asks now, as nothing is left to scroll.
    {
      await using screen = await render(<Column tall={3000} />, { service: {} });
      await screen.getByRole("button", { name: "end reached" }).click();
      expect(asks).toEqual([]);
      await screen.rerender(<Column tall={3000} high={4000} />);
      await expect.poll(() => asks.length).toBe(1);
      asks.length = 0;
    }
    // A short list, with nothing to scroll, asks so X fills the screen.
    await using screen = await render(<Column tall={100} />, { service: {} });
    await screen.getByRole("button", { name: "end reached" }).click();
    await expect.poll(() => asks.length).toBe(1);
  } finally {
    registerXWebview(null);
  }
});

it("opens a list that starts with a short row without asking X for its next page", async () => {
  const asks: Array<string> = [];
  registerXWebview({
    loadURL: async () => {},
    getURL: () => "https://x.com/explore",
    executeJavaScript: (code: string) => (
      code.includes("__xtendScroll") && asks.push(code),
      Promise.resolve(false)
    ),
  } as unknown as XWebview);
  markXReady();
  try {
    // Virtuoso sizes every row by the first until it draws them: 13 rows of 20 px would fit.
    await using screen = await render(
      <div style={{ height: 900 }}>
        {/* This file loads no stylesheet: the column scrolls and its rail adds no height, as in the app. */}
        <style>
          {"[data-virtuoso-scroller] { height: 900px; overflow-y: auto; } aside { display: none; }"}
        </style>
        <XColumn header={null}>
          <XRows
            waitKey="explore"
            items={Array.from({ length: 13 }, (_, i) => `row ${i}`)}
            rowKey={(r) => r}
            row={(r) => <p style={{ height: r === "row 0" ? 20 : 120, margin: 0 }}>{r}</p>}
            empty="Loading"
            onReopen={() => {}}
          />
        </XColumn>
      </div>,
      { service: {} },
    );
    const scroller = document.querySelector<HTMLElement>("[data-virtuoso-scroller]")!;
    await expect.element(screen.getByText("row 12", { exact: true })).toBeInTheDocument();
    await expect.poll(() => scroller.scrollHeight).toBeGreaterThan(1400);
    expect(asks).toEqual([]);
    // The reader's own scroll still asks, once.
    scroller.scrollTo({ top: 400, behavior: "instant" });
    await expect.poll(() => asks.length).toBe(1);
  } finally {
    registerXWebview(null);
  }
});

/** An X screen with nothing yet, where x.com is, and what the shell would show over the main area. */
function Waiting({ onReopen = () => {} }: { readonly onReopen?: () => void }) {
  const setUrl = useAtomSet(xUrlAtom);
  const over = useAtomValue(xOverAtom);
  const bar = useAtomValue(xPageBarAtom);
  return (
    <>
      <button type="button" onClick={() => setUrl("https://x.com/home")}>
        On Home
      </button>
      <button
        type="button"
        onClick={() =>
          setUrl("https://x.com/i/jf/onboarding/web?redirect_after_login=%2Fhome&mode=login")
        }
      >
        Sent to sign in
      </button>
      {over && bar !== null ? (
        <section aria-label="X's page">
          <h2>{bar.title}</h2>
          <button type="button" onClick={bar.back}>
            Back
          </button>
        </section>
      ) : null}
      <XEmpty empty="Loading Home from X." onReopen={onReopen} />
    </>
  );
}

it("says X has not answered after 10 seconds, with Load again and x.com itself", async () => {
  using _timers = fakeTimers();
  const reopened = vi.fn();
  await using screen = await render(<Waiting onReopen={reopened} />, { service: {} });
  await screen.getByRole("button", { name: "On Home" }).click();
  await vi.advanceTimersByTimeAsync(9_999);
  await expect.element(screen.getByText("Loading Home from X.")).toBeVisible();
  await vi.advanceTimersByTimeAsync(1);
  await expect.element(screen.getByText("X has not sent this yet.")).toBeVisible();
  await screen.getByRole("button", { name: "Load again" }).click();
  expect(reopened).toHaveBeenCalledOnce();
  await screen.getByRole("button", { name: "Show x.com here" }).click();
  expect(screen.router?.state.location.pathname).toBe("/x");
});

it("shows X's own sign-in over the main area once X sends a signed-out session there, and again after Back", async () => {
  await using screen = await render(<Waiting />, { service: {} });
  await screen.getByRole("button", { name: "Sent to sign in" }).click();
  const xPage = screen.getByRole("region", { name: "X's page" });
  await expect.element(xPage.getByRole("heading", { name: "Sign in to X" })).toBeVisible();

  // Back to Xtend: the screen says why it is empty, and Sign in shows X's page again.
  await xPage.getByRole("button", { name: "Back" }).click();
  await expect.element(screen.getByText("Signed out of X.")).toBeVisible();
  expect(xPage.elements()).toHaveLength(0);
  await screen.getByRole("button", { name: "Sign in" }).click();
  await expect.element(xPage).toBeVisible();

  // Signed in, X leaves its sign-in: X's page goes and the screen waits for X again.
  await screen.getByRole("button", { name: "On Home" }).click();
  await expect.element(screen.getByText("Loading Home from X.")).toBeVisible();
  expect(xPage.elements()).toHaveLength(0);
});

it("lands where it was left on a list of rows opened again, as Back to a tab does", async () => {
  const rows = (prefix: string) => Array.from({ length: 40 }, (_, i) => `${prefix} row ${i}`);
  const list = (key: "a" | "b") => (
    <div style={{ height: 600, display: "flex" }}>
      <XColumn header={null}>
        <XRows
          waitKey={key}
          items={rows(key)}
          rowKey={(r) => r}
          row={(r) => <p style={{ height: 80, margin: 0 }}>{r}</p>}
          empty="Loading"
          onReopen={() => {}}
          paged={false}
        />
      </XColumn>
    </div>
  );
  await using screen = await render(list("a"), { service: {} });
  await expect.element(screen.getByText("a row 0", { exact: true })).toBeVisible();
  const scroller = document.querySelector<HTMLElement>("[data-virtuoso-scroller]")!;
  // This file loads no stylesheet; the column's scroller needs its own two rules to scroll.
  Object.assign(scroller.style, { height: "600px", overflowY: "auto" });
  scroller.scrollTo({ top: 1600, behavior: "instant" });
  await expect.element(screen.getByText("a row 20", { exact: true })).toBeInTheDocument();
  const left = scroller.scrollTop;

  await screen.rerender(list("b"));
  scroller.scrollTo({ top: 0, behavior: "instant" });
  await expect.element(screen.getByText("b row 0", { exact: true })).toBeVisible();
  await screen.rerender(list("a"));
  await expect.poll(() => scroller.scrollTop).toBe(left);
});
