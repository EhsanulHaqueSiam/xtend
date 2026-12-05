import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import type {
  EngineAccountAnalytics,
  EngineActiveHour,
  EngineAnalyticsPost,
  EngineAnalyticsVideo,
  EngineAudienceRow,
  EngineMetrics,
} from "@xtend/contracts";
import { ArrowLeft, Check, ChevronDown, ChevronUp } from "lucide-react";
import { Fragment, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { type TableComponents, TableVirtuoso } from "react-virtuoso";

import { isElectron } from "../../env";
import { cn } from "../../lib/utils";
import {
  analyticsRange,
  endAnalyticsPick,
  engineAtom,
  pickAnalyticsRange,
  sawAnalyticsPage,
  sawAnalyticsRange,
  updateEngine,
  viewerHandleAtom,
} from "../../state/engine";
import {
  xAnalyticsSelected,
  xAnalyticsUpsell,
  xGo,
  xNavigate,
  xOverEnded,
  xPickActiveWindow,
  xPickAnalyticsMetric,
  xPickAnalyticsRange,
} from "../../state/x";
import { HeaderTabs, PageHeader } from "../PageHeader";
import { sectionLabel } from "../shell/sections";
import { Empty, PageBody, Section, table } from "../ui/layout";
import { Menu, MenuItem } from "../ui/menu";
import { OpenOnX, XLink } from "../ui/x-link";
import { xPillSolid } from "../x";
import { XEmpty } from "../xnative/XRows";
import { insetTable, LineChart } from "./ui";

/** X's range buttons by their label, in days. */
const DAYS = { "48H": 2, "7D": 7, "2W": 14, "4W": 28, "28D": 28, "3M": 90, "1Y": 365 } as const;
type Range = keyof typeof DAYS;
type Kind = EngineAccountAnalytics["kind"];

/** Each section's page of X's analytics and the ranges X's page offers there, in X's order. */
const PAGES = {
  "x-overview": {
    kind: "overview",
    path: "/i/account_analytics",
    // 48H while X's hourly overview is on for the account; X's page then answers by the hour.
    ranges: ["48H", "7D", "2W", "4W", "3M", "1Y"],
  },
  "x-content": {
    kind: "content",
    path: "/i/account_analytics/content",
    ranges: ["7D", "2W", "4W", "3M"],
  },
  "x-video": {
    kind: "video",
    path: "/i/account_analytics/video",
    ranges: ["48H", "7D", "2W", "4W", "3M", "1Y"],
  },
  "x-audience": {
    kind: "audience",
    path: "/i/account_analytics/audience",
    ranges: ["7D", "28D", "3M"],
  },
} as const satisfies Record<
  string,
  { readonly kind: Kind; readonly path: string; readonly ranges: ReadonlyArray<Range> }
>;

export type XSection = keyof typeof PAGES;
export const isXSection = (id: string): id is XSection => id in PAGES;

const isKind = <K extends Kind>(
  answer: EngineAccountAnalytics | undefined,
  kind: K,
): answer is Extract<EngineAccountAnalytics, { readonly kind: K }> => answer?.kind === kind;

/**
 * Opens X's analytics page for `section` in the engine while the section is open, and reads X's
 * answer for the range X's page shows. A range pick presses X's own button there; the store keeps
 * it as X's range until X's page answers otherwise. Without X's claims, what X's page shows (its
 * upsell or its analytics) says whether the account has them.
 */
function useXAnalytics(section: XSection) {
  const page = PAGES[section];
  const url = `https://x.com${page.path}`;
  const analytics = useAtomValue(engineAtom).accountAnalytics;
  const { access, answers } = analytics;
  const setEngine = useAtomSet(engineAtom);
  const days = analyticsRange(analytics, page.kind);
  // Under 50 followers X's overview draws no range buttons: the one range X answered is its range.
  const only = [...answers.keys()].filter((k) => k.startsWith(`${page.kind}:`));
  const key =
    days === undefined ? (only.length === 1 ? only[0] : undefined) : `${page.kind}:${days}`;
  const answer = key === undefined ? undefined : answers.get(key);
  const loaded = useRef<Promise<unknown>>(Promise.resolve());
  const live = useRef(new AbortController());
  // The range X's page shows, from its selected range button: on open and with each answer.
  const readShown = useCallback(
    (signal: AbortSignal) =>
      void xAnalyticsSelected(page.path, page.ranges, loaded.current, signal).then((label) => {
        const read = page.ranges.find((r) => r === label);
        if (read !== undefined && !signal.aborted)
          setEngine(updateEngine((s) => sawAnalyticsRange(s, page.kind, DAYS[read])));
      }),
    [page, setEngine],
  );
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- reads X's selected range again when X's page answers, which may follow a range change on x.com.
  useEffect(() => {
    if (answers.size > 0) readShown(live.current.signal);
  }, [answers, readShown]);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- moves the engine (the session view) to X's analytics page while this section is open, reads whether X shows it or its upsell, and ends a pick still waiting there after.
  useEffect(() => {
    const mine = new AbortController();
    live.current = mine;
    loaded.current = xGo(url);
    void xAnalyticsUpsell(page.path, loaded.current, mine.signal).then((upsell) => {
      if (upsell !== null) setEngine(updateEngine((s) => sawAnalyticsPage(s, upsell)));
    });
    readShown(mine.signal);
    return () => {
      mine.abort();
      xOverEnded();
      // A pick still on its way goes with the section; on return X's page says the range.
      setEngine(
        updateEngine((s) => {
          const picked = s.accountAnalytics.picking[page.kind];
          return picked === undefined ? s : endAnalyticsPick(s, page.kind, picked);
        }),
      );
    };
  }, [url, page, setEngine, readShown]);
  return {
    url,
    answer,
    answers,
    // X's gate lets in some accounts its claims do not name (verified organisations): an answer wins.
    locked: access === false && answer === undefined,
    tabs: (
      <HeaderTabs<string>
        label="Range"
        tabs={page.ranges.map((r) => ({ id: r, label: r }))}
        value={page.ranges.find((r) => DAYS[r] === days) ?? ""}
        onChange={(id) => {
          const picked = page.ranges.find((r) => r === id);
          if (picked === undefined || DAYS[picked] === days) return;
          const kind = page.kind;
          setEngine(updateEngine((s) => pickAnalyticsRange(s, kind, DAYS[picked])));
          const signal = live.current.signal;
          void xPickAnalyticsRange(page.path, picked, loaded.current, signal).then(
            async (pressed) => {
              // X's page says which range it shows; a read that says nothing after a press
              // that landed is the pick, never another range. A failed press changes nothing.
              const label = pressed
                ? ((await xAnalyticsSelected(
                    page.path,
                    page.ranges,
                    loaded.current,
                    signal,
                    picked,
                  )) ?? picked)
                : null;
              // The section let the pick go: its read says nothing, and its cleanup ended the pick.
              if (signal.aborted) return;
              const read = page.ranges.find((r) => r === label);
              setEngine(
                updateEngine((s) =>
                  endAnalyticsPick(
                    read === undefined ? s : sawAnalyticsRange(s, kind, DAYS[read]),
                    kind,
                    DAYS[picked],
                  ),
                ),
              );
            },
          );
        }}
      />
    ),
    reload: () => {
      loaded.current = xNavigate(url);
    },
    /** Picks `label` in X's own metric dropdown on this page, one of `labels`. */
    pickMetric: (label: string, labels: ReadonlyArray<string>) =>
      void xPickAnalyticsMetric(page.path, label, labels, loaded.current, live.current.signal),
    /** Picks `label` in X's Active followers window dropdown (the account overview's). */
    pickWindow: (label: string) =>
      void xPickActiveWindow(label, loaded.current, live.current.signal),
  };
}

/** X's own paywall for its analytics, as X's analytics page shows it to an account without Premium. */
export function Paywall() {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <p className="text-[15px] font-semibold">Advanced analytics with Plus</p>
      <p className="max-w-sm text-[13px] text-muted-foreground">
        See your profile analytics, understand your audience and more. Upgrade to continue.
      </p>
      <XLink href="https://x.com/i/premium_sign_up" className={cn(xPillSolid, "mt-2")}>
        Upgrade
      </XLink>
    </div>
  );
}

