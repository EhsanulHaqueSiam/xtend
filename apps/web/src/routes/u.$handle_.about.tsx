import { useAtomValue } from "@effect/atom-react";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import type { EngineAbout } from "@xtend/contracts";
import {
  AtSign,
  BadgeCheck,
  CalendarDays,
  CircleAlert,
  Globe,
  MapPin,
  ShieldCheck,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect } from "react";

import { Empty } from "../components/ui/layout";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import { XColumn, XTitle } from "../components/xnative/XColumn";
import { Avatar, Verified } from "../components/xnative/XPostView";
import { engineAtom } from "../state/engine";
import { xGo } from "../state/x";

// X's About page writes its dates as a month and year.
const MONTH = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" });
const month = (iso: string) => MONTH.format(new Date(iso));
const plural = new Intl.PluralRules("en");

/** What X's "May not be accurate" opens, in X's words. */
const PROXY_NOTE =
  "One of our partners has indicated that this account may have used a proxy, such as a VPN, which may change the country or region that is displayed on their profile. This data may not be accurate. Some internet providers may use proxies automatically without action by the user.";

/** One of X's rows: its icon, then X's label over its value. */
function Row({
  icon,
  label,
  value,
  note,
}: {
  readonly icon: ReactNode;
  readonly label: ReactNode;
  readonly value?: string | undefined;
  /** X's "May not be accurate", with why. */
  readonly note?: string | undefined;
}) {
  return (
    <li className="flex items-center gap-4 px-4 py-3">
      <span className="grid size-6 shrink-0 place-items-center text-[#71767b]">
        {note === undefined ? (
          icon
        ) : (
          <Tooltip>
            <TooltipTrigger
              render={
                <span role="img" aria-label="May not be accurate" className="text-[#ffd400]" />
              }
            >
              <CircleAlert className="size-5" />
            </TooltipTrigger>
            <TooltipPopup>{note}</TooltipPopup>
          </Tooltip>
        )}
      </span>
      <div className="flex min-w-0 flex-1 flex-col text-[15px] leading-5">
        <span>{label}</span>
        {value === undefined ? null : <span className="text-[#71767b]">{value}</span>}
      </div>
    </li>
  );
}

/** X's rows in X's order, each only where X sent it. */
function Rows({ about }: { readonly about: EngineAbout }) {
  const icon = "size-5";
  const changes = about.usernameChanges;
  return (
    <ul aria-label="About this account" className="flex flex-col">
      {about.joinedAt === null ? null : (
        <Row
          icon={<CalendarDays className={icon} />}
          label="Date joined"
          value={
            about.joinedIn === null
              ? month(about.joinedAt)
              : `${month(about.joinedAt)}, ${about.joinedIn}`
          }
          note={about.joinedIn !== null && !about.joinedInAccurate ? PROXY_NOTE : undefined}
        />
      )}
      {about.basedIn === null ? null : (
        <Row
          icon={<MapPin className={icon} />}
          label="Account based in"
          value={about.basedIn}
          note={about.basedInAccurate ? undefined : PROXY_NOTE}
        />
      )}
      {about.verifiedSince === null ? null : (
        <Row
          icon={<BadgeCheck className={icon} />}
          label="Verified"
          value={`Since ${month(about.verifiedSince)}`}
        />
      )}
      {about.idVerified ? (
        <Row icon={<ShieldCheck className={icon} />} label="ID Verified" />
      ) : null}
      {about.affiliate === null ? null : (
        <Row
          icon={
            about.affiliate.badgeUrl === null ? (
              <BadgeCheck className={icon} />
            ) : (
              <img src={about.affiliate.badgeUrl} alt="" className="size-5 rounded-sm" />
            )
          }
          label={
            <>
              An affiliate of{" "}
              <Link
                to="/u/$handle"
                params={{ handle: about.affiliate.handle }}
                className="text-[#1d9bf0] hover:underline"
              >
                @{about.affiliate.handle}
              </Link>
            </>
          }
        />
      )}
      {changes === null ? null : (
        <Row
          icon={<AtSign className={icon} />}
          label={`${changes.count} ${plural.select(changes.count) === "one" ? "username change" : "username changes"}`}
          value={`Last on ${month(changes.lastAt)}`}
        />
      )}
      {about.connectedVia === null ? null : (
        <Row icon={<Globe className={icon} />} label="Connected via" value={about.connectedVia} />
      )}
    </ul>
  );
}

/**
 * X's About this account for one person, drawn from X's own answer on x.com/<handle>/about. The
 * profile's "..." opens it.
 */
function AboutScreen() {
  const { handle } = Route.useParams();
  const router = useRouter();
  const engine = useAtomValue(engineAtom);
  const url = `https://x.com/${handle}/about`;
  const open = useCallback(() => void xGo(url), [url]);

  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- moves the engine to X's About page for this person
  useEffect(open, [open]);
  const about = engine.abouts.get(handle.toLowerCase());
  return (
    <XColumn header={<XTitle title="About this account" onBack={() => router.history.back()} />}>
      {about === undefined ? (
        <Empty>Loading About from X.</Empty>
      ) : about === null ? (
        <Empty>
          <span className="block text-[17px] font-bold text-foreground">
            This account doesn't exist
          </span>
          Try searching for another.
        </Empty>
      ) : (
        <div className="flex flex-col gap-5 pb-4">
          <div className="m-5 flex flex-col items-center gap-2 text-center">
            <Link to="/u/$handle" params={{ handle: about.handle }} aria-label={about.name}>
              <Avatar url={about.avatarUrl} size={96} square={about.avatarShape === "Square"} />
            </Link>
            <div className="flex flex-col items-center">
              <h1 className="flex items-center gap-1 text-[20px] leading-6 font-extrabold">
                {about.name}
                {about.verified ? <Verified className="size-5" type={about.verifiedType} /> : null}
              </h1>
              <span className="text-[15px] text-[#71767b]">@{about.handle}</span>
            </div>
          </div>
          <Rows about={about} />
        </div>
      )}
    </XColumn>
  );
}

export const Route = createFileRoute("/u/$handle_/about")({ component: AboutScreen });
