import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";

import { isElectron } from "../../env";
import { ownHandleAtom } from "../../state/settings";
import {
  holdXPage,
  isXRoute,
  rememberToolRoute,
  xNavigate,
  xOverAtom,
  xOverEnded,
  xPageHeld,
  xPanelOpenAtom,
  xPanelWidthAtom,
  xSkinAtom,
  xUrlAtom,
} from "../../state/x";
import { Toasts } from "../ui/toast";
import { CommandPalette } from "./CommandPalette";
import { CompanionTarget } from "./Companion";
import { EngineSync } from "../xnative/EngineSync";
import { SpaceSync } from "../xnative/SpaceDock";
import { GlanceSync } from "./GlanceSync";
import { xPageFor } from "./sections";
import { Sidebar } from "./Sidebar";
import { XPane, type XPaneMode } from "./XPane";

/** Below this the main area keeps companion cards under the page instead of in a column. */
const COMPANION_MIN_MAIN = 980;
const COMPANION_WIDTH = 340;
const SIDEBAR_WIDTH = 232;
const RAIL_WIDTH = 44;
const TOOL_MIN_WIDTH = 496;
const PANEL_MIN_WIDTH = 360;
// One threshold for the desktop and a browser, as X folds its own nav to icons below its
// column plus side column.
const RAIL_THRESHOLD = SIDEBAR_WIDTH + TOOL_MIN_WIDTH + PANEL_MIN_WIDTH;
// Below this the tool and a docked panel cannot both have their minimum, so X floats over the tool.
const SHEET_THRESHOLD = RAIL_WIDTH + TOOL_MIN_WIDTH + PANEL_MIN_WIDTH;

function useWidth(el: HTMLElement | null) {
  const [width, setWidth] = useState(0);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- ResizeObserver on the element, held while mounted.
  useEffect(() => {
    if (el === null) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(el);
    return () => observer.disconnect();
  }, [el]);
  return width;
}

function usePanelLayout(savedPanelWidth: number) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const frameWidth = useWidth(frame);
  const compact = frameWidth > 0 && frameWidth < RAIL_THRESHOLD;
  const sheet = frameWidth > 0 && frameWidth < SHEET_THRESHOLD;
  const sidebarWidth = compact ? RAIL_WIDTH : SIDEBAR_WIDTH;
  // A temporary clamp must not overwrite the user's width when the window grows again.
  const panelWidth = sheet
    ? PANEL_MIN_WIDTH
    : Math.min(
        savedPanelWidth,
        Math.max(PANEL_MIN_WIDTH, frameWidth - sidebarWidth - TOOL_MIN_WIDTH),
      );
  const titlebar = compact && window.desktopBridge?.platform === "darwin";
  return { setFrame, compact, sheet, panelWidth, titlebar };
}

/**
 * Dims the tool under the X sheet; a click on it or Esc closes the sheet. The sheet never
 * opens by itself, so a window that narrows into this layout closes the panel first.
 */
function XSheet({ open }: { readonly open: boolean }) {
  const setPanel = useAtomSet(xPanelOpenAtom);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- closes the panel as the window narrows into the sheet layout, which mounts this.
  useEffect(() => {
    setPanel(false);
  }, [setPanel]);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- window Esc listener while the sheet is open.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) setPanel(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, setPanel]);
  if (!open) return null;
  return (
    <div
      data-scrim
      aria-hidden
      className="z-20 col-start-2 row-start-1 bg-black/60"
      onClick={() => setPanel(false)}
    />
  );
}

/**
 * Routes asked for from outside the page: a deep link, or one of the x.com
 * injections (Reply with AI, Schedule, Full report). Those come from X, so X
 * stays in view beside the screen they open; as a sheet it would hide that
 * screen, so the sheet closes instead.
 */
function AppRoutes({ main, sheet }: { readonly main: HTMLElement; readonly sheet: boolean }) {
  const navigate = useNavigate();
  const setPanel = useAtomSet(xPanelOpenAtom);
  const skin = useAtomValue(xSkinAtom);
  const open = useEffectEvent((route: string) => {
    holdXPage();
    setPanel(!sheet);
    void navigate({ href: route }).then(() => main.focus());
  });
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- subscribes to the desktop bridge's app-route pushes while mounted.
  useEffect(() => {
    const bridge = window.desktopBridge;
    if (bridge === undefined) return;
    if (bridge.initialRoute !== null) open(bridge.initialRoute);
    return bridge.onAppRoute(open);
  }, []);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- pushes the skin setting to the desktop, which inserts the CSS into the session view.
  useEffect(() => {
    window.desktopBridge?.setXSkin(skin);
  }, [skin]);
  return null;
}

/**
 * The side panel follows the open section to the x.com page `xPageFor` names. Entering a
 * section with a page opens the panel there and one without closes it; between two that both
 * have one, the user's open or closed choice stands. Browsing inside the panel never moves it
 * back: only a section change does. As a sheet over the tool it moves X but never opens it.
 */
