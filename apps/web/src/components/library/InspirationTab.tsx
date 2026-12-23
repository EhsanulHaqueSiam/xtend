import { useAtomValue } from "@effect/atom-react";
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { isElectron } from "../../env";
import {
  at,
  engineAtom,
  type Inspiration,
  inspirationSurface,
  postOn,
  toXPost,
} from "../../state/engine";
import { INSPIRATION_URL, xGo, xNavigate, xOverEnded, xPickInspiration } from "../../state/x";
import { HeaderTabs, PageHeader } from "../PageHeader";
import { Menu, MenuItem } from "../ui/menu";
import { Popover } from "../ui/popover";
import { DetailSplit } from "../ui/split";
import { XEmpty } from "../xnative/XRows";
import { type AudienceKind, audienceLabel, audienceRows } from "./inspirationAudience";
import { PostGrid } from "./PostCard";
import { InspectorGroup, PostInspector } from "./PostInspector";
import { RemixButton, SaveButton, useSavedIds } from "./SaveButton";

/** X's filters in X's order: the label X's button draws, and the value its timelineId carries. */
const FILTERS = {
  period: [
    { id: "Daily", label: "Last 24h" },
    { id: "Weekly", label: "Last 7d" },
    { id: "Monthly", label: "Last 30d" },
  ],
  engagement: [
    { id: "Likes", label: "Most Likes" },
    { id: "Replies", label: "Most Replies" },
    { id: "Quotes", label: "Most Quotes" },
    { id: "Bookmarks", label: "Most Bookmarks" },
    { id: "Shares", label: "Most Shares" },
    { id: "VideoQualityViews", label: "Most Video Views" },
  ],
} as const;
type Filter = keyof typeof FILTERS;

const PILL =
  "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-[var(--control-radius)] px-2 text-[13px] text-muted-foreground outline-hidden transition-colors duration-150 hover:bg-white/[0.05] hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-[popup-open]:text-foreground";

const KINDS = [
  { id: "country", label: "Country" },
  { id: "language", label: "Language" },
] as const;

/** X's audience pill ("💬 EN") and the sheet under it: Country and Language, one of them at a time. */
function AudiencePicker({
  shown,
  onPick,
}: {
  readonly shown: Pick<Inspiration, "language" | "country">;
  readonly onPick: (kind: AudienceKind, row: { id: string; label: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<AudienceKind>("country");
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setKind(shown.language === "" ? "country" : "language");
        setOpen(next);
      }}
      className="w-64 p-1.5"
      trigger={
        <button type="button" className={PILL}>
          {audienceLabel(shown)}
          <ChevronDown className="size-3.5" />
        </button>
      }
    >
      <HeaderTabs label="Audience" tabs={KINDS} value={kind} onChange={setKind} />
      <div
        role="radiogroup"
        aria-label={kind === "country" ? "Country" : "Language"}
        className="mt-1.5 max-h-80 overflow-y-auto"
      >
        {audienceRows(kind).map((row) => (
          <button
            key={row.id}
            type="button"
            role="radio"
            aria-checked={row.id === shown[kind]}
            className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-[var(--control-radius)] px-2 text-left outline-hidden hover:bg-white/[0.07] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            onClick={() => {
              onPick(kind, row);
              setOpen(false);
            }}
          >
            {row.flag === undefined ? null : <span aria-hidden="true">{row.flag}</span>}
            {row.label}
            {row.id === shown[kind] ? <Check className="ml-auto size-3.5" /> : null}
          </button>
        ))}
      </div>
    </Popover>
  );
}

/**
 * X's Inspiration in the Library: the top posts for X's period and engagement, read from X's own
 * page by the engine and filtered as X's page is now, by country or language too. A pick presses
 * X's own button there and shows until X answers.
 */
