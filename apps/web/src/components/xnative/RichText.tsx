import { useAtomSet } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import type { EngineEntities, TextStyle } from "@xtend/contracts";
import type { MouseEvent } from "react";

import { forgetSpaceRead, spaceDockAtom, validSpace } from "../../state/spaces";
import { styledRuns } from "../compose/textStyles";

/** t.co links, @mentions, #hashtags and $cashtags, for text that comes without X's entities. */
// A hashtag needs a letter (a bare year is not one); a cashtag is letters only ($5,000 is not one).
const TOKEN =
  /(https:\/\/t\.co\/\w+)|(^|[^\w@])(@\w{1,15})|(^|[^\w&])(#[\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*|\$[A-Za-z]{1,6}(?![\w]))/gu;

/** An x.com link's path segments and URL; null for another site or no URL at all. */
function xLink(href: string): { readonly path: ReadonlyArray<string>; readonly url: URL } | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  return /^(www\.|mobile\.)?(x|twitter)\.com$/.test(url.hostname)
    ? { path: url.pathname.split("/").filter(Boolean), url }
    : null;
}

const isId = (s: string | undefined): s is string => s !== undefined && /^\d+$/.test(s);

/** X's search filter (`f`) by the tab Xtend's search calls it; Top is both apps' default. */
const SEARCH_TABS = new Map([
  ["live", "latest"],
  ["media", "media"],
  ["user", "people"],
]);
/** A profile's tabs by X's page under x.com/<handle>. */
const PROFILE_TABS = new Map([
  ["with_replies", "replies"],
  ["reposts", "reposts"],
  ["subs", "subs"],
  ["highlights", "highlights"],
  ["articles", "articles"],
  ["media", "media"],
  ["likes", "likes"],
]);
/** A profile's people pages, which Xtend's people screen names as X does. */
const PROFILE_PEOPLE = new Set([
  "followers",
  "following",
  "verified_followers",
  "followers_you_follow",
]);
/** A post's activity tabs by X's page under the post. */
const POST_ACTIVITY = new Map([
  ["quotes", "quotes"],
  ["retweets", "reposts"],
  ["likes", "likes"],
]);
/** x.com's own top-level pages, which no handle can take. */
const RESERVED = new Set([
  "i",
  "home",
  "explore",
  "notifications",
  "messages",
  "settings",
  "compose",
  "search",
  "hashtag",
  "login",
  "logout",
  "signup",
  "tos",
  "privacy",
  "jobs",
  "intent",
  "share",
  "account",
]);

/** A path segment as written, or null when its escapes are broken. */
const decoded = (segment: string) => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
};

/**
 * Where an x.com link opens inside Xtend: every x.com page Xtend draws gets its own screen, on the
 * tab the link names; anything else on x.com, or off it, is null and opens in the browser.
 */
export function xtendRoute(href: string): string | null {
  const link = xLink(href);
  if (link === null) return null;
  const { path, url } = link;
  const [first, second, third] = path;
  if (first === undefined) return null;
  if (first === "i") return underI(path.slice(1), url);
  if (first === "search") {
    const f = SEARCH_TABS.get(url.searchParams.get("f") ?? "");
    const q = `/search?q=${encodeURIComponent(url.searchParams.get("q") ?? "")}`;
    return f === undefined ? q : `${q}&f=${f}`;
  }
  // X's hashtag page is its search for the tag.
  if (first === "hashtag") {
    const tag = second === undefined || third !== undefined ? null : decoded(second);
    return tag === null ? null : `/search?q=${encodeURIComponent(`#${tag}`)}`;
  }
  if (first === "home") return second === undefined ? "/home" : null;
  // Explore's other tabs are picked by X's label once it loaded, which a link does not carry.
  if (first === "explore")
    return second === undefined || (path.length === 3 && second === "tabs" && third === "for_you")
      ? "/explore"
      : null;
  // X has no Verified tab, even for Premium+: /notifications/verified opens All.
  if (first === "notifications") {
    if (third !== undefined) return null;
    if (second === "mentions") return "/notifications?tab=mentions";
    return second === undefined || second === "verified" ? "/notifications" : null;
  }
  if (first === "messages") return second === undefined ? "/chat" : null;
  if (RESERVED.has(first.toLowerCase()) || !/^\w{1,15}$/.test(first)) return null;
  if (second === undefined) return `/u/${first}`;
  // X's Communities page, which X keeps under the account's own handle.
  if (second === "communities")
    return third === "explore" ? "/communities?tab=explore" : "/communities";
  if (second === "status" && isId(third)) return postRoute(third, first, path.slice(3));
  // An X Article's reader, by the post that carries it.
  if (second === "article" && isId(third)) return `/article/${third}?h=${first}`;
  if (third !== undefined) return null;
  if (PROFILE_PEOPLE.has(second)) return `/u/${first}/people?tab=${second}`;
  const tab = PROFILE_TABS.get(second);
  return tab === undefined ? null : `/u/${first}?tab=${tab}`;
}

