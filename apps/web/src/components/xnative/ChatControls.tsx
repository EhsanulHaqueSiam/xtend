import { Dialog } from "@base-ui/react/dialog";
import { useAtomSet, useAtomValue } from "@effect/atom-react";
import {
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  Check,
  ChevronRight,
  Flag,
  Info,
  Lock,
  LockKeyhole,
  type LucideIcon,
  MoreHorizontal,
  Phone,
  RectangleEllipsis,
  Scan,
  Search,
  ShieldCheck,
  Timer,
  User,
  UserPen,
  Video,
} from "lucide-react";
import { type ReactNode, useState } from "react";

import { cn } from "../../lib/utils";
import {
  type ChatConfirm,
  type ChatInfoPage,
  type ChatInfoStep,
  type ChatPasscode,
  xChatInfoInX,
  xChatInfoMenu,
  xChatInfoStep,
  xChatPasscodeKey,
  xChatPasscodePress,
} from "../../state/chat";
import { xOverAtom } from "../../state/x";
import { Menu, MenuItem } from "../ui/menu";
import { useXPress } from "./useXPress";
import { Avatar } from "./XPostView";

/**
 * The user's click on one of X's own controls: only while Settings lets the session act, and X's
 * refusal (null) said as a toast. Resolves to X's answer, or null.
 */
export function usePress() {
  const { blocked, setToast } = useXPress();
  const press = async <A,>(run: () => Promise<A | null>) => {
    const why = blocked();
    if (why !== null) return (setToast({ text: why }), null);
    const answer = await run();
    if (answer === null) setToast({ text: "X did not take that. Try again in a moment." });
    return answer;
  };
  return { press, blocked, setToast };
}

/** X's icons in its passcode screens and conversation info, by X's name, in Xtend's set. */
const ICONS: Readonly<Record<string, LucideIcon>> = {
  "icon-dms-lock": LockKeyhole,
  "icon-dms-shield": ShieldCheck,
  "icon-passcode": RectangleEllipsis,
  "icon-chat-bubble-temp": Timer,
  "icon-screenshot": Scan,
  "icon-lock-stroke": Lock,
  "icon-phone-stroke": Phone,
  "icon-camera-video-stroke": Video,
  "icon-people2-stroke": User,
  "icon-more": MoreHorizontal,
  "icon-no": Ban,
  "icon-notifications-off": BellOff,
  "icon-notifications-stroke": Bell,
  "icon-flag": Flag,
  "icon-search-stroke": Search,
};
/** X calls from these: its call runs in a window of X's own on call.x.com, not in the session. */
const CALLS = new Set(["icon-phone-stroke", "icon-camera-video-stroke"]);

function XIcon({ name, className }: { readonly name: string; readonly className: string }) {
  const Icon = ICONS[name];
  return Icon === undefined ? <span className={className} /> : <Icon className={className} />;
}

/** X's buttons on its passcode screens, by X's test id: its primary ones, and its reset. */
const PRIMARY = new Set([
  "pin-onboarding-setup-now",
  "pin-attempt-reset",
  "pin-enter-new-passcode",
  "send-temporary-passcode",
  "device-transfer-resend",
]);
const PILL = "h-11 cursor-pointer rounded-full px-6 text-[15px] font-bold disabled:opacity-50";

/**
 * X's passcode screens, drawn from X's page: its welcome, then its field to create, confirm or
 * enter the passcode. Each key goes straight into X's own field; the digits are never held here,
 * only how many X's field holds.
 */
