import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";
import type { EngineMedia, EnginePost, EngineTombstone, EngineUser } from "@xtend/contracts";
import {
  BarChart2,
  Bookmark,
  Heart,
  MessageCircle,
  MoreHorizontal,
  CircleSlash2,
  PencilLine,
  Repeat2,
  Share,
} from "lucide-react";
import { useState, type ComponentProps, type MouseEvent, type ReactNode } from "react";

import { isElectron } from "../../env";
import { AutoVideo } from "./AutoVideo";
import { cn } from "../../lib/utils";
import { askFollow, engineAtom, updateEngine, youFollow } from "../../state/engine";
import { useSessionLane, useVideoAutoplay } from "../../state/settings";
import {
  xAct,
  xOverAtom,
  xPostFollowPress,
  xPostMenu,
  xPostMenuPress,
  xVote,
  type XPostMenu,
} from "../../state/x";
import { fmt } from "../analyze/ui";
import { useDropPost } from "../shell/drops";
import { Menu, MenuItem } from "../ui/menu";
import { useXPress } from "./useXPress";
import { useExplainPost } from "./GrokExplain";
import { FollowButton, SubscribeButton } from "./FollowButton";
import { HoverCard } from "./HoverCard";
import { viewerAtom } from "./MediaViewer";
import {
  ContextLine,
  LinkCard,
  Note,
  Poll,
  SensitiveCover,
  Tombstone,
  useShown,
} from "./PostParts";
import { PostEditor } from "./PostEditor";
import { RichText } from "./RichText";
import { SpaceCard } from "./SpaceCard";
import { avatar96, engagement, viewsPerHour, xStamp } from "./format";
import { useMinute, XAge } from "./XAge";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export const postUrl = (p: EnginePost) => `https://x.com/${p.author.handle}/status/${p.postId}`;

/** The post the user is quoting, in the quote box over the column; null when it is closed. */
export const quoteAtom = Atom.make<EnginePost | null>(null);

/** The three buttons a post's own state comes with, and the button that takes each back. */
type Press = "like" | "retweet" | "bookmark";
const UNDO = { like: "unlike", retweet: "unretweet", bookmark: "removeBookmark" } as const;

/** X's own "..." row for X Premium's Edit post (loader.TweetCurationActionMenu). */
const EDIT_ROW = "Edit post";

/** X shows a long post's first 280 characters in a list, then "Show more". */
const SHOWN_IN_LIST = 280;
const clampText = (text: string) => {
  if (text.length <= SHOWN_IN_LIST) return null;
  const cut = text.slice(0, SHOWN_IN_LIST);
  const space = cut.lastIndexOf(" ");
  return `${space > 200 ? cut.slice(0, space) : cut}…`;
};

const LANGUAGES = new Intl.DisplayNames(["en"], { type: "language" });
/** "Japanese" for "ja"; a code Intl does not know stays as X sent it. */
const languageName = (code: string) => {
  try {
    return LANGUAGES.of(code) ?? code;
  } catch {
    return code;
  }
};

/** X's gray for handles, times and counts; Xtend's own muted grey stays for Xtend's numbers. */
const X_GRAY = "text-[#71767b]";

/** X's blue badge with a white check. */
/** X's check: blue, gold for a business, grey for a government account. */
export function Verified({
  className,
  type = null,
}: {
  readonly className?: string;
  readonly type?: string | null;
}) {
  return (
    <svg
      viewBox="0 0 22 22"
      aria-label="Verified account"
      className={cn("size-[18px] shrink-0", className)}
    >
      <path
        fill={type === "Business" ? "#e2b719" : type === "Government" ? "#829aab" : "#1d9bf0"}
        d="M20.4 11c0-1.4-.8-2.6-2-3.2.4-1.3.1-2.8-.9-3.7-1-1-2.4-1.3-3.7-.9C13.2 2 12 1.2 10.6 1.2S8 2 7.4 3.2C6.1 2.8 4.6 3.1 3.7 4.1c-1 1-1.3 2.4-.9 3.7C1.6 8.4.8 9.6.8 11s.8 2.6 2 3.2c-.4 1.3-.1 2.8.9 3.7 1 1 2.4 1.3 3.7.9.6 1.2 1.8 2 3.2 2s2.6-.8 3.2-2c1.3.4 2.8.1 3.7-.9 1-1 1.3-2.4.9-3.7 1.2-.6 2-1.8 2-3.2z"
      />
      <path fill="#fff" d="M9.6 14.8 6 11.2l1.4-1.4 2.2 2.2 5-5L16 8.4z" />
    </svg>
  );
}

/** The organisation badge X draws after an affiliate's name. */
export function Affiliate({ user }: { readonly user: EngineUser | undefined }) {
  if (user?.affiliate?.badgeUrl == null) return null;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <img
            src={user.affiliate.badgeUrl}
            alt={user.affiliate.name}
            className="size-4 shrink-0 rounded-[3px] border border-white/20"
          />
        }
      />
      <TooltipPopup>{user.affiliate.name}</TooltipPopup>
    </Tooltip>
  );
}

