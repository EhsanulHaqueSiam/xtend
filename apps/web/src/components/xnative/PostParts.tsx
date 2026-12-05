import type {
  EngineCard,
  EngineContext,
  EnginePoll,
  EnginePost,
  EngineSensitive,
  EngineTombstone,
} from "@xtend/contracts";
import { useAtom } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import * as Atom from "effect/reactivity/Atom";
import { useState, type MouseEvent, type ReactNode } from "react";
import { EyeOff, Heart, Pin, Repeat2, Users } from "lucide-react";

import { cn } from "../../lib/utils";
import { fmt } from "../analyze/ui";
import { useOpenLink } from "./RichText";

/** The line X draws above a post: "Pinned", "Theo reposted", "Theo liked". */
export function ContextLine({ context }: { readonly context: EngineContext }) {
  const Icon =
    context.type === "Pin"
      ? Pin
      : context.type === "Like"
        ? Heart
        : context.type === "Retweet"
          ? Repeat2
          : Users;
  return (
    <>
      <span className="flex justify-end pt-0.5 text-[#71767b]">
        <Icon className="size-4" />
      </span>
      <p className="truncate pb-0.5 text-[13px] leading-4 font-bold text-[#71767b]">
        {context.text}
      </p>
    </>
  );
}

/**
 * X's link preview: a large image with the domain over it, or a small one beside the title. An X
 * Article opens in Xtend's reader for `post`, the post that carries it.
 */
export function LinkCard({
  card,
  post,
}: {
  readonly card: EngineCard;
  readonly post: Pick<EnginePost, "postId" | "author">;
}) {
  const navigate = useNavigate();
  const openLink = useOpenLink();
  const open = (e: MouseEvent) => {
    e.stopPropagation();
    if (card.kind === "article")
      void navigate({
        to: "/article/$id",
        params: { id: post.postId },
        search: { h: post.author.handle },
      });
    else openLink(card.url);
  };
  if (card.imageUrl !== null && card.kind === "link")
    return (
      <a
        href={card.url}
        data-x="card"
        className="block overflow-hidden rounded-2xl border border-white/[0.12]"
        onClick={(e) => {
          e.preventDefault();
          open(e);
        }}
      >
        <span className="relative block aspect-[1.91/1] bg-white/[0.04]">
          <img src={card.imageUrl} alt="" loading="lazy" className="size-full object-cover" />
          <span className="absolute bottom-3 left-3 max-w-[calc(100%-24px)] truncate rounded bg-black/75 px-1.5 text-[13px]">
            {card.title}
          </span>
        </span>
        {card.domain === null ? null : (
          <span className="block px-3 py-2 text-[13px] text-[#71767b]">From {card.domain}</span>
        )}
      </a>
    );
  return (
    <a
      href={card.url}
      data-x="card"
      className="flex overflow-hidden rounded-2xl border border-white/[0.12] transition-colors duration-150 hover:bg-white/[0.03]"
      onClick={(e) => {
        e.preventDefault();
        open(e);
      }}
    >
      {card.imageUrl === null ? null : (
        <img
          src={card.imageUrl}
          alt=""
          loading="lazy"
          className="size-[130px] shrink-0 border-r border-white/[0.12] object-cover"
        />
      )}
      <span className="flex min-w-0 flex-col justify-center gap-0.5 px-3 py-2.5 text-[15px] leading-5">
        <span className="truncate text-[#71767b]">
          {card.kind === "article" ? "Article" : (card.domain ?? "")}
        </span>
        <span className="line-clamp-2">{card.title}</span>
        {card.description === null ? null : (
          <span className="line-clamp-2 text-[#71767b]">{card.description}</span>
        )}
      </span>
    </a>
  );
}

