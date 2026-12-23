import { useAtomValue } from "@effect/atom-react";
import type { EngineRealtime } from "@xtend/contracts";
import { useState } from "react";

import { cn } from "../../lib/utils";
import { engineAtom } from "../../state/engine";
import { LineChart } from "../analyze/ui";
import {
  AUDIENCE_METRICS,
  AudienceBreakdowns,
  type AudienceMetric,
  ENGAGEMENT_OF,
  Picker,
  Tile,
} from "../analyze/XAnalytics";
import { Section } from "../ui/layout";
import { useOpenPost } from "./Timeline";
import { QuoteBox } from "./XPostView";
import { XEmpty } from "./XRows";

/** X's Post Analytics numbers, by X's metric name, in X's order and words. */
const METRICS = [
  ["Impressions", "Impressions"],
  ["Engagements", "Engagements"],
  ["DetailExpands", "Detail expands"],
  ["ProfileVisits", "Profile visits"],
  ["LinkClicks", "Link clicks"],
] as const;

/** The numbers X's account analytics draws for a post, by X's metric name, in X's order and words. */
const TOTALS = [
  ["Impressions", "Impressions"],
  ["Likes", "Likes"],
  ["Replies", "Replies"],
  ["Retweets", "Reposts"],
  ["EngagementRate", "Engagement rate"],
  ["ProfileVisits", "Profile visits"],
  ["Follows", "New follows"],
  ["Bookmark", "Bookmarks"],
  ["Share", "Shares"],
  ["MediaViews", "Media views"],
] as const;

const MINUTE_MS = 60_000;
const MINUTE = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" });

/** X's last hour of `type` by the minute, the 60 minutes up to the end X asked for. */
const lastHour = (realtime: EngineRealtime, type: string) => {
  const end = Math.floor(Date.parse(realtime.to) / MINUTE_MS) * MINUTE_MS;
  const counts = new Map<number, number>();
  for (const m of realtime.minutes) {
    const at = Math.floor(Date.parse(m.at) / MINUTE_MS) * MINUTE_MS;
    if (m.type === type) counts.set(at, (counts.get(at) ?? 0) + m.count);
  }
  return Array.from({ length: 60 }, (_, i) => {
    const at = end - (59 - i) * MINUTE_MS;
    return { label: MINUTE.format(at), value: counts.get(at) ?? 0 };
  });
};

/**
 * One of the user's own posts and X's Post Analytics for it, as X's page draws them: the post,
 * then Impressions large beside the other numbers. From Analyze, X's account analytics page for
 * it (`account`): X's totals, its last hour by the minute, and who engaged, for one engagement.
 */
export function PostAnalytics({
  postId,
  account = false,
  onReopen,
}: {
  readonly postId: string;
  readonly account?: boolean;
  readonly onReopen: () => void;
}) {
  const engine = useAtomValue(engineAtom);
  const openPost = useOpenPost();
  const post = engine.posts.get(postId);
  const counted = engine.analytics.get(postId);
  // X counts link clicks for every post, and draws them only on one with a link.
  const links = post !== undefined && (post.card !== null || /https?:\/\//.test(post.text));
  return (
    <>
      {post === undefined ? null : (
        <div className="px-4 pt-3">
          <QuoteBox quoted={post} onOpen={openPost} />
        </div>
      )}
      {account ? (
        <AccountPostAnalytics postId={postId} onReopen={onReopen} />
      ) : counted === undefined ? (
        <XEmpty key={postId} empty="Loading the post's analytics from X." onReopen={onReopen} />
      ) : (
        <dl data-x="analytics" className="grid grid-cols-3 gap-x-4 gap-y-5 px-4 py-4">
          {METRICS.filter(([metric]) => metric !== "LinkClicks" || links).map(
            ([metric, label], i) => (
              <div key={metric} className={cn(i === 0 && "row-span-2")}>
                <dt className="text-[13px] text-[#71767b]">{label}</dt>
                <dd
                  className={cn(
                    "font-bold tabular-nums",
                    i === 0 ? "text-[31px] leading-9" : "text-[20px] leading-7",
                  )}
                >
                  {(counted[metric] ?? 0).toLocaleString("en")}
                </dd>
              </div>
            ),
          )}
        </dl>
      )}
    </>
  );
}

/**
 * A post's page of X's account analytics: X's totals, then for one engagement (X opens on
 * Impressions) its last hour by the minute, which X's page asks for again every ten seconds while
 * it shows, and who engaged. Each part shows once X has sent it.
 */
function AccountPostAnalytics({
  postId,
  onReopen,
}: {
  readonly postId: string;
  readonly onReopen: () => void;
}) {
  const stats = useAtomValue(engineAtom).postStats.get(postId);
  const [metric, setMetric] = useState<AudienceMetric>("Impressions");
  const totals = stats?.totals;
  if (totals === undefined)
    return <XEmpty key={postId} empty="Loading the post's analytics from X." onReopen={onReopen} />;
  const impressions = totals.Impressions ?? 0;
  const label = AUDIENCE_METRICS.find(([id]) => id === metric)?.[1] ?? metric;
  return (
    <div className="@container flex flex-col pb-4">
      <Section>
        <div className="grid grid-cols-2 gap-x-3 gap-y-4 @md:grid-cols-5">
          {TOTALS.map(([id, text]) => (
            <Tile
              key={id}
              label={text}
              value={
                id === "EngagementRate"
                  ? `${(impressions > 0 ? ((totals.Engagements ?? 0) / impressions) * 100 : 0).toFixed(1)}%`
                  : (totals[id] ?? 0).toLocaleString("en")
              }
            />
          ))}
        </div>
      </Section>
      <Section
        title={label}
        description="Last hour"
        aside={
          <Picker label="Metric" options={AUDIENCE_METRICS} value={metric} onChange={setMetric} />
        }
      >
        {stats?.realtime === undefined ? (
          <p className="text-[13px] text-muted-foreground">Loading the last hour from X.</p>
        ) : (
          <LineChart
            height={120}
            bars
            unit={label.toLowerCase()}
            points={lastHour(stats.realtime, ENGAGEMENT_OF[metric])}
          />
        )}
      </Section>
      {stats?.audience === undefined ? null : (
        <AudienceBreakdowns rows={stats.audience} metric={metric} />
      )}
    </div>
  );
}
