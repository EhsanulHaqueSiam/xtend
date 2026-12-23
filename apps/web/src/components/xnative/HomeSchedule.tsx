import { mediaCostUsd, type MediaKind, postCostUsd } from "@xtend/contracts";
import { Link } from "@tanstack/react-router";
import { type ReactElement, useState } from "react";

import { dayKeyIn, localInputToInstant } from "../../lib/time";
import { useRates } from "../../state/costs";
import { Button } from "../ui/button";
import { inputClass } from "../ui/field";
import { Cost } from "../ui/layout";
import { Popover } from "../ui/popover";

/** "Dec 2, 2026, 9:30 AM" in the account's zone, as X's "Will send on" and its toast say it. */
export const sendsOn = (zone: string | undefined, at: Date) =>
  new Intl.DateTimeFormat("en", { timeZone: zone, dateStyle: "medium", timeStyle: "short" }).format(
    at,
  );

/**
 * X's "Schedule" for the Home box: Date and Time in the account's zone, then Confirm with the X
 * API price of every post and media upload, since Plan sends it unattended. `blocked` says why the box cannot be
 * scheduled (what only a click through the session can post).
 */
export function HomeSchedule({
  zone,
  blocked,
  disabled,
  complete,
  posts,
  media,
  onSchedule,
  trigger,
}: {
  readonly zone: string | undefined;
  readonly blocked: string | null;
  readonly disabled: boolean;
  readonly complete: boolean;
  readonly posts: ReadonlyArray<string>;
  readonly media: ReadonlyArray<{ readonly kind: MediaKind }>;
  readonly onSchedule: (at: Date) => void;
  readonly trigger: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  // The clock read when the popover opened: a render never reads it.
  const [openedAt, setOpenedAt] = useState(0);
  const rates = useRates();
  const at = zone === undefined ? null : localInputToInstant(zone, `${date}T${time}`);
  const past = at !== null && at.getTime() <= openedAt;
  const total =
    rates === null
      ? null
      : posts.reduce((sum, text) => sum + postCostUsd(rates, text), 0) +
        // The box takes no alt text, which would cost its own request.
        media.reduce((sum, { kind }) => sum + mediaCostUsd(rates, { kind, alt: "" }), 0);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          const now = new Date();
          setOpenedAt(now.getTime());
          if (zone !== undefined && date === "") setDate(dayKeyIn(zone, now));
        }
        setOpen(next);
      }}
      trigger={trigger}
      className="w-72 max-w-[calc(100vw-24px)]"
    >
      <p className="font-semibold">Schedule</p>
      {at === null || past ? null : (
        <p className="mt-1 text-xs text-muted-foreground">Will send on {sendsOn(zone, at)}</p>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2">
        <label className="grid min-w-0 gap-1">
          Date
          <input
            type="date"
            className={inputClass}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label className="grid min-w-0 gap-1">
          Time
          <input
            type="time"
            className={inputClass}
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </label>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">{zone ?? "Loading time zone"}</p>
      {past ? (
        <p className="mt-2 text-xs text-error-foreground">Choose a time in the future.</p>
      ) : null}
      <p className="mt-2 text-xs text-muted-foreground">
        {blocked ??
          (media.length === 0
            ? "Posts through the X API at the scheduled time."
            : "Posts through the X API at the scheduled time. The price includes the media upload.")}
      </p>
      <div className="mt-3 flex items-center gap-1.5">
        <Link to="/plan" className="mr-auto text-xs text-[#1d9bf0] hover:underline">
          Scheduled posts
        </Link>
        <Button variant="ghost" size="xs" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button
          size="xs"
          disabled={
            disabled || !complete || blocked !== null || total === null || at === null || past
          }
          onClick={() => {
            const now = Date.now();
            if (at === null || at.getTime() <= now) return setOpenedAt(now);
            setOpen(false);
            onSchedule(at);
          }}
        >
          Confirm
          {blocked !== null || !complete ? null : total === null ? (
            <Cost tone="solid" label="…" />
          ) : (
            <Cost tone="solid" usd={total} />
          )}
        </Button>
      </div>
    </Popover>
  );
}