/**
 * A post by `h`, on its activity tab, analytics or hidden replies when the link names one.
 * Anything else under it (a photo, a video, its edits) opens the post itself.
 */
function postRoute(id: string, h: string, [page, sub, more]: ReadonlyArray<string>) {
  // X's older Quotes page.
  const tab =
    page === "retweets" && sub === "with_comments" && more === undefined
      ? "quotes"
      : sub === undefined && page !== undefined
        ? POST_ACTIVITY.get(page)
        : undefined;
  if (tab !== undefined) return `/post/${id}/activity?h=${h}&tab=${tab}`;
  if (page === "analytics" && sub === undefined) return `/post/${id}/analytics?h=${h}`;
  if (page === "hidden" && sub === undefined) return `/post/${id}/hidden?h=${h}`;
  return `/post/${id}?h=${h}`;
}

/** X's pages under x.com/i/, from the segment after it. */
function underI(path: ReadonlyArray<string>, url: URL): string | null {
  const [page, a, b, ...more] = path;
  switch (page) {
    // A post linked without its author's handle; the post screen asks X by id alone.
    case "status":
      return isId(a) ? `/post/${a}` : null;
    case "web":
      return a === "status" && isId(b) ? `/post/${b}` : null;
    case "connect_people":
      return url.searchParams.get("is_creator_only") === "true"
        ? "/follow?tab=creators"
        : "/follow";
    // A Community on its tab, and X's Communities page. Its other pages (the full Members list)
    // are X's own.
    case "communities": {
      if (a === undefined) return "/communities";
      if (!isId(a)) return null;
      if (b === undefined) return `/communities/${a}`;
      // X's Admin tools list and its General settings; X's other tools stay X's own.
      const rest = more.join("/");
      if (b === "tools" && (rest === "" || rest === "settings"))
        return `/communities/${a}/tools${rest === "" ? "" : "/settings"}`;
      // Its queues: Member requests and Reported posts; the Moderation log stays X's.
      if (b === "moderation" && (rest === "member_requests" || rest === "reported_tweets"))
        return `/communities/${a}/moderation/${rest}`;
      return ["latest", "media", "about"].includes(b) ? `/communities/${a}?tab=${b}` : null;
    }
    // X's news story on the tab its link names; its history is X's own page.
    case "trending": {
      if (!isId(a) || b !== undefined) return null;
      const timeline = url.searchParams.get("timeline");
      return timeline
        ? `/trending/${a}?timeline=${encodeURIComponent(timeline)}`
        : `/trending/${a}`;
    }
    // X's NBA league page by tab.
    case "nba": {
      if (b !== undefined) return null;
      const tab = a === "standings" || a === "players" ? a : "games";
      return a === undefined || ["home", "games", "standings", "players"].includes(a)
        ? `/nba?tab=${tab}`
        : null;
    }
    // A game's own page in a league Xtend draws besides the NBA.
    case "nhl":
    case "mlb":
    case "epl":
    case "nfl":
    case "ncaafb":
      return a === "game" && b !== undefined && /^\d{1,25}$/.test(b) && more.length === 0
        ? `/${page}/game/${b}`
        : null;
    case "lists":
      if (!isId(a) || more.length > 0) return null;
      if (b === undefined) return `/lists/${a}`;
      return b === "members" || b === "followers" ? `/lists/${a}/people?of=${b}` : null;
    case "bookmarks":
      if (a === undefined) return "/bookmarks";
      return isId(a) && b === undefined ? `/bookmarks?folder=${a}` : null;
    // X's inbox and its requests. A conversation opens only for a click on its row in the inbox.
    case "chat":
      if (a === undefined) return "/chat";
      if (a !== "requests" || more.length > 0) return null;
      return b === undefined ? "/chat?tab=requests" : b === "other" ? "/chat?tab=other" : null;
    case "grok":
      return a === undefined ? "/grok" : null;
    default:
      return null;
  }
}

/** The Space an x.com link names (x.com/i/spaces/<id>), which X opens in its dock over the page. */
export function xtendSpace(href: string): string | null {
  const [i, spaces, id] = xLink(href)?.path ?? [];
  return i === "i" && spaces === "spaces" && id !== undefined && validSpace(id) ? id : null;
}

/**
 * Opens a link from inside Xtend as X would: an x.com page Xtend draws in its own screen, a Space
 * in X's dock beside the screen (as its card does), anything else in the browser.
 */
