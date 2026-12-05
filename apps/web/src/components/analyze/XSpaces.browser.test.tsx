import type { EngineBatch } from "@xtend/contracts";
import { expect, it } from "vite-plus/test";

// The app's layout, so the list has a height to draw its rows in.
import "~/index.css";
import { installFakeBridge } from "../../../test/fakeBridge";
import { render } from "../../../test/render";
import { emptyEngine, updateEngine } from "../../state/engine";
import { markXReady, registerXWebview, type XWebview } from "../../state/x";
import { EngineSync } from "../xnative/EngineSync";
import { earlierSpaces, RECORDED_SPACE, synth } from "../xnative/engineFixtures";
import { XSpacesSection } from "./XSpaces";

const batches = synth().spaces!.batches;
const list = batches.find((b) => b.op === "spacesOverviewProviderQuery")!;
const details = batches.find((b) => b.op === "spacesDetailsProviderQuery")!;
const claims = (access: boolean): EngineBatch => {
  const { spaceAnalytics: _, ...base } = list;
  return {
    ...base,
    op: "GetUserClaims",
    key: null,
    claims: access ? ["subscriptions_feature_account_analytics"] : [],
  };
};

async function open() {
  updateEngine(() => emptyEngine);
  const bridge = installFakeBridge();
  const scripts: Array<string> = [];
  registerXWebview({
    getURL: () => "https://x.com/home",
    loadURL: () => Promise.resolve(),
    executeJavaScript: (code: string) => (scripts.push(code), Promise.resolve(null)),
  } as unknown as XWebview);
  markXReady();
  // A window's height, so the list has rows to draw and somewhere to scroll.
  const container = document.createElement("div");
  container.style.height = "600px";
  const screen = await render(
    <>
      <EngineSync />
      <XSpacesSection />
    </>,
    { service: {}, container },
  );
  return { bridge, scripts, screen };
}

it("lists the user's Spaces in X's words from X's page, and a Space opens X's own numbers for it", async () => {
  const x = await open();
  await using _ = x.screen;
  await expect
    .poll(() => x.scripts.some((s) => s.includes("/i/account_analytics/spaces")))
    .toBe(true);
  x.bridge.emitEngine(list);
  const rows = () =>
    [...x.screen.container.querySelectorAll('[data-x="space-row"]')].map((r) =>
      [...r.querySelectorAll("td")].map((td) => td.textContent),
    );
  await expect.poll(() => rows().length).toBeGreaterThan(2);
  // Ended with a recording reads Recorded, as X's badge does; a scheduled Space has no numbers yet.
  expect(rows()[0]!.slice(1)).toEqual(["Recorded", "48:20", "1,094", "318", "1"]);
  expect(rows()[1]!.slice(1)).toEqual(["Scheduled", "-", "-", "-", "1"]);

  await x.screen.getByRole("button", { name: /^Office hours: pricing pages/ }).click();
  await expect
    .poll(() => x.scripts.some((s) => s.includes(`/i/account_analytics/spaces/${RECORDED_SPACE}`)))
    .toBe(true);
  x.bridge.emitEngine(details);
  const tile = (label: string) =>
    x.screen.container.querySelector(`[data-x-tile="${label}"] dd`)?.textContent;
  await expect.poll(() => tile("Peak Concurrent Listeners")).toBe("226");
  expect([tile("Total Participants"), tile("Total Replay Watched")]).toEqual(["1,412", "318"]);
});

it("reads X's next page of Spaces only as the reader scrolls toward the end", async () => {
  const x = await open();
  await using _ = x.screen;
  // X's first page of 30, with X's cursor for more.
  x.bridge.emitEngine(list);
  const titles = () =>
    [...x.screen.container.querySelectorAll('[data-x="space-row"] .font-medium')].map(
      (t) => t.textContent,
    );
  await expect.poll(() => titles()[0]).toBe("Office hours: pricing pages");
  const asks = () => x.scripts.filter((s) => s.includes("View Space Analytics")).length;
  expect(asks()).toBe(0);

  // The reader heads for the end: X's own list is scrolled for its next page, which adds to it.
  const scroller = x.screen.container.querySelector<HTMLElement>("[data-virtuoso-scroller]")!;
  scroller.scrollTop = scroller.scrollHeight;
  await expect.poll(asks).toBe(1);
  // X may list a Space again on its next page: it shows once.
  x.bridge.emitEngine({
    ...list,
    key: null,
    spaceAnalytics: {
      kind: "list",
      first: false,
      more: false,
      spaces: earlierSpaces({ startedAt: null, endedAt: null }, 28, 2),
    },
  });
  scroller.scrollTop = scroller.scrollHeight;
  await expect.poll(() => titles().at(-1)).toBe("Earlier Space 29");
  expect(titles().filter((t) => t === "Earlier Space 28")).toHaveLength(1);
});

it("shows X's paywall to an account X's claims leave out, until X answers with its Spaces", async () => {
  const x = await open();
  await using _ = x.screen;
  x.bridge.emitEngine(claims(false));
  await expect.element(x.screen.getByText("Advanced analytics with Plus")).toBeVisible();
  // X's gate lets in some accounts its claims do not name: X's answer wins.
  x.bridge.emitEngine(list);
  await expect.element(x.screen.getByText("Advanced analytics with Plus")).not.toBeInTheDocument();
});