/**
 * A section's frame: its name, X's ranges, the way to X's own page, then X's paywall, the wait
 * for X's answer, or `children` once X answered.
 */
function XFrame({
  section,
  x,
  ranged = true,
  actions,
  children,
}: {
  readonly section: XSection;
  readonly x: ReturnType<typeof useXAnalytics>;
  /** False where X's page offers no range (an overview under 50 followers). */
  readonly ranged?: boolean;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={sectionLabel("/analyze", section)}
        tabs={x.locked || !ranged ? undefined : x.tabs}
        actions={
          <>
            {x.locked ? null : actions}
            <OpenOnX href={x.url} />
          </>
        }
      />
      {x.locked ? (
        <Paywall />
      ) : x.answer === undefined ? (
        <XEmpty
          empty={
            isElectron
              ? "Loading X's analytics."
              : "X's analytics come from X's own page, in the desktop app."
          }
          onReopen={x.reload}
        />
      ) : (
        children
      )}
    </div>
  );
}

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const dayLabel = (from: string, i: number) =>
  new Date(Date.parse(from) + i * DAY_MS).toLocaleDateString("en", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
/** An hour of X's hourly overview as X's chart names it: from its local midnight. */
const hourLabel = (from: string, i: number) =>
  new Date(Date.parse(from) + i * HOUR_MS).toLocaleString("en", {
    weekday: "short",
    hour: "numeric",
  });
const count = (n: number) => n.toLocaleString("en", { maximumFractionDigits: 1 });
const COMPACT = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const percent = (n: number, digits = 1) => `${(n * 100).toFixed(digits)}%`;
/** A share in percent as X's breakdowns write it: to a tenth, X's percent format. */
const SHARE = new Intl.NumberFormat("en", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/** The engagements X's overview counts. */
const ENGAGING = ["Bookmark", "Likes", "ProfileVisits", "Retweets", "Replies", "Share"];

/** What X's page derives from its counts: engagements, their rate, and posts. */
const derive = (m: EngineMetrics): EngineMetrics => {
  const engagements = ENGAGING.reduce((n, k) => n + (m[k] ?? 0), 0);
  const impressions = m.Impressions ?? 0;
  return {
    ...m,
    Engagements: engagements,
    EngagementRate: impressions > 0 ? engagements / impressions : 0,
    CreatePost: (m.CreateTweet ?? 0) + (m.CreateQuote ?? 0),
  };
};

const sum = (days: ReadonlyArray<EngineMetrics>) => {
  const out: Record<string, number> = {};
  for (const day of days) for (const [k, v] of Object.entries(day)) out[k] = (out[k] ?? 0) + v;
  return out;
};

/** X's overview tiles, in X's order and words. */
const TILES = [
  ["Impressions", "Impressions"],
  ["EngagementRate", "Engagement rate"],
  ["Engagements", "Engagements"],
  ["ProfileVisits", "Profile visits"],
  ["Replies", "Replies"],
  ["Likes", "Likes"],
  ["Retweets", "Reposts"],
  ["Bookmark", "Bookmarks"],
  ["Share", "Shares"],
] as const;

/** What X's overview chart can show, in X's order. */
const CHART = [
  ["Impressions", "Impressions"],
  ["Likes", "Likes"],
  ["Engagements", "Engagements"],
  ["Bookmark", "Bookmarks"],
  ["Share", "Shares"],
  ["Follows", "New follows"],
  ["Replies", "Replies"],
  ["Retweets", "Reposts"],
  ["ProfileVisits", "Profile visits"],
  ["CreatePost", "Posts"],
] as const;

/** A number as X's tile shows it, with X's change on the range before when there was one. */
export function Tile({
  label,
  value,
  before,
}: {
  readonly label: string;
  readonly value: string;
  readonly before?: { readonly now: number; readonly prior: number };
}) {
  const change = before === undefined || before.prior === 0 ? null : before.now / before.prior - 1;
  return (
    <div className="flex min-w-0 flex-col gap-0.5" data-x-tile={label}>
      <span className="truncate text-xs text-muted-foreground">{label}</span>
      <span className="flex items-baseline gap-2">
        <span className="font-mono text-[22px] leading-7 tabular-nums">{value}</span>
        {change === null || change === 0 ? null : (
          <span
            className={cn(
              "font-mono text-2xs tabular-nums",
              change > 0 ? "text-success-foreground" : "text-error-foreground",
            )}
          >
            {change > 0 ? "↑" : "↓"}
            {Math.abs(Math.round(change * 100))}%
          </span>
        )}
      </span>
    </div>
  );
}

const pickerClass =
  "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-[var(--control-radius)] px-2 text-[13px] text-muted-foreground outline-hidden transition-colors duration-150 hover:bg-white/[0.05] hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-[popup-open]:text-foreground";

/** One of X's dropdowns: its options in X's order, the picked one checked. */
export function Picker<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  readonly label: string;
  readonly options: ReadonlyArray<readonly [T, string]>;
  readonly value: T;
  readonly onChange: (id: T) => void;
}) {
  return (
    <Menu
      align="end"
      label={label}
      trigger={
        <button
          type="button"
          // The visible pick is part of the name, so voice control finds it by what it says.
          aria-label={`${label}: ${options.find(([id]) => id === value)?.[1] ?? ""}`}
          className={pickerClass}
        >
          {options.find(([id]) => id === value)?.[1]}
          <ChevronDown className="size-3.5" />
        </button>
      }
    >
      {options.map(([id, text]) => (
        <MenuItem key={id} onClick={() => onChange(id)}>
          {text}
          {id === value ? <Check className="ml-auto size-3.5" /> : null}
        </MenuItem>
      ))}
    </Menu>
  );
}

