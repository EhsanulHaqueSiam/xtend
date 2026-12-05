import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { Search } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { cn } from "../../lib/utils";
import { savedSearchesAtom } from "../../state/search";
import { type XSuggestion, xTypeahead, xTypeaheadClose, xUrlAtom } from "../../state/x";
import { Avatar } from "./XPostView";

/** An empty search box shows X's recent searches alongside the account's saved searches. */
export function SearchSuggest({
  query,
  className,
  children,
  onQueryPick,
}: {
  readonly query: string;
  readonly className?: string;
  readonly children: ReactNode;
  readonly onQueryPick?: (query: string) => void;
}) {
  const navigate = useNavigate();
  const searches = useAtomValue(savedSearchesAtom);
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState<{
    readonly query: string;
    readonly rows: ReadonlyArray<XSuggestion>;
  } | null>(null);
  const [active, setActive] = useState(-1);
  // X's page loading anew (the engine moving to Explore as the screen opens) drops a read under way.
  const page = useAtomValue(xUrlAtom);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- types the box's text into X's own search box while it has focus, and shows what X's dropdown draws for it, again on each of X's pages.
  useEffect(() => {
    if (!focused) return;
    let live = true;
    void xTypeahead(query).then((rows) => {
      if (!live || rows === null) return;
      setShown({ query, rows });
      setActive(-1);
    });
    return () => {
      live = false;
    };
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `page` is the trigger: X's page changed under the box, so its dropdown is read again.
  }, [focused, query, page]);
  const close = () => {
    setFocused(false);
    setShown(null);
    setActive(-1);
    xTypeaheadClose();
  };
  // A search run or a row picked leaves the box, as on X.
  const leave = () => {
    close();
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const choose = (row: XSuggestion) => {
    leave();
    if (row.kind === "query") {
      onQueryPick?.(row.text);
      void navigate({ to: "/search", search: { q: row.text, f: "top" } });
    } else {
      void navigate({ to: "/u/$handle", params: { handle: row.handle } });
    }
  };
  const empty = query.trim() === "";
  const fromX = focused && shown?.query === query ? shown.rows : [];
  const saved: ReadonlyArray<XSuggestion> =
    focused && empty
      ? (AsyncResult.getOrElse(searches, () => null)?.queries.map((text) => ({
          kind: "query",
          text,
        })) ?? [])
      : [];
  const groups = [
    { name: empty ? "Recent on X" : null, rows: fromX, offset: 0 },
    { name: "Saved in Xtend", rows: saved, offset: fromX.length },
  ];
  const rows = [...fromX, ...saved];
  return (
    <div
      className={cn("relative", className)}
      onFocus={(e) => {
        if (e.target instanceof HTMLInputElement) setFocused(true);
      }}
      onSubmit={leave}
      onBlur={() => {
        if (focused) close();
      }}
      onKeyDownCapture={(e) => {
        if (e.key === "Escape" && focused) close();
        if (rows.length === 0) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const step = e.key === "ArrowDown" ? 1 : -1;
          // -1 is the box itself, between the last row and the first, as on X.
          setActive((i) => {
            const next = i + step;
            return next >= rows.length ? -1 : next < -1 ? rows.length - 1 : next;
          });
        } else if (e.key === "Enter" && rows[active] !== undefined) {
          e.preventDefault();
          e.stopPropagation();
          choose(rows[active]);
        }
      }}
    >
      {children}
      {rows.length === 0 ? null : (
        <div
          className="absolute inset-x-4 top-full z-30 max-h-[min(480px,70vh)] overflow-y-auto rounded-xl bg-background py-1 shadow-[0_0_15px_rgb(255_255_255/0.2),0_0_3px_1px_rgb(255_255_255/0.15)]"
          role="listbox"
          aria-label="Search suggestions"
        >
          {groups.map(({ name, rows, offset }) =>
            rows.length === 0 ? null : (
              <div
                key={name ?? "typeahead"}
                role={name === null ? "presentation" : "group"}
                aria-label={name ?? undefined}
              >
                {name === null ? null : (
                  <h2 aria-hidden="true" className="px-4 pt-2 pb-1 text-[20px] font-extrabold">
                    {name}
                  </h2>
                )}
                {rows.map((row, i) => (
                  <button
                    key={row.kind === "query" ? `q:${row.text}` : `u:${row.handle}:${row.name}`}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={i + offset === active}
                    className={cn(
                      "flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left text-[15px]",
                      i + offset === active && "bg-white/7",
                    )}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActive(i + offset)}
                    onClick={() => choose(row)}
                  >
                    {row.kind === "query" ? (
                      <>
                        <Search aria-hidden="true" className="size-5 shrink-0" />
                        <span className="min-w-0 truncate font-bold">{row.text}</span>
                      </>
                    ) : row.name === "" ? (
                      <span className="min-w-0 truncate">Go to @{row.handle}</span>
                    ) : (
                      <>
                        <Avatar url={row.avatarUrl} size={40} />
                        <span className="min-w-0 leading-5">
                          <b className="block truncate">{row.name}</b>
                          <span className="block truncate text-[#71767b]">@{row.handle}</span>
                        </span>
                      </>
                    )}
                  </button>
                ))}
              </div>
            ),
          )}
        </div>
      )}
    </div>
  );
}
