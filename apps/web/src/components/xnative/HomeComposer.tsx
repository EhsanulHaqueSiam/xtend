import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import {
  charCount,
  ComposeError,
  type DraftPoll,
  type EngineGif,
  MEDIA_MAX_BYTES,
  MEDIA_MAX_IMAGES,
  MEDIA_UPLOAD_MAX_BYTES,
  type MediaKind,
  type PickedGif,
  type PostCommunity,
  type ReplySettings,
  type TextStyle,
} from "@xtend/contracts";
import * as Exit from "effect/Exit";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import {
  AtSign,
  BadgeCheck,
  CalendarClock,
  Earth,
  Image,
  ImagePlay,
  ListChecks,
  Plus,
  Smile,
  UserCheck,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { isElectron } from "../../env";
import { cn, toBase64 } from "../../lib/utils";
import {
  createDraftAtom,
  deleteDraftAtom,
  mediaAddAtom,
  sessionPostNowAtom,
} from "../../state/compose";
import { canFormatAtom, engineAtom, youFollow } from "../../state/engine";
import { scheduleAtom, unscheduleAtom } from "../../state/plan";
import { settingsAtom, usePostLimit, useSessionLane } from "../../state/settings";
import { xGifIdle } from "../../state/x";
import { failText } from "../compose/AssistPanel";
import { AudiencePicker } from "../compose/AudiencePicker";
import { FormatTools, StyledArea, styleKey } from "../compose/FormatTools";
import { NEW_POLL, PollEditor } from "../compose/PollEditor";
import { REPLY_OPTIONS } from "../compose/ThreadEditor";
import { plainEntities, shiftStyles, sliceStyles, toggleStyle } from "../compose/textStyles";
import { GifPicker } from "./GifPicker";
import { Popover } from "../ui/popover";
import { toastAtom } from "../ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { HomeSchedule, sendsOn } from "./HomeSchedule";
import { mentionAt, mentionMatches } from "./mentions";
import { Avatar } from "./XPostView";

/** The user's own face: X's signed-in account, else any of their posts the engine has seen. */
export const useOwnAvatar = () => {
  const engine = useAtomValue(engineAtom);
  const handle = AsyncResult.getOrElse(useAtomValue(settingsAtom), () => null)?.handle ?? null;
  if (engine.viewer?.avatarUrl != null) return engine.viewer.avatarUrl;
  if (handle === null) return null;
  const lower = handle.toLowerCase();
  for (const p of engine.posts.values())
    if (p.author.handle.toLowerCase() === lower) return p.avatarUrl;
  return null;
};

/** A file picked into the box, previewed from its object URL until it goes to the service. */
interface Attached {
  readonly file: File;
  readonly kind: MediaKind;
  readonly url: string;
}

interface BoxPost {
  readonly text: string;
  readonly replies?: ReadonlyArray<string>;
  readonly quoteUrl?: string | null;
  readonly replySettings?: ReplySettings;
  readonly poll?: DraftPoll | null;
  readonly files?: ReadonlyArray<Attached>;
  /** Only the session posts one: X's composer picks it from X's own GIF search. */
  readonly gif?: PickedGif | undefined;
  /** Bold and italic, which only X's composer applies. */
  readonly styles?: ReadonlyArray<TextStyle>;
  /** The audience, picked in X's own composer: only the session posts to a Community. */
  readonly community?: PostCommunity | undefined;
}

/**
 * The box as a draft, its files stored through mediaAdd: what Post sends and Compose opens. A
 * file that fails deletes the draft and the files before it, so a retry starts clean.
 */
const useBoxDraft = () => {
  const create = useAtomSet(createDraftAtom, { mode: "promiseExit" });
  const mediaAdd = useAtomSet(mediaAddAtom, { mode: "promiseExit" });
  const remove = useAtomSet(deleteDraftAtom, { mode: "promiseExit" });
  return async ({
    text,
    replies = [],
    quoteUrl = null,
    replySettings = "everyone",
    poll = null,
    files = [],
    styles = [],
  }: BoxPost) => {
    let draft = await create({
      blocks: [
        { text, ...(styles.length === 0 ? {} : { styles }) },
        // The box's reply limit sits with the first post, so later posts keep X's default.
        ...replies.map((text) => ({
          text,
          ...(replySettings === "everyone" ? {} : { replySettings: "everyone" as const }),
        })),
      ],
      quoteUrl,
      ...(replySettings === "everyone" ? {} : { replySettings }),
      ...(poll === null ? {} : { poll }),
    });
    // One at a time on purpose: positions follow the order the files were picked in.
    for (const { file, kind } of files) {
      if (Exit.isFailure(draft)) return draft;
      const id = draft.value.id;
      // A file that changed or went away since it was picked fails like an upload.
      const base64 = await toBase64(file).catch(() => null);
      draft =
        base64 === null
          ? Exit.fail(
              new ComposeError({ operation: "mediaAdd", detail: `Could not read ${file.name}` }),
            )
          : await mediaAdd({ draftId: id, blockIndex: 0, kind, name: file.name, base64 });
      if (Exit.isFailure(draft)) await remove(id);
    }
    return draft;
  };
};

/**
 * Posts through the user's own session, free, for their click on Post, never the paid API lane.
 * Resolves true once X has it, otherwise says why and resolves false; a thread that fails goes to
 * `openSavedThread`, since some of its posts may be on X already.
 */
export const useSessionPost = () => {
  const boxDraft = useBoxDraft();
  const postNow = useAtomSet(sessionPostNowAtom, { mode: "promiseExit" });
  const setToast = useAtomSet(toastAtom);
  return async (post: BoxPost, openSavedThread?: (id: string) => void) => {
    // X's composer opens in the same page: a GIF picker's Back must be done before it does.
    await xGifIdle();
    const draft = await boxDraft(post);
    if (Exit.isFailure(draft))
      return (setToast({ text: `Not posted: ${failText(draft.cause)}` }), false);
    const id = draft.value.id;
    const exit = await postNow({ id, gif: post.gif, community: post.community });
    if (Exit.isFailure(exit) || exit.value.status !== "posted") {
      const reason = Exit.isFailure(exit)
        ? failText(exit.cause)
        : (exit.value.error ?? exit.value.status);
      if (openSavedThread !== undefined) {
        // Keep the same draft so Compose can resume after any posts that already reached X.
        setToast({ text: `Thread saved in Compose. ${reason}` });
        openSavedThread(id);
      } else setToast({ text: `Not posted: ${reason}` });
      return false;
    }
    // The publisher answers with the draft: only "posted" means X has it; the text stays otherwise.
    setToast({ text: "Posted on X" });
    return true;
  };
};

const ACCEPT = "image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime";
const REPLY_ICONS = {
  everyone: Earth,
  following: UserCheck,
  verified: BadgeCheck,
  mentionedUsers: AtSign,
};
// X's button names the setting; verified is the odd one out ("Only Verified accounts can reply").
const replyButtonLabel = (value: ReplySettings) =>
  value === "verified"
    ? "Only Verified accounts can reply"
    : `${REPLY_OPTIONS.find(([v]) => v === value)?.[1] ?? ""} can reply`;
// macOS and Windows have an emoji picker Electron can open; Linux and the browser have none.
const emojiPanel =
  isElectron &&
  (window.desktopBridge?.platform === "darwin" || window.desktopBridge?.platform === "win32");

const tool =
  "-m-1.5 grid size-[34px] cursor-pointer place-items-center rounded-full text-[#1d9bf0] transition-colors duration-150 hover:bg-[#1d9bf0]/10 disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent";

function Tool({
  label,
  disabled = false,
  onClick,
  children,
}: {
  readonly label: string;
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            disabled={disabled}
            className={tool}
            // Keeps the caret in the text, where the emoji panel and a mention land.
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipPopup>{label}</TooltipPopup>
    </Tooltip>
  );
}

/**
 * X's "What's happening?" at the top of Home. Post (Post all for a thread) goes through the user's
 * session, free. Schedule queues the box in Plan, which posts it through the X API at its time,
 * priced before Confirm. With session actions off, on the web alone, or over the account's limit,
 * Post moves the box to Compose as a draft.
 */
export function HomeComposer() {
  const avatarUrl = useOwnAvatar();
  const navigate = useNavigate();
  const engine = useAtomValue(engineAtom);
  const settings = AsyncResult.getOrElse(useAtomValue(settingsAtom), () => null);
  const limit = usePostLimit();
  const session = useSessionLane();
  const sessionPost = useSessionPost();
  const boxDraft = useBoxDraft();
  const schedule = useAtomSet(scheduleAtom, { mode: "promiseExit" });
  const unschedule = useAtomSet(unscheduleAtom, { mode: "promise" });
  const setToast = useAtomSet(toastAtom);
  const [text, setText] = useState("");
  const [replies, setReplies] = useState<ReadonlyArray<{ id: number; text: string }>>([]);
  const nextReplyId = useRef(0);
  const lastReply = useRef<HTMLTextAreaElement>(null);
  // The runs as the box shows and posts them: X leaves mentions and links plain, so they never hold one.
  const [styles, setRuns] = useState<ReadonlyArray<TextStyle>>([]);
  const setStyles = (next: ReadonlyArray<TextStyle>, under = text) =>
    setRuns(plainEntities(under, next));
  const canFormat = useAtomValue(canFormatAtom);
  const [files, setFiles] = useState<ReadonlyArray<Attached>>([]);
  const [poll, setPoll] = useState<DraftPoll | null>(null);
  // Picked in X's GIF search for `query`, which Post searches again in X's composer.
  const [gif, setGif] = useState<{ readonly gif: EngineGif; readonly query: string } | null>(null);
  const [gifOpen, setGifOpen] = useState(false);
  const [reply, setReply] = useState<ReplySettings>("everyone");
  const [community, setCommunity] = useState<PostCommunity | null>(null);
  const [opened, setOpened] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // The textarea's selection: a mention pick replaces the token around it.
  const [caret, setCaret] = useState({ start: 0, end: 0 });
  const [pick, setPick] = useState(0);
  // The mention the user closed with Escape, by where its @ sits; typing another reopens.
  const [closedAt, setClosedAt] = useState<number | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  // Object URLs of the files in the box, freed when it goes away with them.
  const urls = useRef(new Set<string>());
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- frees the previews' object URLs on unmount.
  useEffect(() => {
    const live = urls.current;
    return () => {
      for (const url of live) URL.revokeObjectURL(url);
    };
  }, []);

  const length = charCount(text.trim());
  const tooLong = length > limit || replies.some((r) => charCount(r.text.trim()) > limit);
  const video = files.some((f) => f.kind === "video");
  const blank = text.trim() === "" && files.length === 0 && gif === null;
  const incomplete = blank || replies.some((r) => r.text.trim() === "");
  const pollBlank = poll !== null && poll.options.some((o) => o.trim() === "");
  const plain =
    replies.length === 0 &&
    files.length === 0 &&
    poll === null &&
    gif === null &&
    reply === "everyone" &&
    styles.length === 0 &&
    community === null;

  const mention = opened && !busy ? mentionAt(text, caret.start, caret.end) : null;
  const self = settings?.handle ?? engine.viewer?.handle ?? null;
  const people =
    mention === null || mention.start === closedAt
      ? []
      : mentionMatches(engine.users.values(), mention.query, (u) => youFollow(engine, u), self);
  const active = Math.min(pick, people.length - 1);

  const free = (url: string) => {
    URL.revokeObjectURL(url);
    urls.current.delete(url);
  };

  const clear = () => {
    for (const f of files) free(f.url);
    setText("");
    setReplies([]);
    setStyles([]);
    setFiles([]);
    setPoll(null);
    setGif(null);
    setReply("everyone");
    setCommunity(null);
  };

  const addReply = () => {
    const id = nextReplyId.current++;
    flushSync(() => setReplies((previous) => [...previous, { id, text: "" }]));
    lastReply.current?.focus();
  };

  const removeReply = (id: number) => {
    flushSync(() => setReplies((previous) => previous.filter((r) => r.id !== id)));
    (lastReply.current ?? box.current)?.focus();
  };

  const addFiles = (picked: ReadonlyArray<File>) => {
    const next = [...files];
    for (const file of picked) {
      const kind: MediaKind = file.type.startsWith("video/") ? "video" : "image";
      if (file.size > MEDIA_MAX_BYTES) {
        setToast({ text: `${file.name} is over ${MEDIA_MAX_BYTES / 1024 / 1024} MB` });
        continue;
      }
      // X's rule: up to four images, or one video alone.
      if (
        next.some((f) => f.kind === "video") ||
        (kind === "video" ? next.length > 0 : next.length >= MEDIA_MAX_IMAGES)
      ) {
        setToast({ text: "Up to 4 images or 1 video" });
        break;
      }
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      next.push({ file, kind, url });
    }
    setFiles(next);
  };

  const removeFile = (url: string) => {
    free(url);
    setFiles((fs) => fs.filter((f) => f.url !== url));
  };

  const choose = (handle: string) => {
    if (mention === null) return;
    const inserted = `@${handle} `;
    const at = mention.start + inserted.length;
    const next = text.slice(0, mention.start) + inserted + text.slice(mention.end);
    flushSync(() => {
      setText(next);
      setStyles(shiftStyles(styles, text, next, at), next);
      setCaret({ start: at, end: at });
    });
    box.current?.setSelectionRange(at, at);
  };

  // Trimmed as posted, so the runs move with the text's start.
  const lead = text.length - text.trimStart().length;
  const post = {
    text: text.trim(),
    replies: replies.map((r) => r.text.trim()),
    styles: sliceStyles(styles, lead, lead + text.trim().length),
    replySettings: reply,
    poll,
    files,
    gif: gif === null ? undefined : { query: gif.query, id: gif.gif.id },
    community: community ?? undefined,
  };
  const openDraft = (id: string) => {
    clear();
    void navigate({ href: `/compose?draft=${encodeURIComponent(id)}` });
  };
  const handOff = async () => {
    if (plain) return void navigate({ href: `/compose?text=${encodeURIComponent(text)}` });
    // A draft cannot keep a GIF: Compose picks its own, for Post now.
    if (gif !== null)
      return setToast({ text: "A GIF does not move to Compose: remove it, then add it there" });
    if (community !== null)
      return setToast({ text: "Pick the Community in Compose: set Everyone here to continue" });
    // Media, a poll or a reply limit ride along as a draft, which Compose opens.
    setReplyOpen(false);
    setBusy(true);
    const draft = await boxDraft(post).finally(() => setBusy(false));
    if (Exit.isFailure(draft)) return setToast({ text: `Not moved: ${failText(draft.cause)}` });
    openDraft(draft.value.id);
  };

  // A failed thread opens its draft in Compose, which resumes after the posts already on X.
  const send = async () => {
    if (incomplete || busy || pollBlank) return;
    if (!session || tooLong) return handOff();
    setReplyOpen(false);
    setBusy(true);
    const posted = await sessionPost(post, replies.length === 0 ? undefined : openDraft).finally(
      () => setBusy(false),
    );
    if (posted) clear();
  };

  const scheduleBlock =
    gif !== null || styles.length > 0 || community !== null
      ? "GIFs, formatting and Community posts need Post now."
      : files.some((f) => f.kind === "image" && f.file.size > MEDIA_UPLOAD_MAX_BYTES)
        ? `X's API takes images up to ${MEDIA_UPLOAD_MAX_BYTES / 1024 / 1024} MB: post this one now, or use a smaller image.`
        : null;
  const schedulePost = async (at: Date) => {
    if (busy || incomplete || tooLong || pollBlank || scheduleBlock !== null) return;
    setReplyOpen(false);
    setBusy(true);
    try {
      const draft = await boxDraft(post);
      if (Exit.isFailure(draft))
        return setToast({ text: `Could not save the draft. ${failText(draft.cause)}` });
      const id = draft.value.id;
      const queued = await schedule({ id, at: at.toISOString() });
      if (Exit.isFailure(queued)) {
        setToast({ text: `Check the schedule in Compose. ${failText(queued.cause)}` });
        return openDraft(id);
      }
      clear();
      setToast({
        text: `Your post will be sent on ${sendsOn(settings?.timeZone, at)}`,
        undo: () => unschedule(id),
      });
    } finally {
      setBusy(false);
    }
  };

  const hint = session
    ? "free · your session"
    : isElectron
      ? "session actions off"
      : "posting free needs the desktop app";
  const ReplyIcon = REPLY_ICONS[reply];

  return (
    <div
      data-x="composer"
      className="grid grid-cols-[40px_minmax(0,1fr)] gap-x-3 border-b border-border px-4 pt-3"
    >
      <Avatar url={avatarUrl} size={40} />
      {/* Frozen while Post, Schedule or a handoff sends, so nothing added meanwhile is lost to clear(). */}
      <fieldset disabled={busy} className="relative m-0 min-w-0 border-0 p-0">
        {/* X's audience above the text once the box is open; only X's composer posts to one. */}
        {opened && session ? (
          <div className="pt-2">
            <AudiencePicker
              value={community}
              onChange={(next) => {
                setCommunity(next);
                // A Community decides who replies to its posts.
                if (next !== null) setReply("everyone");
              }}
            />
          </div>
        ) : null}
        <StyledArea
          ref={box}
          data-shortcut="post"
          styles={styles}
          font="py-2 text-[20px] leading-6"
          aria-label="Post text"
          aria-autocomplete="list"
          aria-controls={people.length > 0 ? "home-mentions" : undefined}
          placeholder={poll === null ? "What's happening?" : "Ask a question"}
          rows={text === "" ? 1 : 3}
          className="block w-full resize-none bg-transparent outline-hidden placeholder:text-[#71767b]"
          value={text}
          onFocus={() => setOpened(true)}
          onChange={(e) => {
            setText(e.target.value);
            setStyles(
              shiftStyles(styles, text, e.target.value, e.target.selectionEnd),
              e.target.value,
            );
            setCaret({ start: e.target.selectionStart, end: e.target.selectionEnd });
            setPick(0);
          }}
          onSelect={(e) =>
            setCaret({ start: e.currentTarget.selectionStart, end: e.currentTarget.selectionEnd })
          }
          onKeyDown={(e) => {
            const style = session && canFormat ? styleKey(e) : null;
            if (style !== null) {
              e.preventDefault();
              return setStyles(toggleStyle(styles, caret.start, caret.end, style));
            }
            if (people.length > 0) {
              const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
              if (step !== undefined) {
                e.preventDefault();
                return setPick((active + step + people.length) % people.length);
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                return choose(people[active]!.handle);
              }
              if (e.key === "Escape") return setClosedAt(mention?.start ?? null);
            }
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void send();
            }
          }}
        />
        {people.length > 0 ? (
          <ul
            id="home-mentions"
            role="listbox"
            aria-label="People to mention"
            className="absolute inset-x-0 z-30 max-h-80 overflow-y-auto rounded-xl border border-border bg-background py-1 shadow-[0_0_15px_rgb(255_255_255/0.12)]"
          >
            {people.map((u, i) => (
              <li
                key={u.userId}
                role="option"
                aria-selected={i === active}
                className={cn(
                  "flex cursor-pointer items-center gap-3 px-4 py-2.5",
                  i === active && "bg-white/7",
                )}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setPick(i)}
                onClick={() => choose(u.handle)}
              >
                <Avatar url={u.avatarUrl} size={40} />
                <span className="min-w-0 leading-5">
                  <span className="flex items-center gap-1 truncate text-[15px] font-bold">
                    {u.name}
                    {u.verified ? <BadgeCheck className="size-4 shrink-0 text-[#1d9bf0]" /> : null}
                  </span>
                  <span className="block truncate text-[15px] text-[#71767b]">@{u.handle}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        {files.length > 0 ? (
          <ul
            aria-label="Attached media"
            className={cn("my-2 grid gap-2", files.length > 1 && "grid-cols-2")}
          >
            {files.map((f) => (
              <li key={f.url} className="relative h-36 overflow-hidden rounded-2xl bg-white/7">
                {f.kind === "video" ? (
                  <video src={f.url} muted className="size-full object-cover" />
                ) : (
                  <img src={f.url} alt="" className="size-full object-cover" />
                )}
                <button
                  type="button"
                  aria-label={`Remove ${f.file.name}`}
                  className="absolute top-1 left-1 grid size-8 cursor-pointer place-items-center rounded-full bg-black/75 hover:bg-black/60"
                  onClick={() => removeFile(f.url)}
                >
                  <X className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {gif === null ? null : (
          <div className="relative my-2 overflow-hidden rounded-2xl bg-white/7">
            {/* Across the box at X's own shape, as X draws an attached GIF. */}
            <img
              src={gif.gif.url}
              alt={gif.gif.altText ?? ""}
              style={{ aspectRatio: `${gif.gif.width} / ${gif.gif.height}` }}
              className="block max-h-[510px] w-full object-cover"
            />
            <button
              type="button"
              aria-label="Remove GIF"
              className="absolute top-1 left-1 grid size-8 cursor-pointer place-items-center rounded-full bg-black/75 hover:bg-black/60"
              onClick={() => setGif(null)}
            >
              <X className="size-4" />
            </button>
          </div>
        )}
        {gifOpen ? (
          <GifPicker
            onClose={() => setGifOpen(false)}
            onPick={(picked, query) => {
              setGif({ gif: picked, query });
              setGifOpen(false);
            }}
          />
        ) : null}
        {poll === null ? null : (
          <div className="my-2">
            <PollEditor poll={poll} onChange={setPoll} />
          </div>
        )}
        {opened && community === null ? (
          <div className="border-b border-border pb-3">
            <Popover
              open={replyOpen}
              onOpenChange={setReplyOpen}
              align="start"
              className="w-80 p-0 py-3"
              trigger={
                <button
                  type="button"
                  aria-label={replyButtonLabel(reply)}
                  className="-ml-3 flex cursor-pointer items-center gap-1 rounded-full px-3 py-0.5 text-[14px] font-bold text-[#1d9bf0] hover:bg-[#1d9bf0]/10"
                >
                  <ReplyIcon className="size-4" />
                  {replyButtonLabel(reply)}
                </button>
              }
            >
              <p className="px-4 text-[15px] font-bold">Who can reply?</p>
              <p className="px-4 pb-2 text-[13px] text-muted-foreground">
                Choose who can reply to this post. Anyone mentioned can always reply.
              </p>
              {/* X's own shape: a radio per row; a pick leaves the popover open. */}
              <div role="radiogroup" aria-label="Who can reply?">
                {REPLY_OPTIONS.map(([value, label]) => {
                  const Icon = REPLY_ICONS[value];
                  return (
                    <label
                      key={value}
                      className="flex cursor-pointer items-center gap-3 px-4 py-2.5 text-[15px] hover:bg-white/7"
                    >
                      <span className="grid size-10 place-items-center rounded-full bg-[#1d9bf0] text-white">
                        <Icon className="size-5" />
                      </span>
                      <span className="flex-1 font-bold">{label}</span>
                      <input
                        type="radio"
                        name="home-reply"
                        checked={value === reply}
                        onChange={() => setReply(value)}
                        className="size-5 accent-[#1d9bf0]"
                      />
                    </label>
                  );
                })}
              </div>
            </Popover>
          </div>
        ) : null}
        {replies.length === 0 ? null : (
          <div className="w-full min-w-0 divide-y divide-border border-b border-border">
            {replies.map((added, index) => (
              <div key={added.id} className="relative py-2">
                <textarea
                  ref={index === replies.length - 1 ? lastReply : undefined}
                  aria-label={`Post ${index + 2} text`}
                  placeholder="Add another post"
                  rows={added.text === "" ? 1 : 2}
                  className="block w-full resize-none bg-transparent pr-8 text-xl leading-6 outline-hidden placeholder:text-[#71767b]"
                  value={added.text}
                  onChange={(e) => {
                    const text = e.currentTarget.value;
                    setReplies((previous) =>
                      previous.map((item) => (item.id === added.id ? { ...item, text } : item)),
                    );
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                />
                <button
                  type="button"
                  aria-label={`Remove post ${index + 2}`}
                  className="absolute top-1 right-0 grid size-8 cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-white/10"
                  onClick={() => removeReply(added.id)}
                >
                  <X className="size-4" />
                </button>
                {added.text === "" ? null : (
                  <span
                    className={cn(
                      "font-mono text-xs tabular-nums",
                      charCount(added.text.trim()) > limit
                        ? "text-error-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    {charCount(added.text.trim())}/{limit.toLocaleString("en")}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center gap-3.5 py-2.5">
          <input
            ref={picker}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            aria-label="Media files"
            onChange={(e) => {
              addFiles(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
          <Tool
            label="Media"
            disabled={poll !== null || gif !== null || video || files.length >= MEDIA_MAX_IMAGES}
            onClick={() => picker.current?.click()}
          >
            <Image className="size-[18px]" />
          </Tool>
          {/* X's GIF search runs in the engine, and only the session posts what it picks. */}
          {session ? (
            <Tool
              label="GIF"
              disabled={poll !== null || gif !== null || files.length > 0}
              onClick={() => setGifOpen(true)}
            >
              <ImagePlay className="size-[18px]" />
            </Tool>
          ) : null}
          <Tool
            label="Poll"
            disabled={poll !== null || gif !== null || files.length > 0}
            onClick={() => setPoll(NEW_POLL)}
          >
            <ListChecks className="size-[18px]" />
          </Tool>
          {emojiPanel ? (
            <Tool
              label="Emoji"
              onClick={() => {
                box.current?.focus();
                window.desktopBridge?.showEmojiPanel();
              }}
            >
              <Smile className="size-[18px]" />
            </Tool>
          ) : null}
          {/* Only X's composer applies them, so only where the session posts. */}
          {session ? (
            <FormatTools
              styles={styles}
              selection={caret}
              onChange={(next) => setStyles(next)}
              className={tool}
            />
          ) : null}
          <HomeSchedule
            zone={settings?.timeZone}
            blocked={scheduleBlock}
            disabled={busy}
            complete={!incomplete && !tooLong && !pollBlank}
            posts={[post.text, ...post.replies]}
            media={files}
            onSchedule={(at) => void schedulePost(at)}
            trigger={
              <button type="button" aria-label="Schedule" className={tool} disabled={busy}>
                <CalendarClock className="size-[18px]" />
              </button>
            }
          />
          <Tool label="Add another post" onClick={addReply} disabled={incomplete || tooLong}>
            <Plus className="size-[18px]" />
          </Tool>
          <span className="ml-auto font-mono text-xs text-muted-foreground tabular-nums">
            {[hint, text === "" ? null : `${length}/${limit.toLocaleString("en")}`]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <button
            type="button"
            disabled={incomplete || busy || pollBlank}
            className="h-9 shrink-0 cursor-pointer rounded-full bg-foreground px-4 text-[15px] whitespace-nowrap font-bold text-background transition-opacity duration-150 disabled:cursor-default disabled:opacity-50"
            onClick={() => void send()}
          >
            {session && !tooLong
              ? replies.length === 0
                ? "Post"
                : "Post all"
              : "Continue in Compose"}
          </button>
        </div>
      </fieldset>
    </div>
  );
}
