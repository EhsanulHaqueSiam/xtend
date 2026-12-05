import { useAtomSet, useAtomValue } from "@effect/atom-react";
import type {
  EngineBroadcastCounts,
  EngineBroadcastRow,
  EngineBroadcastStats,
  EngineBroadcastViews,
} from "@xtend/contracts";
import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type TableComponents, TableVirtuoso } from "react-virtuoso";

import { isElectron } from "../../env";
import { cn } from "../../lib/utils";
import {
  type BroadcastHours,
  engineAtom,
  sawAnalyticsPage,
  updateEngine,
} from "../../state/engine";
import {
  LIVE_ANALYTICS,
  xAnalyticsUpsell,
  xGo,
  xMoreBroadcasts,
  xNavigate,
  xPickBroadcastRange,
} from "../../state/x";
import { HeaderTabs, PageHeader } from "../PageHeader";
import { sectionLabel } from "../shell/sections";
import { Empty, PageBody, Section, table } from "../ui/layout";
import { OpenOnX } from "../ui/x-link";
import { useMore, XEmpty } from "../xnative/XRows";
import { LineChart } from "./ui";
import { Breakdown, clock, DEVICES, Paywall, Picker, regionName } from "./XAnalytics";

const DATE = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" });
const TIME = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "numeric", hour12: true });
const HOUR = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric" });
const DAY = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });
const count = (n: number) => n.toLocaleString("en");
/** X's words for a broadcast's state. */
const STATE: Readonly<Record<string, string>> = {
  Running: "Live",
  NotStarted: "Scheduled",
  Ended: "Ended",
  Canceled: "Canceled",
  PrePublished: "Pre-Published",
  TimedOut: "Timed Out",
};
/** X's filters, in X's order; they narrow the list X sent, asking X for nothing. */
const FILTERS = [
  ["all", "All"],
  ["live", "Live"],
  ["scheduled", "Scheduled"],
  ["ended", "Ended"],
] as const;
type Filter = (typeof FILTERS)[number][0];
const shows = (b: EngineBroadcastRow, filter: Filter) =>
  filter === "all" ||
  (filter === "live" && b.state === "Running") ||
  (filter === "scheduled" &&
    b.scheduledStart !== null &&
    b.state !== "Running" &&
    b.state !== "Ended") ||
  (filter === "ended" && b.state === "Ended");
/** X's default order, newest first, by when it is scheduled or else when it started. */
const dated = (b: EngineBroadcastRow) => Date.parse(b.scheduledStart ?? b.startedAt ?? "") || 0;
/** A broadcast's length, from when it started to when it ended; null for one that has not. */
const length = (b: EngineBroadcastRow) =>
  b.startedAt === null || b.endedAt === null
    ? null
    : Math.max(0, Date.parse(b.endedAt) - Date.parse(b.startedAt));

/**
 * X's Live analytics for the user's own broadcasts, read from X's page (x.com/i/account_analytics/live
 * and a broadcast's own page under it) while the section is open; X's paywall without Premium.
 */
export function XLiveSection() {
  const { broadcastList, broadcastMore, broadcastStats, broadcastHours, accountAnalytics } =
    useAtomValue(engineAtom);
  const setEngine = useAtomSet(engineAtom);
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const url = `https://x.com${LIVE_ANALYTICS}${open === null ? "" : `/${open}`}`;
  const loaded = useRef<Promise<unknown>>(Promise.resolve());
  const live = useRef(new AbortController());
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- moves the engine (the session view) to X's Live analytics page for what the section shows, and reads whether X shows it or its upsell.
  useEffect(() => {
    const mine = new AbortController();
    live.current = mine;
    loaded.current = xGo(url);
    if (open === null)
      void xAnalyticsUpsell(LIVE_ANALYTICS, loaded.current, mine.signal).then((upsell) => {
        if (upsell !== null) setEngine(updateEngine((s) => sawAnalyticsPage(s, upsell)));
      });
    return () => mine.abort();
  }, [url, open, setEngine]);
  // X's gate lets in some accounts its claims do not name: X's answer wins.
  const locked = accountAnalytics.access === false && broadcastList === null;
  const stats = open === null ? undefined : broadcastStats.get(open);
  const rows = (broadcastList ?? [])
    .filter((b) => shows(b, filter))
    .toSorted((a, b) => dated(b) - dated(a));
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={sectionLabel("/analyze", "x-live")}
        leading={
          open === null ? undefined : (
            <button
              type="button"
              aria-label="Back to broadcasts"
              className="grid size-8 cursor-pointer place-items-center rounded-full hover:bg-white/[0.06]"
              onClick={() => setOpen(null)}
            >
              <ArrowLeft className="size-4" />
            </button>
          )
        }
        actions={
          <>
            {locked || open !== null ? null : (
              <Picker label="Filter" options={FILTERS} value={filter} onChange={setFilter} />
            )}
            <OpenOnX href={url} />
          </>
        }
      />
      {locked ? (
        <Paywall />
      ) : open !== null ? (
        stats === undefined ? (
          <XEmpty
            empty="Loading the broadcast's analytics from X."
            onReopen={() => void xNavigate(url)}
          />
        ) : stats === null ? (
          <Empty>X has no analytics for this broadcast. It may have been deleted.</Empty>
        ) : (
          <BroadcastStats
            // X's page opens a broadcast on 48H.
            key={open}
            stats={stats}
            hours={broadcastHours}
            onRange={(label) =>
              void xPickBroadcastRange(open, label, loaded.current, live.current.signal)
            }
          />
        )
      ) : broadcastList === null ? (
        <XEmpty
          empty={
            isElectron
              ? "Loading X's Live analytics."
              : "X's analytics come from X's own page, in the desktop app."
          }
          onReopen={() => void xNavigate(url)}
        />
      ) : rows.length === 0 ? (
        <Empty>No broadcasts available for the selected filter</Empty>
      ) : (
        <BroadcastList
          broadcasts={rows}
          listed={broadcastList.length}
          more={broadcastMore}
          onOpen={setOpen}
        />
      )}
    </div>
  );
}

