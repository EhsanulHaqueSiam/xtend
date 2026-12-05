import { useAtomSet } from "@effect/atom-react";
import { createFileRoute, useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowUp, ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { useEffect, useState } from "react";

import { Empty } from "../components/ui/layout";
import { GrokImage, useGrokPress } from "../components/xnative/Grok";
import { MediaViewer } from "../components/xnative/MediaViewer";
import { isElectron } from "../env";
import {
  type ImagineRead,
  watchImagine,
  xImagineHand,
  xImagineSend,
  xImagineStep,
} from "../state/imagine";
import { xGo, xOverAtom, xRun } from "../state/x";

const ROUND =
  "grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-[#71767b] hover:bg-white/[0.08] hover:text-foreground";
const OVER =
  "absolute top-1/2 grid size-9 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-black/70 text-white hover:bg-black";

/**
 * X's Imagine drawn by Xtend from X's own page: the picture X shows, X's Previous and Next, X's
 * progress and words, X's box, and X's button for the picture. Opened from Edit profile, that
 * button is X's Update Profile, which hands the picture back to X's Edit profile for X's Save.
 */
function ImagineScreen() {
  const navigate = useNavigate();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const setOver = useAtomSet(xOverAtom);
  const { press, setToast } = useGrokPress();
  const [read, setRead] = useState<ImagineRead | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- moves the engine (the session view) to X's Imagine, unless X already shows it (opened from Edit profile, which X's page keeps).
  useEffect(() => {
    if (!isElectron) return;
    void xRun("location.pathname").then((at) => {
      if (at !== "/i/imagine") void xGo("https://x.com/i/imagine");
    });
  }, []);
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- reads X's Imagine page while this screen is open, and only then.
  useEffect(() => {
    if (!isElectron) return;
    const stop = new AbortController();
    watchImagine(stop.signal, setRead);
    return () => stop.abort();
  }, []);

  if (!isElectron)
    return (
      <Empty>
        Imagine runs in the desktop app. It is Grok on your X account, so it needs X's page under
        Xtend.
      </Empty>
    );

  const leave = () => (canGoBack ? router.history.back() : void navigate({ to: "/grok" }));
  // X's button for the picture, or its back: once X is done with what it was handed (Edit
  // profile saved or closed, the composer posted or closed), the screen goes where it came from.
  const hand = async (label: string) => {
    const done = await xImagineHand(label, setOver);
    if (done === null) return setToast({ text: "X did not take that. Try again in a moment." });
    if (done !== "cancelled" && (await xRun("location.pathname")) !== "/i/imagine") leave();
  };
  const send = async () => {
    const text = draft.trim();
    if (text === "" || sending) return;
    setSending(true);
    const sent = await press(() => xImagineSend(text));
    setSending(false);
    if (sent !== null) setDraft("");
  };

  const shown = read !== null && read.path === "/i/imagine" ? read : null;
  const action = shown?.action ?? null;
  return (
    <section aria-label="Imagine" className="flex h-full min-h-0 flex-col bg-black">
      <div className="drag-region flex min-h-[53px] items-center gap-2 px-3">
        <button
          type="button"
          aria-label="Close"
          className={`no-drag ${ROUND}`}
          onClick={() => (shown === null ? leave() : void hand("Close"))}
        >
          <X className="size-5" />
        </button>
        <span className="flex-1 text-[17px] font-bold">Imagine</span>
        <span className="font-mono text-[13px] text-[#71767b]">
          Grok on your X account · <span className="text-success-foreground">free, X's limits</span>
        </span>
      </div>
      {shown === null || (shown.prompt === null && shown.image === null) ? (
        <Empty>Opening Imagine in X.</Empty>
      ) : (
        <>
          <section
            aria-label="Picture"
            className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-14"
          >
            {shown.image !== null ? (
              <GrokImage key={shown.image} src={shown.image} alt="Imagine picture" />
            ) : shown.progress === null && shown.line === null ? (
              <p className="max-w-sm text-center text-[15px] text-[#71767b]">
                Describe a picture and Grok makes it. Each one counts toward your X limits.
              </p>
            ) : null}
            {shown.progress === null ? null : (
              <p role="status" className="font-mono text-[13px] font-bold">
                {shown.progress}
              </p>
            )}
            {shown.line === null && !shown.retry && !shown.upgrade ? null : (
              <div className="flex max-w-sm flex-col items-center gap-2 text-center text-[15px]">
                {shown.line === null ? null : <p>{shown.line}</p>}
                {shown.retry ? (
                  <button
                    type="button"
                    className="h-8 cursor-pointer rounded-full bg-white px-4 text-[14px] font-bold text-black"
                    onClick={() => void press(() => xImagineHand("Retry", setOver))}
                  >
                    Retry
                  </button>
                ) : null}
                {shown.upgrade ? (
                  <button
                    type="button"
                    className="h-8 cursor-pointer rounded-full bg-white px-4 text-[14px] font-bold text-black"
                    onClick={() => void hand("Upgrade now")}
                  >
                    Upgrade now
                  </button>
                ) : null}
              </div>
            )}
            {shown.previous ? (
              <button
                type="button"
                aria-label="Previous"
                className={`${OVER} left-3`}
                onClick={() => void xImagineStep("Previous")}
              >
                <ChevronLeft className="size-5" />
              </button>
            ) : null}
            {shown.next ? (
              <button
                type="button"
                aria-label="Next"
                className={`${OVER} right-3`}
                onClick={() => void xImagineStep("Next")}
              >
                <ChevronRight className="size-5" />
              </button>
            ) : null}
          </section>
          <div className="flex min-h-[52px] items-center justify-end gap-2 px-4">
            {shown.download ? (
              <button
                type="button"
                aria-label="Download image"
                className={ROUND}
                onClick={() => void xImagineStep("Download image")}
              >
                <Download className="size-5" />
              </button>
            ) : null}
            {action === null ? null : (
              <button
                type="button"
                className="h-9 cursor-pointer rounded-full bg-white px-4 text-[15px] font-bold text-black hover:bg-white/90"
                onClick={() => void hand(action)}
              >
                {action}
              </button>
            )}
          </div>
          <div className="flex items-end gap-2 px-4 pt-1 pb-4">
            <textarea
              aria-label="Imagine"
              placeholder={shown.prompt ?? ""}
              rows={1}
              value={draft}
              disabled={shown.busy}
              className="max-h-24 min-h-11 flex-1 resize-none rounded-3xl bg-[#202327] px-4 py-2.5 text-[15px] outline-hidden placeholder:text-[#71767b] disabled:opacity-50"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.shiftKey) return;
                e.preventDefault();
                void send();
              }}
            />
            <button
              type="button"
              aria-label="Send"
              disabled={shown.busy || sending || draft.trim() === ""}
              className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-white text-black disabled:cursor-default disabled:opacity-40"
              onClick={() => void send()}
            >
              <ArrowUp className="size-5" />
            </button>
          </div>
        </>
      )}
      <MediaViewer />
    </section>
  );
}

export const Route = createFileRoute("/imagine")({ component: ImagineScreen });
