import { expect, it, vi } from "vite-plus/test";

import { fakeTimers, render } from "../../../test/render";
import { XAge } from "./XAge";

it("moves a post's age on each minute without redrawing the list that holds it", async () => {
  using _timers = fakeTimers();
  vi.setSystemTime(Date.parse("2026-10-31T12:00:00.000Z"));
  const drawList = vi.fn();
  function List() {
    drawList();
    return (
      <p>
        <XAge iso="2026-10-31T11:56:00.000Z" />
      </p>
    );
  }
  await using screen = await render(<List />, { service: {} });
  await expect.element(screen.getByText("4m")).toBeVisible();
  const drawn = drawList.mock.calls.length;

  vi.advanceTimersByTime(60_000);
  await expect.element(screen.getByText("5m")).toBeVisible();
  expect(drawList).toHaveBeenCalledTimes(drawn);
});