const LEFT = new Intl.RelativeTimeFormat("en", { numeric: "always" });
/** "21 hours left", "2 days left", or "Final results". */
const pollLeft = (poll: EnginePoll, now = Date.now()) => {
  if (poll.final || poll.endsAt === null) return "Final results";
  const hours = (Date.parse(poll.endsAt) - now) / 3_600_000;
  if (hours <= 0) return "Final results";
  const [n, unit] =
    hours >= 24
      ? [Math.round(hours / 24), "day"]
      : hours >= 1
        ? [Math.round(hours), "hour"]
        : [Math.max(1, Math.round(hours * 60)), "minute"];
  return `${LEFT.format(n, unit as Intl.RelativeTimeFormatUnit).replace(/^in /, "")} left`;
};

/**
 * A poll as X draws it. Open and not yet voted: X's choices, and a click votes through `onVote`
 * (X's own radio; a vote cannot be changed). Otherwise, or with no `onVote` (the author's own
 * poll), the results: a bar per choice, the leader in blue, the viewer's pick checked.
 */
/**
 * Votes X took for the user, by post: a poll scrolled out of a list and back still shows the vote
 * until X's next capture carries it.
 */
const votesAtom = Atom.keepAlive(Atom.make<ReadonlyMap<string, number>>(new Map()));

export function Poll({
  postId,
  poll,
  onVote,
}: {
  readonly postId: string;
  readonly poll: EnginePoll;
  readonly onVote?: ((choice: string) => Promise<boolean>) | undefined;
}) {
  const [votes, setVotes] = useAtom(votesAtom);
  const mine = votes.get(postId) ?? null;
  const [busy, setBusy] = useState(false);
  const voted = poll.voted ?? (mine === null ? null : mine + 1);
  const open = pollLeft(poll) !== "Final results";
  const choices = poll.choices.map((c, i) =>
    poll.voted === null && mine === i ? { ...c, votes: c.votes + 1 } : c,
  );
  const total = choices.reduce((n, c) => n + c.votes, 0);
  const footer = (
    <p className="text-[15px] text-[#71767b]">
      {fmt(total)} votes · {pollLeft(poll)}
    </p>
  );
  if (open && voted === null && onVote !== undefined) {
    const vote = async (i: number) => {
      setBusy(true);
      if (await onVote(poll.choices[i]!.label)) setVotes((v) => new Map(v).set(postId, i));
      setBusy(false);
    };
    return (
      <div data-x="poll" className="flex flex-col gap-2" onClick={(e) => e.stopPropagation()}>
        <div role="radiogroup" aria-label="Poll options" className="flex flex-col gap-2">
          {poll.choices.map((c, i) => (
            <button
              key={c.label}
              type="button"
              role="radio"
              aria-checked={false}
              disabled={busy}
              className="h-8 cursor-pointer truncate rounded-full border border-[#1d9bf0] px-3 text-[15px] font-bold text-[#1d9bf0] transition-colors duration-150 hover:bg-[#1d9bf0]/10 disabled:cursor-wait"
              onClick={() => void vote(i)}
            >
              {c.label}
            </button>
          ))}
        </div>
        {footer}
      </div>
    );
  }
  const top = Math.max(...choices.map((c) => c.votes));
  return (
    <div data-x="poll" className="flex flex-col gap-1.5">
      {choices.map((c, i) => {
        const share = total === 0 ? 0 : c.votes / total;
        const lead = c.votes === top && total > 0;
        return (
          <div
            key={c.label}
            className="relative flex h-8 items-center justify-between overflow-hidden rounded-md px-3 text-[15px]"
          >
            <span
              className={cn(
                "absolute inset-y-0 left-0 rounded-md",
                lead ? "bg-[#1d9bf0]/40" : "bg-white/[0.12]",
              )}
              style={{ width: `${Math.max(share * 100, 1)}%` }}
            />
            <span className={cn("relative truncate", lead && "font-bold")}>
              {c.label}
              {voted === i + 1 ? " ✓" : ""}
            </span>
            <span className={cn("relative pl-3 tabular-nums", lead && "font-bold")}>
              {Math.round(share * 100)}%
            </span>
          </div>
        );
      })}
      {footer}
    </div>
  );
}

