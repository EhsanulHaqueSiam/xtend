// Engine fixtures: recorded or made-up X engine batches that dev replays into the store, so the
// native X screens render in a plain browser. Type imports only: scripts/engine-fixture.ts runs
// this file under Node as is.
import type {
  EngineAccountAnalytics,
  EngineArticle,
  EngineArticleBlock,
  EngineBatch,
  EngineBoxPlayer,
  EngineBroadcastRow,
  EngineCard,
  EngineFootballPlayer,
  EngineCommunity,
  EngineEntities,
  EngineGame,
  EngineNbaMatchupSide,
  EngineList,
  EngineMedia,
  EngineNotification,
  EnginePost,
  EngineSpace,
  EngineSpaceRow,
  EngineSpacePerson,
  EngineSoccerPlayer,
  EngineStatLine,
  EngineTrend,
  EngineUser,
  EngineViewer,
} from "@xtend/contracts";

/** A fixture file's first line: what it holds, the moment its times are from, pages that show it. */
export interface FixtureMeta {
  readonly fixture: string;
  readonly description: string;
  readonly at: string;
  readonly open: ReadonlyArray<string>;
}

export interface Fixture {
  readonly meta: FixtureMeta;
  readonly batches: ReadonlyArray<EngineBatch>;
}

/** One JSON line for the meta, then one per batch. */
export const formatFixture = (fixture: Fixture) =>
  [fixture.meta, ...fixture.batches].map((line) => JSON.stringify(line)).join("\n") + "\n";

type Recorded = Omit<EngineBatch, "communities" | "sections"> &
  Partial<Pick<EngineBatch, "communities" | "sections">>;

export const parseFixture = (raw: string): Fixture => {
  const [meta, ...batches] = raw
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line): unknown => JSON.parse(line));
  if (typeof meta !== "object" || meta === null || !("fixture" in meta))
    throw new Error("an engine fixture starts with its meta line");
  return {
    meta: meta as FixtureMeta,
    // A recording made before the engine read Communities and people sections names none.
    batches: (batches as ReadonlyArray<Recorded>).map((b) => ({
      ...b,
      communities: b.communities ?? [],
      sections: b.sections ?? [],
    })),
  };
};

const shiftIso = (iso: string | null, ms: number) =>
  iso === null ? null : new Date(Date.parse(iso) + ms).toISOString();

/** Moves a batch's times by `ms`, so a fixture recorded days ago reads "2m" now. */
export const shiftBatch = (batch: EngineBatch, ms: number): EngineBatch => ({
  ...batch,
  posts: batch.posts.map((p) => ({
    ...p,
    createdAt: shiftIso(p.createdAt, ms)!,
    poll: p.poll === null ? null : { ...p.poll, endsAt: shiftIso(p.poll.endsAt, ms) },
  })),
  notifications: batch.notifications.map((n) => ({ ...n, at: shiftIso(n.at, ms) })),
});

