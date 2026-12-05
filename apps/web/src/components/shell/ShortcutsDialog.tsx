import { Dialog } from "@base-ui/react/dialog";
import { useAtom } from "@effect/atom-react";
import { X } from "lucide-react";

import { isElectron } from "../../env";
import { shortcutsOpenAtom } from "../../state/shell";
import { SCREENS } from "./commands";

type Row = readonly [keys: string, label: string];
type Group = readonly [name: string, rows: ReadonlyArray<Row>];

/** X's keys, as X's own list groups them; the post keys act on the post under the keyboard. */
const X_GROUPS: ReadonlyArray<Group> = [
  [
    "Navigation",
    [
      ["?", "Shortcut help"],
      ["j", "Next post"],
      ["k", "Previous post"],
      [".", "Load new posts"],
      ["g h", "Home"],
      ["g n", "Notifications"],
      ["g e", "Explore"],
      ["/", "Search"],
    ],
  ],
  [
    "Actions",
    [
      ["n", "New post"],
      ["m", "New message"],
      ["Enter", "Open post"],
      ["r", "Reply"],
      ["l", "Like"],
      ["t", "Repost"],
      ["b", "Bookmark"],
      ["s", "Save to Library"],
      ["u", "Mute account"],
      ...(isElectron ? [["o", "Open on x.com"] satisfies Row] : []),
    ],
  ],
];

/** The list of keys, X's and Xtend's, opened with "?" or from the palette. */
export function ShortcutsDialog() {
  const [open, setOpen] = useAtom(shortcutsOpenAtom);
  const mod = window.desktopBridge?.platform === "darwin" ? "⌘" : "Ctrl";
  const xtend: Group = [
    "Xtend",
    [
      [`${mod} K`, "Command palette"],
      ...SCREENS.flatMap((s): ReadonlyArray<Row> =>
        s.key === undefined ? [] : [[s.key, s.label]],
      ),
      ["s", "Search Library"],
      ...(isElectron
        ? ([
            ["x", "X"],
            [`${mod} \\`, "X beside a tool"],
          ] satisfies ReadonlyArray<Row>)
        : []),
    ],
  ];
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-[#5b7083]/40" />
        <Dialog.Popup
          aria-label="Keyboard shortcuts"
          className="fixed top-[5vh] left-1/2 z-50 max-h-[90vh] w-[600px] max-w-[calc(100vw-32px)] -translate-x-1/2 overflow-y-auto rounded-2xl bg-black pb-3 outline-hidden"
        >
          <div className="sticky top-0 z-10 flex h-[53px] items-center gap-6 bg-black/90 px-4 backdrop-blur-md">
            <Dialog.Close
              aria-label="Close"
              className="-m-1.5 grid size-[34px] cursor-pointer place-items-center rounded-full transition-colors duration-150 hover:bg-white/10"
            >
              <X className="size-5" />
            </Dialog.Close>
            <Dialog.Title className="text-[20px] font-bold">Keyboard shortcuts</Dialog.Title>
          </div>
          {[...X_GROUPS, xtend].map(([name, rows]) => (
            <section key={name} className="px-4 pt-3">
              <h3 className="border-b border-border pb-2 text-[17px] font-bold">{name}</h3>
              {rows.map(([keys, label]) => (
                <div key={label} className="flex h-10 items-center justify-between text-[15px]">
                  <span>{label}</span>
                  <span className="flex gap-1">
                    {keys.split(" ").map((key) => (
                      <kbd
                        key={key}
                        className="min-w-7 rounded-md border border-border px-2 text-center font-mono text-[13px] leading-6"
                      >
                        {key}
                      </kbd>
                    ))}
                  </span>
                </div>
              ))}
            </section>
          ))}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
