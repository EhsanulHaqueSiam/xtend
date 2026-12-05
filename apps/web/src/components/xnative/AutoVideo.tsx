import { useEffect, useRef, useState, type MouseEvent } from "react";

import { cn } from "../../lib/utils";
import { useVideoAutoplay } from "../../state/settings";

// One video plays at a time, as on X. These span every AutoVideo mounted, on screen or not.
const videos = new Map<HTMLVideoElement, { readonly autoplay: boolean }>();
/** At least half on screen. */
const inView = new Set<HTMLVideoElement>();
/** Paused by the user: autoplay leaves it alone until it has left the screen. */
const held = new WeakSet<HTMLVideoElement>();
/** Paused by Xtend (scrolled away, another started), so its pause is not the user's. */
const ours = new WeakSet<HTMLVideoElement>();

const stop = (video: HTMLVideoElement) => {
  if (video.paused) return;
  ours.add(video);
  video.pause();
};

/** Starts the highest video in view, unless one already plays (in view, or in picture in picture). */
function autoplayNext() {
  for (const video of videos.keys()) if (!video.paused) return;
  let next: HTMLVideoElement | undefined;
  for (const video of inView)
    if (
      !held.has(video) &&
      videos.get(video)?.autoplay === true &&
      (next === undefined || video.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING)
    )
      next = video;
  void next?.play().catch(() => {});
}

// One observer for every video, so a frame's changes arrive together and the highest one wins;
// separate observers report in no fixed order.
let observer: IntersectionObserver | undefined;
const seen = () =>
  (observer ??= new IntersectionObserver(
    (entries) => {
      for (const { target, intersectionRatio } of entries) {
        if (!(target instanceof HTMLVideoElement)) continue;
        if (intersectionRatio >= 0.5) inView.add(target);
        else {
          inView.delete(target);
          held.delete(target);
          // A video in picture in picture keeps playing wherever the list is.
          if (document.pictureInPictureElement !== target) stop(target);
        }
      }
      autoplayNext();
    },
    { threshold: 0.5 },
  ));

function watch(video: HTMLVideoElement, options: { readonly autoplay: boolean }) {
  videos.set(video, options);
  const onPlay = () => {
    held.delete(video);
    for (const other of videos.keys()) if (other !== video) stop(other);
  };
  const onPause = () => {
    if (ours.has(video)) ours.delete(video);
    else held.add(video);
  };
  video.addEventListener("play", onPlay);
  video.addEventListener("pause", onPause);
  seen().observe(video);
  return () => {
    seen().unobserve(video);
    video.removeEventListener("play", onPlay);
    video.removeEventListener("pause", onPause);
    videos.delete(video);
    inView.delete(video);
    stop(video);
    autoplayNext();
  };
}

/**
 * A video as X plays it in a list: with Autoplay on (Settings), muted and looping while half of it
 * is in view, one at a time, paused once scrolled away. The browser's own controls give speed,
 * picture in picture and fullscreen, muted or not; a click on a muted video turns the sound on.
 */
export function AutoVideo({
  url,
  poster,
  fill,
}: {
  readonly url: string;
  readonly poster: string;
  readonly fill: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);
  const autoplay = useVideoAutoplay();
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- plays and pauses with how much of the video is on screen, and with the Autoplay setting.
  useEffect(() => {
    const video = ref.current;
    if (video === null) return;
    return watch(video, { autoplay });
  }, [autoplay]);
  const onClick = (e: MouseEvent<HTMLVideoElement>) => {
    const video = e.currentTarget;
    if (!video.muted) return;
    // The player would toggle play; on a muted video, X's click is for the sound.
    e.preventDefault();
    video.muted = false;
    if (video.paused) void video.play().catch(() => {});
  };
  return (
    <span className={cn("relative block bg-black", fill && "h-full")}>
      <video
        ref={ref}
        src={url}
        poster={poster}
        controls
        // Chromium's menu keeps speed and picture in picture; X's player offers no download.
        controlsList="nodownload"
        muted
        // The muted preview loops, as a GIF does, rather than freezing on its last frame.
        loop={muted}
        playsInline
        preload="metadata"
        className={cn("block w-full bg-black object-cover", fill && "h-full")}
        onClick={onClick}
        onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
      />
    </span>
  );
}
