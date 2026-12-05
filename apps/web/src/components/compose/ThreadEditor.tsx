import { useAtomValue } from "@effect/atom-react";
import {
  charCount,
  type DraftBlock,
  type DraftMedia,
  type EngineGif,
  MEDIA_MAX_IMAGES,
  type ReplySettings,
  type TextStyle,
} from "@xtend/contracts";
import { ArrowDown, ArrowUp, Film, Globe, Image, ImagePlay, Plus, X } from "lucide-react";
import type { ClipboardEvent, DragEvent, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import { cn } from "../../lib/utils";
import { canFormatAtom } from "../../state/engine";
import { usePostLimit } from "../../state/settings";
import { Button } from "../ui/button";
import { compactInputClass } from "../ui/field";
import { GifPicker } from "../xnative/GifPicker";
import { FormatTools, StyledArea, styleKey } from "./FormatTools";
import { quotedPostId } from "./PostPreview";
import { Select } from "../ui/select";
import { plainEntities, shiftStyles, toggleStyle } from "./textStyles";

/** The text X receives for post i; the service appends the quote link to the first post. */
export const postText = (text: string, i: number, quoteUrl: string | null) =>
  i === 0 && quoteUrl !== null ? `${text}\n${quoteUrl}` : text;

/** Plain text pasted with blank lines between posts becomes one block per paragraph. */
export const splitBlocks = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter((b) => b !== "");

const move = <A,>(list: ReadonlyArray<A>, from: number, to: number) => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
};

/**
 * X's reply rows, in X's order and words. X's "Accounts you follow and who they follow" is left
 * out: neither ReplySettings nor X's API has a value for it.
 */
export const REPLY_OPTIONS: ReadonlyArray<readonly [ReplySettings, string]> = [
  ["everyone", "Everyone"],
  ["following", "Accounts you follow"],
  ["mentionedUsers", "Only accounts you mention"],
  ["verified", "Verified accounts"],
];

const fileName = (path: string) => path.split("/").pop() ?? path;

/** X's own limit on an image description. */
const ALT_MAX = 1000;

/** A GIF picked in X's own search, and the query Post searches again in X's composer. */
export interface ComposeGif {
  readonly gif: EngineGif;
  readonly query: string;
}

/**
 * A block with these runs, its mentions and links left plain as X leaves them; none leaves the key
 * out, so an unformatted draft saves as before.
 */
const withStyles = ({ styles: _, ...block }: DraftBlock, styles: ReadonlyArray<TextStyle>) => {
  const runs = plainEntities(block.text, styles);
  return runs.length === 0 ? block : { ...block, styles: runs };
};

/** A block with new text, its runs moved as the edit moved the text. */
const withText = (block: DraftBlock, text: string, caret?: number) =>
  withStyles({ ...block, text }, shiftStyles(block.styles ?? [], block.text, text, caret));

/** Positions follow list order; blocks of later posts shift by `delta` after `from`. */
const renumber = (media: ReadonlyArray<DraftMedia>) => {
  const out: Array<DraftMedia> = [];
  for (const [position, m] of media.entries()) out.push({ ...m, position });
  return out;
};
const shiftBlocks = (media: ReadonlyArray<DraftMedia>, after: number, delta: number) => {
  const out: Array<DraftMedia> = [];
  for (const m of media)
    out.push(m.blockIndex > after ? { ...m, blockIndex: m.blockIndex + delta } : m);
  return out;
};

