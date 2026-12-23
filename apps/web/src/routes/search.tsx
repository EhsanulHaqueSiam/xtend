import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { SlidersHorizontal } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { AdvancedSearch } from "../components/xnative/AdvancedSearch";
import { ListRow } from "../components/xnative/ListRow";
import { MediaGrid } from "../components/xnative/MediaGrid";
import { SaveSearch } from "../components/xnative/SaveSearch";
import { SortMenu } from "../components/xnative/SortMenu";
import { SearchSuggest } from "../components/xnative/SearchSuggest";
import { Timeline } from "../components/xnative/Timeline";
import { XColumn, XSearchBar, XTabs } from "../components/xnative/XColumn";
import { UserRow, XRows } from "../components/xnative/XRows";
import {
  at,
  engineAtom,
  LATEST_SORTS,
  type LatestSort,
  type SearchProduct,
  searchSurface,
  updateEngine,
} from "../state/engine";
import { xGo, xNavigate, xPickLatestSort } from "../state/x";

const KINDS = [
  { id: "top", label: "Top" },
  { id: "latest", label: "Latest" },
  { id: "people", label: "People" },
  { id: "media", label: "Media" },
  { id: "lists", label: "Lists" },
] as const;
/** X's own `f=` for each tab; Top has none. */
const X_TAB: Readonly<Record<Kind, string>> = {
  top: "",
  latest: "&f=live",
  people: "&f=user",
  media: "&f=media",
  lists: "&f=list",
};
/** The product X's results are keyed by, per tab. */
const PRODUCT: Readonly<Record<Kind, SearchProduct>> = {
  top: "Top",
  latest: "Latest",
  people: "People",
  media: "Media",
  lists: "Lists",
};
type Kind = (typeof KINDS)[number]["id"];

/** X's search ran by the engine in the session, free; operators (from:, min_faves:) work as on X. */
function SearchScreen() {
  const { q, f, advanced } = Route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const engine = useAtomValue(engineAtom);
  const [draft, setDraft] = useState(q);
  // A query opened from elsewhere (a hashtag, the palette) replaces what was typed.
  const [shownQ, setShownQ] = useState(q);
  if (q !== shownQ) {
    setShownQ(q);
    setDraft(q);
  }
  const open = useCallback(() => {
    // No query yet: X's Explore, whose search box gives X's recent searches and typeahead.
    if (q === "") return void xGo("https://x.com/explore");
    void xGo(`https://x.com/search?q=${encodeURIComponent(q)}&src=typed_query${X_TAB[f]}`);
  }, [q, f]);
  // "Load again": a full load of the same page, since X's router does nothing on the page it shows.
  const reload = () =>
    void (q === ""
      ? undefined
      : xNavigate(`https://x.com/search?q=${encodeURIComponent(q)}&src=typed_query${X_TAB[f]}`));

  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- moves the engine (the session view) to this screen's X page while it is open.
  useEffect(open, [open]);
  // Each query and tab has its own key, so a search X still holds shows at once.
  // Latest shows the sort X shows it in now; each sort is its own list.
  const surface = searchSurface(
    f === "latest" && engine.latestSort === "Relevant" ? "LatestRelevant" : PRODUCT[f],
    q,
  );
  const savedQuery = q.trim();
  const header = (
    <>
      <SearchSuggest query={draft} onQueryPick={setDraft}>
        <XSearchBar
          label="Search X"
          value={draft}
          onChange={setDraft}
          onSubmit={() => void navigate({ to: "/search", search: { q: draft.trim(), f } })}
          onBack={() => router.history.back()}
        >
          {savedQuery === "" ? null : <SaveSearch query={savedQuery} />}
          <button
            type="button"
            aria-label="Advanced search"
            className="no-drag -m-2 grid size-9 shrink-0 cursor-pointer place-items-center rounded-full transition-colors duration-150 hover:bg-white/10"
            onClick={() =>
              void navigate({ to: "/search", search: { q, f, advanced: true }, replace: true })
            }
          >
            <SlidersHorizontal className="size-5" />
          </button>
        </XSearchBar>
      </SearchSuggest>
      <AdvancedSearch
        open={advanced === true}
        query={draft}
        onClose={() => void navigate({ to: "/search", search: { q, f }, replace: true })}
        onSearch={(next) => {
          // The box shows what the form searched, even when it equals the search already open.
          setDraft(next);
          void navigate({ to: "/search", search: { q: next, f } });
        }}
      />
      <XTabs
        label="Results"
        tabs={KINDS}
        value={f}
        onChange={(next) => void navigate({ to: "/search", search: { q, f: next } })}
        menu={
          f === "latest" && q !== "" && engine.latestSort !== null ? (
            <SortLatest value={engine.latestSort} />
          ) : undefined
        }
      />
    </>
  );
  if (f === "people")
    return (
      <XColumn header={header}>
        <XRows
          waitKey={surface}
          onReopen={reload}
          items={at(engine.people, surface).flatMap((id) => engine.users.get(id) ?? [])}
          rowKey={(u) => u.userId}
          empty={q === "" ? "Search X for people by name or @handle." : "Searching X for people."}
          row={(u) => <UserRow user={u} />}
        />
      </XColumn>
    );
  if (f === "lists")
    return (
      <XColumn header={header} refresh={{ surfaces: [surface], load: reload }}>
        <XRows
          waitKey={surface}
          onReopen={reload}
          items={at(engine.listIds, surface).flatMap((id) => engine.xLists.get(id) ?? [])}
          rowKey={(l) => l.listId}
          empty={q === "" ? "Search X for Lists by name." : "Searching X for Lists."}
          row={(l) => <ListRow list={l} handle={engine.viewer?.handle ?? null} />}
        />
      </XColumn>
    );
  if (f === "media")
    return (
      <XColumn header={header} refresh={{ surfaces: [surface], load: reload }}>
        <MediaGrid
          surface={surface}
          onReopen={reload}
          empty={q === "" ? "Search X for photos and videos." : "Searching X for media."}
        />
      </XColumn>
    );
  return (
    <Timeline
      surface={surface}
      keepPlace
      header={header}
      empty={
        q === "" ? "Search X: words, @handles, or operators like min_faves:500." : "Searching X."
      }
      onReopen={reload}
    />
  );
}

function SortLatest({ value }: { readonly value: LatestSort }) {
  const setEngine = useAtomSet(engineAtom);
  // X may show a sort it fetched before from its own cache: its taking the press says it shows now.
  const pick = (sort: LatestSort) =>
    void xPickLatestSort(sort).then(
      (took) => took && setEngine(updateEngine((s) => ({ ...s, latestSort: sort }))),
    );
  return <SortMenu label="Sort Latest" sorts={LATEST_SORTS} value={value} onPick={pick} />;
}

export const Route = createFileRoute("/search")({
  validateSearch: (s: Record<string, unknown>): { q: string; f: Kind; advanced?: true } => ({
    q: typeof s.q === "string" ? s.q : "",
    f: s.f === "latest" || s.f === "media" || s.f === "people" || s.f === "lists" ? s.f : "top",
    // X's advanced search over this one, so the palette and a link can open it.
    ...(s.advanced === true || s.advanced === "true" ? { advanced: true as const } : {}),
  }),
  component: SearchScreen,
});