type Open = (broadcastId: string) => void;

/** Virtuoso's table and rows: as wide as the page, a row opens its broadcast. */
const BroadcastTable: NonNullable<TableComponents<EngineBroadcastRow, Open>["Table"]> = ({
  context: _,
  ...props
}) => <table {...props} className={table.root} />;
const BroadcastTableRow: NonNullable<TableComponents<EngineBroadcastRow, Open>["TableRow"]> = ({
  context: onOpen,
  item,
  ...props
}) => (
  <tr
    {...props}
    data-x="broadcast-row"
    className={cn(table.row, "cursor-pointer")}
    onClick={() => onOpen(item.broadcastId)}
  />
);

/**
 * The user's broadcasts in X's columns, X's next page read as the reader scrolls toward the end
 * while X has more. `listed` is how many X has sent, whatever the filter shows.
 */
function BroadcastList({
  broadcasts,
  listed,
  more,
  onOpen,
}: {
  readonly broadcasts: ReadonlyArray<EngineBroadcastRow>;
  readonly listed: number;
  readonly more: boolean;
  readonly onOpen: Open;
}) {
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const atEnd = useMore(more ? scroller : null, "x-live", listed, xMoreBroadcasts, true);
  const th = cn(table.th, "bg-background");
  return (
    <TableVirtuoso
      className="min-h-0 flex-1 [--row-inset:24px]"
      data={broadcasts}
      context={onOpen}
      components={{ Table: BroadcastTable, TableRow: BroadcastTableRow }}
      scrollerRef={(el) => setScroller(el instanceof HTMLElement ? el : null)}
      computeItemKey={(_, b) => b.broadcastId}
      {...(more ? { endReached: atEnd } : {})}
      fixedHeaderContent={() => (
        <tr>
          <th className={th}>Status</th>
          <th className={th}>Broadcast</th>
          <th className={th}>Date</th>
          <th className={cn(th, "text-right")}>Minutes Watched</th>
          <th className={cn(th, "text-right")}>Views</th>
          <th className={cn(th, "text-right")}>Viewers</th>
        </tr>
      )}
      itemContent={(_, b) => <BroadcastCells broadcast={b} onOpen={() => onOpen(b.broadcastId)} />}
    />
  );
}

function BroadcastCells({
  broadcast: b,
  onOpen,
}: {
  readonly broadcast: EngineBroadcastRow;
  readonly onOpen: () => void;
}) {
  return (
    <>
      <td className={cn(table.td, "py-2 text-xs font-semibold uppercase")}>
        {STATE[b.state] ?? b.state}
      </td>
      <td className={cn(table.td, "py-2")}>
        <button
          type="button"
          className="flex cursor-pointer items-center gap-3 text-left"
          onClick={onOpen}
        >
          {b.imageUrl === null ? (
            <span className="h-8 w-14 shrink-0 rounded bg-white/[0.06]" />
          ) : (
            <img alt="" src={b.imageUrl} className="h-8 w-14 shrink-0 rounded object-cover" />
          )}
          <span className="line-clamp-2 font-medium">{b.title || "Untitled"}</span>
        </button>
      </td>
      <td className={cn(table.td, "py-2 whitespace-nowrap")}>
        <BroadcastDate broadcast={b} />
      </td>
      <td className={cn(table.td, table.num)}>{count(b.minutesWatched)}</td>
      <td className={cn(table.td, table.num)}>{count(b.views)}</td>
      <td className={cn(table.td, table.num)}>{count(b.viewers)}</td>
    </>
  );
}