/** X's Active followers windows, by X's id, in X's order and words. */
const WINDOWS = [
  ["OneHour", "Last hour"],
  ["ThreeHours", "Last 3 hours"],
  ["SixHours", "Last 6 hours"],
  ["OneDay", "Last 24 hours"],
] as const;

/**
 * X's Active followers tile: followers active on X within a window, of all of them. X's overview
 * carries the last 24 hours; another window is X's tile asking for it, which picking it here makes
 * X's own dropdown do. A count shows when X sends it.
 */
function ActiveFollowers({
  followers,
  onPick,
}: {
  readonly followers: number;
  readonly onPick: (label: string) => void;
}) {
  const active = useAtomValue(engineAtom).accountAnalytics.activeFollowers;
  // X's tile opens on the last 24 hours.
  const [shown, setShown] = useState<(typeof WINDOWS)[number][0]>("OneDay");
  const now = active.get(shown);
  return (
    <div className="flex min-w-0 items-start justify-between gap-2">
      <Tile
        label="Active followers"
        value={
          now === undefined
            ? "-"
            : `${now.approximate ? `≈${COMPACT.format(now.count)}` : count(now.count)} / ${count(followers)}`
        }
      />
      <Picker
        label="Active window"
        options={WINDOWS}
        value={shown}
        onChange={(picked) => {
          setShown(picked);
          const label = WINDOWS.find(([id]) => id === picked)?.[1];
          if (label !== undefined) onPick(label);
        }}
      />
    </div>
  );
}

/**
 * X's Account overview: its chart by day (by the hour for X's 48H), its tiles with their change,
 * and its followers: verified, and active lately.
 */
function OverviewSection() {
  const x = useXAnalytics("x-overview");
  const [metric, setMetric] = useState<(typeof CHART)[number][0]>("Impressions");
  // X draws bars until "Line" is picked.
  const [chart, setChart] = useState<"line" | "bar">("bar");
  const answer = isKind(x.answer, "overview") ? x.answer : undefined;
  // X's page offers its range and engagement numbers from 50 followers.
  const grown = answer === undefined || answer.followers >= 50;
  const verified =
    answer === undefined || answer.verifiedFollowers === null ? null : (
      <Tile
        label="Verified followers"
        value={`${count(answer.verifiedFollowers)} / ${count(answer.followers)}`}
      />
    );
  return (
    <XFrame section="x-overview" x={x} ranged={grown}>
      {answer === undefined ? null : !grown ? (
        <PageBody>
          <Section>
            <p className="mb-4 text-[13px] text-muted-foreground">
              Detailed engagement metrics become available once you reach 50 followers.
            </p>
            {verified}
          </Section>
        </PageBody>
      ) : (
        <PageBody className="@container">
          <Section
            title={CHART.find(([id]) => id === metric)?.[1] ?? metric}
            aside={
              <>
                <Picker label="Metric" options={CHART} value={metric} onChange={setMetric} />
                {/* X draws its hours as a line only. */}
                {answer.hours === null ? (
                  <HeaderTabs
                    label="Chart"
                    tabs={[
                      { id: "line", label: "Line" },
                      { id: "bar", label: "Bar" },
                    ]}
                    value={chart}
                    onChange={setChart}
                  />
                ) : null}
              </>
            }
          >
            <LineChart
              height={180}
              bars={answer.hours === null && chart === "bar"}
              points={
                answer.hours === null
                  ? answer.daily.map((day, i) => ({
                      label: dayLabel(answer.from, i),
                      value: derive(day)[metric] ?? 0,
                    }))
                  : answer.hours.map((hour, i) => ({
                      label: hourLabel(answer.from, i),
                      value: derive(hour)[metric] ?? 0,
                    }))
              }
            />
          </Section>
          <Section>
            <div className="grid grid-cols-2 gap-x-6 gap-y-4 @xl:grid-cols-5">
              <Totals now={derive(sum(answer.daily))} prior={derive(answer.previous)} />
            </div>
          </Section>
          <Section title="Followers">
            <div className="grid grid-cols-1 gap-x-6 gap-y-4 @xl:grid-cols-2">
              {verified}
              <ActiveFollowers followers={answer.followers} onPick={x.pickWindow} />
            </div>
          </Section>
        </PageBody>
      )}
    </XFrame>
  );
}

