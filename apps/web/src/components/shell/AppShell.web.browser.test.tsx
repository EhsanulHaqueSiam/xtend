import "../../index.css";
import * as Effect from "effect/Effect";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { AppShell } from "./AppShell";

// No desktop bridge here: the web app alone in a browser, where env.ts reads isElectron as false.
const service = {
  "compose.draftsList": () => Effect.succeed({ drafts: [] }),
  "automate.pendingList": () => Effect.succeed([]),
  "accounts.list": () => Effect.succeed({ accounts: [], currentId: 1 }),
} as const;

it("folds the sidebar to a rail at narrow widths in a browser and unfolds it when wide", async () => {
  const container = document.createElement("div");
  container.style.cssText = "width:600px;height:700px";
  await using screen = await render(<AppShell>{null}</AppShell>, {
    container,
    router: "/plan",
    service,
  });
  const sidebar = screen.getByRole("complementary", { name: "Sidebar" });
  const width = () => Math.round(sidebar.element().getBoundingClientRect().width);
  await expect.poll(width).toBe(44);
  await userEvent.click(screen.getByRole("button", { name: "Plan sections" }));
  await expect.element(screen.getByRole("menuitem", { name: "Queue", exact: true })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  container.style.width = "1440px";
  await expect.poll(width).toBe(232);
});