const svg = (body: string, w: number, h: number) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`)}`;
const hue = (seed: string) => [...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
/** A flat placeholder for a face, a banner or a photo: the seed picks its colour. */
const placeholder = (seed: string, w = 400, h = 400) =>
  svg(
    `<rect width="${w}" height="${h}" fill="hsl(${hue(seed)} 45% 38%)"/><circle cx="${w * 0.7}" cy="${h * 0.35}" r="${Math.min(w, h) * 0.18}" fill="hsl(${(hue(seed) + 40) % 360} 60% 60%)"/>`,
    w,
    h,
  );

// Words a scrub keeps: X's own UI words and English glue. They name nobody.
const KEEP = new Set(
  "a an and are as at be but by for from has have he her his i in is it its me my no not of on or our she so that the their them they this to us was we were what when who will with you your pinned reposted liked replying followed post posts reply replies others more show follow translated original new".split(
    " ",
  ),
);

/**
 * Rebuilds batches from an allowlist of fields, replacing everything that could name a person or
 * a post: ids, handles, names, text, images, links, cursors. Text keeps its length and shape (so
 * entity offsets still hold) with every word swapped for a made-up one. The first batch's viewer
 * becomes @you. A field the contracts add later is dropped until this learns it.
 */
export function scrub(batches: ReadonlyArray<EngineBatch>): ReadonlyArray<EngineBatch> {
  const tables = { id: new Map<string, string>(), str: new Map<string, string>() };
  const words = new Map<string, string>();
  const handles = new Map<string, string>();
  const names = new Map<string, string>();
  const id = (real: string) => {
    let fake = tables.id.get(real);
    if (fake === undefined) tables.id.set(real, (fake = String(900_000_000_000 + tables.id.size)));
    return fake;
  };
  // Opaque X strings (cursors, module ids, timeline ids): only their equality matters.
  const str = (real: string) => {
    let fake = tables.str.get(real);
    if (fake === undefined) tables.str.set(real, (fake = `s${tables.str.size}`));
    return fake;
  };
  const word = (real: string) => {
    if (KEEP.has(real.toLowerCase())) return real;
    let fake = words.get(real);
    if (fake === undefined) words.set(real, (fake = madeUpWord([...real], words.size)));
    return fake;
  };
  const text = (real: string) => real.replace(/[\p{L}\p{N}]+/gu, word);
  // Each person's stand-in number, so their made-up name and handle belong together.
  const numbers = new Map<string, number>();
  const numberOf = (real: string) => {
    const key = real.toLowerCase();
    let n = numbers.get(key);
    if (n === undefined) numbers.set(key, (n = numbers.size));
    return n;
  };
  const handle = (real: string) => {
    const key = real.toLowerCase();
    let fake = handles.get(key);
    if (fake === undefined) handles.set(key, (fake = handleFor(numberOf(real))));
    return fake;
  };
  /** A person's made-up name, numbered by their handle so the two go together. */
  const name = (real: string, ofHandle: string) => {
    let fake = names.get(real);
    if (fake === undefined) names.set(real, (fake = nameFor(numberOf(ofHandle))));
    return fake;
  };
  const viewer = batches.find((b) => b.viewer !== null)?.viewer;
  if (viewer) {
    handles.set(viewer.handle.toLowerCase(), "you");
    if (viewer.name !== null) names.set(viewer.name, "You");
  }

  const entities = (e: EngineEntities, shown: string): EngineEntities => ({
    urls: e.urls.map((u, n) => ({
      url: `https://t.co/${str(u.url)}`,
      expanded: `https://example.com/${n}`,
      display: u.indices === null ? "example.com" : shown.slice(u.indices[0], u.indices[1]),
      indices: u.indices,
    })),
    mentions: e.mentions.map((m) => ({ handle: handle(m.handle), indices: m.indices })),
    hashtags: e.hashtags.map((h) => ({
      tag: shown.slice(h.indices[0] + 1, h.indices[1]),
      indices: h.indices,
    })),
    cashtags: e.cashtags.map((c) => ({
      tag: shown.slice(c.indices[0] + 1, c.indices[1]),
      indices: c.indices,
    })),
  });
  const person = (u: Pick<EngineUser, "userId" | "handle" | "name" | "avatarUrl">) => {
    return {
      userId: id(u.userId),
      handle: handle(u.handle),
      name: name(u.name, u.handle),
      avatarUrl: u.avatarUrl === null ? null : placeholder(id(u.userId)),
    };
  };
  // A video's mp4 names the post; replays show its still.
  const media = (m: EngineMedia, seed: string): EngineMedia => ({
    kind: m.kind === "gif" ? "gif" : "photo",
    url: placeholder(
      seed,
      m.width > 0 ? 600 : 400,
      m.width > 0 ? Math.round((600 * m.height) / m.width) : 300,
    ),
    videoUrl: null,
    width: m.width,
    height: m.height,
    durationMs: null,
    altText: m.altText === null ? null : text(m.altText),
  });
  const card = (c: EngineCard, seed: string): EngineCard => ({
    kind: c.kind,
    url: "https://example.com/",
    title: text(c.title),
    domain: c.domain === null ? null : "example.com",
    description: c.description === null ? null : text(c.description),
    imageUrl: c.imageUrl === null ? null : placeholder(seed, 600, 315),
  });
  const post = (p: EnginePost): EnginePost => {
    const shown = text(p.text);
    const translated = p.translation === null ? null : text(p.translation.text);
    return {
      postId: id(p.postId),
      author: {
        userId: id(p.author.userId),
        handle: handle(p.author.handle),
        name: name(p.author.name, p.author.handle),
        followers: p.author.followers,
        verified: p.author.verified,
        ...(p.author.isProtected === undefined ? {} : { isProtected: p.author.isProtected }),
      },
      text: shown,
      createdAt: p.createdAt,
      isReply: p.isReply,
      isRepost: p.isRepost,
      isPromoted: p.isPromoted,
      hasMedia: p.hasMedia,
      hasLink: p.hasLink,
      metrics: { ...p.metrics },
      avatarUrl: p.avatarUrl === null ? null : placeholder(id(p.author.userId)),
      media: p.media.map((m, n) => media(m, `${id(p.postId)}-${n}`)),
      quotedId: p.quotedId === null ? null : id(p.quotedId),
      replyToId: p.replyToId === null ? null : id(p.replyToId),
      replyingTo: p.replyingTo.map(handle),
      entities: entities(p.entities, shown),
      card: p.card === null ? null : card(p.card, id(p.postId)),
      poll:
        p.poll === null
          ? null
          : {
              ...p.poll,
              choices: p.poll.choices.map((c) => ({ label: text(c.label), votes: c.votes })),
            },
      note: p.note === null ? null : text(p.note),
      context:
        p.context === null
          ? null
          : {
              type: p.context.type,
              text: text(p.context.text),
              handle: p.context.handle === null ? null : handle(p.context.handle),
            },
      liked: p.liked,
      reposted: p.reposted,
      bookmarked: p.bookmarked,
      conversation:
        p.conversation === null ? null : { ...p.conversation, id: str(p.conversation.id) },
      edits: p.edits.map(id),
      editsRemaining: p.editsRemaining,
      editableUntil: p.editableUntil,
      aiGenerated: p.aiGenerated,
      translation:
        p.translation === null || translated === null
          ? null
          : {
              text: translated,
              entities: entities(p.translation.entities, translated),
              from: p.translation.from,
            },
    };
  };
  const user = (u: EngineUser): EngineUser => ({
    ...person(u),
    bannerUrl: u.bannerUrl === null ? null : placeholder(`banner-${id(u.userId)}`, 1500, 500),
    bio: text(u.bio),
    location: u.location === null ? null : text(u.location),
    website: u.website === null ? null : { url: "https://example.com/", display: "example.com" },
    joinedAt: u.joinedAt,
    followers: u.followers,
    following: u.following,
    posts: u.posts,
    verified: u.verified,
    isProtected: u.isProtected,
    youFollow: u.youFollow,
    followsYou: u.followsYou,
    pinnedPostId: u.pinnedPostId === null ? null : id(u.pinnedPostId),
    verifiedType: u.verifiedType,
    avatarShape: u.avatarShape,
    affiliate:
      u.affiliate === null
        ? null
        : {
            name: text(u.affiliate.name),
            badgeUrl: placeholder(`badge-${id(u.userId)}`, 40, 40),
            url: null,
          },
  });
  const notification = (n: EngineNotification): EngineNotification => ({
    id: str(n.id),
    kind: n.kind,
    icon: n.icon,
    text: text(n.text),
    at: n.at,
    users: n.users.map(person),
    postIds: n.postIds.map(id),
  });
  const list = (l: EngineList): EngineList => ({
    listId: id(l.listId),
    name: text(l.name),
    description: text(l.description),
    members: l.members,
    followers: l.followers,
    isPrivate: l.isPrivate,
    bannerUrl: l.bannerUrl === null ? null : placeholder(`list-${id(l.listId)}`, 1500, 500),
    owner: l.owner === null ? null : person(l.owner),
    group: l.group,
    ...(l.following === undefined ? {} : { following: l.following }),
    ...(l.pinned === undefined ? {} : { pinned: l.pinned }),
    ...(l.button === undefined ? {} : { button: l.button }),
  });
  const community = (c: EngineCommunity): EngineCommunity => ({
    communityId: id(c.communityId),
    name: text(c.name),
    description: c.description === null ? null : text(c.description),
    bannerUrl:
      c.bannerUrl === null ? null : placeholder(`community-${id(c.communityId)}`, 1500, 500),
    members: c.members,
    topic: c.topic === null ? null : text(c.topic),
    rules: c.rules?.map((r) => ({ name: text(r.name), description: text(r.description) })) ?? null,
    joinPolicy: c.joinPolicy,
    role: c.role,
  });
  const trend = (t: EngineTrend, n: number): EngineTrend => {
    const shownName = text(t.name);
    const eventId = t.kind === "event" ? /\/i\/events\/(\d+)/.exec(t.url)?.[1] : undefined;
    return {
      ...(eventId === undefined ? {} : { kind: "event" }),
      name: shownName,
      context: t.context === null ? null : text(t.context),
      url:
        eventId === undefined
          ? `https://x.com/search?q=${encodeURIComponent(shownName)}`
          : `https://x.com/i/events/${id(eventId)}`,
      images: t.images.map((_, i) => placeholder(`trend-${n}-${i}`, 120, 120)),
      group: t.group,
    };
  };
  const viewerOf = (v: EngineViewer): EngineViewer => ({
    userId: v.userId === null ? null : id(v.userId),
    handle: handle(v.handle),
    name: v.name === null ? null : name(v.name, v.handle),
    avatarUrl: v.avatarUrl === null ? null : placeholder(v.userId === null ? "you" : id(v.userId)),
  });
  // What a request asked for, in the same disguise as the pages it names.
  const key = (op: string, k: string | null) => {
    if (k === null) return null;
    if (op === "NotificationsTimeline" || op === "CarouselQuery") return k;
    if (op === "UserByScreenName") return handle(k).toLowerCase();
    if (op === "SearchTimeline") {
      const at = k.indexOf(":");
      return `${k.slice(0, at)}:${text(k.slice(at + 1))}`;
    }
    if (op === "TweetDetail") {
      const [focal, mode] = k.split(":");
      return mode === undefined ? id(focal!) : `${id(focal!)}:${mode}`;
    }
    // A List's and a Community's own screens find them by the id in the key, Latest's order kept.
    const prefixed = /^(tag|list|community):([^:]*)(:\w+)?$/.exec(k);
    if (prefixed)
      return `${prefixed[1]}:${prefixed[1] === "tag" ? str(prefixed[2]!) : id(prefixed[2]!)}${prefixed[3] ?? ""}`;
    return /^\d+$/.test(k) ? id(k) : str(k);
  };

  // A Who to follow keeps X's entry prefix, which is how the capture knows one.
  const moduleId = (real: string) => `who-to-follow-${id(real)}`;
  return batches.map((b) => ({
    op: b.op,
    key: key(b.op, b.key),
    cursor: b.cursor === null ? null : str(b.cursor),
    top: b.top === null ? null : str(b.top),
    bottom: b.bottom === null ? null : str(b.bottom),
    posts: b.posts.map(post),
    users: b.users.map(user),
    people: b.people.map(id),
    sections: b.sections.map((s) => ({
      title: text(s.title),
      userIds: s.userIds.map(id),
      link: s.link?.replace(/\d{5,}/g, id) ?? null,
    })),
    order: b.order.map((x) => (b.modules.some((m) => m.id === x) ? moduleId(x) : id(x))),
    modules: b.modules.map((m) => ({
      id: moduleId(m.id),
      title: text(m.title),
      userIds: m.userIds.map(id),
    })),
    trends: b.trends.map(trend),
    notifications: b.notifications.map(notification),
    lists: b.lists.map(list),
    communities: b.communities.map(community),
    homeTabs:
      b.homeTabs === null
        ? null
        : b.homeTabs.map((t) => ({
            id: key("HomeTimeline", t.id) as typeof t.id,
            label: text(t.label),
          })),
    exploreTabs:
      b.exploreTabs === null
        ? null
        : b.exploreTabs.map((t) => ({ id: t.id, label: t.label, timelineId: str(t.timelineId) })),
    viewer: b.viewer === null ? null : viewerOf(b.viewer),
  }));
}

const SYLLABLES = "ka lo mi re su ta ve no di pa ru se lin mor tal ven sa ri bo ne".split(" ");
/** A made-up word as long as the real one (UTF-16 units), its case and digits in the same places. */
function madeUpWord(real: ReadonlyArray<string>, n: number) {
  let pool = "";
  for (let i = n; pool.length < 64; i = Math.floor(i / 7) + pool.length + 3)
    pool += SYLLABLES[i % SYLLABLES.length];
  let at = 0;
  return real
    .map((ch) => {
      const units = ch.length;
      if (/\p{N}/u.test(ch)) return String((n + at++) % 10).repeat(units);
      const fake = pool.slice(at, at + units);
      at += units;
      return ch === ch.toUpperCase() && ch !== ch.toLowerCase() ? fake.toUpperCase() : fake;
    })
    .join("");
}

const FIRST = "Mira Sam Noor Theo Ines Ravi Lena Kofi Yuki Omar Ada Jonas".split(" ");
const LAST = "Okafor Lind Haddad Brandt Silva Mehta Varga Mensah Sato Farouk Quinn Berg".split(" ");
const nameFor = (n: number) => `${FIRST[n % FIRST.length]} ${LAST[(n * 5 + 3) % LAST.length]}`;
const handleFor = (n: number) =>
  `${FIRST[n % FIRST.length]!.toLowerCase()}_${LAST[(n * 5 + 3) % LAST.length]!.toLowerCase()}${n >= FIRST.length ? n : ""}`;

// Made-up fixtures, so every native X screen has something to draw before anyone records.
const SYNTH_AT = "2026-11-01T12:00:00.000Z";
/** The made-up live Space a post's card opens. */
export const LIVE_SPACE = "900000700001";
/** The user's own made-up recorded Space, and one they scheduled. */
export const RECORDED_SPACE = "900000700003";
const SCHEDULED_SPACE = "900000700004";

/** `n` made-up Spaces the user hosted before `before`, a week apart, numbered from `from`. */
export const earlierSpaces = (
  before: Pick<EngineSpaceRow, "startedAt" | "endedAt">,
  from: number,
  n: number,
): Array<EngineSpaceRow> =>
  Array.from({ length: n }, (_, i) => {
    const weeks = (from + i) * 7 * 86_400_000;
    const at = (iso: string | null) =>
      iso === null ? null : new Date(Date.parse(iso) - weeks).toISOString();
    return {
      spaceId: `90000071${String(from + i).padStart(4, "0")}`,
      title: `Earlier Space ${from + i}`,
      state: "Ended",
      startedAt: at(before.startedAt),
      endedAt: at(before.endedAt),
      scheduledStart: null,
      listening: 40 + from + i,
      replays: null,
      recorded: false,
      speakers: 1,
    };
  });

/** `n` made-up broadcasts the user ran before `before`, a week apart, numbered from `from`. */
export const earlierBroadcasts = (
  before: Pick<EngineBroadcastRow, "startedAt" | "endedAt">,
  from: number,
  n: number,
): Array<EngineBroadcastRow> =>
  Array.from({ length: n }, (_, i) => {
    const weeks = (from + i) * 7 * 86_400_000;
    const at = (iso: string | null) =>
      iso === null ? null : new Date(Date.parse(iso) - weeks).toISOString();
    return {
      broadcastId: `90000081${String(from + i).padStart(4, "0")}`,
      title: `Earlier broadcast ${from + i}`,
      state: "Ended",
      startedAt: at(before.startedAt),
      endedAt: at(before.endedAt),
      scheduledStart: null,
      imageUrl: null,
      views: 60 + from + i,
      viewers: 20 + from + i,
      minutesWatched: 120 + from + i,
    };
  });

/** A made-up Space X answers with no Space, as for one ended and removed. */
export const GONE_SPACE = "900000700007";
/** Someone's made-up scheduled Space, whose page offers Set reminder. */
export const UPCOMING_SPACE = "900000700008";
/** The user's own made-up ended broadcast, with X's numbers for it. */
export const ENDED_BROADCAST = "900000800001";
/** The made-up news story the first Today's News row opens. */
const STORY_ID = "900000600001";
export const EXPLORE_EVENT = {
  kind: "event",
  name: "The night sky this week",
  context: "Science",
  url: "https://x.com/i/events/900000600002",
  images: [],
  group: null,
} satisfies EngineTrend;
/** One team's made-up standing, the rest of X's columns filled in from its record. */
const standing = (
  n: string,
  abbreviation: string,
  name: string,
  wins: number,
  losses: number,
  gamesBack: number,
) => ({
  teamId: String(900_000_700_000 + Number(n)),
  abbreviation,
  name,
  wins,
  losses,
  gamesBack,
  home: { wins: Math.ceil(wins / 2), losses: Math.floor(losses / 2) },
  road: { wins: Math.floor(wins / 2), losses: Math.ceil(losses / 2) },
  division: { wins: 6, losses: 2 },
  conference: { wins: 18, losses: 9 },
  pointsFor: 112.4,
  pointsAgainst: 108.9,
  pointDiff: 3.5,
  streak: "W2",
  lastTen: { wins: 7, losses: 3 },
});
const ago = (minutes: number) => new Date(Date.parse(SYNTH_AT) - minutes * 60_000).toISOString();
const NO_ENTITIES: EngineEntities = { urls: [], mentions: [], hashtags: [], cashtags: [] };

const person = (n: number, extra: Partial<EngineUser> = {}): EngineUser => {
  const userId = String(800_000_000_000 + n);
  return {
    userId,
    handle: handleFor(n),
    name: nameFor(n),
    avatarUrl: placeholder(userId),
    bannerUrl: placeholder(`banner-${userId}`, 1500, 500),
    bio: "Building small tools for people who write on the internet. Shipping every week.",
    location: "Lisbon",
    website: { url: "https://example.com/", display: "example.com" },
    joinedAt: "2019-03-01T00:00:00.000Z",
    followers: [48_200, 1_204, 312_000, 9_870, 640, 25_500][n % 6]!,
    following: [512, 301, 88, 1_204, 230, 701][n % 6]!,
    posts: [12_400, 870, 31_000, 4_100, 96, 2_300][n % 6]!,
    verified: n % 3 !== 1,
    isProtected: false,
    youFollow: n % 2 === 0,
    followsYou: n % 4 === 0,
    pinnedPostId: null,
    verifiedType: n === 2 ? "Business" : null,
    avatarShape: n === 2 ? "Square" : "Circle",
    affiliate: null,
    ...extra,
  };
};
const PEOPLE = Array.from({ length: 8 }, (_, n) => person(n));
const VIEWER: EngineViewer = {
  userId: "800000000099",
  handle: "you",
  name: "You",
  avatarUrl: placeholder("800000000099"),
};

let synthId = 0;
const say = (
  n: number,
  text: string,
  minutes: number,
  extra: Partial<EnginePost> = {},
): EnginePost => {
  const author = PEOPLE[n % PEOPLE.length]!;
  const views = 1_000 + ((n * 7_919 + minutes * 131) % 90_000);
  return {
    postId: String(700_000_000_000 + ++synthId),
    author: {
      userId: author.userId,
      handle: author.handle,
      name: author.name,
      followers: author.followers,
      verified: author.verified,
    },
    text,
    createdAt: ago(minutes),
    isReply: false,
    isRepost: false,
    isPromoted: false,
    hasMedia: false,
    hasLink: false,
    metrics: {
      views,
      likes: Math.round(views / 40),
      reposts: Math.round(views / 400),
      replies: Math.round(views / 300),
      quotes: Math.round(views / 2_000),
      bookmarks: Math.round(views / 250),
    },
    avatarUrl: author.avatarUrl,
    media: [],
    quotedId: null,
    replyToId: null,
    replyingTo: [],
    entities: NO_ENTITIES,
    card: null,
    poll: null,
    note: null,
    context: null,
    liked: false,
    reposted: false,
    bookmarked: false,
    conversation: null,
    edits: [],
    editsRemaining: null,
    editableUntil: null,
    aiGenerated: false,
    translation: null,
    ...extra,
  };
};
const photo = (seed: string): EngineMedia => ({
  kind: "photo",
  url: placeholder(seed, 1200, 675),
  videoUrl: null,
  width: 1200,
  height: 675,
  durationMs: null,
  altText: "A placeholder photo",
});
/** Calls that answer one thing, not a timeline: X sends them without page cursors. */
const UNPAGED = new Set([
  "Viewer",
  "GetUserClaims",
  "BookmarkFoldersSlice",
  "UserByScreenName",
  "ListByRestId",
  "CarouselQuery",
  "CommunityQuery",
  "CommunitiesFetchOneQuery",
  // X's About ends its timeline after the moderators, with no cursors.
  "CommunityAboutTimeline",
  "TweetResultByRestId",
  "AudioSpaceById",
  "LiveChatReplay",
  "spacesOverviewProviderQuery",
  "spacesDetailsProviderQuery",
  "liveOverviewProviderQuery",
  "liveDetailsQuery",
  "liveDetailsTimeSeriesQuery",
]);
/** A batch with the parts every response shares empty. */
const batch = (
  op: string,
  key: string | null,
  posts: ReadonlyArray<EnginePost>,
  extra: Partial<EngineBatch> = {},
): EngineBatch => ({
  op,
  key,
  cursor: null,
  top: UNPAGED.has(op) ? null : `top-${op}-${key ?? ""}`,
  bottom: UNPAGED.has(op) ? null : `bottom-${op}-${key ?? ""}`,
  posts,
  users: [],
  people: [],
  sections: [],
  order: posts.map((p) => p.postId),
  modules: [],
  trends: [],
  notifications: [],
  lists: [],
  communities: [],
  homeTabs: null,
  exploreTabs: null,
  viewer: null,
  ...extra,
});
const mention = (text: string, handleName: string): EngineEntities => {
  const at = text.indexOf(`@${handleName}`);
  return {
    ...NO_ENTITIES,
    mentions: [{ handle: handleName, indices: [at, at + handleName.length + 1] }],
  };
};

/** Every made-up fixture by name. Deterministic: the same files every run. */
export function synth(): Readonly<Record<string, Fixture>> {
  synthId = 0;
  const meta = (
    fixture: string,
    description: string,
    open: ReadonlyArray<string>,
  ): FixtureMeta => ({
    fixture,
    description,
    at: SYNTH_AT,
    open,
  });

  const quoted = say(
    3,
    "Shipped: drafts now keep their place in the queue when you edit them.",
    300,
  );
  const thread = [
    say(
      1,
      "Week 6 of building in public. Revenue is flat, retention is up. Thread on what changed:",
      50,
      {
        conversation: { id: "conv-1", index: 0, size: 2 },
      },
    ),
    say(1, "1/ We cut onboarding from 7 steps to 2. Activation went from 31% to 54%.", 49, {
      conversation: { id: "conv-1", index: 1, size: 2 },
      isReply: true,
    }),
  ];
  thread[1] = { ...thread[1]!, replyToId: thread[0]!.postId, replyingTo: [PEOPLE[1]!.handle] };
  const following = [
    say(0, "The best growth hack is still answering every reply for the first year.", 2),
    say(2, "Our changelog is the most read page on the site. Write it like a letter.", 9, {
      media: [photo("changelog")],
      hasMedia: true,
    }),
    ...thread,
    say(4, "What should we build next?", 70, {
      poll: {
        choices: [
          { label: "Scheduling", votes: 412 },
          { label: "Analytics", votes: 288 },
          { label: "Team seats", votes: 97 },
        ],
        endsAt: new Date(Date.parse(SYNTH_AT) + 2 * 86_400_000).toISOString(),
        final: false,
        voted: null,
      },
    }),
    say(5, "This is the clearest explanation of rate limits I have read.", 95, {
      hasLink: true,
      // X draws the link as the card, so its t.co has no place in the shown text.
      entities: {
        ...NO_ENTITIES,
        urls: [
          {
            url: "https://t.co/s1",
            expanded: "https://example.com/rate-limits",
            display: "example.com/rate-limits",
            indices: null,
          },
        ],
      },
      card: {
        kind: "link",
        url: "https://example.com/rate-limits",
        title: "Rate limits, explained with a coffee shop",
        domain: "example.com",
        description: "Why your client gets a 429, and how to back off without losing data.",
        imageUrl: placeholder("card-rate-limits", 1200, 628),
      },
    }),
    say(6, "This, but for every SaaS settings page.", 130, { quotedId: quoted.postId }),
    quoted,
    say(0, "Shipping a redesign tomorrow. Nervous and excited.", 180, {
      context: { type: "Retweet", text: `${PEOPLE[2]!.name} reposted`, handle: PEOPLE[2]!.handle },
    }),
    say(
      7,
      "Hot take: dark mode should be the default for developer tools. Reply with your counterexample.",
      240,
      {
        liked: true,
        note: "Readers added context: several surveys show a split preference among developers.",
      },
    ),
  ];
  const forYou = [
    say(3, "Ten years of indie hacking, compressed into one rule: charge from day one.", 15, {
      media: [photo("indie-1"), photo("indie-2")],
      hasMedia: true,
    }),
    say(5, "We grew to 10k users without ads. Here is the whole playbook, no paywall.", 33),
    say(
      2,
      "Launching on Product Hunt next Tuesday. Any tips from people who did it this year?",
      61,
      {
        aiGenerated: true,
        media: [photo("launch")],
        hasMedia: true,
      },
    ),
    // A Premium author's long post: bold and italic as X's richtext_tags carry them.
    say(6, "Reminder: your landing page headline is doing 80% of the work.", 140, {
      bookmarked: true,
      styles: [
        { start: 15, end: 36, style: "Bold" },
        { start: 46, end: 61, style: "Italic" },
      ],
    }),
    say(4, "লঞ্চের আগে তিনটি জিনিস পরীক্ষা করুন।", 200, {
      translation: { text: "Test three things before launch.", entities: NO_ENTITIES, from: "bn" },
    }),
  ];
  // People the account does not follow yet, apart from the authors.
  const suggest = [8, 9, 10].map((n) => person(n, { youFollow: false, followsYou: false }));
  const whoToFollow = {
    id: "who-to-follow-700000000900",
    title: "Who to follow",
    userIds: suggest.map((u) => u.userId),
  };
  // X serves ads in Following too, from accounts the user does not follow. Built apart from `say`
  // so every other fixture keeps its ids.
  const ad: EnginePost = {
    ...forYou[1]!,
    postId: "700000000990",
    author: {
      userId: suggest[0]!.userId,
      handle: suggest[0]!.handle,
      name: suggest[0]!.name,
      followers: suggest[0]!.followers,
      verified: suggest[0]!.verified,
    },
    avatarUrl: suggest[0]!.avatarUrl,
    text: "One dashboard for every deploy. Try it free for 14 days.",
    createdAt: ago(50),
    isPromoted: true,
  };
  const home: Fixture = {
    meta: meta(
      "home",
      "Home: Following (text, photo, a thread, an ad, a poll, a link card, a quote, a repost, a note) and For you with Who to follow",
      ["/home?feed=following", "/home?feed=forYou"],
    ),
    batches: [
      batch("Viewer", null, [], { viewer: VIEWER }),
      batch("HomeLatestTimeline", null, following.toSpliced(4, 0, ad), {
        users: [...PEOPLE, suggest[0]!],
      }),
      batch("HomeTimeline", null, forYou, {
        users: [...PEOPLE, ...suggest],
        people: suggest.map((u) => u.userId),
        // X puts its Who to follow a few posts down For you.
        order: forYou.map((p) => p.postId).toSpliced(2, 0, whoToFollow.id),
        modules: [whoToFollow],
      }),
    ],
  };

  const focal = say(
    2,
    "We just open sourced our design system. 2 years of work, MIT licensed.",
    45,
    {
      media: [photo("design-system")],
      hasMedia: true,
    },
  );
  // X moves the handle a reply starts with out of its text, into "Replying to".
  const reply = (n: number, text: string, minutes: number) =>
    say(n, text, minutes, {
      isReply: true,
      replyToId: focal.postId,
      replyingTo: [focal.author.handle],
    });
  const replies = [
    reply(0, "This is incredibly generous. Starring it now.", 40),
    reply(4, "How do you handle theming across products?", 38),
    reply(5, "Docs are beautiful. What did you use to build them?", 31),
    reply(7, "Finally a design system with real accessibility notes.", 22),
  ];
  const post: Fixture = {
    meta: meta("post", "A post page: the focal post with a photo and four replies", [
      `/post/${focal.postId}?h=${focal.author.handle}`,
    ]),
    // X's thread with more behind its button; one page, so no cursor to scroll for more.
    batches: [
      batch("TweetDetail", focal.postId, [focal, ...replies], {
        users: PEOPLE.map((user) =>
          user.userId === focal.author.userId ? { ...user, offersSubscriptions: true } : user,
        ),
        bottom: null,
        replyMore: [{ cursor: "show-more-replies", label: "Show more replies" }],
      }),
    ],
  };

  // An X Article: its post carries the card, X's reader page the body. Built apart from `say` so
  // every other fixture keeps its ids.
  const writer = PEOPLE[3]!;
  const essay: EnginePost = {
    ...following[0]!,
    postId: "700000000980",
    author: {
      userId: writer.userId,
      handle: writer.handle,
      name: writer.name,
      followers: writer.followers,
      verified: writer.verified,
    },
    avatarUrl: writer.avatarUrl,
    text: "",
    createdAt: ago(400),
    card: {
      kind: "article",
      url: "https://x.com/i/article/600000000201",
      title: "How we priced our first plan",
      domain: null,
      description: "Three experiments, one spreadsheet, and the number we landed on.",
      imageUrl: placeholder("article-cover", 1500, 600),
    },
  };
  const para = (key: string, type: string, text: string, extra: Partial<EngineArticleBlock> = {}) =>
    ({
      key,
      type,
      text,
      styles: [],
      links: [],
      images: [],
      markdown: null,
      ...extra,
    }) satisfies EngineArticleBlock;
  const body: EngineArticle = {
    postId: essay.postId,
    blocks: [
      para(
        "a",
        "unstyled",
        "We changed our price four times in a year. Each change taught us one thing.",
        {
          styles: [{ offset: 48, length: 6, style: "Italic" }],
        },
      ),
      para("b", "header-two", "What we tried"),
      para("c", "unordered-list-item", "A free plan with a usage cap", {
        styles: [{ offset: 2, length: 9, style: "Bold" }],
      }),
      para("d", "unordered-list-item", "One paid plan at $19"),
      para("e", "unordered-list-item", "Annual billing with two months off"),
      para("f", "atomic", " ", {
        images: [{ url: placeholder("article-chart", 1200, 675), width: 1200, height: 675 }],
      }),
      para("g", "blockquote", "Charge from day one. The users who pay tell you what matters."),
      para("h", "header-two", "The numbers"),
      para("i", "atomic", " ", {
        markdown:
          "| Plan | Price | Signups |\n| --- | --- | --- |\n| Free | $0 | 412 |\n| Pro | $19 | 97 |",
      }),
      para("j", "ordered-list-item", "Price for the user you want"),
      para("k", "ordered-list-item", "Raise it before it feels comfortable"),
      para("l", "atomic", " ", { markdown: "```ts\nconst price = 19;\n```" }),
      para("m", "unstyled", "The full spreadsheet is on our blog.", {
        links: [{ offset: 27, length: 8, url: "https://example.com/pricing" }],
      }),
    ],
  };
  const article: Fixture = {
    meta: meta(
      "article",
      "An X Article: cover, title, the author row, and a body with every kind of block",
      [`/article/${essay.postId}?h=${essay.author.handle}`],
    ),
    batches: [
      batch("TweetResultByRestId", null, [essay], { users: PEOPLE, order: [], articles: [body] }),
    ],
  };

  const profileUser: EngineUser = {
    ...PEOPLE[0]!,
    offersSubscriptions: true,
    canMessage: true,
    profileDetails: {
      category: "Writer",
      birthday: { month: 6, day: 12, year: 1994, visibility: "Public", yearVisibility: "Self" },
    },
  };
  const pinned = say(
    0,
    "Start here: everything I learned growing an account from zero to 48k.",
    9_000,
    {
      context: { type: "Pin", text: "Pinned", handle: null },
    },
  );
  const own = [pinned, ...following.filter((p) => p.author.userId === profileUser.userId)];
  const profile: Fixture = {
    meta: meta(
      "profile",
      `@${profileUser.handle}'s profile: header, pinned post, posts, and X's About this account`,
      [`/u/${profileUser.handle}`, `/u/${profileUser.handle}/about`],
    ),
    batches: [
      batch("UserByScreenName", profileUser.handle, [], {
        users: [{ ...profileUser, pinnedPostId: pinned.postId }],
      }),
      batch("UserTweets", profileUser.userId, own, { users: PEOPLE }),
      batch("FriendsFollowingList", profileUser.userId, [], {
        top: null,
        bottom: null,
        knownFollowers: 5,
        knownFollowerPreview: PEOPLE.slice(3, 6).map(({ userId, handle, name, avatarUrl }) => ({
          userId,
          handle,
          name,
          avatarUrl,
        })),
      }),
      batch("AboutAccountQuery", profileUser.handle, [], {
        top: null,
        bottom: null,
        about: {
          userId: profileUser.userId,
          handle: profileUser.handle,
          name: profileUser.name,
          avatarUrl: profileUser.avatarUrl,
          avatarShape: profileUser.avatarShape,
          verified: profileUser.verified,
          verifiedType: profileUser.verifiedType,
          joinedAt: profileUser.joinedAt,
          joinedIn: "Portugal",
          joinedInAccurate: true,
          basedIn: "Portugal",
          basedInAccurate: false,
          verifiedSince: "2023-04-01T00:00:00.000Z",
          idVerified: true,
          affiliate: { handle: PEOPLE[2]!.handle, badgeUrl: PEOPLE[2]!.avatarUrl },
          usernameChanges: { count: 2, lastAt: "2024-08-01T00:00:00.000Z" },
          connectedVia: "Portugal App Store",
        },
      }),
    ],
  };

  const event = (
    n: number,
    icon: string,
    text: string,
    who: ReadonlyArray<number>,
    postIds: ReadonlyArray<string>,
    minutes: number,
  ): EngineNotification => ({
    id: `n-${n}`,
    kind: "event",
    icon,
    text,
    at: ago(minutes),
    users: who.map((i) => {
      const u = PEOPLE[i]!;
      return { userId: u.userId, handle: u.handle, name: u.name, avatarUrl: u.avatarUrl };
    }),
    postIds,
  });
  const mine = say(0, "Small wins: our onboarding email now gets a 41% reply rate.", 600);
  const mentionText = `@you this is the kind of tool I was looking for`;
  const mentionPost = say(5, mentionText, 12, { entities: mention(mentionText, "you") });
  const notifications: Fixture = {
    meta: meta(
      "notifications",
      "Notifications: likes, reposts and follows grouped with faces, and a mention",
      ["/notifications", "/notifications?tab=mentions"],
    ),
    batches: [
      // The mention is the page's one post entry; the liked and reposted post rides in its events.
      batch("NotificationsTimeline", "All", [mentionPost, mine], {
        users: PEOPLE,
        order: [mentionPost.postId],
        notifications: [
          {
            id: `post-${mentionPost.postId}`,
            kind: "post",
            icon: "",
            text: "",
            at: null,
            users: [],
            postIds: [mentionPost.postId],
          },
          event(
            1,
            "heart_icon",
            `${PEOPLE[1]!.name} and 3 others liked your post`,
            [1, 2, 3, 4],
            [mine.postId],
            20,
          ),
          event(2, "person_icon", `${PEOPLE[6]!.name} followed you`, [6], [], 75),
          event(
            3,
            "retweet_icon",
            `${PEOPLE[3]!.name} reposted your post`,
            [3],
            [mine.postId],
            140,
          ),
        ],
      }),
      batch("NotificationsTimeline", "Mentions", [mentionPost], {
        users: PEOPLE,
        notifications: [
          {
            id: `post-${mentionPost.postId}`,
            kind: "post",
            icon: "",
            text: "",
            at: null,
            users: [],
            postIds: [mentionPost.postId],
          },
        ],
      }),
    ],
  };

  const saved = [forYou[3]!, following[4]!, focal].map((p) => ({ ...p, bookmarked: true }));
  // A Premium account's folders (X's claim for them first): one with two posts, one empty.
  const folders = [
    { folderId: "800000000001", name: "Reading list", imageUrl: placeholder("reading", 96, 96) },
    { folderId: "800000000002", name: "Launch ideas", imageUrl: null },
  ];
  const bookmarks: Fixture = {
    meta: meta("bookmarks", "Bookmarks: three saved posts, and two folders (Premium)", [
      "/bookmarks",
      `/bookmarks?folder=${folders[0]!.folderId}`,
    ]),
    batches: [
      batch("Bookmarks", "bookmarks", saved, { users: PEOPLE }),
      batch("GetUserClaims", null, [], {
        claims: ["subscriptions_feature_1002", "subscriptions_feature_account_analytics"],
      }),
      batch("BookmarkFoldersSlice", null, [], { bookmarkFolders: { kind: "list", folders } }),
      batch("BookmarkFolderTimeline", folders[0]!.folderId, [saved[0]!, saved[2]!], {
        users: PEOPLE,
      }),
      batch("BookmarkFolderTimeline", folders[1]!.folderId, []),
    ],
  };

  const tabs = [
    { id: "for_you", label: "For you", timelineId: "explore-for-you" },
    { id: "trending", label: "Trending", timelineId: "explore-trending" },
    { id: "news", label: "News", timelineId: "explore-news" },
  ];
  // X's For you opens with Today's News, then trends on their own.
  const trends: ReadonlyArray<EngineTrend> = [
    {
      name: "A new open source license for AI models",
      context: "2 hours ago · News · 3.1K posts",
      // A news story opens X's story page.
      url: `https://x.com/i/trending/${STORY_ID}`,
      images: [PEOPLE[2]!.avatarUrl!, PEOPLE[4]!.avatarUrl!],
      group: "Today's News",
    },
    {
      name: "Indie founders share their 2026 numbers",
      context: "5 hours ago · Business · 980 posts",
      url: "https://x.com/search?q=indie",
      images: [PEOPLE[0]!.avatarUrl!],
      group: "Today's News",
    },
    {
      name: "#BuildInPublic",
      context: "Trending in Technology",
      url: "https://x.com/search?q=%23BuildInPublic",
      images: [],
      group: null,
    },
    {
      name: "Design systems",
      context: "Technology · 12.4K posts",
      url: "https://x.com/search?q=Design%20systems",
      images: [],
      group: null,
    },
    EXPLORE_EVENT,
  ];
  // Then Who to follow, and Posts For You: the start of the feed X pages in as it scrolls.
  const recommended = [forYou[1]!, following[0]!, following[1]!, forYou[3]!];
  const exploreModules = [
    { id: "who-to-follow-700000000901", title: "Who to follow", userIds: whoToFollow.userIds },
    { id: `tweet-${recommended[0]!.postId}`, title: "Posts For You", userIds: [] },
  ];
  const explore: Fixture = {
    meta: meta(
      "explore",
      "Explore: For you with Today's News, trends, Who to follow and Posts For You",
      ["/explore", "/explore?tab=explore-trending"],
    ),
    batches: [
      batch("ExplorePage", "explore-for-you", recommended, {
        trends,
        exploreTabs: tabs,
        users: [...PEOPLE, ...suggest],
        people: whoToFollow.userIds,
        order: [...exploreModules.map((m) => m.id), ...recommended.map((p) => p.postId)],
        modules: exploreModules,
      }),
      batch("GenericTimelineById", "explore-trending", [], {
        trends: Array.from({ length: 30 }, (_, index) => {
          const name = `#${index + 1}: ${recommended[index % recommended.length]!.text.split(" ").slice(0, 4).join(" ")}`;
          return {
            name,
            context: "Trending",
            url: `https://x.com/search?q=${encodeURIComponent(name)}`,
            images: [],
            group: null,
          };
        }),
      }),
    ],
  };

  const owned: EngineList = {
    listId: "600000000001",
    name: "Indie founders",
    description: "People building profitable small software companies.",
    members: 42,
    followers: 1_310,
    isPrivate: false,
    bannerUrl: placeholder("list-indie", 1500, 500),
    owner: {
      userId: VIEWER.userId!,
      handle: VIEWER.handle,
      name: VIEWER.name!,
      avatarUrl: VIEWER.avatarUrl,
    },
    group: "Your Lists",
    // Pinned to Home, as Home's tabs list it.
    following: false,
    pinned: true,
  };
  const discover: EngineList = {
    ...owned,
    listId: "600000000002",
    name: "Design engineers",
    description: "Designers who ship code.",
    members: 118,
    followers: 30_553,
    owner: {
      userId: PEOPLE[2]!.userId,
      handle: PEOPLE[2]!.handle,
      name: PEOPLE[2]!.name,
      avatarUrl: PEOPLE[2]!.avatarUrl,
    },
    group: "Discover new Lists",
    pinned: false,
    button: "follow",
  };
  const lists: Fixture = {
    meta: meta("lists", "Lists: your List and one to discover, and the List's own timeline", [
      "/lists",
      `/lists/${owned.listId}`,
    ]),
    batches: [
      batch("ListsManagementPageTimeline", null, [], {
        lists: [discover, { ...owned, button: "pin" }],
      }),
      // A List's own page names no section it sits in.
      batch("ListByRestId", `list:${owned.listId}`, [], { lists: [{ ...owned, group: null }] }),
      batch("ListLatestTweetsTimeline", `list:${owned.listId}`, forYou.slice(0, 3), {
        users: PEOPLE,
      }),
    ],
  };

  const query = "design system";
  const search: Fixture = {
    meta: meta("search", `Search "${query}": Top posts, People, Media and Lists`, [
      `/search?q=${encodeURIComponent(query)}&f=top`,
      `/search?q=${encodeURIComponent(query)}&f=people`,
      `/search?q=${encodeURIComponent(query)}&f=media`,
      `/search?q=${encodeURIComponent(query)}&f=lists`,
    ]),
    batches: [
      batch("SearchTimeline", `Top:${query}`, [focal, ...forYou.slice(0, 3)], { users: PEOPLE }),
      batch("SearchTimeline", `People:${query}`, [], {
        users: PEOPLE,
        people: PEOPLE.slice(0, 5).map((u) => u.userId),
      }),
      batch(
        "SearchTimeline",
        `Media:${query}`,
        [...new Map([focal, ...following, ...forYou].map((p) => [p.postId, p])).values()].filter(
          (p) => p.hasMedia,
        ),
        { users: PEOPLE },
      ),
      // Search results name no section a List sits in.
      batch("SearchTimeline", `Lists:${query}`, [], {
        lists: [discover, owned].map((l) => ({ ...l, group: null })),
      }),
    ],
  };

  const connect = (tab: "who" | "creators", people: ReadonlyArray<EngineUser>) =>
    batch("ConnectTabTimeline", `connect:${tab}`, [], {
      users: people,
      people: people.map((u) => u.userId),
    });
  // X suggests people the account does not follow yet.
  const suggested = PEOPLE.map((u) => ({ ...u, youFollow: false }));
  const follow: Fixture = {
    meta: meta("follow", "Follow: Who to follow with Follow, Creators for you with Subscribe", [
      "/follow",
      "/follow?tab=creators",
    ]),
    batches: [connect("who", suggested), connect("creators", suggested.slice(2, 6))],
  };

  // Two Communities the user is in (the carousel), an open one and one that asks first (Explore).
  const rules = [
    { name: "Be kind", description: "Argue with ideas, not people." },
    { name: "Stay on topic", description: "Posts about building and selling software." },
    { name: "No spam", description: "Promote your work once a week at most." },
  ];
  const community = (
    n: number,
    name: string,
    extra: Partial<EngineCommunity>,
  ): EngineCommunity => ({
    communityId: String(600_000_000_100 + n),
    name,
    description: "Founders sharing what worked, what did not, and the numbers.",
    bannerUrl: placeholder(`community-${n}`, 1500, 500),
    members: [12_400, 3_310, 845, 52_000][n % 4]!,
    topic: "Makers and tools",
    rules,
    joinPolicy: "Open",
    role: "Member",
    ...extra,
  });
  const joined = [community(1, "Indie hackers", {}), community(2, "Design engineers", {})];
  const open = community(3, "Bootstrapped SaaS", { role: "NonMember" });
  const asks = community(4, "Founder therapy", {
    role: "NonMember",
    joinPolicy: "RestrictedJoinRequestsRequireModeratorApproval",
  });
  const labelled = (c: EngineCommunity, posts: ReadonlyArray<EnginePost>) =>
    posts.map((p) => ({ ...p, context: { type: "Community", text: c.name, handle: null } }));
  // A tile names only the Community and its banner; its card and its own page say the rest.
  const tile = (c: EngineCommunity): EngineCommunity => ({
    ...c,
    description: null,
    members: null,
    topic: null,
    rules: null,
    joinPolicy: null,
    role: null,
  });
  const inOpen = [
    say(4, "Crossed $10k MRR this morning. No ads, no funding, eighteen months.", 25),
    say(6, "Annual plans paid for our first hire. Offer them earlier than you think.", 70, {
      media: [photo("community-chart")],
      hasMedia: true,
    }),
    say(1, "What is everyone using for invoicing these days?", 140),
  ];
  // X's search of Communities: what it finds names each one's banner, members and topic only.
  const searched = (c: EngineCommunity): EngineCommunity => ({
    ...c,
    description: null,
    rules: null,
    joinPolicy: null,
    role: null,
  });
  const fromCommunities = [
    ...labelled(open, inOpen.slice(0, 2)),
    ...labelled(asks, following.slice(0, 1)),
  ];
  const communities: Fixture = {
    meta: meta(
      "communities",
      "Communities: the hub's Home, Explore and search, a Community's tabs, Join and Ask to join",
      [
        "/communities",
        "/communities?tab=explore",
        "/communities?q=founders",
        "/communities?q=founders&tab=top",
        `/communities/${open.communityId}`,
      ],
    ),
    batches: [
      batch("CarouselQuery", "communities:mine", [], { communities: joined.map(tile) }),
      batch(
        "CommunitiesRankedTimeline",
        null,
        [...labelled(joined[0]!, forYou.slice(0, 2)), ...labelled(joined[1]!, forYou.slice(2, 3))],
        { users: PEOPLE },
      ),
      batch(
        "CommunitiesExploreTimeline",
        null,
        [...labelled(open, inOpen.slice(0, 2)), ...labelled(asks, following.slice(0, 1))],
        { users: PEOPLE },
      ),
      ...[...joined, open, asks].map((c) =>
        batch("CommunitiesFetchOneQuery", `community:${c.communityId}`, [], { communities: [c] }),
      ),
      batch("CommunityQuery", `community:${open.communityId}`, [], { communities: [open] }),
      batch("CommunityTweetsTimeline", `community:${open.communityId}`, inOpen, {
        users: PEOPLE,
      }),
      batch(
        "CommunityTweetsTimeline",
        `community:${open.communityId}:Recency`,
        inOpen.toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
        { users: PEOPLE },
      ),
      batch(
        "CommunityMediaTimeline",
        `community:${open.communityId}`,
        inOpen.filter((p) => p.hasMedia),
        { users: PEOPLE },
      ),
      // X's About: a few of its moderators, then of its members, each box with "Show more".
      batch("CommunityAboutTimeline", `community:${open.communityId}`, [], {
        users: PEOPLE,
        people: [4, 6, 0, 1, 2].map((n) => PEOPLE[n]!.userId),
        sections: [
          { title: "Moderators", people: [4, 6], page: "moderators" },
          { title: "Members", people: [0, 1, 2], page: "members" },
        ].map((s) => ({
          title: s.title,
          userIds: s.people.map((n) => PEOPLE[n]!.userId),
          link: `https://x.com/i/communities/${open.communityId}/${s.page}`,
        })),
      }),
      // The hub's search for "founders": X's Communities tab names no page cursors.
      batch("CommunitiesSearchQuery", "founders", [], {
        top: null,
        bottom: null,
        communities: [asks, open, joined[0]!].map(searched),
      }),
      batch(
        "GlobalCommunitiesPostSearchTimeline",
        "founders",
        fromCommunities.toSorted((a, b) => b.metrics.likes - a.metrics.likes),
        { users: PEOPLE },
      ),
      batch(
        "GlobalCommunitiesLatestPostSearchTimeline",
        "founders",
        fromCommunities.toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
        { users: PEOPLE },
      ),
    ],
  };

  // One of the user's own posts, on their profile, and X's Post Analytics for it.
  const you = person(99, { handle: VIEWER.handle, name: VIEWER.name! });
  const yours = say(0, "Rewrote our pricing page in one afternoon. Three plans became one.", 180, {
    author: {
      userId: you.userId,
      handle: you.handle,
      name: you.name,
      followers: you.followers,
      verified: you.verified,
    },
    avatarUrl: you.avatarUrl,
  });
  const analytics: Fixture = {
    meta: meta("analytics", "Post Analytics: X's numbers for one of your own posts", [
      `/post/${yours.postId}/analytics?h=${you.handle}`,
    ]),
    batches: [
      batch("UserTweets", you.userId, [yours], { users: [you] }),
      batch("TweetActivityQuery", yours.postId, [], {
        top: null,
        bottom: null,
        // X sends a zero without its value, and counts Follows, which its page does not draw.
        analytics: {
          DetailExpands: 214,
          Engagements: 1_380,
          Follows: 0,
          Impressions: 48_210,
          LinkClicks: 0,
          ProfileVisits: 96,
        },
      }),
    ],
  };

  // X's own account analytics for @you, in the ranges X's pages open on; Premium on X.
  const DAY = 86_400_000;
  const today = Date.parse(SYNTH_AT.slice(0, 10));
  // X's pages open on 7D, so each section's week says the range a replay shows, as X's page would.
  const ranged = (
    op: string,
    key: string,
    accountAnalytics: Extract<EngineAccountAnalytics, { readonly days: number }>,
  ) =>
    batch(op, key, [], {
      top: null,
      bottom: null,
      accountAnalytics,
      ...(accountAnalytics.days === 7 && {
        analyticsShown: { kind: accountAnalytics.kind, days: 7 },
      }),
    });
  const overview = (days: number) =>
    ranged("accountOverviewDailyQuery", `overview:${days}`, {
      kind: "overview",
      days,
      from: new Date(today - (days - 1) * DAY).toISOString(),
      daily: Array.from({ length: days }, (_, i) => {
        const n = (i * 7 + days) % 11;
        return {
          Impressions: 180 + n * 45,
          Likes: 6 + n,
          Replies: n % 4,
          Retweets: n % 3,
          Bookmark: n % 2,
          Share: (n + 1) % 2,
          ProfileVisits: 2 + (n % 5),
          CreateTweet: 1 + (n % 2),
          // X counts follows on the days it has them.
          ...(i % 3 === 0 ? { Follows: n % 4, Unfollows: i % 2 } : {}),
        };
      }),
      previous: {
        Impressions: 150 * days,
        Likes: 5 * days,
        Replies: days,
        Retweets: days,
        Bookmark: 2,
        Share: 1,
        ProfileVisits: 2 * days,
        CreateTweet: days,
        Follows: 3,
        Unfollows: 1,
      },
      hours: null,
      followers: 1_840,
      verifiedFollowers: 212,
      activeFollowers: { count: 1_102, approximate: false },
    });
  // X's 48H asks by the hour, from the midnight two days back.
  const hours = Array.from({ length: 48 }, (_, i) => {
    const busy = Math.max(0, Math.round(9 * Math.sin((Math.PI * ((i % 24) - 6)) / 16)));
    return { Impressions: 12 + busy * 14, Likes: busy, ProfileVisits: busy % 3 };
  });
  const sumDay = (d: number) => ({
    Impressions: hours.slice(d * 24, d * 24 + 24).reduce((n, h) => n + h.Impressions, 0),
    Likes: hours.slice(d * 24, d * 24 + 24).reduce((n, h) => n + h.Likes, 0),
    ProfileVisits: hours.slice(d * 24, d * 24 + 24).reduce((n, h) => n + h.ProfileVisits, 0),
  });
  const hourly = ranged("accountOverviewHourlyQuery", "overview:2", {
    kind: "overview",
    days: 2,
    from: new Date(today - DAY).toISOString(),
    daily: [sumDay(0), sumDay(1)],
    hours,
    previous: { Impressions: 610, Likes: 70, ProfileVisits: 9, Follows: 0, Unfollows: 0 },
    followers: 1_840,
    verifiedFollowers: 212,
    activeFollowers: { count: 1_102, approximate: false },
  });
  // The user's broadcasts on X's Live analytics: two ended, one scheduled.
  const broadcast = (
    n: number,
    title: string,
    startedAt: string | null,
    seconds: number,
    counts: readonly [views: number, viewers: number, minutesWatched: number],
  ) => ({
    broadcastId: String(Number(ENDED_BROADCAST) + n),
    title,
    state: startedAt === null ? "NotStarted" : "Ended",
    startedAt,
    endedAt:
      startedAt === null ? null : new Date(Date.parse(startedAt) + seconds * 1000).toISOString(),
    scheduledStart: null,
    imageUrl: startedAt === null ? null : placeholder(`live-${n}`, 640, 360),
    views: counts[0],
    viewers: counts[1],
    minutesWatched: counts[2],
  });
  const ended = broadcast(0, "Building Xtend live", ago(2 * 1_440), 4_360, [1_284, 402, 3_910]);
  const office = broadcast(1, "Office hours", ago(7 * 1_440), 2_465, [318, 121, 866]);
  const scheduled = {
    ...broadcast(2, "Launch week AMA", null, 0, [0, 0, 0]),
    scheduledStart: new Date(Date.parse(SYNTH_AT) + 2 * DAY).toISOString(),
  };
  const mediaKey = (minutes: number) =>
    `13_${(BigInt(Date.parse(ago(minutes))) - 1_288_834_974_657n) << 22n}`;
  const accountAnalytics: Fixture = {
    meta: meta("accountAnalytics", "X's own account analytics for @you, as a Premium account", [
      "/analyze?tab=x-overview",
      "/analyze?tab=x-content",
      "/analyze?tab=x-video",
      "/analyze?tab=x-live",
      "/analyze?tab=x-audience",
    ]),
    batches: [
      overview(7),
      overview(28),
      hourly,
      // X's Active followers for the windows its tile offers besides the last 24 hours.
      ...(
        [
          ["OneHour", 96],
          ["ThreeHours", 241],
          ["SixHours", 388],
        ] as const
      ).map(([window, count]) =>
        batch("activeFollowersTileQuery", window, [], {
          top: null,
          bottom: null,
          activeFollowers: { window, count, approximate: false },
        }),
      ),
      ranged("contentPageQuery", "content:7", {
        kind: "content",
        days: 7,
        posts: [
          {
            postId: yours.postId,
            text: yours.text,
            createdAt: yours.createdAt,
            reply: false,
            community: false,
            metrics: { Impressions: 48_210, Likes: 912, Replies: 41, Retweets: 77, Bookmark: 130 },
          },
          {
            postId: "700000000901",
            text: "Happy to share the template, sending it over now.",
            createdAt: ago(1_500),
            reply: true,
            community: false,
            metrics: { Impressions: 640, Likes: 12, Replies: 2, Retweets: 0, Bookmark: 1 },
          },
          {
            postId: "700000000902",
            text: "Shipped a dark mode for the editor. Took a weekend.",
            createdAt: ago(4_200),
            reply: false,
            community: false,
            metrics: { Impressions: 9_870, Likes: 233, Replies: 18, Retweets: 25, Bookmark: 40 },
          },
        ],
      }),
      ranged("mediaMetricsQuery", "video:7", {
        kind: "video",
        days: 7,
        totals: {
          VideoView: 3,
          WatchTime: 111_000,
          PlaybackStart: 3,
          Playback25: 3,
          Playback50: 3,
          Playback75: 2,
          PlaybackComplete: 2,
        },
        from: new Date(today - 6 * DAY).toISOString(),
        // The video posted the day before yesterday, watched over its first two days.
        daily: [
          {},
          {},
          {},
          {},
          {
            VideoView: 2,
            WatchTime: 74_000,
            PlaybackStart: 2,
            Playback25: 2,
            Playback50: 2,
            Playback75: 2,
            PlaybackComplete: 2,
          },
          { VideoView: 1, WatchTime: 37_000, PlaybackStart: 1, Playback25: 1, Playback50: 1 },
          {},
        ],
      }),
      // The walkthrough's own page, on X's All time.
      batch("videoDetailsProviderQuery", mediaKey(1_500), [], {
        top: null,
        bottom: null,
        videoAnalytics: {
          kind: "video",
          video: {
            mediaKey: mediaKey(1_500),
            name: "Editor dark mode walkthrough",
            previewUrl: placeholder("video-1", 640, 360),
            views: 3,
            completionRate: 66.7,
            averageWatchMs: 37_000,
            quartiles: [
              { stage: "Start", views: 3 },
              { stage: "25%", views: 3 },
              { stage: "50%", views: 3 },
              { stage: "75%", views: 2 },
              { stage: "Complete", views: 2 },
            ],
            series: [
              { at: new Date(today - 2 * DAY).toISOString(), views: 2, watchMs: 74_000 },
              { at: new Date(today - DAY).toISOString(), views: 1, watchMs: 37_000 },
              { at: new Date(today).toISOString(), views: 0, watchMs: 0 },
            ],
            countries: [
              { name: "US", share: 66.7 },
              { name: "BD", share: 33.3 },
            ],
            devices: [
              { name: "iOS", share: 66.7 },
              { name: "Web", share: 33.3 },
            ],
          },
        },
      }),
      batch("videoDetailsProviderMediaPostsQuery", mediaKey(1_500), [], {
        top: null,
        bottom: null,
        videoAnalytics: {
          kind: "posts",
          mediaKey: mediaKey(1_500),
          posts: [
            {
              postId: "700000000902",
              text: "Shipped a dark mode for the editor. Took a weekend.",
              createdAt: ago(4_200),
              reply: false,
              community: false,
              metrics: { Impressions: 9_870, Likes: 233, Replies: 18, Retweets: 25 },
            },
          ],
        },
      }),
      // The user's post on its page of X's account analytics: its totals, who engaged, and its last
      // hour by the minute up to the fixture's now.
      batch("postDetailsProviderMetricsTotalQuery", yours.postId, [], {
        top: null,
        bottom: null,
        postAnalytics: {
          kind: "totals",
          postId: yours.postId,
          metrics: {
            Impressions: 48_210,
            Engagements: 1_380,
            Likes: 912,
            Replies: 41,
            Retweets: 77,
            Bookmark: 130,
            Share: 22,
            ProfileVisits: 96,
            Follows: 7,
            MediaViews: 0,
          },
        },
      }),
      batch("postDetailsProviderAudienceQuery", yours.postId, [], {
        top: null,
        bottom: null,
        postAnalytics: {
          kind: "audience",
          postId: yours.postId,
          rows: [
            {
              type: "Displayed",
              count: 30_000,
              age: "Age25to34",
              gender: "Male",
              app: "129032",
              country: null,
              inNetwork: false,
            },
            {
              type: "Displayed",
              count: 18_210,
              age: "Age18to24",
              gender: "Female",
              app: "3033300",
              country: null,
              inNetwork: true,
            },
            {
              type: "Displayed",
              count: 31_000,
              age: null,
              gender: null,
              app: null,
              country: "US",
              inNetwork: null,
            },
            {
              type: "Displayed",
              count: 17_210,
              age: null,
              gender: null,
              app: null,
              country: "GB",
              inNetwork: null,
            },
          ],
        },
      }),
      batch("postDetailsProviderRealtimeDataQuery", yours.postId, [], {
        top: null,
        bottom: null,
        postAnalytics: {
          kind: "realtime",
          postId: yours.postId,
          realtime: {
            to: SYNTH_AT,
            minutes: Array.from({ length: 60 }, (_, i) => ({
              at: ago(59 - i),
              type: "Displayed",
              count: 4 + ((i * 7) % 9),
            })),
          },
        },
      }),
      batch("videoListProviderQuery", "videos", [], {
        top: null,
        bottom: null,
        accountAnalytics: {
          kind: "videos",
          videos: [
            {
              mediaKey: mediaKey(1_500),
              name: "Editor dark mode walkthrough",
              views: 3,
              durationMs: 74_000,
              previewUrl: placeholder("video-1", 640, 360),
              createdAt: ago(1_500),
            },
            {
              mediaKey: mediaKey(9_000),
              name: "",
              views: 0,
              durationMs: 12_000,
              previewUrl: null,
              createdAt: ago(9_000),
            },
          ],
        },
      }),
      ranged("audienceOverviewDataQuery", "audience:7", {
        kind: "audience",
        days: 7,
        rows: [
          {
            type: "Fav",
            count: 30,
            age: "Age25to34",
            gender: "Female",
            app: "129032",
            country: null,
            inNetwork: true,
          },
          {
            type: "Fav",
            count: 22,
            age: "Age18to24",
            gender: "Male",
            app: "258901",
            country: null,
            inNetwork: false,
          },
          {
            type: "Fav",
            count: 8,
            age: "Age35To44",
            gender: "Unknown",
            app: "3033300",
            country: null,
            inNetwork: true,
          },
          {
            type: "Displayed",
            count: 900,
            age: "Age25to34",
            gender: "Male",
            app: "3033300",
            country: null,
            inNetwork: false,
          },
          {
            type: "Fav",
            count: 41,
            age: null,
            gender: null,
            app: null,
            country: "BD",
            inNetwork: null,
          },
          {
            type: "Fav",
            count: 19,
            age: null,
            gender: null,
            app: null,
            country: "US",
            inNetwork: null,
          },
        ],
        activeMetric: "Likes",
        // X's 28 days by the hour up to the range's end: busy afternoons, quieter weekends, and
        // one launch hour far above the rest.
        active: Array.from({ length: 28 * 24 }, (_, i) => {
          const at = new Date(today + DAY - (28 * 24 - i) * 3_600_000);
          const busy = Math.round(8 * Math.sin((Math.PI * (at.getUTCHours() - 6)) / 16));
          const quiet = at.getUTCDay() % 6 === 0 ? 3 : 0;
          return {
            at: at.toISOString(),
            count: i === 28 * 24 - 30 ? 90 : Math.max(0, busy - quiet),
          };
        }),
      }),
      // X's first page of 30, and more to come (mock X makes up the next page).
      batch("liveOverviewProviderQuery", "live", [], {
        liveAnalytics: {
          kind: "list",
          broadcasts: [ended, office, scheduled, ...earlierBroadcasts(ended, 1, 27)],
          first: true,
          more: true,
        },
      }),
      // A broadcast since deleted: X answers its page with none.
      batch("liveDetailsQuery", office.broadcastId, [], {
        liveAnalytics: { kind: "unavailable", broadcastId: office.broadcastId },
      }),
      batch("liveDetailsQuery", ENDED_BROADCAST, [], {
        liveAnalytics: {
          kind: "broadcast",
          broadcast: {
            ...ended,
            // Viewers by the minute: a slow start, a peak mid-way, a tail.
            concurrent: Array.from({ length: 73 }, (_, i) =>
              Math.round(120 * Math.sin((Math.PI * i) / 72) ** 0.6),
            ),
            live: { views: 900, viewers: 300, minutesWatched: 3_000 },
            replay: { views: 384, viewers: 102, minutesWatched: 910 },
            countries: [
              { key: "BD", views: 610 },
              { key: "US", views: 280 },
              { key: "IN", views: 190 },
              { key: "GB", views: 104 },
              { key: "DE", views: 60 },
              { key: "CA", views: 40 },
            ],
            devices: [
              { key: "iPhone", views: 540 },
              { key: "Android", views: 410 },
              { key: "Web", views: 300 },
              { key: "Unknown", views: 34 },
            ],
          },
        },
      }),
      // Its hours for X's 48H and 7D: the live hours, then the replay's tail.
      ...[2, 7].map((days) =>
        batch("liveDetailsTimeSeriesQuery", `${ENDED_BROADCAST}:${days}`, [], {
          liveAnalytics: {
            kind: "hours",
            broadcastId: ENDED_BROADCAST,
            from: ended.startedAt!,
            days,
            hours: Array.from({ length: days * 24 }, (_, h) => ({
              at: new Date(Date.parse(ended.startedAt!) + h * 3_600_000).toISOString(),
              views: h < 2 ? [820, 380][h]! : Math.round(40 * Math.exp(-h / 8)),
              minutesWatched: h < 2 ? [2_400, 1_100][h]! : Math.round(60 * Math.exp(-h / 8)),
            })),
          },
        }),
      ),
    ],
  };

  // A made-up team: its profile carries X's schedule, and its live game opens a game page.
  const team = person(20, {
    bio: "Official account of the Harbor Hawks.",
    location: "Harbor City",
    verifiedType: "Business",
    avatarShape: "Square",
    // X's header says it for everyone; a team offers no Subscriptions.
    offersSubscriptions: false,
  });
  const side = (abbreviation: string, name: string, points: number | null) => ({
    abbreviation,
    name,
    points,
    timeouts: null,
    bonus: null,
  });
  const HBH = side("HBH", "Hawks", null);
  const game = (
    n: number,
    status: string,
    days: number,
    away: EngineGame["away"],
    home: EngineGame["home"],
  ): EngineGame => ({
    gameId: String(900_000_500_000 + n),
    status,
    startsAt: new Date(Date.parse(SYNTH_AT) + days * 86_400_000).toISOString(),
    away,
    home,
    period: null,
    periodType: null,
    clock: null,
    halftime: false,
    lastPlay: null,
    lineScore: null,
    boxScore: null,
    venue: null,
    broadcasts: null,
    watchUrl: null,
    odds: null,
  });
  // A player's line in X's box score: minutes, points, rebounds, assists, then the rest as X names them.
  const line = (
    id: number,
    name: string,
    position: string,
    starter: boolean,
    [minutes, points, rebounds, assists]: readonly [string, number, number, number],
  ): EngineBoxPlayer => ({
    playerId: String(900_000_510_000 + id),
    name,
    position,
    jersey: String(id),
    starter,
    played: true,
    stats: {
      minutes,
      points,
      rebounds,
      assists,
      field_goals_made: Math.round(points / 2.4),
      field_goals_att: Math.round(points / 1.1),
      three_points_made: id % 3,
      three_points_att: (id % 3) + 3,
      free_throws_made: id % 4,
      free_throws_att: (id % 4) + 1,
      offensive_rebounds: Math.floor(rebounds / 3),
      defensive_rebounds: rebounds - Math.floor(rebounds / 3),
      turnovers: id % 3,
      steals: id % 2,
      blocks: (id + 1) % 2,
      personal_fouls: id % 5,
      plus_minus: starter ? 6 - id : id - 9,
    },
  });
  const teamLine = (points: number, fg: number, fga: number, reb: number, ast: number) => ({
    points,
    field_goals_made: fg,
    field_goals_att: fga,
    three_points_made: 9,
    three_points_att: 26,
    free_throws_made: 11,
    free_throws_att: 15,
    rebounds: reb,
    offensive_rebounds: 8,
    defensive_rebounds: reb - 8,
    assists: ast,
    steals: 6,
    blocks: 4,
    turnovers: 12,
    personal_fouls: 15,
    points_in_paint: 38,
    fast_break_points: 14,
  });
  // What X's game calls say of the live game beyond its score; its schedule card knows none of it.
  const liveDetail = {
    lineScore: [
      { period: 1, periodType: "QUARTER", away: 28, home: 35 },
      { period: 2, periodType: "QUARTER", away: 30, home: 38 },
      { period: 3, periodType: "QUARTER", away: 24, home: 31 },
    ],
    boxScore: {
      away: {
        players: [
          line(1, "Dario Vela", "G", true, ["27:40", 21, 4, 7]),
          line(2, "Kofi Mensah", "F", true, ["25:12", 14, 9, 2]),
          line(3, "Jun Sato", "C", true, ["24:03", 12, 11, 1]),
          line(4, "Lev Brandt", "G", false, ["14:55", 9, 2, 3]),
          { ...line(5, "Ines Okafor", "F", false, ["0:00", 0, 0, 0]), played: false, stats: null },
        ],
        team: teamLine(82, 31, 74, 37, 18),
      },
      home: {
        players: [
          line(6, "Theo Varga", "G", true, ["26:30", 27, 5, 9]),
          line(7, "Mira Lind", "F", true, ["25:48", 19, 8, 4]),
          line(8, "Noor Berg", "C", true, ["23:10", 16, 13, 2]),
          line(9, "Sam Ruiz", "G", false, ["16:02", 12, 3, 5]),
        ],
        team: teamLine(104, 40, 79, 45, 27),
      },
    },
    venue: { name: "Harbor Arena", city: "Harbor City" },
    broadcasts: ["Harbor Sports Net", "Rays TV"],
    watchUrl: "https://example.com/watch/900000500004",
  } satisfies Partial<EngineGame>;
  const liveGame: EngineGame = {
    ...game(4, "IN_PROGRESS", 0, side("RVR", "Rays", 82), side("HBH", "Hawks", 104)),
    away: { ...side("RVR", "Rays", 82), timeouts: 3, bonus: true },
    home: { ...side("HBH", "Hawks", 104), timeouts: 5, bonus: false },
    period: 3,
    periodType: "QUARTER",
    clock: "04:12",
    lastPlay: { kind: "REBOUND", description: "Rays offensive rebound" },
  };
  const season = [
    game(1, "COMPLETED", -6, { ...HBH, points: 132 }, side("MTN", "Peaks", 123)),
    game(2, "COMPLETED", -4, side("CTY", "Lights", 108), { ...HBH, points: 97 }),
    game(3, "COMPLETED", -2, { ...HBH, points: 115 }, side("BAY", "Gulls", 111)),
    liveGame,
    game(
      5,
      "SCHEDULED",
      2,
      { ...side("DES", "Dunes", null), teamId: "900000530005" },
      { ...HBH, teamId: "900000530001" },
    ),
    game(6, "SCHEDULED", 4, HBH, side("FRS", "Pines", null)),
  ];
  const pregame = season[4]!;
  const matchupSide = (
    points: number,
    allowed: number,
    injuries: EngineNbaMatchupSide["injuries"],
    results: ReadonlyArray<
      readonly [id: number, daysAgo: number, opponent: string, points: number, allowed: number]
    >,
  ): EngineNbaMatchupSide => ({
    seasonStats: {
      team: { ...teamLine(points, 951, 1980, 879, 514), games_played: 20 },
      opponent: { points: allowed, games_played: 20 },
    },
    injuries,
    recent: results.map(([id, daysAgo, opponent, points, opponentPoints]) => ({
      gameId: String(900_000_500_000 + id),
      startsAt: new Date(Date.parse(SYNTH_AT) - daysAgo * 86_400_000).toISOString(),
      opponent,
      points,
      opponentPoints,
    })),
  });
  const day = [
    game(7, "COMPLETED", 0, side("MTN", "Peaks", 101), side("CTY", "Lights", 99)),
    liveGame,
    { ...game(8, "IN_PROGRESS", 0, side("BAY", "Gulls", 54), side("DES", "Dunes", 60)), period: 2 },
  ];
  const fans = [
    say(1, "Third quarter and the Hawks are pulling away. That bench is deep.", 4),
    say(5, "Rays need a timeout here, three straight turnovers.", 7),
    say(3, "Best home crowd of the season tonight.", 11),
  ];
  const hockeyBase = {
    ...game(21, "IN_PROGRESS", 0, side("HFX", "Harbor Foxes", 2), side("PNO", "Pine Owls", 1)),
    league: "nhl",
    halftime: null,
  } as const;
  const hockeySkater = (n: number, name: string, position: string, stats: EngineStatLine) => ({
    playerId: String(900_000_510_030 + n),
    name,
    position,
    jersey: String(n),
    starter: false,
    played: true,
    stats,
  });
  const hockey = {
    ...hockeyBase,
    away: { ...hockeyBase.away, shots: 19 },
    home: { ...hockeyBase.home, shots: 13 },
    period: 2,
    periodType: "PERIOD",
    clock: "04:20",
    lineScore: [
      { period: 1, periodType: "PERIOD", away: 1, home: 0 },
      { period: 2, periodType: "PERIOD", away: 1, home: 1 },
    ],
    boxScore: {
      away: {
        players: [
          hockeySkater(1, "Nika Vale", "C", {
            goals: 2,
            assists: 0,
            points: 2,
            plus_minus: 1,
            shots: 4,
            time_on_ice: "12:35",
          }),
          hockeySkater(2, "Tess Morrow", "LD", {
            goals: 0,
            assists: 1,
            points: 1,
            blocked_shots: 2,
          }),
        ],
        goalies: [
          hockeySkater(3, "Mina Stahl", "G", {
            shots_against: 13,
            goals_against: 1,
            saves: 12,
            save_pct: 12 / 13,
            time_on_ice: "35:40",
          }),
        ],
        team: { hits: 18, faceoffs_won: 17, faceoffs: 30, powerplay_goals: 1, powerplays: 3 },
      },
      home: {
        players: [
          hockeySkater(4, "Rowan Voss", "RW", { goals: 1, assists: 0, points: 1, shots: 3 }),
        ],
        goalies: [
          hockeySkater(5, "Oona Bell", "G", {
            shots_against: 19,
            goals_against: 2,
            saves: 17,
            save_pct: 17 / 19,
          }),
        ],
        team: { hits: 14, faceoffs_won: 13, faceoffs: 30, powerplay_goals: 0, powerplays: 2 },
      },
    },
    venue: { name: "Pine Ice Hall", city: "Pine Crossing" },
    broadcasts: ["North Sports"],
  };
  const hockeySparse = {
    ...game(21, "IN_PROGRESS", 0, side("", "", null), side("", "", null)),
    league: hockeyBase.league,
    status: null,
    startsAt: null,
    away: { ...hockeyBase.away, abbreviation: null, name: null, points: null },
    home: { ...hockeyBase.home, abbreviation: null, name: null, points: null },
    halftime: null,
  };
  const hockeyBatch = (op: string, game: EngineGame) =>
    batch(op, game.gameId, [], { top: null, bottom: null, games: [game] });
  const nhl: Fixture = {
    meta: meta("nhl", "Live NHL game and odds", [`/nhl/game/${hockey.gameId}?tab=stats`]),
    batches: [
      batch("NHLSchedule", null, [], { top: null, bottom: null, games: [hockeyBase] }),
      hockeyBatch("NHLGameHydrate", hockey),
      hockeyBatch("NHLLiveGame", { ...hockeySparse, clock: "04:19" }),
      hockeyBatch("NHLGameOdds", {
        ...hockeySparse,
        odds: {
          away: { spread: { title: "-1.5", subTitle: "-110" }, total: null, moneyLine: null },
          home: { spread: { title: "+1.5", subTitle: "-110" }, total: null, moneyLine: null },
          url: null,
        },
      }),
      batch(
        "SportsGameTopTimeline",
        hockey.gameId,
        [
          {
            ...fans[0]!,
            postId: "700000000921",
            text: "The Foxes take the lead on the power play.",
          },
        ],
        { users: PEOPLE },
      ),
    ],
  };
  const baseballBase = {
    ...game(31, "IN_PROGRESS", 0, side("HRN", "Harbor Herons", 5), side("CYN", "Red Canyons", 4)),
    league: "mlb",
    halftime: null,
  } as const;
  const baseballPlayer = (
    n: number,
    name: string,
    position: string | null,
    stats: EngineStatLine,
  ) => ({
    playerId: String(900_000_510_060 + n),
    name,
    position,
    stats,
  });
  const baseball: EngineGame = {
    ...baseballBase,
    away: { ...baseballBase.away, hits: 8, errors: 0 },
    home: { ...baseballBase.home, hits: 7, errors: 1 },
    period: 7,
    mlbSituation: {
      inning: 7,
      half: "TOP",
      halfOver: false,
      balls: 1,
      strikes: 2,
      outs: 2,
      bases: ["second"],
      batter: "Jo Arden",
      pitcher: "Rin Alvarez",
      pitchCount: 79,
    },
    lineScore: [
      [1, 0],
      [0, 2],
      [2, 0],
      [0, 0],
      [0, 1],
      [2, 1],
    ].map(([away, home], i) => ({
      period: i + 1,
      periodType: "INNING",
      away: away ?? null,
      home: home ?? null,
    })),
    mlbBoxScore: {
      away: {
        batting: [
          baseballPlayer(1, "Jo Arden", "SS", {
            hits: 3,
            at_bats: 4,
            rbi: 2,
            runs: 1,
            strikeouts: 1,
            walks: 0,
            home_runs: 1,
            doubles: 1,
            left_on_base: 1,
            total_bases: 7,
            stolen_bases: 0,
          }),
        ],
        pitching: [
          {
            ...baseballPlayer(2, "Mara Bell", null, {
              innings_pitched: 6.2,
              hits_allowed: 7,
              runs_allowed: 4,
              earned_runs: 4,
              strikeouts: 8,
              walks: 2,
              home_runs_allowed: 1,
              pitches: 92,
              strikes: 61,
            }),
            decision: null,
          },
        ],
        teamBatting: { home_runs: 2, total_bases: 15, walks: 3, strikeouts: 5, avg: 0.267 },
        leftOnBase: 5,
      },
      home: {
        batting: [
          baseballPlayer(3, "Tala Reyes", "CF", {
            hits: 2,
            at_bats: 3,
            rbi: 1,
            runs: 2,
            home_runs: 1,
          }),
        ],
        pitching: [
          {
            ...baseballPlayer(4, "Rin Alvarez", null, {
              innings_pitched: 6.2,
              hits_allowed: 8,
              runs_allowed: 5,
              earned_runs: 4,
              strikeouts: 5,
              walks: 3,
              home_runs_allowed: 2,
              pitches: 79,
              strikes: 52,
            }),
            decision: null,
          },
        ],
        teamBatting: { home_runs: 1, total_bases: 11, walks: 2, strikeouts: 8, avg: 0.25 },
        leftOnBase: 4,
      },
    },
    venue: { name: "Red Bluff Ballpark", city: "Juniper Crossing" },
  };
  const baseballSparse: EngineGame = {
    ...game(31, "IN_PROGRESS", 0, side("", "", null), side("", "", null)),
    league: "mlb",
    status: null,
    startsAt: null,
    away: { ...baseballBase.away, abbreviation: null, name: null, points: null },
    home: { ...baseballBase.home, abbreviation: null, name: null, points: null },
    halftime: null,
  };
  const baseballFinal: EngineGame = {
    ...baseballBase,
    gameId: "900000500032",
    status: "COMPLETED",
    away: { ...baseball.away, points: 3 },
    home: { ...baseball.home, points: 2, errors: 0 },
    period: 10,
    lineScore: [
      [0, 0],
      [1, 0],
      [0, 0],
      [0, 1],
      [0, 1],
      [1, 0],
      [0, 0],
      [0, 0],
      [0, 0],
      [1, 0],
    ].map(([away, home], i) => ({
      period: i + 1,
      periodType: "INNING",
      away: away ?? null,
      home: home ?? null,
    })),
    mlbDecisions: [
      { kind: "win", name: "Lina Orr", wins: 3, losses: 1, era: 2.71 },
      { kind: "loss", name: "Deon Moss", wins: 1, losses: 4, era: 4.3 },
      { kind: "save", name: "Isla Grey", saves: 7, era: 1.7 },
    ],
    venue: baseball.venue,
  };
  const mlb: Fixture = {
    meta: meta("mlb", "Live MLB game and a final in extra innings", [
      `/mlb/game/${baseball.gameId}?tab=stats`,
      `/mlb/game/${baseballFinal.gameId}?tab=stats`,
    ]),
    batches: [
      batch("MLBSchedule", null, [], {
        top: null,
        bottom: null,
        games: [
          baseballBase,
          {
            ...baseballBase,
            gameId: baseballFinal.gameId,
            status: "COMPLETED",
            away: baseballFinal.away,
            home: baseballFinal.home,
            period: 10,
          },
        ],
      }),
      batch("MLBGameHydrate", baseball.gameId, [], { top: null, bottom: null, games: [baseball] }),
      batch("MLBGameHydrate", baseballFinal.gameId, [], {
        top: null,
        bottom: null,
        games: [baseballFinal],
      }),
      batch("MLBLiveGame", baseball.gameId, [], {
        top: null,
        bottom: null,
        games: [
          {
            ...baseballSparse,
            period: 7,
            mlbSituation: {
              inning: 7,
              half: "BOTTOM",
              halfOver: false,
              balls: 2,
              strikes: 1,
              outs: 1,
              bases: ["first", "third"],
              batter: "Tala Reyes",
              pitcher: "Mara Bell",
              pitchCount: 92,
            },
          },
        ],
      }),
      batch("MLBGameOdds", baseball.gameId, [], {
        top: null,
        bottom: null,
        games: [
          {
            ...baseballSparse,
            odds: {
              away: { spread: { title: "-1.5", subTitle: "+135" }, total: null, moneyLine: null },
              home: { spread: { title: "+1.5", subTitle: "-145" }, total: null, moneyLine: null },
              url: null,
            },
          },
        ],
      }),
      batch(
        "SportsGameTopTimeline",
        baseball.gameId,
        [
          {
            ...fans[0]!,
            postId: "700000000931",
            text: "The Herons put two more on the board.",
          },
        ],
        { users: PEOPLE },
      ),
    ],
  };
  // EPL: X draws the home side first. A live match, a full-time one whose lineup names no
  // positions, and one not started, all in one matchweek.
  const soccerPlayer = (
    n: number,
    name: string,
    position: string | null,
    starter: boolean,
    stats: EngineStatLine,
  ): EngineSoccerPlayer => ({
    playerId: String(900_000_510_080 + n),
    name,
    jersey: String(n + 1),
    position,
    starter,
    stats,
  });
  const soccerBase = {
    ...game(41, "IN_PROGRESS", 0, side("FEN", "Fenwick", 1), side("MIL", "Millbrook", 2)),
    league: "epl",
  } as const;
  const soccer: EngineGame = {
    ...soccerBase,
    period: 2,
    periodType: "regular_period",
    soccerClock: { minute: 67, stoppage: null },
    soccer: {
      home: {
        stats: {
          ball_possession: 58,
          shots_total: 11,
          shots_on_target: 5,
          shots_off_target: 4,
          shots_blocked: 2,
          shots_saved: 2,
          corner_kicks: 6,
          free_kicks: 9,
          goal_kicks: 4,
          throw_ins: 14,
          offsides: 1,
          fouls: 8,
          yellow_cards: 1,
          red_cards: 0,
        },
        manager: "Robin Hart",
        players: [
          soccerPlayer(0, "Ines Vale", "forward", true, {
            goals_scored: 2,
            shots_on_target: 3,
            shots_off_target: 1,
          }),
          soccerPlayer(1, "Theo Marsh", "midfielder", true, {
            assists: 1,
            shots_off_target: 2,
            yellow_cards: 1,
          }),
          soccerPlayer(2, "Kai Brandt", "defender", true, { shots_blocked: 1 }),
          soccerPlayer(3, "Ola Penn", "goalkeeper", true, { shots_saved: 2 }),
          soccerPlayer(4, "Dami Okafor", "midfielder", false, {
            substituted_in: 1,
            shots_on_target: 1,
          }),
          soccerPlayer(5, "Lio Grant", "defender", false, {}),
        ],
      },
      away: {
        stats: {
          ball_possession: 42,
          shots_total: 7,
          shots_on_target: 2,
          shots_off_target: 3,
          shots_blocked: 2,
          shots_saved: 3,
          corner_kicks: 3,
          free_kicks: 10,
          goal_kicks: 7,
          throw_ins: 11,
          offsides: 2,
          fouls: 11,
          yellow_cards: 2,
          red_cards: 0,
        },
        manager: "Sasha Quill",
        players: [
          soccerPlayer(10, "Remy Stone", "forward", true, { goals_scored: 1, shots_on_target: 2 }),
          soccerPlayer(11, "Juno Hale", "midfielder", true, { yellow_cards: 1 }),
          soccerPlayer(12, "Bo Lind", "goalkeeper", true, { shots_saved: 3 }),
        ],
      },
    },
    venue: { name: "Millbrook Park", city: null },
  };
  const soccerFinalBase = {
    ...game(42, "COMPLETED", 0, side("COR", "Corley", 1), side("ASH", "Ashford", 1)),
    league: "epl",
  } as const;
  const soccerFinal: EngineGame = {
    ...soccerFinalBase,
    period: 2,
    soccerClock: null,
    soccer: {
      home: {
        stats: { ball_possession: 51, shots_total: 9, corner_kicks: 4, fouls: 10 },
        manager: null,
        players: [
          soccerPlayer(20, "Ada Rowe", null, true, { goals_scored: 1 }),
          soccerPlayer(21, "Nils Cobb", null, false, { substituted_in: 1, assists: 1 }),
        ],
      },
      away: {
        stats: { ball_possession: 49, shots_total: 8, corner_kicks: 2, fouls: 12 },
        manager: null,
        players: [soccerPlayer(30, "Pia Moss", null, true, { goals_scored: 1 })],
      },
    },
    venue: { name: "Ashford Lane", city: null },
  };
  const soccerNext: EngineGame = {
    ...game(43, "SCHEDULED", 0, side("DAL", "Dalton", null), side("BRK", "Brookfield", null)),
    league: "epl",
  };
  const epl: Fixture = {
    meta: meta("epl", "A live EPL match, one at full time, and one not started", [
      `/epl/game/${soccer.gameId}?tab=stats`,
      `/epl/game/${soccerFinal.gameId}?tab=stats`,
    ]),
    batches: [
      batch("SoccerGame", soccer.gameId, [], { top: null, bottom: null, games: [soccer] }),
      batch("SoccerGame", soccerFinal.gameId, [], {
        top: null,
        bottom: null,
        games: [soccerFinal],
      }),
      batch("SoccerMatchweeks", null, [], {
        top: null,
        bottom: null,
        games: [soccerBase, soccerFinalBase, soccerNext].map((g) => ({ ...g, matchweek: 10 })),
      }),
      // X's live window, polled while a match is on: the clock and score have moved on.
      batch("SoccerSchedule", null, [], {
        top: null,
        bottom: null,
        games: [
          {
            ...soccerBase,
            away: { ...soccerBase.away, points: 1 },
            home: { ...soccerBase.home, points: 3 },
            period: 2,
            soccerClock: { minute: 90, stoppage: 2 },
          },
        ],
      }),
      batch("SoccerGameOdds", soccer.gameId, [], {
        top: null,
        bottom: null,
        games: [
          {
            ...soccerBase,
            status: null,
            startsAt: null,
            halftime: null,
            away: { ...soccerBase.away, abbreviation: null, name: null, points: null },
            home: { ...soccerBase.home, abbreviation: null, name: null, points: null },
            odds: {
              home: { spread: null, total: null, moneyLine: { title: null, subTitle: "-450" } },
              away: { spread: null, total: null, moneyLine: { title: null, subTitle: "+1100" } },
              draw: { spread: null, total: null, moneyLine: { title: null, subTitle: "+550" } },
              url: null,
            },
          },
        ],
      }),
      batch(
        "SportsGameTopTimeline",
        soccer.gameId,
        [
          {
            ...fans[0]!,
            postId: "700000000941",
            text: "Millbrook break again and Vale finishes it.",
          },
        ],
        { users: PEOPLE },
      ),
    ],
  };
  // NFL and NCAAFB share X's football page. A live NFL game in week 9 with a poll and odds, a
  // week 8 final and a week 9 game to come for the strip, and an NCAAFB final in overtime.
  const footballSide = (n: number, abbreviation: string, name: string, points: number | null) => ({
    teamId: String(900_000_520_000 + n),
    abbreviation,
    name,
    points,
    timeouts: null,
    bonus: null,
  });
  const footballPlayer = (
    n: number,
    name: string,
    position: string,
    stats: EngineFootballPlayer["stats"],
  ): EngineFootballPlayer => ({
    playerId: String(900_000_520_100 + n),
    name,
    position,
    jersey: String(n + 1),
    stats,
  });
  const quarters = (scores: ReadonlyArray<readonly [number, number]>) =>
    scores.map(([away, home], i) => ({
      period: i + 1,
      periodType: i < 4 ? "QUARTER" : "OVERTIME",
      away,
      home,
    }));
  const footballBase = {
    ...game(
      51,
      "IN_PROGRESS",
      0,
      footballSide(1, "KBY", "Kestrel Bay", 17),
      footballSide(2, "IRV", "Ironvale", 20),
    ),
    league: "nfl",
    venue: { name: "Ironvale Field", city: null },
    footballWeek: { season: "regular", week: 9 },
  } as const;
  const footballLive: EngineGame = {
    ...footballBase,
    away: { ...footballBase.away, timeouts: 2 },
    home: { ...footballBase.home, timeouts: 1 },
    period: 4,
    periodType: "QUARTER",
    clock: "06:41",
    lastPlay: { kind: "pass", description: "T.Rook pass deep left to M.Sato for 24 yards" },
    lineScore: quarters([
      [3, 7],
      [7, 6],
      [0, 7],
      [7, 0],
    ]),
    footballSituation: {
      down: 3,
      yardsToFirst: 4,
      yardline: 38,
      yardlineTeam: "IRV",
      possession: "away",
    },
    football: {
      away: {
        stats: {
          first_downs: { total: 19 },
          thirddown: { attempts: 11, successes: 5 },
          fumbles: { lost_fumbles: 0 },
          passing: { interceptions: 1, net_yards: 254, yards: 268 },
          penalties: { penalties: 5, yards: 40 },
          rushing: { yards: 86 },
          summary: { time_of_possession_seconds: 1574, total_yards: 340, turnovers: 1 },
        },
        players: [
          footballPlayer(0, "Tova Rook", "QB", {
            passing: {
              attempts: 31,
              completions: 22,
              yards: 268,
              avg_yards: 8.6,
              touchdowns: 2,
              interceptions: 1,
              sacks: 2,
              sack_yards: 14,
              rating: 101.3,
            },
            rushing: { attempts: 3, yards: 12, avg_yards: 4, touchdowns: 0, longest: 7 },
          }),
          footballPlayer(1, "Ade Moss", "RB", {
            rushing: { attempts: 18, yards: 74, avg_yards: 4.1, touchdowns: 1, longest: 15 },
            receiving: {
              receptions: 3,
              targets: 4,
              yards: 21,
              avg_yards: 7,
              touchdowns: 0,
              longest: 11,
            },
          }),
          footballPlayer(2, "Mika Sato", "WR", {
            receiving: {
              receptions: 7,
              targets: 10,
              yards: 112,
              avg_yards: 16,
              touchdowns: 1,
              longest: 38,
            },
            kick_returns: { returns: 2, yards: 46, avg_yards: 23, longest: 28, touchdowns: 0 },
          }),
          footballPlayer(3, "Ren Kato", "LB", {
            defense: {
              combined: 9,
              tackles: 6,
              sacks: 1.5,
              tloss: 2,
              interceptions: 0,
              passes_defended: 1,
              forced_fumbles: 0,
            },
          }),
          footballPlayer(4, "Juno Pell", "K", {
            field_goals: { attempts: 1, made: 1, longest: 44 },
            extra_points: { attempts: 2, made: 2 },
          }),
        ],
      },
      home: {
        stats: {
          first_downs: { total: 17 },
          thirddown: { attempts: 12, successes: 4 },
          fumbles: { lost_fumbles: 1 },
          passing: { interceptions: 0, net_yards: 215, yards: 231 },
          penalties: { penalties: 7, yards: 55 },
          rushing: { yards: 104 },
          summary: { time_of_possession_seconds: 1667, total_yards: 319, turnovers: 1 },
        },
        players: [
          footballPlayer(10, "Cal Brandt", "QB", {
            passing: {
              attempts: 28,
              completions: 19,
              yards: 231,
              avg_yards: 8.3,
              touchdowns: 2,
              interceptions: 0,
              sacks: 1,
              sack_yards: 6,
              rating: 112.4,
            },
          }),
          footballPlayer(11, "Noor Hale", "RB", {
            rushing: { attempts: 21, yards: 96, avg_yards: 4.6, touchdowns: 0, longest: 22 },
          }),
          footballPlayer(12, "Lio Penn", "WR", {
            receiving: {
              receptions: 6,
              targets: 8,
              yards: 88,
              avg_yards: 14.7,
              touchdowns: 2,
              longest: 31,
            },
          }),
          footballPlayer(13, "Bo Varga", "DE", {
            defense: {
              combined: 5,
              tackles: 4,
              sacks: 2,
              tloss: 2,
              interceptions: 0,
              passes_defended: 0,
              forced_fumbles: 1,
            },
          }),
        ],
      },
    },
  };
  // X's live poll names the score, the down and the newest play; the rest stays.
  const footballPoll: EngineGame = {
    ...game(51, "IN_PROGRESS", 0, { ...footballLive.away, points: 24 }, footballLive.home),
    league: "nfl",
    startsAt: null,
    period: 4,
    periodType: "QUARTER",
    clock: "02:15",
    lastPlay: { kind: "pass", description: "M.Sato 9 yard pass from T.Rook (J.Pell kick)" },
    lineScore: quarters([
      [3, 7],
      [7, 6],
      [0, 7],
      [14, 0],
    ]),
    footballSituation: {
      down: 1,
      yardsToFirst: 10,
      yardline: 25,
      yardlineTeam: "IRV",
      possession: "home",
    },
  };
  const footballPast: EngineGame = {
    ...game(
      50,
      "COMPLETED",
      -7,
      footballSide(3, "LNP", "Lanport", 13),
      footballSide(4, "CVH", "Corvid Hills", 20),
    ),
    league: "nfl",
    footballWeek: { season: "regular", week: 8 },
  };
  const footballNext: EngineGame = {
    ...game(
      52,
      "SCHEDULED",
      0,
      footballSide(5, "OKM", "Oakmere", null),
      footballSide(6, "SLT", "Saltby", null),
    ),
    startsAt: new Date(Date.parse(SYNTH_AT) + 3 * 3_600_000).toISOString(),
    league: "nfl",
    footballWeek: { season: "regular", week: 9 },
  };
  const collegeBase = {
    ...game(
      53,
      "COMPLETED",
      0,
      footballSide(7, "ASG", "Ashgrove State", 31),
      footballSide(8, "LRK", "Larkmoor", 28),
    ),
    league: "ncaafb",
    venue: { name: "Larkmoor Bowl", city: null },
    footballWeek: { season: "regular", week: 10 },
  } as const;
  const college: EngineGame = {
    ...collegeBase,
    period: 5,
    periodType: "OVERTIME",
    lineScore: quarters([
      [7, 7],
      [10, 7],
      [0, 7],
      [7, 7],
      [7, 0],
    ]),
    footballSituation: null,
    football: {
      away: {
        stats: { first_downs: { total: 22 }, passing: { yards: 244 }, rushing: { yards: 151 } },
        players: [
          footballPlayer(20, "Eli Fenn", "QB", {
            passing: {
              attempts: 30,
              completions: 21,
              yards: 244,
              avg_yards: 8.1,
              touchdowns: 3,
              interceptions: 0,
              sacks: 0,
              sack_yards: 0,
              rating: 148.2,
            },
          }),
        ],
      },
      home: {
        stats: { first_downs: { total: 18 }, passing: { yards: 210 }, rushing: { yards: 120 } },
        players: [
          footballPlayer(30, "Rio Dane", "QB", {
            passing: {
              attempts: 26,
              completions: 17,
              yards: 210,
              avg_yards: 8.1,
              touchdowns: 2,
              interceptions: 1,
              sacks: 2,
              sack_yards: 11,
              rating: 132,
            },
          }),
        ],
      },
    },
  };
  const footballOdds = {
    ...game(51, "IN_PROGRESS", 0, footballSide(1, "", "", null), footballSide(2, "", "", null)),
    league: "nfl",
    status: null,
    startsAt: null,
    halftime: null,
    away: { abbreviation: null, name: null, points: null, timeouts: null, bonus: null },
    home: { abbreviation: null, name: null, points: null, timeouts: null, bonus: null },
    odds: {
      away: {
        spread: { title: "+2.5", subTitle: "-110" },
        total: { title: "O 44.5", subTitle: "-110" },
        moneyLine: { title: null, subTitle: "+120" },
      },
      home: {
        spread: { title: "-2.5", subTitle: "-110" },
        total: { title: "U 44.5", subTitle: "-110" },
        moneyLine: { title: null, subTitle: "-140" },
      },
      url: null,
    },
  } as const;
  const footballFixture: Fixture = {
    meta: meta("football", "A live NFL game with odds, and an NCAAFB final in overtime", [
      `/nfl/game/${footballLive.gameId}?tab=stats`,
      `/ncaafb/game/${college.gameId}?tab=stats`,
    ]),
    batches: [
      batch("NFLGameHydrate", footballLive.gameId, [], {
        top: null,
        bottom: null,
        games: [footballLive],
      }),
      batch("NFLSchedule", null, [], {
        top: null,
        bottom: null,
        games: [footballPast, footballBase, footballNext],
      }),
      batch("NFLLiveGame", footballLive.gameId, [], {
        top: null,
        bottom: null,
        games: [footballPoll],
      }),
      batch("NFLGameOdds", footballLive.gameId, [], {
        top: null,
        bottom: null,
        games: [footballOdds],
      }),
      batch("NCAAFBGameHydrate", college.gameId, [], { top: null, bottom: null, games: [college] }),
      batch("NCAAFBSchedule", null, [], { top: null, bottom: null, games: [collegeBase] }),
      batch(
        "SportsGameTopTimeline",
        footballLive.gameId,
        [
          {
            ...fans[0]!,
            postId: "700000000951",
            text: "Kestrel Bay go deep and Sato hauls it in.",
          },
        ],
        { users: PEOPLE },
      ),
    ],
  };
  const sports: Fixture = {
    meta: meta("sports", "A team's schedule, live NBA game stats, and a pregame matchup", [
      `/u/${team.handle}`,
      `/nba/game/${liveGame.gameId}`,
      `/nba/game/${pregame.gameId}?tab=stats`,
    ]),
    batches: [
      batch("UserByScreenName", team.handle, [], { users: [team] }),
      batch("UserSportsProfile", team.userId, [], { top: null, bottom: null, games: season }),
      batch("NBASchedule", null, [], { top: null, bottom: null, games: day }),
      // X's league page: standings by conference and division, and its stat leaders.
      batch("NBAStandings", null, [], {
        top: null,
        bottom: null,
        standings: [
          {
            name: "East",
            divisions: [
              {
                name: "Atlantic",
                teams: [
                  standing("1", "HBH", "Hawks", 30, 12, 0),
                  standing("2", "BAY", "Gulls", 26, 16, 4),
                ],
              },
            ],
          },
          {
            name: "West",
            divisions: [
              {
                name: "Pacific",
                teams: [
                  standing("3", "RVR", "Rays", 28, 14, 0),
                  standing("4", "DES", "Dunes", 19, 23, 9),
                ],
              },
            ],
          },
        ],
      }),
      batch("NBALeaders", null, [], {
        top: null,
        bottom: null,
        leaders: [
          {
            key: "points",
            title: "Points Per Game",
            leaders: [
              { rank: 1, name: "M. Okafor", position: "G", value: "31.4", headshotUrl: null },
              { rank: 2, name: "T. Varga", position: "F", value: "29.8", headshotUrl: null },
            ],
          },
          {
            key: "rebounds",
            title: "Rebounds Per Game",
            leaders: [
              { rank: 1, name: "K. Mensah", position: "C", value: "12.9", headshotUrl: null },
            ],
          },
        ],
      }),
      batch("NBAGameHydrate", liveGame.gameId, [], {
        top: null,
        bottom: null,
        games: [{ ...liveGame, ...liveDetail }],
      }),
      batch("NBAGameHydrate", pregame.gameId, [], {
        top: null,
        bottom: null,
        games: [{ ...pregame, venue: liveDetail.venue, broadcasts: liveDetail.broadcasts }],
      }),
      batch("NBAMatchup", `${pregame.away.teamId}:${pregame.home.teamId}`, [], {
        top: null,
        bottom: null,
        nbaMatchup: {
          kind: "recent",
          day: new Date(pregame.startsAt!).toLocaleDateString("en-CA"),
          hasSeasonData: true,
          away: matchupSide(
            2317,
            2232,
            [
              {
                playerId: "900000510012",
                name: "Ada Quinn",
                position: "G",
                injury: "Ankle",
                status: "day_to_day",
              },
            ],
            [
              [11, 1, "RVR", 117, 111],
              [12, 3, "FRS", 103, 108],
              [13, 5, "BAY", 114, 101],
            ],
          ),
          home: matchupSide(
            2264,
            2184,
            [],
            [
              [3, 2, "BAY", 115, 111],
              [2, 4, "CTY", 97, 108],
              [1, 6, "MTN", 132, 123],
            ],
          ),
        },
      }),
      // X's odds card for the live game, from its own call.
      batch("NBAGameOdds", liveGame.gameId, [], {
        top: null,
        bottom: null,
        games: [
          {
            gameId: liveGame.gameId,
            status: null,
            startsAt: null,
            away: { abbreviation: null, name: null, points: null, timeouts: null, bonus: null },
            home: { abbreviation: null, name: null, points: null, timeouts: null, bonus: null },
            period: null,
            periodType: null,
            clock: null,
            halftime: null,
            lastPlay: null,
            lineScore: null,
            boxScore: null,
            venue: null,
            broadcasts: null,
            watchUrl: null,
            odds: {
              away: {
                spread: { title: "+21.5", subTitle: "-110" },
                total: { title: "O 224.5", subTitle: "-112" },
                moneyLine: { title: "+1600", subTitle: null },
              },
              home: {
                spread: { title: "-21.5", subTitle: "-110" },
                total: { title: "U 224.5", subTitle: "-108" },
                moneyLine: { title: "-5000", subTitle: null },
              },
              url: "https://example.com/sportsbook/900000500004",
            },
          },
        ],
      }),
      batch("SportsGameTopTimeline", liveGame.gameId, fans, { users: PEOPLE }),
      batch("SportsGameLatestTimeline", liveGame.gameId, fans.toReversed(), { users: PEOPLE }),
    ],
  };

  // X's news story behind the first Today's News row: Grok's summary, then its Top and Latest.
  const storyPosts = [
    say(1, "The license allows commercial use but asks for attribution in model cards.", 30),
    say(3, "Read the whole thing. The patent clause is the interesting part.", 55),
    say(5, "We switched our weights to it this morning.", 12),
  ];
  const news: Fixture = {
    meta: meta("news", "A news story from Explore: X's summary, its Top and Latest posts", [
      `/trending/${STORY_ID}`,
    ]),
    batches: [
      batch("AiTrendByRestId", STORY_ID, [], {
        top: null,
        bottom: null,
        story: {
          title: "A new open source license for AI models",
          summary:
            "A group of labs published a license for model weights that allows commercial use with attribution. Developers are comparing it with existing open source licenses.",
          updatedAt: ago(20),
          disclaimer: "This story is a summary of posts on X and may evolve over time.",
          timelines: [
            { label: "Top", timelineId: "story-top" },
            { label: "Latest", timelineId: "story-latest" },
          ],
        },
      }),
      batch("GenericTimelineById", "story-top", storyPosts.slice(0, 2), { users: PEOPLE }),
      batch("GenericTimelineById", "story-latest", [storyPosts[2]!], { users: PEOPLE }),
    ],
  };

  // X's Spaces: a host's post carrying its live Space's card, and X's answer for that Space with
  // its hosts, speakers and more listeners than a dock shows.
  const spacePerson = (
    u: EngineUser,
    role: EngineSpacePerson["role"],
    muted = false,
  ): EngineSpacePerson => ({
    userId: u.userId,
    handle: u.handle,
    name: u.name,
    avatarUrl: u.avatarUrl,
    verified: u.verified,
    role,
    muted,
    periscopeId: u.userId,
  });
  const listeners = Array.from({ length: 40 }, (_, i) => person(30 + i));
  const liveSpace: EngineSpace = {
    spaceId: LIVE_SPACE,
    state: "Running",
    title: "Churn, pricing pages and the one email that worked",
    scheduledStart: null,
    startedAt: ago(9),
    endedAt: null,
    listening: 214,
    replays: null,
    recorded: true,
    community: null,
    people: [
      spacePerson(PEOPLE[1]!, "host"),
      spacePerson(PEOPLE[2]!, "cohost"),
      spacePerson(PEOPLE[3]!, "speaker"),
      spacePerson(PEOPLE[4]!, "speaker", true),
      ...[PEOPLE[5]!, PEOPLE[6]!, ...listeners].map((u) => spacePerson(u, "listener")),
    ],
    total: 214,
  };
  const spacePost = say(
    1,
    "Going live in 2 min on what actually moved our churn this quarter. Bring questions.",
    12,
    { spaceId: LIVE_SPACE },
  );
  // The user's own recorded Space: X's answer, the captions X pages in as it plays, and X's
  // Space analytics for it beside the user's other Spaces.
  const host = person(99, { handle: VIEWER.handle, name: VIEWER.name! });
  const started = Date.parse(ago(26 * 60));
  const recorded: EngineSpace = {
    ...liveSpace,
    spaceId: RECORDED_SPACE,
    state: "Ended",
    title: "Office hours: pricing pages",
    startedAt: new Date(started).toISOString(),
    endedAt: new Date(started + 48 * 60_000 + 20_000).toISOString(),
    listening: 1094,
    replays: 318,
    people: [
      spacePerson(host, "host"),
      spacePerson(PEOPLE[2]!, "cohost"),
      spacePerson(PEOPLE[3]!, "speaker"),
      spacePerson(PEOPLE[5]!, "listener"),
    ],
    total: 1094,
  };
  const said = [
    [host, 372, "Welcome in. We'll do twenty minutes on churn, then open the floor."],
    [PEOPLE[2]!, 423, "Our biggest drop was month two. People set it up and never came back."],
    [PEOPLE[3]!, 460, "Same. We added a week-one check-in and month two got better."],
    [host, 902, "The email that worked was three lines, and a reply button. No discount."],
    [PEOPLE[3]!, 940, "How many replied?"],
  ] as const;
  const captions = said.map(([u, second, text]) => ({
    periscopeId: u.userId,
    text,
    at: new Date(started + second * 1000).toISOString(),
  }));
  const row = (sp: EngineSpace, state: string) => ({
    spaceId: sp.spaceId,
    title: sp.title,
    state,
    startedAt: sp.startedAt,
    endedAt: sp.endedAt,
    scheduledStart: sp.scheduledStart,
    listening: sp.listening,
    replays: sp.replays,
    recorded: sp.recorded,
    speakers: sp.people.filter((p) => p.role === "speaker").length,
  });
  // A post whose Space X no longer has (ended and removed): X answers it with no Space.
  const gonePost = say(4, "Rewatch our launch Space from last month.", 600, {
    spaceId: GONE_SPACE,
  });
  const upcomingPost = say(2, "Thursday: an hour on onboarding emails people open.", 45, {
    spaceId: UPCOMING_SPACE,
  });
  const upcoming: EngineSpace = {
    ...liveSpace,
    spaceId: UPCOMING_SPACE,
    state: "NotStarted",
    title: "Onboarding emails people open",
    scheduledStart: new Date(Date.parse(SYNTH_AT) + 2 * DAY).toISOString(),
    startedAt: null,
    listening: null,
    people: liveSpace.people.slice(0, 1),
    total: null,
  };
  const spaces: Fixture = {
    meta: meta(
      "spaces",
      "A post with a live Space's card and X's answer for it; someone's scheduled Space; your recorded Space with its captions and X's Space analytics",
      [
        `/post/${spacePost.postId}`,
        `/post/${upcomingPost.postId}`,
        `/spaces/${RECORDED_SPACE}`,
        "/analyze?tab=x-spaces",
      ],
    ),
    batches: [
      batch("TweetDetail", spacePost.postId, [spacePost], { users: PEOPLE, bottom: null }),
      batch("AudioSpaceById", LIVE_SPACE, [], { spaces: [liveSpace] }),
      batch("AudioSpaceById", RECORDED_SPACE, [], { spaces: [recorded] }),
      batch("LiveChatReplay", RECORDED_SPACE, [], { spaceCaptions: captions }),
      // X's first page of 30, and more to come (mock X makes up the next page).
      batch("spacesOverviewProviderQuery", "spaces", [], {
        spaceAnalytics: {
          kind: "list",
          first: true,
          more: true,
          spaces: [
            row(recorded, "Ended"),
            row(
              {
                ...recorded,
                spaceId: SCHEDULED_SPACE,
                title: "Launch week",
                state: "NotStarted",
                startedAt: null,
                endedAt: null,
                scheduledStart: new Date(Date.parse(SYNTH_AT) + 3 * 86_400_000).toISOString(),
                listening: null,
                replays: null,
                recorded: false,
              },
              "Scheduled",
            ),
            ...earlierSpaces(recorded, 1, 28),
          ],
        },
      }),
      batch("spacesDetailsProviderQuery", RECORDED_SPACE, [], {
        spaceAnalytics: {
          kind: "space",
          space: {
            spaceId: RECORDED_SPACE,
            title: recorded.title,
            state: "Ended",
            startedAt: recorded.startedAt,
            endedAt: recorded.endedAt,
            recorded: true,
            participants: 1412,
            replays: 318,
            concurrent: Array.from({ length: 2900 }, (_, i) =>
              Math.round(226 * Math.sin((Math.PI * i) / 2900) ** 0.5),
            ),
            speakers: [PEOPLE[3]!].map((u) => ({
              handle: u.handle,
              name: u.name,
              avatarUrl: u.avatarUrl,
            })),
          },
        },
      }),
      batch("TweetDetail", gonePost.postId, [gonePost], { users: PEOPLE, bottom: null }),
      batch("TweetDetail", upcomingPost.postId, [upcomingPost], { users: PEOPLE, bottom: null }),
      batch("AudioSpaceById", UPCOMING_SPACE, [], { spaces: [upcoming] }),
    ],
  };

  // An edited post and X's Edit History page for it. Fixed ids, so every other fixture keeps its own.
  const chain = ["700000000995", "700000000996"];
  const version = (postId: string, text: string, minutes: number): EnginePost => ({
    ...focal,
    postId,
    text,
    createdAt: ago(minutes),
    media: [],
    hasMedia: false,
    edits: chain,
  });
  const latest = version(
    chain[1]!,
    "We just open sourced our design system. MIT licensed, docs included.",
    40,
  );
  const edits: Fixture = {
    meta: meta("edits", "An edited post: its page and X's Edit History, two versions", [
      `/post/${latest.postId}/history?h=${latest.author.handle}`,
      `/post/${latest.postId}?h=${latest.author.handle}`,
    ]),
    batches: [
      batch("TweetDetail", latest.postId, [latest], { users: PEOPLE, bottom: null }),
      batch(
        "TweetEditHistory",
        latest.postId,
        [latest, version(chain[0]!, "We just open sourced our design system. MIT licensed.", 45)],
        { users: PEOPLE, top: null, bottom: null },
      ),
    ],
  };

  // A post page with X's covers and rows in a post's place: a deleted post above, media the
  // author flagged, a quote of a suspended account's post, a reply under X's notice, and media X
  // flags itself. Built last so every other fixture keeps its ids.
  const deletedParent = "700000000991";
  const suspendedQuote = "700000000992";
  const flagged = say(1, "Storm footage from the harbour this morning.", 30, {
    media: [photo("harbour")],
    hasMedia: true,
    isReply: true,
    replyToId: deletedParent,
    replyingTo: [PEOPLE[5]!.handle],
    sensitive: {
      title: "Content warning: Violence",
      text: "The post author flagged this post as showing sensitive content.",
    },
  });
  const under = (n: number, text: string, minutes: number, extra: Partial<EnginePost> = {}) =>
    say(n, text, minutes, {
      isReply: true,
      replyToId: flagged.postId,
      replyingTo: [flagged.author.handle],
      ...extra,
    });
  const quoting = under(4, "Same harbour, an hour earlier.", 20, {
    quotedId: suspendedQuote,
    quotedUnavailable: { text: "This post is from a suspended account.", link: null },
  });
  const noticed = under(6, "Stay away from the pier today.", 12);
  const possibly = under(7, "The view from the hill.", 8, {
    media: [photo("hill")],
    hasMedia: true,
    sensitive: {
      title: "Content warning:",
      text: "The following may contain sensitive material",
    },
  });
  const rulesNotice = "This post violated the X Rules. Learn more";
  const sensitive: Fixture = {
    meta: meta(
      "sensitive",
      "A post page with X's sensitive media covers and its rows for unavailable posts",
      [`/post/${flagged.postId}?h=${flagged.author.handle}`],
    ),
    batches: [
      batch("TweetDetail", flagged.postId, [flagged, quoting, noticed, possibly], {
        users: PEOPLE,
        order: [deletedParent, flagged.postId, quoting.postId, noticed.postId, possibly.postId],
        tombstones: [
          {
            id: deletedParent,
            text: "This post was deleted by the post author. Learn more",
            link: { range: [42, 52], url: "https://help.x.com/rules-and-policies/notices-on-x" },
            reveal: null,
          },
          {
            id: noticed.postId,
            text: rulesNotice,
            link: {
              range: [rulesNotice.indexOf("Learn more"), rulesNotice.length],
              url: "https://help.x.com/rules-and-policies/notices-on-x",
            },
            reveal: "View",
          },
        ],
      }),
    ],
  };

  return {
    home,
    post,
    sensitive,
    article,
    profile,
    notifications,
    search,
    bookmarks,
    explore,
    lists,
    follow,
    communities,
    analytics,
    accountAnalytics,
    news,
    sports,
    nhl,
    mlb,
    epl,
    football: footballFixture,
    spaces,
    edits,
  };
}