/** X's Date column: the day, then the hours it ran, or when it is scheduled for. */
function BroadcastDate({ broadcast: b }: { readonly broadcast: EngineBroadcastRow }) {
  const when = b.startedAt ?? b.scheduledStart;
  if (when === null) return <span className="text-muted-foreground">Not available</span>;
  const at = new Date(when);
  return (
    <span className="flex flex-col">
      <span>{DATE.format(at)}</span>
      <span className="text-xs text-muted-foreground">
        {b.startedAt === null
          ? `Scheduled for: ${TIME.format(at)}`
          : b.endedAt === null
            ? TIME.format(at)
            : `${TIME.format(at)} - ${TIME.format(new Date(b.endedAt))}`}
      </span>
    </span>
  );
}

/** X's rows of Broadcast Metrics, each split Live, Replay and Total. */
const METRICS = [
  ["views", "Views"],
  ["viewers", "Unique Viewers"],
  ["minutesWatched", "Minutes Watched"],
] as const satisfies ReadonlyArray<readonly [keyof EngineBroadcastCounts, string]>;
/** X's ranges since the broadcast happened, each needing that many days behind it. */
const RANGES = [
  ["48H", 2],
  ["7D", 7],
  ["2W", 14],
  ["4W", 28],
] as const;
type Range = (typeof RANGES)[number][0];
const CHART = [
  ["views", "Views"],
  ["minutesWatched", "Watch Time"],
] as const;

/**
 * X's numbers for one broadcast: its Broadcast Metrics split Live, Replay and Total, its Live
 * Viewers by the minute once it is over, its views and watch time for X's range (`onRange` presses
 * X's own), and its views by country and device.
 */