function XPanelFollow({ onX, sheet }: { readonly onX: boolean; readonly sheet: boolean }) {
  const pathname = useLocation({ select: (l) => l.pathname });
  const tab = useLocation({ select: (l) => new URLSearchParams(l.searchStr).get("tab") });
  const handle = useAtomValue(ownHandleAtom);
  const [panelOpen, setPanel] = useAtom(xPanelOpenAtom);
  const url = useAtomValue(xUrlAtom);
  const previous = useRef<string | null | undefined>(undefined);
  const page = xPageFor(pathname, tab, handle);
  // Reads the panel as it is now: the url and the open state change as the user browses and
  // toggles, and neither should move the panel.
  const follow = useEffectEvent(() => {
    const was = previous.current;
    previous.current = page;
    if (xPageHeld()) return;
    if (page === null) {
      if (was !== null) setPanel(false);
      return;
    }
    if (!sheet) {
      if (was == null) setPanel(true);
      else if (!panelOpen) return;
    }
    let shown = "";
    try {
      shown = new URL(url).pathname;
    } catch {}
    if (shown.toLowerCase() !== page.toLowerCase()) xNavigate(`https://x.com${page}`);
  });
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- moves the side panel's x.com page (the session view) along with the open section.
  useEffect(() => {
    if (!onX) follow();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- every section change (pathname, tab) runs it, even one with the same x.com page, so the panel goes back to that page.
  }, [pathname, tab, page, onX]);
  return null;
}

/**
 * The app's frame, on the desktop and in a browser: the sidebar, the main area
 * and, on the desktop, x.com. X's own pages put x.com in the main area; tool
 * screens put it in a panel on the right (⌘\), or park it out of sight with the
 * session and scroll intact.
 */
export function AppShell({ children }: { readonly children: ReactNode }) {
  const href = useLocation({ select: (l) => l.href });
  const pathname = useLocation({ select: (l) => l.pathname });
  const panelOpen = useAtomValue(xPanelOpenAtom);
  const [over, setOver] = useAtom(xOverAtom);
  const savedPanelWidth = useAtomValue(xPanelWidthAtom);
  const { setFrame, compact, sheet, panelWidth, titlebar } = usePanelLayout(savedPanelWidth);
  const [main, setMain] = useState<HTMLElement | null>(null);
  const [companion, setCompanion] = useState<HTMLElement | null>(null);
  const wide = useWidth(main) >= COMPANION_MIN_MAIN;

  const onX = isXRoute(pathname);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- records the last tool route in the module the X screens read to go back.
  useEffect(() => {
    if (!onX) rememberToolRoute(href);
  }, [href, onX]);
  // X's own dialog from a "..." row (Report, Block) belongs to the screen it was opened on.
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- ends X's own dialog over the main area when the user moves to another screen.
  useEffect(() => {
    xOverEnded();
    setOver(false);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the pathname is the trigger: any screen change ends X's dialog.
  }, [pathname, setOver]);
  const mode: XPaneMode = onX || over ? "main" : !panelOpen ? "hidden" : sheet ? "sheet" : "panel";
  // On Home the companion column takes X's hidden right column, so the pane leaves it room.
  const companionWidth = onX && wide ? COMPANION_WIDTH : 0;
  const columns = `auto minmax(0, 1fr) ${isElectron && mode === "panel" ? `${panelWidth}px` : "0px"}`;

  return (
    <div
      ref={setFrame}
      // One row, the window's height: an auto row grows to the sidebar's content and scrolls the
      // page, and a classic scrollbar would take width from the panel breakpoint.
      className="relative grid h-full w-full grid-rows-[minmax(0,1fr)] bg-background"
      style={{ gridTemplateColumns: columns, paddingTop: titlebar ? 28 : undefined }}
    >
      {titlebar ? <div className="drag-region absolute inset-x-0 top-0 h-7" /> : null}
      <Sidebar compact={compact} />
      <main tabIndex={-1} ref={setMain} className="col-start-2 row-start-1 flex min-h-0 min-w-0">
        <CompanionTarget value={wide ? companion : null}>
          <div className="min-h-0 min-w-0 flex-1 overflow-hidden">{children}</div>
        </CompanionTarget>
        <aside
          ref={setCompanion}
          aria-label="Companion"
          className="flex w-[340px] shrink-0 flex-col gap-3 overflow-y-auto border-l border-border p-4 empty:hidden"
        />
      </main>
      {isElectron ? (
        <>
          {sheet ? <XSheet open={mode === "sheet"} /> : null}
          <XPane mode={mode} width={panelWidth} inset={companionWidth} />
          <XPanelFollow onX={onX} sheet={sheet} />
          {main === null ? null : <AppRoutes main={main} sheet={sheet} />}
          <GlanceSync />
          <EngineSync />
          <SpaceSync />
        </>
      ) : null}
      <CommandPalette />
      <Toasts />
    </div>
  );
}