/** The attachments of one block: thumbnail when the file was just picked, alt text, drag to reorder. */
export function MediaList({
  media,
  previews,
  onChange,
  onRemove,
}: {
  readonly media: ReadonlyArray<DraftMedia>;
  /** Object URLs for files added this session; stored files show their name instead. */
  readonly previews: Readonly<Record<string, string>>;
  readonly onChange: (media: ReadonlyArray<DraftMedia>) => void;
  readonly onRemove: (id: string) => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const drop = (e: DragEvent, targetId: string) => {
    e.preventDefault();
    if (dragging === null || dragging === targetId) return;
    const from = media.findIndex((m) => m.id === dragging);
    const to = media.findIndex((m) => m.id === targetId);
    onChange(renumber(move(media, from, to)));
    setDragging(null);
  };
  if (media.length === 0) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-2" aria-label="Attached media">
      {media.map((m) => (
        <li
          key={m.id}
          draggable
          onDragStart={() => setDragging(m.id)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => drop(e, m.id)}
          className={cn(
            "flex w-40 cursor-grab flex-col gap-1.5 rounded-[var(--control-radius)] border border-white/13 p-1.5",
            dragging === m.id && "opacity-50",
          )}
        >
          <div className="flex h-20 items-center justify-center overflow-hidden rounded-md bg-surface-raised">
            {previews[m.id] !== undefined && m.kind === "image" ? (
              <img src={previews[m.id]} alt={m.alt} className="h-full w-full object-cover" />
            ) : (
              <span className="flex items-center gap-1 font-mono text-2xs text-muted-foreground">
                {m.kind === "video" ? <Film className="size-3" /> : <Image className="size-3" />}
                <span className="max-w-28 truncate">{fileName(m.path)}</span>
              </span>
            )}
          </div>
          {m.kind === "image" ? (
            // Typed into X's own image description when the session posts the image.
            <input
              className={compactInputClass}
              aria-label="Alt text"
              placeholder="Alt text"
              maxLength={ALT_MAX}
              value={m.alt}
              onChange={(e) =>
                onChange(media.map((x) => (x.id === m.id ? { ...x, alt: e.target.value } : x)))
              }
            />
          ) : null}
          <Button
            variant="ghost-muted"
            size="xs"
            aria-label="Remove media"
            onClick={() => onRemove(m.id)}
          >
            Remove
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** "41/280" in mono, against the account's limit: amber in the last 20, red past it. */
function Count({ count, limit }: { readonly count: number; readonly limit: number }) {
  const left = limit - count;
  return (
    <span
      aria-label="Characters used"
      className={cn(
        "font-mono text-2xs tabular-nums",
        left < 0
          ? "text-error-foreground"
          : left <= 20
            ? "text-warning-foreground"
            : "text-muted-foreground/70",
      )}
    >
      {count}/{limit.toLocaleString("en")}
    </span>
  );
}

const tool =
  "inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-white/[0.05] hover:text-foreground disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4";

/**
 * The thread being written: one post per row on a hairline rail, a mono count under each.
 * The post being written shows its tools (media, who can reply, order, remove, add below).
 */
export function ThreadEditor({
  blocks,
  media,
  previews,
  quoteUrl,
  active,
  avatar,
  notes,
  onChange,
  onQuote,
  onFocus,
  onAddFiles,
  onMediaChange,
  onRemoveMedia,
  formatting = false,
  gif = null,
  onGif,
}: {
  readonly blocks: ReadonlyArray<DraftBlock>;
  readonly media: ReadonlyArray<DraftMedia>;
  readonly previews: Readonly<Record<string, string>>;
  /** Rides on the first post, so it counts against that post's limit. */
  readonly quoteUrl: string | null;
  readonly active: number;
  /** The account's initial in the avatar circle. */
  readonly avatar: string;
  /** A short fact beside each post's count, such as a link post's price. */
  readonly notes?: ReadonlyArray<ReactNode>;
  readonly onChange: (blocks: ReadonlyArray<DraftBlock>) => void;
  /** A pasted post link on a line of its own, to become the draft's quote. */
  readonly onQuote: (url: string) => void;
  readonly onFocus: (index: number) => void;
  readonly onAddFiles: (index: number, files: ReadonlyArray<File>) => void;
  readonly onMediaChange: (media: ReadonlyArray<DraftMedia>) => void;
  readonly onRemoveMedia: (id: string) => void;
  /** X's Bold and Italic: only X's composer applies them, so only while the session posts. */
  readonly formatting?: boolean;
  /** The first post's GIF. Without `onGif` there is no GIF tool: only the session posts one. */
  readonly gif?: ComposeGif | null;
  readonly onGif?: ((gif: ComposeGif | null) => void) | undefined;
}) {
  const canFormat = useAtomValue(canFormatAtom);
  const limit = usePostLimit();
  // The active post's selection, which Bold and Italic format.
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const picker = useRef<HTMLInputElement>(null);
  const pickFor = useRef(0);
  const [gifOpen, setGifOpen] = useState(false);
  const areas = useRef<Array<HTMLTextAreaElement | null>>([]);
  // The post a move or an insert lands on takes the focus, and with it the tools.
  const focusNext = useRef<number | null>(null);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- moves DOM focus to the textarea a move or insert landed on, after React drew it.
  useEffect(() => {
    if (focusNext.current === null) return;
    areas.current[focusNext.current]?.focus();
    focusNext.current = null;
  });
  const set = (i: number, text: string, caret: number) =>
    onChange(blocks.map((b, j) => (j === i ? withText(b, text, caret) : b)));
  const restyle = (i: number, styles: ReadonlyArray<TextStyle>) =>
    onChange(blocks.map((b, j) => (j === i ? withStyles(b, styles) : b)));
  const paste = (i: number, e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData.getData("text/plain");
    const { value, selectionStart, selectionEnd } = e.currentTarget;
    // A post link alone on its line quotes that post, as on X. With a quote already set it stays text.
    if (
      quoteUrl === null &&
      !/\s/.test(pasted.trim()) &&
      quotedPostId(pasted) !== null &&
      /(^|\n)[^\S\n]*$/.test(value.slice(0, selectionStart)) &&
      /^[^\S\n]*(\n|$)/.test(value.slice(selectionEnd))
    ) {
      e.preventDefault();
      return onQuote(pasted.trim());
    }
    const pieces = splitBlocks(pasted);
    if (pieces.length < 2) return;
    e.preventDefault();
    // The post's own text stays around the pasted posts, split at the caret.
    const texts = pieces.map((p, j) =>
      j === 0
        ? value.slice(0, selectionStart) + p
        : j === pieces.length - 1
          ? p + value.slice(selectionEnd)
          : p,
    );
    onChange([
      ...blocks.slice(0, i),
      withText(blocks[i]!, texts[0] ?? ""),
      ...texts.slice(1).map((text) => ({ text })),
      ...blocks.slice(i + 1),
    ]);
    onMediaChange(shiftBlocks(media, i, pieces.length - 1));
  };
  // Media rows point at a block index, so moving a block moves its attachments with it.
  const moveBlock = (from: number, to: number) => {
    onChange(move(blocks, from, to));
    const order = move(
      blocks.map((_, i) => i),
      from,
      to,
    );
    onMediaChange(media.map((m) => ({ ...m, blockIndex: order.indexOf(m.blockIndex) })));
    focusNext.current = to;
  };
  const insertAfter = (i: number) => {
    onChange([...blocks.slice(0, i + 1), { text: "" }, ...blocks.slice(i + 1)]);
    onMediaChange(shiftBlocks(media, i, 1));
    focusNext.current = i + 1;
  };
  return (
    <div className="flex flex-col">
      <input
        ref={picker}
        type="file"
        hidden
        multiple
        accept="image/*,video/mp4,video/quicktime"
        onChange={(e) => {
          onAddFiles(pickFor.current, [...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      {blocks.map(({ text, replySettings, styles }, i) => {
        const count = charCount(postText(text, i, quoteUrl));
        const on = i === active;
        const here = media.filter((m) => m.blockIndex === i);
        // As on X, a GIF stands alone on its post.
        const gifHere = i === 0 ? gif : null;
        const full =
          gifHere !== null ||
          here.some((m) => m.kind === "video") ||
          here.length >= MEDIA_MAX_IMAGES;
        return (
          <div
            // Blocks are plain strings; their position is their identity.
            // eslint-disable-next-line react/no-array-index-key
            key={i}
            className="relative flex gap-3 pb-4"
          >
            {i < blocks.length - 1 ? (
              <span
                aria-hidden
                className="absolute top-9 bottom-1 left-[14.5px] w-px bg-white/13"
              />
            ) : null}
            <div className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-semibold text-foreground">
              {avatar}
            </div>
            <div className="min-w-0 flex-1">
              <StyledArea
                ref={(el) => {
                  areas.current[i] = el;
                }}
                styles={styles ?? []}
                font="pt-1 text-[15px] leading-normal text-foreground"
                aria-label={`Post ${i + 1}`}
                className={cn(
                  "block w-full resize-none bg-transparent outline-hidden field-sizing-content placeholder:text-placeholder",
                  blocks.length === 1 ? "min-h-[3lh]" : "min-h-[1lh]",
                )}
                placeholder={i === 0 ? "What's happening?" : "Add another post"}
                value={text}
                onFocus={(e) => {
                  onFocus(i);
                  setSelection({
                    start: e.currentTarget.selectionStart,
                    end: e.currentTarget.selectionEnd,
                  });
                }}
                onChange={(e) => set(i, e.target.value, e.target.selectionEnd)}
                onSelect={(e) =>
                  setSelection({
                    start: e.currentTarget.selectionStart,
                    end: e.currentTarget.selectionEnd,
                  })
                }
                onKeyDown={(e) => {
                  const style = formatting && canFormat ? styleKey(e) : null;
                  if (style === null) return;
                  e.preventDefault();
                  restyle(i, toggleStyle(styles ?? [], selection.start, selection.end, style));
                }}
                onPaste={(e) => paste(i, e)}
              />
              {gifHere === null ? null : (
                <div className="relative mt-2 w-fit overflow-hidden rounded-[var(--control-radius)] bg-white/7">
                  <img
                    src={gifHere.gif.url}
                    alt={gifHere.gif.altText ?? ""}
                    style={{ aspectRatio: `${gifHere.gif.width} / ${gifHere.gif.height}` }}
                    className="block max-h-60 max-w-full object-cover"
                  />
                  <button
                    type="button"
                    aria-label="Remove GIF"
                    className="absolute top-1 left-1 grid size-7 cursor-pointer place-items-center rounded-full bg-black/75 hover:bg-black/60"
                    onClick={() => onGif?.(null)}
                  >
                    <X className="size-4" />
                  </button>
                </div>
              )}
              <MediaList
                media={here}
                previews={previews}
                onChange={(next) =>
                  onMediaChange([...media.filter((m) => m.blockIndex !== i), ...next])
                }
                onRemove={onRemoveMedia}
              />
              <div className="mt-1 flex h-7 items-center gap-0.5">
                {on ? (
                  <>
                    <button
                      type="button"
                      className={cn(tool, "-ml-1.5")}
                      aria-label="Add media"
                      disabled={full}
                      onClick={() => {
                        pickFor.current = i;
                        picker.current?.click();
                      }}
                    >
                      <Image />
                    </button>
                    {i === 0 && onGif !== undefined ? (
                      <button
                        type="button"
                        className={tool}
                        aria-label="Add a GIF"
                        disabled={gifHere !== null || here.length > 0}
                        onClick={() => setGifOpen(true)}
                      >
                        <ImagePlay />
                      </button>
                    ) : null}
                    {formatting ? (
                      <FormatTools
                        styles={styles ?? []}
                        selection={selection}
                        onChange={(next) => restyle(i, next)}
                        className={tool}
                      />
                    ) : null}
                    <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground transition-colors duration-150 hover:bg-white/[0.05] hover:text-foreground">
                      <Globe className="size-3.5" />
                      <Select
                        compact
                        label={`Who can reply to post ${i + 1}`}
                        className="border-transparent text-muted-foreground hover:text-foreground"
                        value={replySettings}
                        onChange={(next) =>
                          onChange(
                            blocks.map((b, j) =>
                              j === i
                                ? next === undefined
                                  ? withStyles({ text: b.text }, b.styles ?? [])
                                  : { ...b, replySettings: next }
                                : b,
                            ),
                          )
                        }
                        options={[
                          { value: undefined, label: "Default replies" },
                          ...REPLY_OPTIONS.map(([v, label]) => ({
                            value: v,
                            label: `${label} can reply`,
                          })),
                        ]}
                      />
                    </label>
                    {/* Order and removal only mean something once there is a thread. */}
                    {blocks.length > 1 ? (
                      <>
                        <button
                          type="button"
                          className={tool}
                          aria-label="Move up"
                          disabled={i === 0}
                          onClick={() => moveBlock(i, i - 1)}
                        >
                          <ArrowUp />
                        </button>
                        <button
                          type="button"
                          className={tool}
                          aria-label="Move down"
                          disabled={i === blocks.length - 1}
                          onClick={() => moveBlock(i, i + 1)}
                        >
                          <ArrowDown />
                        </button>
                        <button
                          type="button"
                          className={tool}
                          aria-label="Remove post"
                          onClick={() => {
                            for (const m of here) onRemoveMedia(m.id);
                            onChange(blocks.filter((_, j) => j !== i));
                            onMediaChange(
                              shiftBlocks(
                                media.filter((m) => m.blockIndex !== i),
                                i,
                                -1,
                              ),
                            );
                          }}
                        >
                          <X />
                        </button>
                      </>
                    ) : null}
                    <button
                      type="button"
                      className={tool}
                      aria-label="Add post below"
                      onClick={() => insertAfter(i)}
                    >
                      <Plus />
                    </button>
                  </>
                ) : null}
                <span className="flex-1" />
                {notes?.[i] !== undefined && notes[i] !== null ? (
                  <span className="mr-3 flex items-baseline gap-1.5 text-2xs text-muted-foreground">
                    {notes[i]}
                  </span>
                ) : null}
                <Count count={count} limit={limit} />
              </div>
            </div>
          </div>
        );
      })}
      {gifOpen && onGif !== undefined ? (
        <GifPicker
          onClose={() => setGifOpen(false)}
          onPick={(picked, query) => {
            onGif({ gif: picked, query });
            setGifOpen(false);
          }}
        />
      ) : null}
      <button
        type="button"
        className="-ml-1 flex h-8 w-fit cursor-pointer items-center gap-2.5 rounded-md pr-2 pl-[11px] text-[13px] text-muted-foreground transition-colors duration-150 hover:text-foreground"
        onClick={() => insertAfter(blocks.length - 1)}
      >
        <Plus className="size-3.5" />
        Add post
      </button>
    </div>
  );
}
