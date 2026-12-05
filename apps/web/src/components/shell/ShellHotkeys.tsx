import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import type { ShortcutKey } from "../../desktopBridge";
import { isElectron } from "../../env";
import { paletteOpenAtom, shortcutsOpenAtom } from "../../state/shell";
import {
  isXRoute,
  lastToolRoute,
  refreshScreen,
  xFindOpenAtom,
  xPanelOpenAtom,
} from "../../state/x";
import { SCREENS } from "./commands";
import { ShortcutsDialog } from "./ShortcutsDialog";

const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/**
 * ⌘[ and ⌘] (Alt+← and Alt+→ off macOS) on the desktop, as a browser's own; text fields keep
 * them, so a draft is never lost to a stray ⌘[.
 */
const historyStep = (event: KeyboardEvent): "back" | "forward" | null => {
  const mac = window.desktopBridge?.platform === "darwin";
  const plain =
    !event.shiftKey && (mac ? event.metaKey && !event.altKey : event.altKey && !event.ctrlKey);
  if (!plain) return null;
  if (event.key === (mac ? "[" : "ArrowLeft")) return "back";
  if (event.key === (mac ? "]" : "ArrowRight")) return "forward";
  return null;
};

/** X's "g" jumps: g, then one of these within GO_MS. */
const GO: Readonly<Record<string, string>> = { h: "/home", n: "/notifications", e: "/explore" };
const GO_MS = 1500;

/**
 * The app's chords (⌘K, ⌘\, ⌘F, ⌘R), and letters outside text fields: screens and X's own (g h,
 * n, m, /, ?). While x.com has focus its keys stay X's; main forwards the chords. A post's own
 * keys are the list's (Timeline), which sees them first.
 */
export function ShellHotkeys() {
  const navigate = useNavigate();
  const { history } = useRouter();
  const pathname = useLocation({ select: (l) => l.pathname });
  const searchStr = useLocation({ select: (l) => l.searchStr });
  const setPalette = useAtomSet(paletteOpenAtom);
  const setFind = useAtomSet(xFindOpenAtom);
  const panelOpen = useAtomValue(xPanelOpenAtom);
  const setPanel = useAtomSet(xPanelOpenAtom);
  const setShortcuts = useAtomSet(shortcutsOpenAtom);
  // When "g" was pressed, as the event's own timestamp.
  const gAt = useRef(Number.NEGATIVE_INFINITY);

  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- subscribes to the desktop bridge's shortcut chords while mounted.
  useEffect(() => {
    const onX = isXRoute(pathname);
    const chord = (key: ShortcutKey) => {
      if (key === "palette") return setPalette((open) => !open);
      if (key === "refresh") return refreshScreen();
      if (key === "back") return history.back();
      if (key === "forward") return history.forward();
      if (!isElectron) return;
      if (key === "find") return onX || panelOpen ? setFind(true) : undefined;
      // From X's own pages, ⌘\ goes back to the last tool with x.com beside it.
      if (onX) {
        setPanel(true);
        return void navigate({ href: lastToolRoute() });
      }
      setPanel(!panelOpen);
    };
    /** Focuses or presses a screen's `data-shortcut` element, opening the screen first when elsewhere. */
    const atBox = (box: string, href: string, act: (el: HTMLElement) => void) => {
      const run = () => {
        const el = document.querySelector<HTMLElement>(`[data-shortcut="${box}"]`);
        if (el !== null) act(el);
      };
      if (pathname === href) run();
      else void navigate({ href }).then(run);
    };
    const letter = (key: string) => {
      if (key === "n") return atBox("post", "/home", (el) => el.focus());
      // X's New message, as a click on Chat's own: X's dialog to start a chat.
      if (key === "m") return atBox("new-message", "/chat", (el) => el.click());
      if (key === "x" && isElectron) return void navigate({ to: "/x" });
      if (key === "c") return void navigate({ href: "/compose?new=1" });
      if (key === "s") {
        const focus = () =>
          document.querySelector<HTMLElement>('[data-shortcut="search"]')?.focus();
        if (pathname === "/library" && new URLSearchParams(searchStr).get("tab") === "search")
          focus();
        else void navigate({ href: "/library?tab=search" }).then(focus);
        return;
      }
      const screen = SCREENS.find((s) => s.key === key)?.to;
      if (screen !== undefined) void navigate({ to: screen });
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const key = event.key.toLowerCase();
      const mod = event.metaKey || event.ctrlKey;
      if (mod && !event.altKey && !event.shiftKey) {
        const map: Record<string, ShortcutKey> = { k: "palette", "\\": "xPanel", f: "find" };
        const hit = map[key];
        if (hit !== undefined) {
          event.preventDefault();
          return chord(hit);
        }
      }
      const step = isElectron && !isEditable(event.target) ? historyStep(event) : null;
      if (step !== null) {
        event.preventDefault();
        return chord(step);
      }
      if (mod || event.altKey || isEditable(event.target)) return;
      if (key === "?" || key === "/") {
        event.preventDefault();
        return key === "?" ? setShortcuts(true) : atBox("x-search", "/explore", (el) => el.focus());
      }
      const jump = event.timeStamp - gAt.current < GO_MS ? GO[key] : undefined;
      gAt.current = Number.NEGATIVE_INFINITY;
      if (jump !== undefined) return void navigate({ to: jump });
      if (key === "g") gAt.current = event.timeStamp;
      else if (key.length === 1 && /[a-z]/.test(key)) letter(key);
    };
    // Mouse buttons 4 and 5; Chromium in Electron does not navigate on them by itself.
    const onMouseUp = (event: MouseEvent) => {
      if (!isElectron || (event.button !== 3 && event.button !== 4)) return;
      event.preventDefault();
      chord(event.button === 3 ? "back" : "forward");
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mouseup", onMouseUp);
    const offBridge = window.desktopBridge?.onShortcut(chord);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mouseup", onMouseUp);
      offBridge?.();
    };
  }, [
    history,
    navigate,
    panelOpen,
    pathname,
    searchStr,
    setFind,
    setPalette,
    setPanel,
    setShortcuts,
  ]);

  return <ShortcutsDialog />;
}