export function ChatPasscodeScreen({ passcode }: { readonly passcode: ChatPasscode }) {
  const { press, blocked, setToast } = usePress();
  const type = (key: string) => {
    const why = blocked();
    if (why !== null) return setToast({ text: why });
    void xChatPasscodeKey(key);
  };
  const buttons = passcode.buttons.map((button) => (
    <button
      key={`${button.id}:${button.label}`}
      type="button"
      className={cn(
        PILL,
        PRIMARY.has(button.id)
          ? "bg-foreground text-background"
          : button.id === "pin-reset-confirm"
            ? "bg-[#f4212e] text-white"
            : "text-foreground hover:bg-white/[0.08]",
        passcode.notes.length > 0 && "w-full",
      )}
      onClick={() => void press(() => xChatPasscodePress(button))}
    >
      {button.label}
    </button>
  ));
  if (passcode.notes.length > 0)
    return (
      <div className="flex h-full items-center justify-center bg-black px-4">
        <div className="flex w-full max-w-sm flex-col items-center gap-8">
          <h1 className="text-center text-[31px] leading-9 font-extrabold">{passcode.title}</h1>
          <ul className="flex flex-col gap-6">
            {passcode.notes.map((note) => (
              <li key={note.title} className="flex items-center gap-4">
                <XIcon name={note.icon} className="size-8 shrink-0" />
                <span className="flex flex-col gap-1 text-[15px]">
                  <b className="font-bold">{note.title}</b>
                  <span className="text-[#71767b]">{note.text}</span>
                </span>
              </li>
            ))}
          </ul>
          {buttons}
        </div>
      </div>
    );
  return (
    <div className="flex h-full items-center justify-center bg-black px-4">
      <div className="flex max-w-md flex-col items-center gap-6 text-center">
        <RectangleEllipsis className="size-12" />
        <div className="flex flex-col items-center gap-3">
          <h1 className="text-[23px] font-bold">{passcode.title}</h1>
          {passcode.subtitle === "" ? null : (
            <p className="text-[15px] text-[#71767b]">{passcode.subtitle}</p>
          )}
        </div>
        {passcode.digits === 0 ? null : (
          <label className="group mt-6 flex cursor-text gap-6">
            {/* Remounted per X's screen, so a new one takes the keys at once. */}
            <input
              key={passcode.title}
              aria-label={`${passcode.title}, ${passcode.filled} of ${passcode.digits} digits`}
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              className="sr-only"
              value=""
              onChange={(e) => {
                for (const digit of e.target.value.replace(/\D/g, "")) type(digit);
              }}
              onKeyDown={(e) => {
                if (e.key !== "Backspace") return;
                e.preventDefault();
                type("Backspace");
              }}
            />
            {Array.from({ length: passcode.digits }, (_, i) => (
              <span
                key={i}
                data-x="chat-passcode-digit"
                className={cn(
                  "grid size-[60px] place-items-center rounded-full border-2",
                  i < passcode.filled ? "border-foreground" : "border-[#536471]",
                  i === passcode.filled && "group-focus-within:border-[#1d9bf0]",
                )}
              >
                {i < passcode.filled ? (
                  <span className="size-6 rounded-full bg-foreground" />
                ) : null}
              </span>
            ))}
          </label>
        )}
        {passcode.error === null ? null : (
          <p role="alert" className="text-[13px] font-medium text-[#f4212e]">
            {passcode.error}
          </p>
        )}
        {buttons.length === 0 ? null : <div className="mt-6 flex flex-col gap-3">{buttons}</div>}
      </div>
    </div>
  );
}

const ROUND =
  "grid size-9 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-white/[0.08]";

/** X's header on a page of its info: Back, X's title, and what X puts on its right. */
function Header({
  title,
  onBack,
  right,
}: {
  readonly title: string;
  readonly onBack: () => void;
  readonly right?: ReactNode;
}) {
  return (
    <div className="flex h-14 shrink-0 items-center gap-2 px-4">
      <button type="button" aria-label="Back" className={ROUND} onClick={onBack}>
        <ArrowLeft className="size-5" />
      </button>
      <Dialog.Title className="min-w-0 flex-1 truncate text-center text-[17px] font-bold">
        {title}
      </Dialog.Title>
      {right ?? <span className="size-9" />}
    </div>
  );
}

const ROWS = "flex flex-col divide-y divide-[#2f3336] border-y border-[#2f3336]";
const ROW =
  "flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left text-[15px] hover:bg-white/[0.04] disabled:cursor-default disabled:opacity-50";

/**
 * X's conversation info, drawn from X's page while X shows it: the person, X's round buttons, its
 * rows, and the pages X opens from them (Disappearing Messages, Safety Number, Nickname), each
 * press on X's own control there. A page Xtend does not draw shows as X's own instead.
 */