function Totals({ now, prior }: { readonly now: EngineMetrics; readonly prior: EngineMetrics }) {
  return TILES.map(([metric, label]) => (
    <Tile
      key={metric}
      label={label}
      value={metric === "EngagementRate" ? percent(now[metric] ?? 0) : count(now[metric] ?? 0)}
      before={{ now: now[metric] ?? 0, prior: prior[metric] ?? 0 }}
    />
  ));
}

/** X's content types and columns, in X's order. */
const TYPES = [
  ["all", "All"],
  ["posts", "Posts"],
  ["replies", "Replies"],
  ["community", "Community"],
] as const;
const COLUMNS = [
  ["Impressions", "Impressions"],
  ["Likes", "Likes"],
  ["Replies", "Replies"],
  ["Retweets", "Reposts"],
] as const;
type Sort = "date" | (typeof COLUMNS)[number][0];

/** Virtuoso's table, as wide as the page like every other table. */
const ContentTable: NonNullable<TableComponents<EngineAnalyticsPost>["Table"]> = ({
  context: _,
  ...props
}) => <table {...props} className={table.root} />;

const ofType = (p: EngineAnalyticsPost, type: (typeof TYPES)[number][0]) =>
  type === "all" ||
  (type === "replies" && p.reply) ||
  (type === "community" && p.community) ||
  (type === "posts" && !p.reply && !p.community);

