import { Dialog } from "@base-ui/react/dialog";
import { useAtom } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import type { EngineMedia } from "@xtend/contracts";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useCallback, useRef, useState, type MouseEvent } from "react";

import { Popover } from "../ui/popover";

/** The post's media open full window at `index`; null when closed. */
export const viewerAtom = Atom.make<{
  readonly media: ReadonlyArray<EngineMedia>;
  readonly index: number;
} | null>(null);

const stop = (e: MouseEvent) => e.stopPropagation();

/**
 * X's media viewer: the photo, video or GIF as large as the window allows, arrows (and the arrow
 * keys) through the post's others, Esc or a click outside to close. A photo zooms and pans; an
 * item with a description carries X's ALT badge.
 */
export function MediaViewer() {
  const [open, setOpen] = useAtom(viewerAtom);
  const media = open?.media ?? [];
  const at = open === null ? 0 : Math.min(open.index, media.length - 1);
  const item = media[at];
  const step = (by: number) =>
    open !== null && setOpen({ ...open, index: (at + by + media.length) % media.length });
  const nav =
    "absolute top-1/2 grid size-10 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-black/60 transition-colors duration-150 hover:bg-white/15";
  return (
    <Dialog.Root open={item !== undefined} onOpenChange={(next) => !next && setOpen(null)}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/90" />
        <Dialog.Popup
          aria-label="Media"
          className="fixed inset-0 z-50 grid place-items-center outline-hidden"
          onClick={() => setOpen(null)}
          onKeyDown={(e) => {
            // A focused player keeps its own arrow keys for seeking.
            if (e.target instanceof HTMLVideoElement) return;
            if (e.key === "ArrowRight") step(1);
            else if (e.key === "ArrowLeft") step(-1);
          }}
        >
          {item === undefined ? null : <Shown key={`${at} ${item.url}`} m={item} />}
          <Dialog.Close
            aria-label="Close"
            className="absolute top-3 left-3 grid size-9 cursor-pointer place-items-center rounded-full bg-black/60 transition-colors duration-150 hover:bg-white/15"
          >
            <X className="size-5" />
          </Dialog.Close>
          {media.length > 1 ? (
            <>
              <button
                type="button"
                aria-label="Previous slide"
                className={`${nav} left-4`}
                onClick={(e) => {
                  e.stopPropagation();
                  step(-1);
                }}
              >
                <ChevronLeft className="size-5" />
              </button>
              <button
                type="button"
                aria-label="Next slide"
                className={`${nav} right-4`}
                onClick={(e) => {
                  e.stopPropagation();
                  step(1);
                }}
              >
                <ChevronRight className="size-5" />
              </button>
              <span className="absolute bottom-4 font-mono text-xs text-muted-foreground">
                {at + 1} / {media.length}
              </span>
            </>
          ) : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const fit = "block max-h-[92vh] max-w-[92vw]";

/** One item in the viewer, with its badges at its bottom left as X draws them. */
function Shown({ m }: { readonly m: EngineMedia }) {
  const [altOpen, setAltOpen] = useState(false);
  const media =
    m.kind === "photo" || m.videoUrl === null ? (
      <Zoomable m={m} />
    ) : m.kind === "video" ? (
      <video
        src={m.videoUrl}
        poster={m.url}
        aria-label={m.altText ?? "Video"}
        autoPlay
        controls
        playsInline
        className={`${fit} bg-black`}
      />
    ) : (
      <video
        src={m.videoUrl}
        poster={m.url}
        aria-label={m.altText ?? "GIF"}
        autoPlay
        loop
        muted
        playsInline
        className={`${fit} bg-black`}
      />
    );
  return (
    <span className="relative" onClick={stop}>
      {media}
      {/* A video's controls fill its bottom, so its badges move to the top. */}
      <span
        className={`absolute left-2 flex gap-1 text-[12px] font-bold ${m.kind === "video" ? "top-2" : "bottom-2"}`}
      >
        {m.kind === "gif" ? <span className="rounded bg-black/75 px-1">GIF</span> : null}
        {m.altText === null ? null : (
          <Popover
            open={altOpen}
            onOpenChange={setAltOpen}
            align="start"
            className="max-h-[50vh] overflow-y-auto text-[15px] leading-5 break-words whitespace-pre-wrap"
            trigger={
              <button
                type="button"
                aria-label="Image description"
                className="cursor-pointer rounded bg-black/75 px-1 transition-colors duration-150 hover:bg-black"
              >
                ALT
              </button>
            }
          >
            {/* The popup is portalled, but its clicks still bubble to the viewer, which closes on one. */}
            <div onClick={stop}>{m.altText}</div>
          </Popover>
        )}
      </span>
    </span>
  );
}

/** How far a photo is zoomed and where it sits: `x`, `y` move its centre, in screen pixels. */
interface View {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

const FLAT: View = { scale: 1, x: 0, y: 0 };
const MAX_SCALE = 4;
const CLICK_SCALE = 2;

/** Keeps a zoomed photo over its own box: an edge never comes inside it. */
const clamp = (v: View, w: number, h: number): View => {
  const room = (size: number, at: number) => {
    const max = ((v.scale - 1) * size) / 2;
    return Math.min(max, Math.max(-max, at));
  };
  return { scale: v.scale, x: room(w, v.x), y: room(h, v.y) };
};

/**
 * Zooms to `scale` about a point measured from the box's centre, so what is under it stays there.
 * `w` and `h` are the photo's size unzoomed.
 */
const zoomAbout = (v: View, scale: number, px: number, py: number, w: number, h: number): View => {
  const next = Math.min(MAX_SCALE, Math.max(1, scale));
  const k = next / v.scale;
  return clamp({ scale: next, x: px - (px - v.x) * k, y: py - (py - v.y) * k }, w, h);
};

/** Where a pointer is from the photo's unzoomed, unmoved centre. */
const fromCentre = (el: Element, v: View, at: { clientX: number; clientY: number }) => {
  const r = el.getBoundingClientRect();
  return {
    px: at.clientX - (r.left + r.width / 2 - v.x),
    py: at.clientY - (r.top + r.height / 2 - v.y),
  };
};

/**
 * A photo at full size that zooms as X's does: a click zooms in where it lands and a second click
 * zooms back out; the wheel or a pinch zooms about the pointer; a drag pans a zoomed photo.
 */
function Zoomable({ m }: { readonly m: EngineMedia }) {
  const [view, setView] = useState(FLAT);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  // React's wheel listener is passive, and a pinch arrives as a ctrl wheel the browser would take
  // as page zoom, so this one is attached by hand.
  const wheelRef = useCallback((el: HTMLImageElement | null) => {
    if (el === null) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      setView((v) => {
        const { px, py } = fromCentre(el, v, e);
        const by = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002));
        return zoomAbout(v, v.scale * by, px, py, el.offsetWidth, el.offsetHeight);
      });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  const zoomed = view.scale > 1;
  return (
    <img
      ref={wheelRef}
      src={m.url.replace(/(\?|&)name=\w+/, "$1name=orig")}
      alt={m.altText ?? ""}
      // Unzoomed, the photo drags out like any other; zoomed, a drag pans it.
      draggable={!zoomed}
      className={`${fit} touch-none object-contain select-none ${zoomed ? "cursor-zoom-out" : "cursor-zoom-in"}`}
      style={
        zoomed
          ? { transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }
          : undefined
      }
      onPointerDown={(e) => {
        if (!zoomed || e.button !== 0) return;
        drag.current = { x: e.clientX - view.x, y: e.clientY - view.y, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d === null || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const x = e.clientX - d.x;
        const y = e.clientY - d.y;
        if (Math.hypot(x - view.x, y - view.y) > 2) d.moved = true;
        const el = e.currentTarget;
        setView(clamp({ scale: view.scale, x, y }, el.offsetWidth, el.offsetHeight));
      }}
      onClick={(e) => {
        const moved = drag.current?.moved === true;
        drag.current = null;
        if (moved) return;
        if (zoomed) return setView(FLAT);
        const el = e.currentTarget;
        const { px, py } = fromCentre(el, view, e);
        setView(zoomAbout(view, CLICK_SCALE, px, py, el.offsetWidth, el.offsetHeight));
      }}
    />
  );
}