export function ChatInfoDialog({
  path,
  info,
  confirm,
  onProfile,
}: {
  readonly path: string;
  readonly info: ChatInfoPage | null;
  readonly confirm: ChatConfirm | null;
  readonly onProfile: (handle: string) => void;
}) {
  const over = useAtomValue(xOverAtom);
  const setOver = useAtomSet(xOverAtom);
  const { press } = usePress();
  const step = (s: ChatInfoStep) => press(() => xChatInfoStep(path, s));
  const back = () => void step({ kind: "back" });
  // X's More: its rows read from X's own list each time it opens.
  const [menu, setMenu] = useState<Awaited<ReturnType<typeof xChatInfoMenu>> | undefined>();
  const shown = info !== null && info.page !== "other" && !over ? info : null;

  const page = (() => {
    if (shown === null) return null;
    switch (shown.page) {
      case "info":
        return (
          <>
            <div className="flex h-14 shrink-0 items-center justify-between px-4">
              <button type="button" aria-label="Back" className={ROUND} onClick={back}>
                <ArrowLeft className="size-5" />
              </button>
              {shown.edit === null ? null : (
                <button
                  type="button"
                  aria-label={shown.edit}
                  className={ROUND}
                  onClick={() => void step({ kind: "edit" })}
                >
                  <UserPen className="size-5" />
                </button>
              )}
            </div>
            <div className="flex flex-col items-center gap-1 px-4 pb-6 text-center">
              <span className="mb-3">
                <Avatar url={shown.avatars[0] ?? null} size={96} />
              </span>
              <Dialog.Title className="text-[20px] font-bold">{shown.name}</Dialog.Title>
              <span className="text-[15px] text-[#71767b]">{shown.sub}</span>
            </div>
            <div className="flex justify-center gap-8 px-4 pb-8">
              {shown.actions.map((action) => {
                const round = (
                  <button
                    type="button"
                    aria-label={action.label}
                    disabled={action.disabled}
                    className="grid size-14 cursor-pointer place-items-center rounded-full bg-white/[0.08] hover:bg-white/[0.12] disabled:cursor-default disabled:opacity-50"
                    onClick={
                      action.menu
                        ? undefined
                        : () => {
                            if (action.handle !== null) return onProfile(action.handle);
                            // X's call is X's own: its info shows over the main area to start it.
                            if (CALLS.has(action.icon))
                              return void press(() => xChatInfoInX(setOver));
                            void step({ kind: "action", label: action.label });
                          }
                    }
                  >
                    <XIcon name={action.icon} className="size-6" />
                  </button>
                );
                return (
                  <span key={action.label} className="flex flex-col items-center gap-2 text-[13px]">
                    {action.menu ? (
                      <Menu
                        label={action.label}
                        align="end"
                        onOpenChange={(open) => {
                          if (!open) return;
                          setMenu(undefined);
                          void xChatInfoMenu(path).then(setMenu);
                        }}
                        trigger={round}
                      >
                        {menu === undefined || menu === null ? (
                          <MenuItem disabled onClick={() => {}}>
                            {menu === undefined ? "Loading from X" : "X offers nothing here now."}
                          </MenuItem>
                        ) : (
                          menu.map((row) => (
                            <MenuItem
                              key={row.label}
                              onClick={() => void step({ kind: "menu", label: row.label })}
                            >
                              <span className={cn(row.destructive && "text-[#f4212e]")}>
                                {row.label}
                              </span>
                            </MenuItem>
                          ))
                        )}
                      </Menu>
                    ) : (
                      round
                    )}
                    {action.label}
                  </span>
                );
              })}
            </div>
            <ul className={ROWS}>
              {shown.rows.map((row) => (
                <li key={row.label}>
                  <button
                    type="button"
                    disabled={row.disabled}
                    className={ROW}
                    onClick={() => void step({ kind: "row", label: row.label })}
                  >
                    <XIcon name={row.icon} className="size-5 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{row.label}</span>
                    {row.value === null ? null : (
                      <span className="text-[13px] text-[#71767b]">{row.value}</span>
                    )}
                    <ChevronRight className="size-4 text-[#71767b]" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        );
      case "vanishing":
        return (
          <>
            <Header title={shown.title} onBack={back} />
            <div className="flex flex-col gap-6 overflow-y-auto py-6">
              <p className="flex gap-3 px-4 text-[15px]">
                <Timer className="size-6 shrink-0" />
                {shown.note}
              </p>
              <ul className={ROWS}>
                {shown.options.map((option) => (
                  <li key={option.label}>
                    <button
                      type="button"
                      aria-pressed={option.selected}
                      disabled={option.disabled}
                      className={ROW}
                      onClick={() => void step({ kind: "row", label: option.label })}
                    >
                      <span className="flex-1">{option.label}</span>
                      {option.selected ? <Check className="size-5 text-[#1d9bf0]" /> : null}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </>
        );
      case "safety": {
        const verify = shown.button;
        return (
          <>
            <Header title={shown.title} onBack={back} />
            <div className="flex flex-1 flex-col items-center gap-6 overflow-y-auto px-4 py-6">
              {shown.numbers.length === 0 ? (
                <p className="text-[15px] text-[#71767b]">Loading from X</p>
              ) : (
                <div
                  aria-label={shown.title}
                  className="flex flex-col gap-1 text-[15px] tracking-widest tabular-nums"
                >
                  {shown.numbers.map((line) => (
                    <div key={line.join(" ")} className="text-center whitespace-pre">
                      {line.join("    ")}
                    </div>
                  ))}
                </div>
              )}
              <p className="text-center text-[15px] text-[#71767b]">{shown.note}</p>
              {verify === null ? null : (
                <button
                  type="button"
                  className={cn(PILL, "mt-auto w-full bg-foreground text-background")}
                  onClick={() => void step({ kind: "button", label: verify })}
                >
                  {verify}
                </button>
              )}
            </div>
          </>
        );
      }
      case "nickname":
        return <Nickname key={shown.value} path={path} page={shown} onBack={back} />;
    }
  })();

  return (
    <Dialog.Root
      open={shown !== null}
      onOpenChange={(open, details) => {
        if (open) return;
        // As in X: Escape goes back a page, and anything else closes X's info.
        void step({ kind: details.reason === "escape-key" ? "back" : "close" });
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-[#5b7083]/40" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 flex h-[650px] max-h-[85vh] w-[512px] max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-y-auto rounded-2xl bg-black outline-hidden">
          {page}
        </Dialog.Popup>
      </Dialog.Portal>
      <Dialog.Root
        open={shown !== null && confirm !== null}
        onOpenChange={(open) => {
          // Dismissed in Xtend: X's first button, its Cancel.
          const cancel = confirm?.buttons[0];
          if (!open && cancel !== undefined) void step({ kind: "confirm", label: cancel });
        }}
      >
        <Dialog.Portal>
          {/* Over X's info, as X's own confirm is: its own backdrop, which a nested dialog skips. */}
          <Dialog.Backdrop forceRender className="fixed inset-0 z-50 bg-[#5b7083]/40" />
          <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 flex w-[320px] max-w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 flex-col gap-2 rounded-2xl bg-black p-8 outline-hidden">
            <Dialog.Title className="text-[20px] font-bold">{confirm?.title}</Dialog.Title>
            <Dialog.Description className="text-[15px] text-[#71767b]">
              {confirm?.description}
            </Dialog.Description>
            <div className="mt-4 flex flex-col-reverse gap-3">
              {confirm?.buttons.map((label, i, all) => (
                <button
                  key={label}
                  type="button"
                  className={cn(
                    PILL,
                    i === all.length - 1
                      ? "bg-foreground text-background"
                      : "border border-white/[0.18] hover:bg-white/[0.06]",
                  )}
                  onClick={() => void step({ kind: "confirm", label })}
                >
                  {label}
                </button>
              ))}
            </div>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </Dialog.Root>
  );
}

/**
 * X's Nickname page: the user's nickname for this person, typed here and put into X's own field
 * only on Save, where X keeps it end-to-end encrypted.
 */
function Nickname({
  path,
  page,
  onBack,
}: {
  readonly path: string;
  readonly page: Extract<ChatInfoPage, { readonly page: "nickname" }>;
  readonly onBack: () => void;
}) {
  const { press, setToast } = usePress();
  const [text, setText] = useState(page.value);
  const remove = page.remove;
  const save = async () => {
    if (text.trim() === "" || text === page.value) return;
    const saved = await press(() => xChatInfoStep(path, { kind: "save", text }));
    if (saved === "refused") setToast({ text: "X did not save that nickname." });
  };
  return (
    <>
      <Header
        title={page.title}
        onBack={onBack}
        right={
          <button
            type="button"
            disabled={text.trim() === "" || text === page.value}
            className="h-8 cursor-pointer rounded-full bg-[#1d9bf0] px-4 text-[14px] font-bold text-white disabled:cursor-default disabled:opacity-50"
            onClick={() => void save()}
          >
            {page.save}
          </button>
        }
      />
      <div className="flex flex-col gap-6 px-4 py-6">
        <p className="flex items-center gap-4 text-[13px] text-[#71767b]">
          <Info className="size-5 shrink-0" />
          {page.note}
        </p>
        <label className="flex flex-col gap-2">
          <span className="px-1 text-[13px] font-medium text-[#71767b]">{page.label}</span>
          <input
            value={text}
            placeholder={page.label}
            autoFocus
            className="h-11 rounded-md border border-[#2f3336] bg-transparent px-3 text-[15px] outline-hidden focus:border-[#1d9bf0]"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              void save();
            }}
          />
          {page.hint === null ? null : (
            <span className="self-end text-[13px] text-[#71767b]">{page.hint}</span>
          )}
        </label>
        {remove === null ? null : (
          <button
            type="button"
            className="h-10 cursor-pointer rounded-full text-[15px] font-bold text-[#f4212e] hover:bg-white/[0.06]"
            onClick={() => void press(() => xChatInfoStep(path, { kind: "button", label: remove }))}
          >
            {remove}
          </button>
        )}
      </div>
    </>
  );
}
