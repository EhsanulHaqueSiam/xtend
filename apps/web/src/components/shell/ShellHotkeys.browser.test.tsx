import { useLocation } from "@tanstack/react-router";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { installFakeBridge } from "../../../test/fakeBridge";
import { render } from "../../../test/render";

installFakeBridge();
const { ShellHotkeys } = await import("./ShellHotkeys");

it.each([
  ["c", "/compose?new=1"],
  ["p", "/plan"],
  ["a", "/analyze"],
  ["e", "/engage"],
  ["l", "/library"],
  ["s", "/library?tab=search"],
  ["x", "/x"],
])("routes %s outside an input to %s", async (key, href) => {
  await using screen = await render(<ShellHotkeys />);
  await userEvent.keyboard(key);
  await expect.poll(() => screen.router?.state.location.href).toBe(href);
});

it("leaves handled keys and typing to the screen", async () => {
  await using screen = await render(
    <>
      <ShellHotkeys />
      <button onKeyDown={(event) => event.preventDefault()}>Approve</button>
      <input aria-label="Editor" />
    </>,
  );
  await userEvent.click(page.getByRole("button", { name: "Approve" }));
  await userEvent.keyboard("a");
  expect(screen.router?.state.location.href).toBe("/");
  await userEvent.type(page.getByRole("textbox", { name: "Editor" }), "cpas");
  expect(screen.router?.state.location.href).toBe("/");
});

function SearchScreen() {
  const location = useLocation();
  return location.pathname === "/library" &&
    new URLSearchParams(location.searchStr).get("tab") === "search" ? (
    <input data-shortcut="search" aria-label="Search X" />
  ) : null;
}

it("opens Library Search and focuses its query, including when already open", async () => {
  await using screen = await render(
    <>
      <ShellHotkeys />
      <SearchScreen />
      <button>Other</button>
    </>,
  );
  const focusSearch = async () => {
    await userEvent.click(page.getByRole("button", { name: "Other" }));
    await userEvent.keyboard("s");
    await expect.poll(() => screen.router?.state.location.href).toBe("/library?tab=search");
    await expect.element(page.getByRole("textbox", { name: "Search X" })).toHaveFocus();
  };
  await focusSearch();
  await focusSearch();
});

it("focuses an open search without discarding its query", async () => {
  await using screen = await render(
    <>
      <ShellHotkeys />
      <SearchScreen />
      <button>Other</button>
    </>,
    { router: "/library?tab=search&q=founders" },
  );
  await userEvent.click(page.getByRole("button", { name: "Other" }));
  await userEvent.keyboard("s");
  await expect.element(page.getByRole("textbox", { name: "Search X" })).toHaveFocus();
  expect(screen.router?.state.location.href).toBe("/library?tab=search&q=founders");
});

it.each([
  ["g", "h", "/home"],
  ["g", "n", "/notifications"],
  ["g", "e", "/explore"],
])("jumps on X's %s %s to %s", async (first, second, href) => {
  await using screen = await render(<ShellHotkeys />);
  await userEvent.keyboard(first + second);
  await expect.poll(() => screen.router?.state.location.href).toBe(href);
});

it.each([
  ["n", "post", "/home"],
  ["/", "x-search", "/explore"],
])("%s opens X's screen and focuses its box", async (key, box, href) => {
  await using screen = await render(
    <>
      <ShellHotkeys />
      <textarea data-shortcut={box} aria-label="Box" />
      <button>Other</button>
    </>,
  );
  await userEvent.click(page.getByRole("button", { name: "Other" }));
  await userEvent.keyboard(key);
  await expect.poll(() => screen.router?.state.location.href).toBe(href);
  await expect.element(page.getByRole("textbox", { name: "Box" })).toHaveFocus();
});

it("m opens Chat and presses its New message, as X's m does", async () => {
  let started = 0;
  await using screen = await render(
    <>
      <ShellHotkeys />
      <button data-shortcut="new-message" onClick={() => started++}>
        New message
      </button>
    </>,
  );
  await userEvent.keyboard("m");
  await expect.poll(() => screen.router?.state.location.pathname).toBe("/chat");
  await expect.poll(() => started).toBe(1);
});

it("? lists the shortcuts until Escape", async () => {
  await using _screen = await render(<ShellHotkeys />);
  await userEvent.keyboard("?");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect.element(dialog.getByText("Mute account")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
});