/** A round avatar from X's image, or a quiet circle until it is known. */
export function Avatar({
  url,
  size,
  square = false,
}: {
  readonly url: string | null;
  readonly size: number;
  /** X draws an organisation's avatar as a rounded square. */
  readonly square?: boolean;
}) {
  return url === null ? (
    <span
      className={cn("block shrink-0 bg-white/[0.08]", square ? "rounded-[22%]" : "rounded-full")}
      style={{ width: size, height: size }}
    />
  ) : (
    <img
      src={avatar96(url)}
      alt=""
      loading="lazy"
      className={cn(
        "shrink-0 bg-white/[0.08] object-cover",
        square ? "rounded-[22%]" : "rounded-full",
      )}
      style={{ width: size, height: size }}
    />
  );
}

/** One photo, video or GIF in X's grid; a video plays in Xtend's player (fullscreen, picture in picture, speed). */
/** "0:47", X's length badge on a video. */
export const duration = (ms: number) =>
  `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

/** A photo or GIF as a button that opens the viewer, named as X names it; as is inside a quote. */
function OpensViewer({
  m,
  fill,
  onView,
  children,
}: {
  readonly m: EngineMedia;
  readonly fill: boolean;
  /** Undefined inside a quote, where a click opens the quoted post, not the viewer. */
  readonly onView: (() => void) | undefined;
  readonly children: ReactNode;
}) {
  if (onView === undefined) return children;
  return (
    <button
      type="button"
      aria-label={m.altText ?? (m.kind === "gif" ? "GIF" : "Image")}
      className={cn(
        "block w-full cursor-zoom-in -outline-offset-2 focus-visible:outline-2 focus-visible:outline-[#1d9bf0]",
        fill && "h-full",
      )}
      onClick={onView}
    >
      {children}
    </button>
  );
}

function MediaItem({
  m,
  fill,
  still,
  onView,
}: {
  readonly m: EngineMedia;
  readonly fill: boolean;
  /** A quote's media: a still with a play mark and its length, as X draws it; a click opens the quote. */
  readonly still: boolean;
  readonly onView: () => void;
}) {
  const autoplay = useVideoAutoplay();
  const cls = cn("block w-full cursor-zoom-in bg-white/[0.04] object-cover", fill && "h-full");
  if (m.kind === "photo" || m.videoUrl === null)
    return (
      <span className={cn("relative block", fill && "h-full")}>
        <OpensViewer m={m} fill={fill} onView={still ? undefined : onView}>
          <img src={m.url} alt={m.altText ?? ""} loading="lazy" className={cls} />
        </OpensViewer>
        {m.altText === null ? null : (
          <Tooltip>
            <TooltipTrigger
              render={
                <span className="absolute bottom-2 left-2 rounded bg-black/75 px-1 text-[12px] font-bold" />
              }
            >
              ALT
            </TooltipTrigger>
            <TooltipPopup>{m.altText}</TooltipPopup>
          </Tooltip>
        )}
      </span>
    );
  if (still)
    return (
      <span className={cn("relative block bg-black", fill && "h-full")}>
        <img src={m.url} alt={m.altText ?? ""} loading="lazy" className={cls} />
        {m.kind === "gif" ? null : (
          <span className="absolute inset-0 m-auto grid size-12 place-items-center rounded-full bg-[#1d9bf0]/90">
            <svg viewBox="0 0 24 24" className="ml-0.5 size-5 fill-white">
              <path d="M8 5v14l11-7z" />
            </svg>
          </span>
        )}
        <span className="absolute bottom-2 left-2 rounded bg-black/75 px-1 font-mono text-[12px] empty:hidden">
          {m.kind === "gif" ? "GIF" : m.durationMs === null ? "" : duration(m.durationMs)}
        </span>
      </span>
    );
  if (m.kind === "video")
    return <AutoVideo url={m.videoUrl} poster={m.url} fill={fill} onView={onView} />;
  return (
    <span className={cn("relative block bg-black", fill && "h-full")}>
      <OpensViewer m={m} fill={fill} onView={onView}>
        <video
          src={m.videoUrl}
          poster={m.url}
          autoPlay={autoplay}
          loop
          muted
          playsInline
          preload="metadata"
          className={cn("block w-full bg-black object-cover", fill && "h-full")}
        />
      </OpensViewer>
      <span className="absolute bottom-2 left-2 rounded bg-black/70 px-1 text-[11px] font-bold">
        GIF
      </span>
    </span>
  );
}

/**
 * X's media grid: one item at its own shape, as tall as 510px and no wider than the column (so a
 * portrait shot stands narrow, as on X), two side by side, three with the first tall, four in a
 * square grid. A group sits at 16:9. Media X covers as sensitive (`post.sensitive`, unless the
 * viewer's X setting shows it) draws blurred stills until Show, so no video plays or loads.
 */
function Media({
  post,
  still = false,
}: {
  readonly post: Pick<EnginePost, "postId" | "media" | "sensitive">;
  readonly still?: boolean;
}) {
  const view = useAtomSet(viewerAtom);
  const showAll = useAtomValue(engineAtom).showSensitive === true;
  const [shown, setShown] = useShown(`media:${post.postId}`);
  const { media } = post;
  const sensitive = showAll ? undefined : post.sensitive;
  const covered = sensitive !== undefined && !shown;
  if (media.length === 0) return null;
  const one = media.length === 1 ? media[0]! : null;
  const shape = one !== null && one.width > 0 && one.height > 0 ? one.width / one.height : null;
  return (
    <div
      data-x="media"
      className={cn(
        "@container/media relative overflow-hidden rounded-2xl border border-white/[0.12]",
        one === null && "grid aspect-video grid-cols-2 gap-0.5",
        media.length > 2 && "grid-rows-2",
      )}
      style={
        shape === null ? undefined : { aspectRatio: shape, width: `min(100%, ${510 * shape}px)` }
      }
      // A quote's stills open the quoted post, so only live media keeps the click.
      onClick={still ? undefined : (e) => e.stopPropagation()}
    >
      {media.map((m, i) => (
        <span
          key={m.url}
          className={cn("block h-full min-h-0", media.length === 3 && i === 0 && "row-span-2")}
        >
          {covered ? (
            // X's still (a video's poster), never its player, until Show.
            <span aria-hidden className="block size-full overflow-hidden">
              <img src={m.url} alt="" className="block size-full scale-110 object-cover blur-2xl" />
            </span>
          ) : (
            <MediaItem m={m} fill still={still} onView={() => view({ media, index: i })} />
          )}
        </span>
      ))}
      {sensitive === undefined ? null : (
        <SensitiveCover
          sensitive={sensitive}
          shown={shown}
          onShow={still ? undefined : () => setShown(true)}
          onHide={() => setShown(false)}
        />
      )}
    </div>
  );
}

/** The post a post quotes, inside a hairline box. */
export function QuoteBox({
  quoted,
  onOpen,
}: {
  readonly quoted: EnginePost;
  readonly onOpen: ((post: EnginePost) => void) | undefined;
}) {
  const qAuthor = useAtomValue(engineAtom).users.get(quoted.author.userId);
  return (
    <div
      data-x="quote"
      data-quote={quoted.postId}
      className="cursor-pointer overflow-hidden rounded-2xl border border-white/[0.12] transition-colors duration-150 hover:bg-white/[0.03]"
      onClick={(e) => {
        e.stopPropagation();
        onOpen?.(quoted);
      }}
    >
      <div className="flex min-w-0 items-center gap-1 px-3 pt-3 text-[15px]">
        <Avatar url={quoted.avatarUrl} size={20} square={qAuthor?.avatarShape === "Square"} />
        <span className="ml-1 truncate font-bold">{quoted.author.name}</span>
        {quoted.author.verified ? (
          <Verified className="size-4" type={qAuthor?.verifiedType ?? null} />
        ) : null}
        <Affiliate user={qAuthor} />
        <span className={cn("truncate", X_GRAY)}>
          @{quoted.author.handle} · <XAge iso={quoted.createdAt} />
        </span>
      </div>
      <p className="line-clamp-6 px-3 pt-0.5 pb-3 text-[15px] leading-5 break-words whitespace-pre-wrap">
        <RichText text={quoted.text} entities={quoted.entities} styles={quoted.styles} />
      </p>
      {quoted.media.length === 0 ? null : (
        // X insets a quote's media inside the box and centres a tall shot.
        <div className="px-3 pb-3 [&>div]:mx-auto">
          <Media post={quoted} still />
        </div>
      )}
    </div>
  );
}

/**
 * What X draws under a post's text besides media: its Space, link card, poll and Community Note.
 * `onVote` votes in the poll; absent where the viewer cannot (their own poll).
 */
function Extras({
  post,
  onVote,
}: {
  readonly post: EnginePost;
  readonly onVote?: ((choice: string) => Promise<boolean>) | undefined;
}) {
  return (
    <>
      {post.spaceId === undefined ? null : <SpaceCard post={post} />}
      {post.card === null ? null : <LinkCard card={post.card} post={post} />}
      {post.poll === null ? null : <Poll postId={post.postId} poll={post.poll} onVote={onVote} />}
      {post.note === null ? null : <Note note={post.note} />}
    </>
  );
}

/** X's row in a post's place in a list or a thread (see `EngineTombstone`). */
export function TombstoneRow({
  tombstone,
  onReveal,
}: {
  readonly tombstone: EngineTombstone;
  readonly onReveal?: (() => void) | undefined;
}) {
  return (
    <div data-tombstone={tombstone.id} className="border-b border-border px-4 py-3">
      <Tombstone tombstone={tombstone}>
        {tombstone.reveal === null || onReveal === undefined ? null : (
          <button
            type="button"
            className="h-8 shrink-0 cursor-pointer rounded-full border border-[#536471] px-4 text-[14px] font-bold text-foreground transition-colors duration-150 hover:bg-white/10"
            onClick={(e) => {
              e.stopPropagation();
              onReveal();
            }}
          >
            {tombstone.reveal}
          </button>
        )}
      </Tombstone>
    </div>
  );
}

/** "Replying to @a @b", the handles X moved out of the text. */
function ReplyingTo({ handles }: { readonly handles: ReadonlyArray<string> }) {
  if (handles.length === 0) return null;
  return (
    <p className="text-[15px] leading-5 text-[#71767b]">
      Replying to <RichText text={handles.map((h) => `@${h}`).join(" ")} />
    </p>
  );
}

/** One button in X's action row: X's grey, its own colour on hover and when pressed. */
function Action({
  label,
  pressed,
  tone,
  count,
  onClick,
  children,
  ...trigger
}: {
  readonly label: string;
  readonly pressed?: boolean | undefined;
  readonly tone: "blue" | "green" | "pink";
  readonly count?: string | undefined;
  readonly onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  readonly children: ReactNode;
  // What a menu opening from the button hands it (its ref, its press and open state).
} & Omit<ComponentProps<"button">, "onClick" | "children">) {
  const hover = {
    blue: "hover:text-[#1d9bf0] [&:hover>span:first-child]:bg-[#1d9bf0]/10",
    green: "hover:text-[#00ba7c] [&:hover>span:first-child]:bg-[#00ba7c]/10",
    pink: "hover:text-[#f91880] [&:hover>span:first-child]:bg-[#f91880]/10",
  }[tone];
  const on = { blue: "text-[#1d9bf0]", green: "text-[#00ba7c]", pink: "text-[#f91880]" }[tone];
  return (
    <button
      {...trigger}
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      className={cn(
        "group/act flex cursor-pointer items-center text-[13px] tabular-nums transition-colors duration-150",
        X_GRAY,
        hover,
        pressed === true && on,
      )}
      onClick={(e) => {
        e.stopPropagation();
        onClick(e);
      }}
    >
      <span className="-m-2 grid size-[34px] place-items-center rounded-full transition-colors duration-150">
        {children}
      </span>
      {count === undefined ? null : <span className="pl-1">{count}</span>}
    </button>
  );
}

/** Xtend's line under a post: how it is doing, in mono, out of X's way. */
function XtendLine({ post }: { readonly post: EnginePost }) {
  useMinute();
  const er = engagement(post);
  const vph = viewsPerHour(post);
  if (er === null && vph === null) return null;
  return (
    <p
      data-x="metrics"
      className="flex gap-3.5 font-mono text-xs text-muted-foreground tabular-nums"
    >
      {er === null ? null : (
        <span>
          <b className="font-medium text-foreground/85">{(er * 100).toFixed(1)}%</b> ER
        </span>
      )}
      {vph === null ? null : (
        <span>
          <b className="font-medium text-foreground/85">{fmt(Math.round(vph))}</b>/h
        </span>
      )}
    </p>
  );
}

/**
 * One post as Xtend draws it from the engine, in X's shape. `quoted` is the post it quotes, when
 * the engine has it. `focal` is the post a post screen is about: larger text, its full timestamp.
 */
export function XPostView({
  post,
  quoted,
  selected = false,
  focal = false,
  threaded = false,
  onOpen,
  onHover,
  status,
  under,
}: {
  readonly post: EnginePost;
  readonly quoted?: EnginePost | undefined;
  readonly selected?: boolean;
  readonly focal?: boolean;
  /** A line runs down from the avatar to the next post: this one is answered under it. */
  readonly threaded?: boolean;
  readonly onOpen?: ((post: EnginePost) => void) | undefined;
  readonly onHover?: (() => void) | undefined;
  readonly status?: ReactNode;
  /** The focal post's row under its actions, as X draws its reply sort there. */
  readonly under?: ReactNode;
}) {
  const { blocked, pressRow, setToast } = useXPress();
  const explain = useExplainPost();
  const drop = useDropPost();
  const navigate = useNavigate();
  const pathname = useLocation({ select: (l) => l.pathname });
  // The author as X described them (badge colour, organisation shape, affiliate), when seen.
  const engine = useAtomValue(engineAtom);
  const author = engine.users.get(post.author.userId);
  const square = author?.avatarShape === "Square";
  /**
   * What the user asked for here, per button; X's own state wins again once it agrees (a fresh
   * capture after the press), so the two never fight.
   */
  const [want, setWant] = useState<Partial<Record<Press, boolean>>>({});
  const [busy, setBusy] = useState<ReadonlySet<Press>>(new Set());
  const was = { like: post.liked, retweet: post.reposted, bookmark: post.bookmarked };
  // Once X's capture agrees with a press, X's state is the truth again (it may change on x.com).
  const agreed = (Object.keys(want) as Array<Press>).filter((p) => want[p] === was[p]);
  if (agreed.length > 0)
    setWant((w) =>
      Object.fromEntries(Object.entries(w).filter(([p]) => !agreed.includes(p as Press))),
    );
  const has = (p: Press) => want[p] ?? was[p];
  /** X's count, moved by the user's own press until X's capture catches up. */
  const shift = (p: Press) => (has(p) === was[p] ? 0 : has(p) ? 1 : -1);
  /**
   * X's own button for the user's click (or the one that takes it back): in place on the engine
   * page where the post sits, or on the post's own page through X's router and back.
   */
  const act = async (press: Press) => {
    if (busy.has(press)) return;
    const why = blocked();
    if (why !== null) return setToast({ text: why });
    const target = !has(press);
    setWant((w) => ({ ...w, [press]: target }));
    setBusy((b) => new Set(b).add(press));
    const ok = await xAct(
      { postId: post.postId, handle: post.author.handle },
      target ? press : UNDO[press],
    );
    setBusy((b) => new Set([...b].filter((x) => x !== press)));
    if (ok) return;
    setWant((w) => ({ ...w, [press]: undefined }));
    setToast({ text: "X did not take that. Try again in a moment." });
  };
  const openProfile = () =>
    void navigate({ to: "/u/$handle", params: { handle: post.author.handle } });
  const save = () =>
    drop("/library", { postId: post.postId, handle: post.author.handle, url: postUrl(post) });
  const copyLink = () =>
    void navigator.clipboard
      .writeText(postUrl(post))
      .then(() => setToast({ text: "Copied to clipboard" }));
  const m = post.metrics;
  // The signed-in account's own post: X shows it the poll's results and its Post Analytics. X's
  // nav names the account by handle alone until X's Viewer call (if X makes one) gives its id.
  const viewer = engine.viewer;
  const own =
    viewer !== null &&
    (viewer.userId === null
      ? viewer.handle.toLowerCase() === post.author.handle.toLowerCase()
      : viewer.userId === post.author.userId);
  /** Votes through X's own poll for the user's click. */
  const vote = async (choice: string) => {
    const why = blocked();
    if (why !== null) return (setToast({ text: why }), false);
    const done = await xVote(xPost, choice);
    if (!done) setToast({ text: "X did not take that vote. Try again in a moment." });
    return done;
  };
  // X draws its translation in place of the text until the user asks for the original.
  const [original, setOriginal] = useState(false);
  const shown =
    post.translation === null || original
      ? { text: post.text, entities: post.entities, styles: post.styles }
      : { ...post.translation, styles: undefined };
  const translated =
    post.translation === null ? null : (
      <p className={cn("text-[13px] leading-4", X_GRAY)}>
        {original ? null : `Translated from ${languageName(post.translation.from)} · `}
        <button
          type="button"
          className="cursor-pointer text-[#1d9bf0] hover:underline"
          onClick={(e) => {
            e.stopPropagation();
            setOriginal(!original);
          }}
        >
          {original ? "Show translation" : "Show original"}
        </button>
      </p>
    );
  // X's own "..." and share rows for this post, read from X when each opens; undefined while reading.
  const [xRows, setXRows] = useState<ReadonlyArray<string> | null | undefined>(undefined);
  const [shareRows, setShareRows] = useState<ReadonlyArray<string> | null | undefined>(undefined);
  const setOver = useAtomSet(xOverAtom);
  // X's Edit post opens Xtend's editor only where Update can go through the session; with session
  // actions off it is refused, as X's other rows are.
  const session = useSessionLane();
  const [editing, setEditing] = useState(false);
  const setEngine = useAtomSet(engineAtom);
  const setQuote = useAtomSet(quoteAtom);
  const xPost = { postId: post.postId, handle: post.author.handle };
  // X's row in place of the post this one quotes, when X answered that one as unavailable.
  const quotedGone =
    post.quotedUnavailable ??
    (post.quotedId === null ? undefined : engine.tombstones.get(post.quotedId));
  const quote =
    quotedGone !== undefined ? (
      <Tombstone tombstone={quotedGone} />
    ) : quoted === undefined ? null : (
      <QuoteBox quoted={quoted} onOpen={onOpen} />
    );
  // X's notice over the whole post, which shows the post only for its View.
  const notice = engine.tombstones.get(post.postId);
  const [viewed, setViewed] = useShown(`post:${post.postId}`);
  const readX = (open: boolean) => {
    if (!open) return;
    setXRows(undefined);
    void xPostMenu(xPost).then(setXRows);
  };
  const readShare = (open: boolean) => {
    if (!open) return;
    setShareRows(undefined);
    void xPostMenu(xPost, "share").then(setShareRows);
  };
  // Copy link stays Xtend's own: a clipboard write from the engine, off screen, is not reliable.
  const shareItems = shareRows?.includes("Copy link")
    ? shareRows
    : [...(shareRows ?? []), "Copy link"];
  /** X's Post Analytics, which X offers only on the user's own posts, as Xtend's native screen. */
  const openAnalytics = () =>
    void navigate({
      to: "/post/$id/analytics",
      params: { id: post.postId },
      search: { h: post.author.handle },
    });
  /** X's Edit History page, by the post's latest version as X's own "Last edited" link names it. */
  const openHistory = () =>
    void navigate({
      to: "/post/$id/history",
      params: { id: post.edits.at(-1) ?? post.postId },
      search: { h: post.author.handle },
    });
  /**
   * X's moderators' row on a Community's post, "Search @x’s posts in this Community", as Xtend's
   * own search inside the Community open now. False for any other row.
   */
  const searchInCommunity = (label: string) => {
    const author = /^Search @(\w{1,15})’s posts in this Community$/.exec(label)?.[1];
    const id = /^\/communities\/(\d+)/.exec(pathname)?.[1];
    if (author === undefined || id === undefined) return false;
    void navigate({ to: "/communities/$id", params: { id }, search: { q: `(from:${author})` } });
    return true;
  };
  /**
   * X's own row for the user's click; X's dialogs (Report, Block, Send via Chat) show over the main
   * area. Post activity, Post analytics and Hidden replies, X's own pages, are Xtend's native screens of them.
   */
  const pressX = (label: string, menu: XPostMenu = "more") =>
    label === "View hidden replies"
      ? void navigate({
          to: "/post/$id/hidden",
          params: { id: post.postId },
          search: { h: post.author.handle },
        })
      : label === "View post activity"
        ? void navigate({
            to: "/post/$id/activity",
            params: { id: post.postId },
            search: { h: post.author.handle, tab: "quotes" },
          })
        : label === "View post analytics"
          ? openAnalytics()
          : searchInCommunity(label)
            ? undefined
            : pressRow(async () => {
                // X's own "Follow @handle" / "Unfollow @handle" row for this author: what X's menu says
                // afterwards holds like a Follow button's press.
                const follow = /^(?:Follow|Unfollow) @(\w{1,15})$/.exec(label);
                if (
                  follow === null ||
                  follow[1]!.toLowerCase() !== post.author.handle.toLowerCase()
                )
                  return xPostMenuPress(xPost, label, setOver, menu);
                const pressed = await xPostFollowPress(xPost, label, setOver);
                const following = pressed?.following ?? null;
                if (following !== null)
                  setEngine(updateEngine((s) => askFollow(s, post.author.userId, following)));
                return pressed?.outcome ?? null;
              });

  const name = (
    <span className="flex min-w-0 items-center gap-1">
      <HoverCard author={post.author} avatarUrl={post.avatarUrl}>
        <button
          type="button"
          className="cursor-pointer truncate font-bold hover:underline"
          onClick={(e) => {
            e.stopPropagation();
            openProfile();
          }}
        >
          {post.author.name}
        </button>
      </HoverCard>
      {post.author.verified ? <Verified type={author?.verifiedType ?? null} /> : null}
      <Affiliate user={author} />
    </span>
  );
  // X's Grok button on a post, as X draws it beside the "...": Explain this post.
  const grok = isElectron ? (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label="Explain this post"
            className={cn(
              "-m-2 grid size-[34px] shrink-0 cursor-pointer place-items-center rounded-full transition-colors duration-150 hover:bg-[#1d9bf0]/10 hover:text-[#1d9bf0]",
              X_GRAY,
            )}
            onClick={(e) => {
              e.stopPropagation();
              void explain(post);
            }}
          />
        }
      >
        <CircleSlash2 className="size-[17px]" />
      </TooltipTrigger>
      <TooltipPopup>Explain this post</TooltipPopup>
    </Tooltip>
  ) : null;
  const menu = (
    // React carries a click in the menu's portal up to the post, which would open it.
    <span className="contents" onClick={(e) => e.stopPropagation()}>
      <Menu
        label="Post actions"
        align="end"
        onOpenChange={readX}
        trigger={
          <button
            type="button"
            aria-label="More"
            className={cn(
              "-m-2 ml-auto grid size-[34px] shrink-0 cursor-pointer place-items-center rounded-full transition-colors duration-150 hover:bg-[#1d9bf0]/10 hover:text-[#1d9bf0]",
              X_GRAY,
            )}
            onClick={(e) => e.stopPropagation()}
          >
            <MoreHorizontal className="size-[18px]" />
          </button>
        }
      >
        {xRows === undefined ? (
          <MenuItem disabled onClick={() => {}}>
            Loading from X
          </MenuItem>
        ) : (
          xRows?.map((label) => (
            <MenuItem
              key={label}
              onClick={() =>
                label === EDIT_ROW && session ? setEditing(true) : void pressX(label)
              }
            >
              {label}
            </MenuItem>
          ))
        )}
        {xRows === null ? null : <div role="separator" className="my-1 h-px bg-border" />}
        <MenuItem onClick={copyLink}>Copy link</MenuItem>
        <MenuItem onClick={save}>Save to Library</MenuItem>
        <MenuItem
          onClick={() =>
            void navigate({ href: `/compose?quote=${encodeURIComponent(postUrl(post))}` })
          }
        >
          Quote in Compose
        </MenuItem>
        <MenuItem
          onClick={() => void navigate({ href: `/scores?tab=report&handle=${post.author.handle}` })}
        >
          Score @{post.author.handle}
        </MenuItem>
        <MenuItem onClick={() => window.desktopBridge?.openExternal(postUrl(post))}>
          Open in browser
        </MenuItem>
      </Menu>
    </span>
  );
  const actions = (
    <div
      className={cn(
        "flex items-center justify-between",
        focal ? "border-y border-border px-1 py-1.5" : "max-w-[425px]",
      )}
    >
      <Action label="Reply" tone="blue" count={fmt(m.replies)} onClick={() => onOpen?.(post)}>
        <MessageCircle className="size-[18px]" />
      </Action>
      {/* X's Repost / Quote popover; a click in its portal would otherwise open the post. */}
      <span className="contents" onClick={(e) => e.stopPropagation()}>
        <Menu
          label="Repost or quote"
          trigger={
            <Action
              label="Repost"
              tone="green"
              pressed={has("retweet")}
              // X counts quotes with reposts on the button.
              count={fmt(m.reposts + m.quotes + shift("retweet"))}
              onClick={() => {}}
            >
              <Repeat2 className="size-[18px]" />
            </Action>
          }
        >
          <MenuItem onClick={() => void act("retweet")}>
            <Repeat2 className="size-4" />
            {has("retweet") ? "Undo repost" : "Repost"}
          </MenuItem>
          <MenuItem onClick={() => setQuote(post)}>
            <PencilLine className="size-4" />
            Quote
          </MenuItem>
        </Menu>
      </span>
      <Action
        label="Like"
        tone="pink"
        pressed={has("like")}
        count={fmt(m.likes + shift("like"))}
        onClick={() => void act("like")}
      >
        <Heart className={cn("size-[18px]", has("like") && "fill-current")} />
      </Action>
      {focal ? null : (
        <Action
          label={own ? "View post analytics" : "Views"}
          tone="blue"
          count={fmt(m.views)}
          onClick={() => (own ? openAnalytics() : onOpen?.(post))}
        >
          <BarChart2 className="size-[18px]" />
        </Action>
      )}
      <span className="flex items-center gap-3">
        <Action
          label="Bookmark on X"
          tone="blue"
          pressed={has("bookmark")}
          count={
            m.bookmarks + shift("bookmark") > 0 ? fmt(m.bookmarks + shift("bookmark")) : undefined
          }
          onClick={() => void act("bookmark")}
        >
          <Bookmark className={cn("size-[18px]", has("bookmark") && "fill-current")} />
        </Action>
        <Action label="Save to Library" tone="blue" onClick={save}>
          <span className="text-[13px] font-medium">Save</span>
        </Action>
        <span className="contents" onClick={(e) => e.stopPropagation()}>
          <Menu
            label="Share"
            align="end"
            onOpenChange={readShare}
            trigger={
              <Action label="Share post" tone="blue" onClick={() => {}}>
                <Share className="size-[18px]" />
              </Action>
            }
          >
            {shareRows === undefined ? (
              <MenuItem disabled onClick={() => {}}>
                Loading from X
              </MenuItem>
            ) : null}
            {shareItems.map((label) => (
              <MenuItem
                key={label}
                onClick={() => (label === "Copy link" ? copyLink() : void pressX(label, "share"))}
              >
                {label}
              </MenuItem>
            ))}
          </Menu>
        </span>
      </span>
    </div>
  );

  const views =
    m.views === null ? null : (
      <>
        <b className="font-bold text-foreground">{m.views.toLocaleString("en")}</b> Views
      </>
    );
  if (notice?.reveal != null && !viewed)
    return <TombstoneRow tombstone={notice} onReveal={() => setViewed(true)} />;
  if (focal)
    return (
      <article data-post={post.postId} data-x="post" className="border-b border-border px-4 pt-3">
        {post.context === null ? null : (
          <div className="mb-1 grid grid-cols-[40px_minmax(0,1fr)] gap-x-3">
            <ContextLine context={post.context} />
          </div>
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={`Profile of @${post.author.handle}`}
            className="cursor-pointer"
            onClick={openProfile}
          >
            <Avatar url={post.avatarUrl} size={40} square={square} />
          </button>
          <div className="min-w-0 text-[15px] leading-5">
            {name}
            <p className={X_GRAY}>@{post.author.handle}</p>
          </div>
          <span className="ml-auto" />
          {author !== undefined && youFollow(engine, author) ? null : (
            <FollowButton user={author} size="sm" />
          )}
          {!own && author?.offersSubscriptions === true && author.subscribed !== true ? (
            <SubscribeButton user={author} />
          ) : null}
          <span className="flex shrink-0 items-center gap-3">
            {grok}
            {menu}
          </span>
        </div>
        <div className="mt-3 empty:hidden">
          <ReplyingTo handles={post.replyingTo} />
        </div>
        {translated === null ? null : <div className="mt-3">{translated}</div>}
        {editing ? (
          <div className="mt-3">
            <PostEditor post={post} font="text-[17px] leading-6" onDone={() => setEditing(false)} />
          </div>
        ) : (
          <p className="mt-3 text-[17px] leading-6 break-words whitespace-pre-wrap">
            <RichText text={shown.text} entities={shown.entities} styles={shown.styles} />
          </p>
        )}
        <div className="mt-3 flex flex-col gap-3 empty:hidden">
          {post.media.length === 0 ? null : <Media post={post} />}
          {quote}
          <Extras post={post} onVote={own ? undefined : vote} />
          {post.aiGenerated ? <p className={cn("text-[13px]", X_GRAY)}>Made with AI</p> : null}
        </div>
        <p className={cn("mt-4 pb-4 text-[15px]", X_GRAY)}>
          {post.edits.length > 1 ? (
            <button type="button" className="cursor-pointer hover:underline" onClick={openHistory}>
              Last edited {xStamp(post.createdAt)}
            </button>
          ) : (
            xStamp(post.createdAt)
          )}
          {views === null ? null : (
            <>
              {" · "}
              {own ? (
                <button
                  type="button"
                  className="cursor-pointer hover:underline"
                  onClick={openAnalytics}
                >
                  {views}
                </button>
              ) : (
                views
              )}
            </>
          )}
        </p>
        {actions}
        {under}
        <div className="py-2.5">
          <XtendLine post={post} />
        </div>
      </article>
    );

  return (
    <article
      data-post={post.postId}
      data-x="post"
      data-selected={selected || undefined}
      className={cn(
        "grid grid-cols-[40px_minmax(0,1fr)] gap-x-3 border-b border-border px-4 pt-3 pb-2 transition-colors duration-150",
        onOpen !== undefined && "cursor-pointer hover:bg-white/[0.03]",
        selected && "bg-white/[0.03]",
        threaded && "border-b-0",
      )}
      onClick={() => onOpen?.(post)}
      onMouseEnter={onHover}
    >
      {post.context === null ? null : <ContextLine context={post.context} />}
      <div className="flex flex-col items-center">
        <HoverCard author={post.author} avatarUrl={post.avatarUrl}>
          <button
            type="button"
            aria-label={`Profile of @${post.author.handle}`}
            className="cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              openProfile();
            }}
          >
            <Avatar url={post.avatarUrl} size={40} square={square} />
          </button>
        </HoverCard>
        {threaded ? <span className="mt-1 w-0.5 flex-1 bg-[#333639]" /> : null}
      </div>
      <div className="flex min-w-0 flex-col gap-2 pb-1">
        <div className="flex min-w-0 items-center gap-1 text-[15px] leading-5">
          {name}
          <span className={cn("min-w-0 truncate", X_GRAY)}>@{post.author.handle}</span>
          {post.isPromoted ? (
            // As on X: an ad shows no age, and "Ad" beside its "...".
            <span className="ml-auto flex shrink-0 items-center gap-3">
              <span className={X_GRAY}>Ad</span>
              {menu}
            </span>
          ) : (
            <>
              <span className={cn("shrink-0", X_GRAY)}>
                ·{" "}
                <Tooltip>
                  <TooltipTrigger render={<time dateTime={post.createdAt} />}>
                    <XAge iso={post.createdAt} />
                  </TooltipTrigger>
                  <TooltipPopup>{xStamp(post.createdAt)}</TooltipPopup>
                </Tooltip>
              </span>
              <span className="ml-auto flex shrink-0 items-center gap-3">
                {grok}
                {menu}
              </span>
            </>
          )}
        </div>
        <ReplyingTo handles={post.replyingTo} />
        {translated}
        {editing ? (
          <PostEditor post={post} font="text-[15px] leading-5" onDone={() => setEditing(false)} />
        ) : shown.text === "" ? null : (
          <p className="-mt-1.5 text-[15px] leading-5 break-words whitespace-pre-wrap">
            <RichText
              text={clampText(shown.text) ?? shown.text}
              entities={shown.entities}
              styles={shown.styles}
            />
            {clampText(shown.text) === null ? null : (
              <button
                type="button"
                className="block cursor-pointer text-[#1d9bf0] hover:underline"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpen?.(post);
                }}
              >
                Show more
              </button>
            )}
          </p>
        )}
        <Media post={post} />
        {quote}
        <Extras post={post} onVote={own ? undefined : vote} />
        {post.aiGenerated ? <p className={cn("text-[13px]", X_GRAY)}>Made with AI</p> : null}
        {post.edits.length > 1 ? (
          <button
            type="button"
            className={cn("w-fit cursor-pointer text-left text-[13px] hover:underline", X_GRAY)}
            onClick={(e) => {
              e.stopPropagation();
              openHistory();
            }}
          >
            Last edited {xStamp(post.createdAt)}
          </button>
        ) : null}
        {status}
        {actions}
        <XtendLine post={post} />
      </div>
    </article>
  );
}