export function InspirationTab() {
  const engine = useAtomValue(engineAtom);
  const saved = useSavedIds();
  const x = engine.inspiration;
  // The user's picks X has not answered yet: any answer from X since ends them.
  const [asked, setAsked] = useState<{
    readonly since: Inspiration | null;
    readonly period?: string;
    readonly engagement?: string;
    readonly language?: string;
    readonly country?: string;
  } | null>(null);
  const waiting = asked?.since === x ? asked : null;
  const shown = {
    period: waiting?.period ?? x?.period ?? "Daily",
    engagement: waiting?.engagement ?? x?.engagement ?? "Likes",
    language: waiting?.language ?? x?.language ?? "",
    country: waiting?.country ?? x?.country ?? "",
  };
  const surface = x === null ? null : inspirationSurface(shown);
  const posts =
    surface === null
      ? []
      : at(engine.lists, surface).flatMap((id) => {
          const post = postOn(engine, surface, id);
          return post === undefined ? [] : [toXPost(post)];
        });
  const [selected, setSelected] = useState<string | null>(null);
  const open = posts.find((p) => p.postId === selected);

  const loaded = useRef<Promise<unknown>>(Promise.resolve());
  const live = useRef(new AbortController());
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- moves the engine (the session view) to X's Inspiration while this section is open, and ends a pick still waiting there after.
  useEffect(() => {
    const mine = new AbortController();
    live.current = mine;
    loaded.current = xGo(INSPIRATION_URL);
    return () => {
      mine.abort();
      xOverEnded();
    };
  }, []);

  const pick = (filter: Filter, id: string) => {
    const label = FILTERS[filter].find((f) => f.id === id)?.label;
    if (label === undefined || shown[filter] === id) return;
    // A list X sent before stays: X may show it again from its own cache, sending nothing.
    setAsked({ ...waiting, since: x, [filter]: id });
    void xPickInspiration(filter, label, loaded.current, live.current.signal);
  };
  const pickAudience = (kind: AudienceKind, { id, label }: { id: string; label: string }) => {
    if (shown[kind] === id) return;
    // As on X, a country ends the language and a language the country.
    setAsked({ ...waiting, since: x, language: "", country: "", [kind]: id });
    void xPickInspiration(kind, label, loaded.current, live.current.signal);
  };

  return (
    <>
      <PageHeader
        title="Inspiration"
        tabs={
          <HeaderTabs
            label="Period"
            tabs={FILTERS.period}
            value={shown.period}
            onChange={(id) => pick("period", id)}
          />
        }
        actions={
          <>
            {x === null ? null : <AudiencePicker shown={shown} onPick={pickAudience} />}
            <Menu
              align="end"
              trigger={
                <button type="button" className={PILL}>
                  {FILTERS.engagement.find((f) => f.id === shown.engagement)?.label}
                  <ChevronDown className="size-3.5" />
                </button>
              }
            >
              {FILTERS.engagement.map((f) => (
                <MenuItem key={f.id} onClick={() => pick("engagement", f.id)}>
                  {f.label}
                  {f.id === shown.engagement ? <Check className="ml-auto size-3.5" /> : null}
                </MenuItem>
              ))}
            </Menu>
          </>
        }
      />
      <DetailSplit
        closable
        label="Selected post"
        detailKey={selected}
        detail={
          open === undefined ? null : (
            <PostInspector key={open.postId} post={open} onClose={() => setSelected(null)}>
              <InspectorGroup title="Act">
                <div className="flex flex-wrap items-center gap-1.5">
                  <SaveButton post={open} saved={saved.has(open.postId)} />
                  <RemixButton post={open} />
                </div>
              </InspectorGroup>
            </PostInspector>
          )
        }
        list={
          posts.length === 0 ? (
            <XEmpty
              key={surface ?? ""}
              empty={
                isElectron
                  ? "Loading X's top posts."
                  : "Inspiration comes from X's own page, in the desktop app."
              }
              onReopen={() => {
                loaded.current = xNavigate(INSPIRATION_URL);
              }}
            />
          ) : (
            <PostGrid
              items={posts.map((post) => ({ key: post.postId, post }))}
              selected={selected}
              onSelect={setSelected}
            />
          )
        }
      />
    </>
  );
}