function BroadcastStats({
  stats,
  hours,
  onRange,
}: {
  readonly stats: EngineBroadcastStats;
  readonly hours: ReadonlyMap<string, BroadcastHours>;
  readonly onRange: (label: Range) => void;
}) {
  const [range, setRange] = useState<Range>("48H");
  // The day the broadcast's page opened, as X's page takes it.
  const [today] = useState(() => new Date());
  const [metric, setMetric] = useState<(typeof CHART)[number][0]>("views");
  const long = length(stats);
  const days = RANGES.find(([r]) => r === range)?.[1] ?? 2;
  const shown = hours.get(`${stats.broadcastId}:${days}`);
  const buckets = shown === undefined ? undefined : bucket(shown);
  // As on X: a range longer than the broadcast's days so far is not offered.
  const since =
    stats.startedAt === null ? Infinity : calendarDays(new Date(stats.startedAt), today);
  const columns = [
    ["Live", stats.live],
    ["Replay", stats.replay],
    ["Total", stats],
  ] as const;
  const points = stats.concurrent.map((viewers, minute) => ({
    label: clock(minute * 60_000),
    value: viewers,
  }));
  return (
    <PageBody className="@container">
      <Section
        title={stats.title || "Untitled Broadcast"}
        description={[
          stats.startedAt === null ? null : DATE.format(new Date(stats.startedAt)),
          long === null ? null : clock(long),
          STATE[stats.state] ?? stats.state,
        ]
          .filter((s) => s !== null && s !== "")
          .join(" · ")}
      >
        <table className={table.root} aria-label="Broadcast Metrics">
          <thead>
            <tr>
              <th className={table.th}>
                <span className="sr-only">Metric</span>
              </th>
              {columns.map(([label]) => (
                <th key={label} className={cn(table.th, "text-right")}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {METRICS.map(([key, label]) => (
              <tr key={key} className={table.row} data-x-metric={label}>
                <td className={cn(table.td, "text-muted-foreground")}>{label}</td>
                {columns.map(([column, counts]) => (
                  <td
                    key={column}
                    className={cn(table.td, table.num, column === "Total" && "font-semibold")}
                  >
                    {count(counts[key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      {/* X draws a broadcast's viewers once it is over. */}
      {stats.state === "Running" || stats.concurrent.length === 0 ? null : (
        <Section
          title="Live Viewers"
          description={`Peak Viewers: ${count(Math.max(...stats.concurrent))}`}
        >
          <LineChart points={points} unit="viewers" />
        </Section>
      )}
      <Section
        title={CHART.find(([id]) => id === metric)?.[1] ?? metric}
        description={
          buckets === undefined
            ? `Loading the broadcast's first ${range} from X.`
            : `${count(buckets.reduce((n, b) => n + b[metric], 0))} ${metric === "views" ? "views" : "minutes"} in its first ${range}`
        }
        aside={
          <>
            <Picker label="Metric" options={CHART} value={metric} onChange={setMetric} />
            <HeaderTabs
              label="Range"
              tabs={RANGES.filter(([, d]) => d === 2 || since >= d).map(([r]) => ({
                id: r,
                label: r,
              }))}
              value={range}
              onChange={(picked) => {
                if (picked === range) return;
                setRange(picked);
                onRange(picked);
              }}
            />
          </>
        }
      >
        {buckets === undefined ? null : (
          <LineChart
            bars
            height={160}
            unit={metric === "views" ? "views" : "minutes"}
            points={buckets.map((b) => ({ label: b.label, value: b[metric] }))}
          />
        )}
      </Section>
      <div className="grid gap-3 px-6 py-3 @2xl:grid-cols-2">
        <Breakdown title="Country" slices={countryShares(stats.countries)} />
        <Breakdown title="Device" slices={deviceShares(stats.devices)} />
      </div>
    </PageBody>
  );
}

/** Whole calendar days from `from` to `to`, in local time, as X's range counts them. */
const calendarDays = (from: Date, to: Date) =>
  Math.round(
    (new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime() -
      new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime()) /
      86_400_000,
  );

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/**
 * X's chart of a broadcast's range as its page builds it: every hour from the hour it started to
 * the range's end, an hour X sent nothing for at 0, summed by day (UTC) from 14 days.
 */
function bucket(answer: BroadcastHours) {
  const sent = new Map(answer.hours.map((h) => [Date.parse(h.at), h]));
  const times = [...sent.keys()];
  const from = Math.min(Math.floor(Date.parse(answer.from) / HOUR_MS) * HOUR_MS, ...times);
  const to = Math.max(Date.parse(answer.from) + answer.days * DAY_MS, ...times);
  const daily = Math.ceil((to - from) / DAY_MS) >= 14;
  const out = new Map<number, { label: string; views: number; minutesWatched: number }>();
  for (let t = from; t <= to; t += HOUR_MS) {
    const key = daily ? Math.floor(t / DAY_MS) * DAY_MS : t;
    const b = out.get(key) ?? {
      label: (daily ? DAY : HOUR).format(new Date(key)),
      views: 0,
      minutesWatched: 0,
    };
    const h = sent.get(t);
    out.set(key, {
      ...b,
      views: b.views + (h?.views ?? 0),
      minutesWatched: b.minutesWatched + (h?.minutesWatched ?? 0),
    });
  }
  return [...out.values()];
}

/** How many countries X's Country lists before the rest are Other. */
const TOP_COUNTRIES = 4;

/** X's Country: each country's share of all views, largest first, the top four and then Other. */
function countryShares(countries: ReadonlyArray<EngineBroadcastViews>) {
  const total = countries.reduce((n, c) => n + c.views, 0);
  if (total === 0) return [];
  const sorted = countries.toSorted((a, b) => b.views - a.views);
  const share = (n: number) => (n / total) * 100;
  const top = sorted
    .slice(0, TOP_COUNTRIES)
    .map((c) => [regionName(c.key.toUpperCase()), share(c.views)] as const);
  if (sorted.length <= TOP_COUNTRIES) return top;
  return [
    ...top,
    ["Other", share(sorted.slice(TOP_COUNTRIES).reduce((n, c) => n + c.views, 0))] as const,
  ];
}

/** X's Device: X's device names gathered into iOS, Android, Web and Other, as X's page does. */
function deviceShares(devices: ReadonlyArray<EngineBroadcastViews>) {
  const of = (key: string): (typeof DEVICES)[number] => {
    const k = key.toLowerCase();
    if (k === "unknown" || k === "other") return "Other";
    if (k.includes("iphone") || k.includes("ipad") || k.includes("ios")) return "iOS";
    if (k.includes("android")) return "Android";
    return k.includes("web") ? "Web" : "Other";
  };
  const sums = new Map<string, number>();
  for (const d of devices) sums.set(of(d.key), (sums.get(of(d.key)) ?? 0) + d.views);
  const total = [...sums.values()].reduce((a, b) => a + b, 0);
  return total === 0 ? [] : DEVICES.map((d) => [d, ((sums.get(d) ?? 0) / total) * 100] as const);
}