/** A Community Note under the post: "Readers added context". */
export function Note({ note }: { readonly note: string }) {
  return (
    <div data-x="note" className="overflow-hidden rounded-2xl border border-white/[0.12]">
      <p className="flex items-center gap-2 border-b border-white/[0.12] bg-white/[0.04] px-3 py-2 text-[15px] font-bold">
        <Users className="size-[18px]" />
        Readers added context
      </p>
      <p className="px-3 py-2 text-[15px] leading-5 whitespace-pre-wrap">{note}</p>
    </div>
  );
}

/**
 * What the viewer showed past X's covers, by key (`media:<postId>`, `post:<postId>`): X keeps it
 * per post while its page lives, so a list scrolled away and back keeps it shown.
 */
const shownAtom = Atom.family((_key: string) => Atom.keepAlive(Atom.make(false)));

/** Whether the viewer showed what X covers under `key`, and X's Show and Hide for it. */
export function useShown(key: string) {
  return useAtom(shownAtom(key));
}

/**
 * X's sensitive media cover over a post's blurred media: its warning and Show, then Hide in the
 * corner once shown. A quote's cover has no Show, as on X: a click opens the quoted post.
 */
export function SensitiveCover({
  sensitive,
  shown,
  onShow,
  onHide,
}: {
  readonly sensitive: EngineSensitive;
  readonly shown: boolean;
  readonly onShow?: (() => void) | undefined;
  readonly onHide: () => void;
}) {
  const press = (act: () => void) => (e: MouseEvent) => {
    e.stopPropagation();
    act();
  };
  if (shown)
    return (
      <button
        type="button"
        className="absolute top-2 right-2 z-10 h-8 cursor-pointer rounded-full bg-black/60 px-3 text-[14px] font-bold text-white"
        onClick={press(onHide)}
      >
        Hide
      </button>
    );
  if (onShow === undefined)
    return (
      <span className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-black/55">
        <span className="sr-only">{sensitive.title}</span>
        <EyeOff aria-hidden className="size-6 text-white" />
      </span>
    );
  return (
    <div
      data-x="sensitive"
      className="absolute inset-0 z-10 flex overflow-y-auto bg-black/55 p-2 @sm/media:p-6"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="m-auto flex w-full max-w-sm flex-col items-start gap-1 text-white @sm/media:gap-3">
        <EyeOff aria-hidden className="hidden size-7 @sm/media:block" />
        <div className="flex flex-col @sm/media:gap-2">
          <p className="text-[15px] leading-5 font-bold @sm/media:text-[20px] @sm/media:leading-6">
            {sensitive.title}
          </p>
          <p className="text-[13px] leading-4 @sm/media:text-[15px] @sm/media:leading-5">
            {sensitive.text}
          </p>
        </div>
        <button
          type="button"
          className="h-8 cursor-pointer self-end rounded-full bg-white/25 px-3 text-[14px] font-bold transition-colors duration-150 hover:bg-white/30"
          onClick={press(onShow)}
        >
          Show
        </button>
      </div>
    </div>
  );
}

/**
 * X's row in a post's place: "This post is unavailable." and X's other words, its "Learn more"
 * linked.
 */
export function Tombstone({
  tombstone,
  children,
}: {
  readonly tombstone: Pick<EngineTombstone, "text" | "link">;
  readonly children?: ReactNode;
}) {
  const { text, link } = tombstone;
  return (
    <div
      data-x="tombstone"
      className="flex items-center gap-3 rounded-2xl bg-[#16181c] p-4 text-[15px] leading-5 text-[#71767b]"
    >
      <p className="min-w-0 flex-1">
        {link === null ? (
          text
        ) : (
          <>
            {text.slice(0, link.range[0])}
            <a
              href={link.url}
              target="_blank"
              rel="noreferrer"
              className="text-[#1d9bf0] hover:underline"
              onClick={(e) => e.stopPropagation()}
            >
              {text.slice(link.range[0], link.range[1])}
            </a>
            {text.slice(link.range[1])}
          </>
        )}
      </p>
      {children}
    </div>
  );
}
