import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { settings } from "../../../test/fixtures";
import { render } from "../../../test/render";
import { AutoVideo } from "./AutoVideo";

/**
 * Playback without media: play() and pause() flip `paused` and fire X's player's events at once,
 * as a loaded video does. Returns the videos playing.
 */
function fakePlayback() {
  const playing = new Set<HTMLMediaElement>();
  const paused = vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    return !playing.has(this);
  });
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    if (!playing.has(this)) {
      playing.add(this);
      this.dispatchEvent(new Event("play"));
    }
    return Promise.resolve();
  });
  const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    if (playing.delete(this)) this.dispatchEvent(new Event("pause"));
  });
  return {
    playing,
    [Symbol.dispose]: () => {
      paused.mockRestore();
      play.mockRestore();
      pause.mockRestore();
    },
  };
}

/** Resolves once `el`'s intersection has been delivered: observers made earlier hear it first. */
const seen = (el: Element) =>
  new Promise<void>((resolve) => {
    const io = new IntersectionObserver(() => {
      io.disconnect();
      resolve();
    });
    io.observe(el);
  });

// Three 16:9 videos, each as tall as the scroller, so one is in view at a time.
const feed = (
  <div data-testid="scroller" style={{ height: 270, width: 480, overflowY: "auto" }}>
    {["a", "b", "c"].map((id) => (
      <div key={id} style={{ height: 270 }}>
        <AutoVideo url={`/clip-${id}.mp4`} poster="" fill onView={() => {}} />
      </div>
    ))}
  </div>
);

it("plays one video at a time: the one in view, then the next as the first scrolls away", async () => {
  using playback = fakePlayback();
  await using screen = await render(feed, { router: false, service: {} });
  const [a, b] = screen.container.querySelectorAll("video");
  await expect.poll(() => [...playback.playing]).toEqual([a]);
  screen.getByTestId("scroller").element().scrollTop = 270;
  await expect.poll(() => [...playback.playing]).toEqual([b]);
});

it("pauses the playing video when the user starts another, as X does", async () => {
  using playback = fakePlayback();
  await using screen = await render(
    <div style={{ width: 480 }}>
      <AutoVideo url="/clip-a.mp4" poster="" fill={false} onView={() => {}} />
      <AutoVideo url="/clip-b.mp4" poster="" fill={false} onView={() => {}} />
    </div>,
    { router: false, service: {} },
  );
  const [a, b] = screen.container.querySelectorAll("video");
  await expect.poll(() => [...playback.playing]).toEqual([a]);
  // The player's own play button.
  await b!.play();
  expect([...playback.playing]).toEqual([b]);
});

it("waits with Autoplay off: nothing plays until the user starts it", async () => {
  using playback = fakePlayback();
  await using screen = await render(feed, {
    router: false,
    service: { "settings.get": () => Effect.succeed({ ...settings, videoAutoplay: false }) },
  });
  const a = screen.container.querySelector("video")!;
  await seen(a);
  expect(playback.playing.size).toBe(0);
});

it("opens the viewer at a click on the picture and leaves playback alone; the player's bar keeps its clicks", async () => {
  const onView = vi.fn();
  await using screen = await render(
    <div style={{ width: 400 }}>
      <AutoVideo url="" poster="" fill={false} onView={onView} />
    </div>,
    { router: false, service: {} },
  );
  const video = screen.container.querySelector("video")!;
  // Real playback from a canvas, so the player draws its bar: 400x225, the bar along the bottom.
  const canvas = Object.assign(document.createElement("canvas"), { width: 400, height: 225 });
  canvas.getContext("2d")!.fillRect(0, 0, 400, 225);
  video.srcObject = canvas.captureStream(10);
  await video.play();
  await userEvent.click(video, { position: { x: 200, y: 100 } });
  expect(onView).toHaveBeenCalledTimes(1);
  // The player would have paused on that click.
  expect(video.paused).toBe(false);
  expect(video.muted).toBe(true);
  // The bar's play button, bottom left: it pauses, and the viewer stays shut.
  await userEvent.click(video, { position: { x: 20, y: 220 } });
  await expect.poll(() => video.paused).toBe(true);
  expect(onView).toHaveBeenCalledTimes(1);
});
