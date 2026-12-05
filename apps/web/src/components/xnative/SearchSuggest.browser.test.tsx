import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import * as Effect from "effect/Effect";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { Route as SearchRoute } from "../../routes/search";
import { markXReady, registerXWebview, type XWebview } from "../../state/x";

it("saves the results query, runs it from the dropdown alongside X recent searches, and unsaves it", async () => {
  const savedQuery = "design system min_faves:10";
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/search",
        validateSearch: SearchRoute.options.validateSearch,
        component: SearchRoute.options.component!,
      }),
    ]),
    history: createMemoryHistory({
      initialEntries: [`/search?q=${encodeURIComponent(savedQuery)}`],
    }),
  });
  const webview: XWebview = Object.assign(document.createElement("div"), {
    executeJavaScript: async (script: string) =>
      script.includes("const settled") ? [{ kind: "query", text: "recent from X" }] : true,
    getURL: () => "https://x.com/explore",
    loadURL: async () => {},
    goBack: () => {},
    goForward: () => {},
    reload: () => {},
    findInPage: () => 0,
    stopFindInPage: () => {},
  });
  registerXWebview(webview);
  markXReady();
  const queries = new Set<string>();
  try {
    await using screen = await render(<RouterProvider router={router} />, {
      router: false,
      service: {
        "search.savedList": () => Effect.sync(() => ({ accountId: 1, queries: [...queries] })),
        "search.save": ({ query }) => Effect.sync(() => void queries.add(query)),
        "search.unsave": ({ query }) => Effect.sync(() => void queries.delete(query)),
      },
    });

    const box = screen.getByRole("textbox", { name: "Search X" });
    await userEvent.fill(box, "an unsubmitted draft");
    await screen.getByRole("button", { name: "Save search", exact: true }).click();
    await expect.element(screen.getByRole("button", { name: "Unsave search" })).toBeEnabled();

    await router.navigate({ to: "/search", search: { q: "", f: "top" } });
    await userEvent.click(box);
    const recent = screen.getByRole("group", { name: "Recent on X" });
    const saved = screen.getByRole("group", { name: "Saved in Xtend" });
    await expect.element(recent.getByRole("option", { name: "recent from X" })).toBeVisible();
    await expect.element(saved.getByRole("option", { name: savedQuery })).toBeVisible();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
    await expect.element(box).toHaveValue(savedQuery);
    expect(router.state.location.search).toMatchObject({ q: savedQuery, f: "top" });

    await screen.getByRole("button", { name: "Unsave search" }).click();
    await expect
      .element(screen.getByRole("button", { name: "Save search", exact: true }))
      .toBeEnabled();
    await userEvent.fill(box, "");
    await expect.element(recent).toBeVisible();
    await expect.element(saved).not.toBeInTheDocument();
  } finally {
    registerXWebview(null);
  }
});
