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
        <AutoVideo url={`/clip-${id}.mp4`} poster="" fill />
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
      <AutoVideo url="/clip-a.mp4" poster="" fill={false} />
      <AutoVideo url="/clip-b.mp4" poster="" fill={false} />
    </div>,
    { router: false, service: {} },
  );
  const [a, b] = screen.container.querySelectorAll("video");
  await expect.poll(() => [...playback.playing]).toEqual([a]);
  // The player's own play button.
  await b!.play();
  expect([...playback.playing]).toEqual([b]);
});

it("waits for a click with Autoplay off, and the click plays it with sound", async () => {
  using playback = fakePlayback();
  await using screen = await render(feed, {
    router: false,
    service: { "settings.get": () => Effect.succeed({ ...settings, videoAutoplay: false }) },
  });
  const a = screen.container.querySelector("video")!;
  await seen(a);
  expect(playback.playing.size).toBe(0);
  await userEvent.click(a);
  expect([...playback.playing]).toEqual([a]);
  expect(a.muted).toBe(false);
});

it("turns the sound on at a click on the muted video and keeps it playing; the next click pauses", async () => {
  await using screen = await render(
    <div style={{ width: 640 }}>
      <AutoVideo url="" poster="" fill={false} />
    </div>,
    { router: false, service: {} },
  );
  const video = screen.container.querySelector("video")!;
  // Real playback from a canvas, big enough that the click lands on the picture, not the bar.
  const canvas = Object.assign(document.createElement("canvas"), { width: 640, height: 360 });
  canvas.getContext("2d")!.fillRect(0, 0, 640, 360);
  video.srcObject = canvas.captureStream(10);
  await video.play();
  const at = { position: { x: 320, y: 120 } };
  await userEvent.click(video, at);
  expect(video.muted).toBe(false);
  expect(video.paused).toBe(false);
  await userEvent.click(video, at);
  await expect.poll(() => video.paused).toBe(true);
});
