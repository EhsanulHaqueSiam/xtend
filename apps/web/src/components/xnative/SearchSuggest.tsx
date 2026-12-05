import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { cn } from "../../lib/utils";
import { type XSuggestion, xTypeahead, xTypeaheadClose, xUrlAtom } from "../../state/x";
import { Avatar } from "./XPostView";

/**
 * X's dropdown under a search box (`children`): while the box has focus, what X's own search box
 * shows for `query` (X's typeahead), or X's recent searches when it is empty. A search row runs it
 * on Search's Top, a person opens their profile; arrows and Enter pick, Escape closes.
 */
export function SearchSuggest({
  query,
  className,
  children,
}: {
  readonly query: string;
  readonly className?: string;
  readonly children: ReactNode;
}) {
  const navigate = useNavigate();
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
    xTypeaheadClose();
  };
  // A search run or a row picked leaves the box, as on X.
  const leave = () => {
    close();
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const choose = (row: XSuggestion) => {
    leave();
    void (row.kind === "query"
      ? navigate({ to: "/search", search: { q: row.text, f: "top" } })
      : navigate({ to: "/u/$handle", params: { handle: row.handle } }));
  };
  const rows = focused ? (shown?.rows ?? []) : [];
  return (
    <div
      className={cn("relative", className)}
      onFocus={() => setFocused(true)}
      onSubmit={leave}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
      onKeyDownCapture={(e) => {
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
        } else if (e.key === "Escape") close();
      }}
    >
      {children}
      {rows.length === 0 ? null : (
        <div className="absolute inset-x-4 top-full z-30 max-h-[min(480px,70vh)] overflow-y-auto rounded-xl bg-background py-1 shadow-[0_0_15px_rgb(255_255_255/0.2),0_0_3px_1px_rgb(255_255_255/0.15)]">
          {shown?.query.trim() === "" ? (
            <h2 className="px-4 pt-2 pb-1 text-[20px] font-extrabold">Recent</h2>
          ) : null}
          <ul role="listbox" aria-label="Search suggestions">
            {rows.map((row, i) => (
              <li
                key={row.kind === "query" ? `q:${row.text}` : `u:${row.handle}:${row.name}`}
                role="option"
                aria-selected={i === active}
                className={cn(
                  "flex cursor-pointer items-center gap-3 px-4 py-3 text-[15px]",
                  i === active && "bg-white/7",
                )}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(row)}
              >
                {row.kind === "query" ? (
                  <>
                    <Search className="size-5 shrink-0" />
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
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
