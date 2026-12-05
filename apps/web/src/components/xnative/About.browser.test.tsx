import type { EngineAbout, EngineBatch } from "@xtend/contracts";
import { Suspense } from "react";
import { expect, it, vi } from "vite-plus/test";

import { installFakeBridge } from "../../../test/fakeBridge";
import { render } from "../../../test/render";
import { Route } from "../../routes/u.$handle_.about";
import { markXReady, registerXWebview, type XWebview } from "../../state/x";
import { EngineSync } from "./EngineSync";

vi.mock("../shell/HomeCompanion", () => ({ DayGlance: () => null }));

const about: EngineAbout = {
  userId: "50",
  handle: "maker",
  name: "Maker",
  avatarUrl: null,
  avatarShape: "Circle",
  verified: true,
  verifiedType: null,
  joinedAt: "2016-10-13T01:18:04.000Z",
  joinedIn: "Canada",
  joinedInAccurate: true,
  basedIn: "Norway",
  basedInAccurate: false,
  verifiedSince: "2023-07-22T04:26:40.000Z",
  idVerified: true,
  affiliate: { handle: "studio", badgeUrl: null },
  usernameChanges: { count: 1, lastAt: "2023-11-14T22:13:20.000Z" },
  connectedVia: "Norway App Store",
};

/** X's AboutAccountQuery answer as the desktop's capture sends it, keyed by the handle asked. */
const answer = (key: string, value: EngineAbout | null): EngineBatch => ({
  op: "AboutAccountQuery",
  key,
  cursor: null,
  top: null,
  bottom: null,
  posts: [],
  users: [],
  people: [],
  sections: [],
  order: [],
  modules: [],
  trends: [],
  notifications: [],
  lists: [],
  communities: [],
  homeTabs: null,
  exploreTabs: null,
  viewer: null,
  about: value,
});

it("opens X's About page for this person and draws X's answer in X's rows", async () => {
  const params = vi.spyOn(Route, "useParams").mockReturnValue({ handle: "Maker" });
  const bridge = installFakeBridge();
  const scripts: Array<string> = [];
  registerXWebview({
    executeJavaScript: (code: string) => (scripts.push(code), Promise.resolve(true)),
    getURL: () => "https://x.com/home",
    loadURL: () => Promise.resolve(),
  } as unknown as XWebview);
  markXReady();
  try {
    const About = Route.options.component!;
    const ui = () => (
      <div style={{ height: 800, display: "flex" }}>
        <EngineSync />
        <Suspense>
          <About />
        </Suspense>
      </div>
    );
    await using screen = await render(ui(), { service: {} });
    await expect.poll(() => scripts.some((s) => s.includes('"/Maker/about"'))).toBe(true);
    await expect.element(screen.getByText("Loading About from X.")).toBeVisible();
    // Someone else's About, fetched earlier, stays theirs.
    bridge.emitEngine(answer("other", { ...about, userId: "9", handle: "other", name: "Other" }));
    await expect.element(screen.getByText("Loading About from X.")).toBeVisible();

    bridge.emitEngine(answer("maker", about));
    await expect.element(screen.getByText("@maker")).toBeVisible();
    const rows = screen.getByRole("list", { name: "About this account" }).getByRole("listitem");
    await expect
      .poll(() => rows.elements().map((r) => r.textContent))
      .toEqual([
        "Date joinedOctober 2016, Canada",
        "Account based inNorway",
        "VerifiedSince July 2023",
        "ID Verified",
        "An affiliate of @studio",
        "1 username changeLast on November 2023",
        "Connected viaNorway App Store",
      ]);
    // X's warning where it doubts the country, and only there.
    expect(screen.getByRole("img", { name: "May not be accurate" }).elements()).toHaveLength(1);

    // X has no such account.
    params.mockReturnValue({ handle: "gone" });
    await screen.rerender(ui());
    bridge.emitEngine(answer("gone", null));
    await expect.element(screen.getByText("This account doesn't exist")).toBeVisible();
  } finally {
    registerXWebview(null);
  }
});
