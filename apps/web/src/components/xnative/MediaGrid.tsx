import { useAtomSet, useAtomValue } from "@effect/atom-react";
import type { ReactNode } from "react";
import { VirtuosoGrid } from "react-virtuoso";

import { type AnySurface, at, engineAtom } from "../../state/engine";
import { viewerAtom } from "./MediaViewer";
import { useOpenPost } from "./Timeline";
import { useXScrollParent } from "./XColumn";
import { useMore, XEmpty } from "./XRows";
import { duration } from "./XPostView";

/**
 * X's Media tab as X draws it: each post's first photo or video as a square tile, three across,
 * virtualized against the column's scroll; reaching the end asks X's page for the next. A photo
 * opens X's viewer on the post's photos, a video or GIF opens its post.
 */
export function MediaGrid({
  surface,
  empty,
  onReopen,
}: {
  readonly surface: AnySurface;
  readonly empty: ReactNode;
  readonly onReopen: () => void;
}) {
  const engine = useAtomValue(engineAtom);
  const view = useAtomSet(viewerAtom);
  const openPost = useOpenPost();
  const scroller = useXScrollParent();
  const posts = at(engine.lists, surface).flatMap((id) => {
    const p = engine.posts.get(id);
    return p !== undefined && p.media.length > 0 ? [p] : [];
  });
  const more = useMore(scroller, surface, posts.length);
  if (posts.length === 0) return <XEmpty key={surface} empty={empty} onReopen={onReopen} />;
  if (scroller === null) return null;
  return (
    <VirtuosoGrid
      customScrollParent={scroller}
      data={posts}
      computeItemKey={(_, p) => p.postId}
      increaseViewportBy={800}
      endReached={more}
      listClassName="grid grid-cols-3 gap-0.5"
      itemContent={(_, p) => {
        const m = p.media[0]!;
        return (
          <button
            type="button"
            data-x="media-tile"
            aria-label={
              m.altText ?? `${m.kind === "photo" ? "Photo" : "Video"} by @${p.author.handle}`
            }
            className="relative block aspect-square w-full cursor-pointer bg-white/7"
            onClick={() => (m.kind === "photo" ? view({ media: p.media, index: 0 }) : openPost(p))}
          >
            <img src={m.url} alt="" loading="lazy" className="size-full object-cover" />
            {m.kind === "photo" ? null : (
              <span className="absolute bottom-1.5 left-1.5 rounded bg-black/75 px-1 text-[12px] font-bold">
                {m.kind === "gif"
                  ? "GIF"
                  : m.durationMs === null
                    ? "Video"
                    : duration(m.durationMs)}
              </span>
            )}
          </button>
        );
      }}
    />
  );
}