export function useOpenLink() {
  const navigate = useNavigate();
  const setDock = useAtomSet(spaceDockAtom);
  return (href: string) => {
    const space = xtendSpace(href);
    const inside = xtendRoute(href);
    if (space !== null) {
      forgetSpaceRead(space);
      setDock(space);
    } else if (inside !== null) void navigate({ href: inside });
    else window.desktopBridge?.openExternal(href);
  };
}

type Piece =
  | { readonly kind: "text"; readonly text: string; readonly at: number }
  | { readonly kind: "link"; readonly text: string; readonly href: string; readonly at: number };

const xSearch = (q: string) => `https://x.com/search?q=${encodeURIComponent(q)}`;

/** Cuts a post's text where X's entities say: UTF-16 offsets, which are JS string offsets. */
function byEntities(text: string, entities: EngineEntities): ReadonlyArray<Piece> {
  const spans = [
    ...entities.urls.flatMap((u) =>
      u.indices === null ? [] : [{ at: u.indices, text: u.display, href: u.expanded }],
    ),
    ...entities.mentions.map((m) => ({
      at: m.indices,
      text: text.slice(...m.indices),
      href: `https://x.com/${m.handle}`,
    })),
    ...entities.hashtags.map((h) => ({
      at: h.indices,
      text: text.slice(...h.indices),
      href: xSearch(`#${h.tag}`),
    })),
    ...entities.cashtags.map((c) => ({
      at: c.indices,
      text: text.slice(...c.indices),
      href: xSearch(`$${c.tag}`),
    })),
  ]
    // A clamped text ("Show more") ends early; entities past its end are not drawn.
    .filter((e) => e.at[1] <= text.length)
    .toSorted((a, b) => a.at[0] - b.at[0]);
  const out: Array<Piece> = [];
  let last = 0;
  for (const e of spans) {
    if (e.at[0] < last) continue;
    out.push({ kind: "text", text: text.slice(last, e.at[0]), at: last });
    out.push({ kind: "link", text: e.text, href: e.href, at: e.at[0] });
    last = e.at[1];
  }
  out.push({ kind: "text", text: text.slice(last), at: last });
  return out;
}

/** The same, found by pattern, for text X sends without entities (bios, notification lines). */
function byPattern(text: string): ReadonlyArray<Piece> {
  const out: Array<Piece> = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const [whole, tco, lead1 = "", mention, lead2 = "", tag] = m;
    const start = m.index + lead1.length + lead2.length;
    out.push({ kind: "text", text: text.slice(last, start), at: last });
    last = m.index + whole.length;
    const token = tco ?? mention ?? tag ?? "";
    out.push({
      kind: "link",
      text: token,
      at: start,
      href: tco ?? (mention !== undefined ? `https://x.com/${mention.slice(1)}` : xSearch(token)),
    });
  }
  out.push({ kind: "text", text: text.slice(last), at: last });
  return out;
}

/** Text in X's bold and italic where `styles` say; `at` is where it starts in the post. */
export function StyledText({
  text,
  at = 0,
  styles,
}: {
  readonly text: string;
  readonly at?: number;
  readonly styles: ReadonlyArray<TextStyle>;
}) {
  return styledRuns(text, at, styles).map((r) =>
    r.bold ? (
      <b key={r.start}>{r.italic ? <i>{r.text}</i> : r.text}</b>
    ) : r.italic ? (
      <i key={r.start}>{r.text}</i>
    ) : (
      r.text
    ),
  );
}

/**
 * Text as X draws it: links show X's short form and open where they point (x.com ones in Xtend's
 * own screens), mentions open the profile, hashtags and cashtags a search. A post passes X's
 * entities; text without them (a bio) is read by pattern. A long post's bold and italic are
 * drawn on its text, never on a link, as X does.
 */
export function RichText({
  text,
  entities,
  styles = [],
}: {
  readonly text: string;
  readonly entities?: EngineEntities | undefined;
  readonly styles?: ReadonlyArray<TextStyle> | undefined;
}) {
  const openLink = useOpenLink();
  const go = (href: string) => (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    openLink(href);
  };
  const pieces = entities === undefined ? byPattern(text) : byEntities(text, entities);
  return (
    <>
      {pieces.map((p) =>
        p.kind === "text" ? (
          styles.length === 0 ? (
            p.text
          ) : (
            <StyledText key={`t${p.at}`} text={p.text} at={p.at} styles={styles} />
          )
        ) : (
          <a
            key={p.at}
            href={p.href}
            className="text-[#1d9bf0] hover:underline"
            onClick={go(p.href)}
          >
            {p.text}
          </a>
        ),
      )}
    </>
  );
}
