import { useAtomSet } from "@effect/atom-react";
import type { EngineMedia } from "@xtend/contracts";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "../../index.css";

import { render } from "../../../test/render";
import { MediaViewer, viewerAtom } from "./MediaViewer";

// A 400x300 picture that loads without a network, so the photo has a real box to zoom in.
const picture = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#345"/></svg>',
)}`;

const media: ReadonlyArray<EngineMedia> = [
  {
    kind: "photo",
    url: picture,
    videoUrl: null,
    width: 400,
    height: 300,
    durationMs: null,
    altText: "A whiteboard of launch dates",
  },
  {
    kind: "video",
    url: "https://pbs.twimg.com/poster.jpg",
    videoUrl: "https://video.twimg.com/clip.mp4",
    width: 1280,
    height: 720,
    durationMs: 24866,
    altText: null,
  },
  {
    kind: "gif",
    url: "https://pbs.twimg.com/gif.jpg",
    videoUrl: "https://video.twimg.com/gif.mp4",
    width: 480,
    height: 270,
    durationMs: null,
    altText: "A cat waving",
  },
];

function Open() {
  const view = useAtomSet(viewerAtom);
  return (
    <button type="button" onClick={() => view({ media, index: 0 })}>
      Open
    </button>
  );
}

/** The photo's pan and zoom, as [x, y, scale]; flat when it has none. */
const placed = (el: HTMLElement) => {
  const m = /translate\((.+)px, (.+)px\) scale\((.+)\)/.exec(el.style.transform);
  return m === null ? [0, 0, 1] : [Number(m[1]), Number(m[2]), Number(m[3])];
};
const near = (got: ReadonlyArray<number>, want: ReadonlyArray<number>) =>
  got.forEach((v, i) => expect(v).toBeCloseTo(want[i]!, 1));

it("shows a photo's description, zooms and pans it in its box, and plays the post's video and GIF", async () => {
  await using screen = await render(
    <>
      <Open />
      <MediaViewer />
    </>,
    { service: {} },
  );
  await screen.getByRole("button", { name: "Open" }).click();
  const viewer = page.getByRole("dialog", { name: "Media" });
  const photo = viewer.getByRole("img", { name: "A whiteboard of launch dates" });
  await expect.element(photo).toBeVisible();
  await viewer.getByRole("button", { name: "Image description" }).click();
  await expect.element(page.getByText("A whiteboard of launch dates")).toBeVisible();
  // Reading the description leaves the viewer open.
  await page.getByText("A whiteboard of launch dates").click();
  await expect.element(photo).toBeVisible();
  await userEvent.keyboard("{Escape}");

  // A click zooms in twice about where it lands: its top left corner stays put.
  const img = photo.element() as HTMLImageElement;
  await expect.poll(() => img.offsetWidth).toBeGreaterThan(0);
  const [w, h] = [img.offsetWidth, img.offsetHeight];
  await photo.click({ position: { x: 0, y: 0 } });
  near(placed(img), [w / 2, h / 2, 2]);
  // Wheeling out about the centre would leave a gap at the top left; the photo stays over its box.
  const r = img.getBoundingClientRect();
  img.dispatchEvent(
    new WheelEvent("wheel", {
      deltaY: Math.log(2 / 1.5) / 0.002,
      clientX: r.left + r.width / 2 - w / 2,
      clientY: r.top + r.height / 2 - h / 2,
      cancelable: true,
    }),
  );
  // About the centre alone it would sit at 3/8 of its size; its edge stops at the box's.
  await expect.poll(() => placed(img)[2]).toBeCloseTo(1.5, 3);
  near(placed(img), [w / 4, h / 4, 1.5]);
  await photo.click();
  expect(img.style.transform).toBe("");

  await viewer.getByRole("button", { name: "Next slide" }).click();
  const video = viewer.getByLabelText("Video").element() as HTMLVideoElement;
  expect(video.getAttribute("src")).toBe("https://video.twimg.com/clip.mp4");
  expect(video.controls).toBe(true);
  expect(video.muted).toBe(false);
  await userEvent.keyboard("{ArrowRight}");
  const gif = viewer.getByLabelText("A cat waving").element() as HTMLVideoElement;
  expect(gif.getAttribute("src")).toBe("https://video.twimg.com/gif.mp4");
  expect([gif.loop, gif.muted, gif.controls]).toEqual([true, true, false]);
  await expect.element(viewer.getByText("GIF", { exact: true })).toBeVisible();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(photo).toBeVisible();
});