/** X's Content: each post in the range with X's numbers; a post opens its own Post Analytics. */
function ContentSection() {
  const x = useXAnalytics("x-content");
  const handle = useAtomValue(viewerHandleAtom) ?? "i";
  const navigate = useNavigate();
  const [type, setType] = useState<(typeof TYPES)[number][0]>("posts");
  const [sort, setSort] = useState<{ readonly by: Sort; readonly desc: boolean }>({
    by: "date",
    desc: true,
  });
  const answer = isKind(x.answer, "content") ? x.answer : undefined;
  const value = (p: EngineAnalyticsPost) =>
    sort.by === "date" ? Date.parse(p.createdAt) : (p.metrics[sort.by] ?? 0);
  const rows = (answer?.posts ?? [])
    .filter((p) => ofType(p, type))
    .toSorted((a, b) => (value(a) - value(b)) * (sort.desc ? -1 : 1));
  const header = (by: Sort, label: string) => {
    const on = sort.by === by;
    const Arrow = sort.desc ? ChevronDown : ChevronUp;
    return (
      <th
        key={by}
        className={cn(table.th, "bg-background", by !== "date" && "text-right")}
        aria-sort={on ? (sort.desc ? "descending" : "ascending") : undefined}
      >
        <button
          type="button"
          className={cn(
            "inline-flex cursor-pointer items-center gap-0.5 transition-colors duration-150 hover:text-foreground",
            on && "text-foreground",
          )}
          // As on X: the open column flips its order; another starts high to low.
          onClick={() => setSort({ by, desc: on ? !sort.desc : true })}
        >
          {on ? <Arrow className="size-3" /> : null}
          {label}
        </button>
      </th>
    );
  };
  return (
    <XFrame
      section="x-content"
      x={x}
      actions={<Picker label="Type" options={TYPES} value={type} onChange={setType} />}
    >
      {rows.length === 0 ? (
        <Empty>No posts of this type in the range.</Empty>
      ) : (
        <TableVirtuoso
          className="min-h-0 flex-1 [--row-inset:24px]"
          data={rows}
          components={{ Table: ContentTable }}
          computeItemKey={(_, p) => p.postId}
          fixedHeaderContent={() => (
            <tr>
              {header("date", "Date")}
              {COLUMNS.map(([by, label]) => header(by, label))}
            </tr>
          )}
          itemContent={(_, p) => (
            <>
              <td className={cn(table.td, "py-2")}>
                <button
                  type="button"
                  className="flex max-w-xl cursor-pointer flex-col items-start text-left"
                  onClick={() =>
                    void navigate({
                      to: "/post/$id/analytics",
                      params: { id: p.postId },
                      search: { h: handle, via: "analytics" },
                    })
                  }
                >
                  <span className="text-xs text-muted-foreground">
                    {new Date(p.createdAt).toLocaleDateString("en", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </span>
                  <span className="line-clamp-2">{p.text}</span>
                </button>
              </td>
              {COLUMNS.map(([metric]) => (
                <td key={metric} className={cn(table.td, table.num)}>
                  {count(p.metrics[metric] ?? 0)}
                </td>
              ))}
            </>
          )}
        />
      )}
    </XFrame>
  );
}

/** A duration as X writes average watch time: m:ss, or h:mm:ss. */
export const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600
    ? `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`
    : `${Math.floor(s / 60)}:${two(s % 60)}`;
};

/** What X's Video overview charts by day, in X's order and words, and its unit. */
const VIDEO_CHART = [
  ["views", "Views"],
  ["watch", "Watch Time (hours)"],
  ["completion", "Completion Rate"],
  ["average", "Average Watch Time"],
] as const;
const VIDEO_UNIT = { views: "views", watch: "hours", completion: "%", average: "seconds" } as const;

/** A day's (or a range's) value of `metric` from X's video counts, as X's page derives it. */
const videoValue = (m: EngineMetrics, metric: (typeof VIDEO_CHART)[number][0]) => {
  const starts = m.PlaybackStart ?? 0;
  const watched = m.WatchTime ?? 0;
  switch (metric) {
    case "views":
      return m.VideoView ?? 0;
    case "watch":
      return Math.trunc(watched / 360_000) / 10;
    case "completion":
      return starts > 0 ? Math.round(((m.PlaybackComplete ?? 0) / starts) * 1000) / 10 : 0;
    case "average":
      return starts > 0 ? Math.round(watched / starts / 1000) : 0;
  }
};

/** X's Video Completion: the views at each stage of the video, as bars; X's line with none. */
function VideoCompletion({
  stages,
}: {
  readonly stages: ReadonlyArray<{ readonly stage: string; readonly views: number }>;
}) {
  return (
    <Section title="Video Completion">
      {stages.every((s) => s.views === 0) ? (
        <p className="text-[13px] text-muted-foreground">Not enough data available yet</p>
      ) : (
        <LineChart
          height={160}
          bars
          unit="views"
          points={stages.map((s) => ({ label: s.stage, value: s.views }))}
        />
      )}
    </Section>
  );
}

/**
 * X's Video overview: its four numbers for the range and one of them by day, its Video
 * Completion, then the user's videos; a video opens its own page.
 */
function VideoSection({ onOpen }: { readonly onOpen: (video: EngineAnalyticsVideo) => void }) {
  const x = useXAnalytics("x-video");
  const [metric, setMetric] = useState<(typeof VIDEO_CHART)[number][0]>("views");
  const answer = isKind(x.answer, "video") ? x.answer : undefined;
  const list = x.answers.get("videos");
  const videos = isKind(list, "videos") ? list.videos : undefined;
  const t = answer?.totals ?? {};
  const starts = t.PlaybackStart ?? 0;
  const watched = t.WatchTime ?? 0;
  const it = insetTable;
  return (
    <XFrame section="x-video" x={x}>
      <PageBody className="@container">
        <Section>
          <div className="grid grid-cols-2 gap-x-6 gap-y-4 @xl:grid-cols-4">
            <Tile label="Views" value={count(t.VideoView ?? 0)} />
            <Tile label="Watch Time (hours)" value={count(Math.trunc(watched / 360_000) / 10)} />
            <Tile
              label="Completion Rate"
              value={percent(starts > 0 ? (t.PlaybackComplete ?? 0) / starts : 0, 0)}
            />
            <Tile label="Average Watch Time" value={clock(starts > 0 ? watched / starts : 0)} />
          </div>
        </Section>
        {answer === undefined ? null : (
          <>
            <Section
              title={VIDEO_CHART.find(([id]) => id === metric)?.[1] ?? metric}
              aside={
                <Picker label="Metric" options={VIDEO_CHART} value={metric} onChange={setMetric} />
              }
            >
              <LineChart
                height={160}
                unit={VIDEO_UNIT[metric]}
                points={answer.daily.map((day, i) => ({
                  label: dayLabel(answer.from, i),
                  value: videoValue(day, metric),
                }))}
              />
            </Section>
            <VideoCompletion
              stages={(
                [
                  ["Start", "PlaybackStart"],
                  ["25%", "Playback25"],
                  ["50%", "Playback50"],
                  ["75%", "Playback75"],
                  ["Complete", "PlaybackComplete"],
                ] as const
              ).map(([stage, key]) => ({ stage, views: t[key] ?? 0 }))}
            />
          </>
        )}
        <Section title="Your videos">
          {videos === undefined ? (
            <p className="text-[13px] text-muted-foreground">Loading your videos from X.</p>
          ) : videos.length === 0 ? (
            <p className="text-[13px] text-muted-foreground">No videos yet.</p>
          ) : (
            <table className={it.root}>
              <thead>
                <tr>
                  <th className={it.th}>Video</th>
                  <th className={it.th}>Published date</th>
                  <th className={cn(it.th, "text-right")}>Views</th>
                </tr>
              </thead>
              <tbody>
                {videos.map((v) => (
                  <tr key={v.mediaKey} className={it.row}>
                    <td className={cn(it.td, "py-2")}>
                      <button
                        type="button"
                        className="flex cursor-pointer items-center gap-3 text-left"
                        onClick={() => onOpen(v)}
                      >
                        {v.previewUrl === null ? null : (
                          <img
                            alt=""
                            src={v.previewUrl}
                            className="h-9 w-16 rounded object-cover"
                          />
                        )}
                        <span className="flex flex-col">
                          <span className="line-clamp-1">{v.name || "Untitled"}</span>
                          <span className="font-mono text-2xs text-muted-foreground">
                            {clock(v.durationMs)}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className={cn(it.td, "text-xs text-muted-foreground")}>
                      {DATE.format(new Date(v.createdAt))}
                    </td>
                    <td className={cn(it.td, it.num)}>{count(v.views)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
      </PageBody>
    </XFrame>
  );
}

const DATE = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" });

/** X's shares as its lists draw them: the first `top`, largest first, then the rest as Other. */
const topShares = (
  shares: ReadonlyArray<readonly [label: string, share: number]>,
  top: number,
): ReadonlyArray<readonly [label: string, share: number]> => {
  const sorted = shares.toSorted((a, b) => b[1] - a[1]);
  return sorted.length <= top
    ? sorted
    : [...sorted.slice(0, top), ["Other", sorted.slice(top).reduce((n, [, v]) => n + v, 0)]];
};

/**
 * One of the user's videos on its own page of X's analytics, as X opens it, on All time: its
 * numbers, its views and watch time to date, its Video Completion, the posts that carry it, and
 * where and on what it was watched.
 */
function VideoPage({
  video,
  onBack,
}: {
  readonly video: EngineAnalyticsVideo;
  readonly onBack: () => void;
}) {
  const engine = useAtomValue(engineAtom);
  const handle = useAtomValue(viewerHandleAtom) ?? "i";
  const navigate = useNavigate();
  const [metric, setMetric] = useState<"views" | "watch">("views");
  const url = `https://x.com/i/account_analytics/video/${encodeURIComponent(video.mediaKey)}`;
  const stats = engine.videoStats.get(video.mediaKey);
  const posts = engine.videoPosts.get(video.mediaKey);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- moves the engine (the session view) to the video's own page of X's analytics while it is open.
  useEffect(() => {
    void xGo(url);
  }, [url]);
  // X's All time adds each day to the days before it.
  const series = stats?.series ?? [];
  const points = series.map((p, i) => {
    const sofar = series.slice(0, i + 1);
    return {
      label: new Date(p.at).toLocaleDateString("en", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      }),
      value:
        metric === "views"
          ? sofar.reduce((n, d) => n + d.views, 0)
          : Math.trunc(sofar.reduce((n, d) => n + d.watchMs, 0) / 360_000) / 10,
    };
  });
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={sectionLabel("/analyze", "x-video")}
        leading={
          <button
            type="button"
            aria-label="Back to videos"
            className="grid size-8 cursor-pointer place-items-center rounded-full hover:bg-white/[0.06]"
            onClick={onBack}
          >
            <ArrowLeft className="size-4" />
          </button>
        }
        actions={<OpenOnX href={url} />}
      />
      {stats === undefined ? (
        <XEmpty
          empty="Loading the video's analytics from X."
          onReopen={() => void xNavigate(url)}
        />
      ) : (
        <PageBody className="@container">
          <Section>
            <div className="flex flex-col gap-4 @xl:flex-row">
              {stats.previewUrl === null ? null : (
                <img
                  alt=""
                  src={stats.previewUrl}
                  className="aspect-video w-full rounded object-cover @xl:w-72"
                />
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <div>
                  <p className="line-clamp-2 text-[15px]">{stats.name || "Untitled"}</p>
                  <p className="text-xs text-muted-foreground">
                    Uploaded on {DATE.format(new Date(video.createdAt))}
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-x-6">
                  <Tile label="Views" value={count(stats.views)} />
                  <Tile label="Completion Rate" value={SHARE.format(stats.completionRate / 100)} />
                  <Tile label="Average Watch Time" value={clock(stats.averageWatchMs)} />
                </div>
              </div>
            </div>
          </Section>
          <Section
            title={metric === "views" ? "Views" : "Watch Time (hours)"}
            description="All time"
            aside={
              <Picker
                label="Metric"
                options={[
                  ["views", "Views"],
                  ["watch", "Watch Time (hours)"],
                ]}
                value={metric}
                onChange={setMetric}
              />
            }
          >
            <LineChart height={160} unit={metric === "views" ? "views" : "hours"} points={points} />
          </Section>
          <VideoCompletion stages={stats.quartiles} />
          <Section title={`Posts (${count(posts?.length ?? 0)})`}>
            {posts === undefined || posts.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">Not enough data available yet</p>
            ) : (
              <ul className="flex flex-col">
                {posts.map((p) => (
                  <li key={p.postId}>
                    <button
                      type="button"
                      className="flex w-full cursor-pointer items-baseline gap-3 py-1.5 text-left"
                      onClick={() =>
                        void navigate({
                          to: "/post/$id/analytics",
                          params: { id: p.postId },
                          search: { h: handle, via: "analytics" },
                        })
                      }
                    >
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {DATE.format(new Date(p.createdAt))}
                      </span>
                      <span className="line-clamp-1 flex-1">{p.text}</span>
                      <span className="font-mono text-xs tabular-nums">
                        {count(p.metrics.Impressions ?? 0)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <div className="grid gap-3 px-6 py-3 @2xl:grid-cols-2">
            <Breakdown
              title="Country"
              slices={topShares(
                stats.countries.map((c) => [regionName(c.name.toUpperCase()), c.share] as const),
                4,
              )}
            />
            <Breakdown
              title="Device"
              slices={stats.devices.map((d) => [d.name, d.share] as const)}
            />
          </div>
        </PageBody>
      )}
    </div>
  );
}

/** X's Video section: its overview, or one video's own page once opened from the list. */
function VideoTab() {
  const [open, setOpen] = useState<EngineAnalyticsVideo | null>(null);
  // The overview unmounts while a video shows, so going back moves the engine to it again.
  return open === null ? (
    <VideoSection onOpen={setOpen} />
  ) : (
    <VideoPage video={open} onBack={() => setOpen(null)} />
  );
}

/** What X's audience can break down, in X's order, and the engagement each counts. */
export const AUDIENCE_METRICS = [
  ["Likes", "Likes"],
  ["Impressions", "Impressions"],
  ["Bookmark", "Bookmarks"],
  ["Share", "Shares"],
  ["Follows", "New follows"],
  ["Replies", "Replies"],
  ["Retweets", "Reposts"],
  ["ProfileVisits", "Profile visits"],
] as const;
export type AudienceMetric = (typeof AUDIENCE_METRICS)[number][0];
export const ENGAGEMENT_OF: Readonly<Record<AudienceMetric, string>> = {
  Likes: "Fav",
  Impressions: "Displayed",
  Bookmark: "Bookmark",
  Share: "Share",
  Follows: "Follow",
  Replies: "Reply",
  Retweets: "Retweet",
  ProfileVisits: "ProfilePic",
};
/** X's client app ids by the device X names them. */
const APPS: Readonly<Record<string, string>> = {
  "129032": "iOS",
  "191841": "iOS",
  "557701": "iOS",
  "258901": "Android",
  "3033300": "Web",
  "28551627": "Other",
  "0": "Other",
};
const GENDERS = [
  ["Male", "Male"],
  ["Female", "Female"],
  ["Unknown", "Not specified"],
] as const;
const AGES = [
  ["Age13to17", "13-17"],
  ["Age18to24", "18-24"],
  ["Age25to34", "25-34"],
  ["Age35To44", "35-44"],
  ["Age45To54", "45-54"],
  ["Age55To64", "55-64"],
  ["AgeOver65", "65+"],
] as const;
export const DEVICES = ["iOS", "Android", "Web", "Other"] as const;
const NETWORK = [
  ["inNetwork", "Followers"],
  ["outNetwork", "Non-followers"],
] as const;
const regions = new Intl.DisplayNames(["en"], { type: "region" });
export const regionName = (code: string) => {
  try {
    return regions.of(code) ?? code;
  } catch {
    // Not a region code Intl knows: X's own word for it.
    return code;
  }
};

/**
 * Each slice's share in percent as X's page rounds it: down to a tenth, and what that leaves of
 * 100 to the largest. In X's order of operations, which floating point can tell apart.
 */
function shares(counts: ReadonlyMap<string, number>): ReadonlyMap<string, number> {
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  if (total === 0) return new Map();
  const sorted = [...counts].toSorted((a, b) => b[1] - a[1]);
  const floored = sorted.map(([k, n]) => [k, Math.floor(10 * ((n / total) * 100)) / 10] as const);
  const left = floored.reduce((u, [, v]) => u - v, 100);
  return new Map(
    floored.map(([k, v], i) => [k, i === 0 && left > 0 ? Number((v + left).toFixed(1)) : v]),
  );
}

/** How many countries X's Country lists before the rest are Other. */
const TOP_COUNTRIES = 5;

/**
 * X's Country as its page derives it: each country's plain share of the countries over a tenth of
 * a percent, unrounded, largest first, the top five and then the rest as Other.
 */
function countryShares(
  counts: ReadonlyMap<string, number>,
): ReadonlyArray<readonly [label: string, share: number]> {
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  const kept = [...counts]
    .filter(([, n]) => total > 0 && (n / total) * 100 >= 0.1)
    .toSorted((a, b) => b[1] - a[1]);
  const listed = kept.reduce((a, [, n]) => a + n, 0);
  const share = (n: number) => (n / listed) * 100;
  const top = kept.slice(0, TOP_COUNTRIES).map(([k, n]) => [regionName(k), share(n)] as const);
  if (kept.length <= TOP_COUNTRIES) return top;
  return [...top, ["Other", share(kept.slice(TOP_COUNTRIES).reduce((a, [, n]) => a + n, 0))]];
}

/** Sums the rows of one engagement type by a slice of them; rows without that slice are left out. */
const bySlice = (
  rows: ReadonlyArray<EngineAudienceRow>,
  type: string,
  slice: (r: EngineAudienceRow) => string | null | undefined,
) => {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const key = r.type === type ? slice(r) : null;
    if (key !== null && key !== undefined) counts.set(key, (counts.get(key) ?? 0) + r.count);
  }
  return counts;
};

/** A breakdown as X draws it: each slice's share as a bar, or X's line when it has none. */
export function Breakdown({
  title,
  slices,
}: {
  readonly title: string;
  readonly slices: ReadonlyArray<readonly [label: string, share: number]>;
}) {
  return (
    <Section title={title} className="m-0">
      {slices.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">Not enough data yet</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {slices.map(([label, share]) => (
            <li key={label} className="flex flex-col gap-1">
              <span className="flex justify-between text-[13px]">
                <span>{label}</span>
                <span className="font-mono text-xs tabular-nums">{SHARE.format(share / 100)}</span>
              </span>
              <span className="h-1.5 rounded-full bg-white/[0.06]">
                <span
                  className="block h-full rounded-full bg-foreground/70"
                  style={{ width: `${share}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** X's Active times days, Monday first, as X's page counts them. */
const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"] as const;
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const HOUR = new Intl.DateTimeFormat("en", { hour: "numeric", timeZone: "UTC" });
/** X's legend steps, least to most engaged. */
const LEGEND = [0.15, 0.4, 0.65, 0.85, 1];

/**
 * X's Active times as its page derives them, by `<weekday>-<hour>` in the viewer's zone (Monday
 * 0): each cell's average count, capped at Q3 + 1.5 IQR of the averages and scaled to 0..1. Null
 * when X counted nothing, where X's page draws no heatmap.
 */
function activeTimes(hours: ReadonlyArray<EngineActiveHour>): ReadonlyMap<string, number> | null {
  if (!hours.some((h) => h.count > 0)) return null;
  const byCell = new Map<string, Array<number>>();
  for (const h of hours) {
    const at = new Date(h.at);
    const key = `${(at.getDay() + 6) % 7}-${at.getHours()}`;
    byCell.set(key, [...(byCell.get(key) ?? []), h.count]);
  }
  const averages = [...byCell].map(
    ([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length] as const,
  );
  const sorted = averages.map(([, v]) => v).toSorted((a, b) => a - b);
  const q1 = sorted[Math.floor(sorted.length * 0.25)] ?? 0;
  const q3 = sorted[Math.floor(sorted.length * 0.75)] ?? 0;
  const cap = q3 + (q3 - q1) * 1.5;
  return new Map(averages.map(([k, v]) => [k, cap > 0 ? Math.min(v, cap) / cap : 0]));
}

/**
 * X's Active times heatmap for `metric`: days as columns, hours as rows, deeper where more engaged.
 * `hours` undefined until X's page answers for that metric.
 */
function ActiveTimes({
  hours,
  metric,
}: {
  readonly hours: ReadonlyArray<EngineActiveHour> | undefined;
  readonly metric: string;
}) {
  const cells = hours === undefined ? undefined : activeTimes(hours);
  return (
    <Section title="Active times" description="Last 28 days" className="m-0">
      {cells === undefined ? (
        <p className="text-[13px] text-muted-foreground">Loading X's Active times for {metric}.</p>
      ) : cells === null ? (
        <p className="text-[13px] text-muted-foreground">Not enough data yet</p>
      ) : (
        <>
          <div className="grid grid-cols-[repeat(7,1fr)_2.5rem] gap-0.5">
            {HOURS.map((h) => (
              <Fragment key={h}>
                {WEEKDAYS.map((day, d) => {
                  const v = cells.get(`${d}-${h}`);
                  return (
                    <span
                      key={day}
                      data-cell={`${d}-${h}`}
                      className="h-[7px] rounded-[1px] bg-primary"
                      style={{
                        opacity: v === undefined || v === 0 ? 0.15 : Math.min(0.15 + 0.85 * v, 1),
                      }}
                    />
                  );
                })}
                <span className="font-mono text-2xs leading-[7px] whitespace-nowrap text-muted-foreground">
                  {h % 4 === 0 ? HOUR.format(Date.UTC(2000, 0, 1, h)) : ""}
                </span>
              </Fragment>
            ))}
            {WEEKDAYS.map((day) => (
              <span key={day} className="mt-1 text-center font-mono text-2xs text-muted-foreground">
                {day}
              </span>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2 text-2xs text-muted-foreground">
            <span>Least engaged</span>
            <span className="flex h-1.5 flex-1 overflow-hidden rounded-full">
              {LEGEND.map((o) => (
                <span key={o} className="flex-1 bg-primary" style={{ opacity: o }} />
              ))}
            </span>
            <span>Most engaged</span>
          </div>
        </>
      )}
    </Section>
  );
}

const METRIC_LABELS = AUDIENCE_METRICS.map(([, label]) => label);

/**
 * X's Audience: who engaged by gender, age, country, device and following, for one engagement at a
 * time, and X's Active times for it. Picking an engagement picks it in X's own dropdown, which asks
 * X for that engagement's Active times.
 */
function AudienceSection() {
  const x = useXAnalytics("x-audience");
  const heatmaps = useAtomValue(engineAtom).accountAnalytics.heatmaps;
  // X opens on Likes.
  const [metric, setMetric] = useState<AudienceMetric>("Likes");
  const label = AUDIENCE_METRICS.find(([id]) => id === metric)?.[1] ?? metric;
  const answer = isKind(x.answer, "audience") ? x.answer : undefined;
  return (
    <XFrame
      section="x-audience"
      x={x}
      actions={
        <Picker
          label="Metric"
          options={AUDIENCE_METRICS}
          value={metric}
          onChange={(picked) => {
            setMetric(picked);
            const text = AUDIENCE_METRICS.find(([id]) => id === picked)?.[1];
            if (text !== undefined) x.pickMetric(text, METRIC_LABELS);
          }}
        />
      }
    >
      <PageBody className="@container">
        <AudienceBreakdowns rows={answer?.rows ?? []} metric={metric}>
          <ActiveTimes hours={heatmaps.get(metric)} metric={label} />
        </AudienceBreakdowns>
      </PageBody>
    </XFrame>
  );
}

/**
 * Who engaged, for one engagement, as X's audience breaks it down: gender, age, country and
 * device, then `children`, then followers or not. Inside a `@container`.
 */
export function AudienceBreakdowns({
  rows,
  metric,
  children,
}: {
  readonly rows: ReadonlyArray<EngineAudienceRow>;
  readonly metric: AudienceMetric;
  readonly children?: ReactNode;
}) {
  const type = ENGAGEMENT_OF[metric];
  const of = (
    slice: (r: EngineAudienceRow) => string | null | undefined,
    order: ReadonlyArray<readonly [string, string]>,
  ) => {
    const s = shares(bySlice(rows, type, slice));
    return s.size === 0 ? [] : order.map(([k, text]) => [text, s.get(k) ?? 0] as const);
  };
  return (
    <div className="grid gap-3 px-6 py-3 @2xl:grid-cols-2">
      <Breakdown
        title="Gender"
        slices={of(
          (r) =>
            r.gender === null || r.gender === "Male" || r.gender === "Female"
              ? r.gender
              : "Unknown",
          GENDERS,
        )}
      />
      <Breakdown title="Age" slices={of((r) => (r.age === "Unknown" ? null : r.age), AGES)} />
      <Breakdown
        title="Country"
        slices={countryShares(
          bySlice(rows, type, (r) =>
            r.country === "Other" || r.country === "" ? null : r.country,
          ),
        )}
      />
      <Breakdown
        title="Device"
        slices={of(
          (r) => (r.app === null ? null : APPS[r.app]),
          DEVICES.map((d) => [d, d] as const),
        )}
      />
      {children}
      {/* X splits every engagement but new follows by who follows the user. */}
      {metric === "Follows" ? null : (
        <Breakdown
          title="Following"
          slices={of(
            (r) => (r.inNetwork === null ? null : r.inNetwork ? "inNetwork" : "outNetwork"),
            NETWORK,
          )}
        />
      )}
    </div>
  );
}

/**
 * X's own account analytics as Analyze sections, read from X's page in the engine through the
 * session: free, and on X a Premium feature, so an account without it sees X's paywall.
 */
export function XAnalyticsSection({ section }: { readonly section: XSection }) {
  switch (section) {
    case "x-overview":
      return <OverviewSection />;
    case "x-content":
      return <ContentSection />;
    case "x-video":
      return <VideoTab />;
    case "x-audience":
      return <AudienceSection />;
  }
}
