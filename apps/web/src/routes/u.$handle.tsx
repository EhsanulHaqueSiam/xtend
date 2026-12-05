import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { createFileRoute, Link, useNavigate, useRouter } from "@tanstack/react-router";
import type { EnginePrompt, EngineUser } from "@xtend/contracts";
import {
  Balloon,
  BellPlus,
  BellRing,
  BriefcaseBusiness,
  CalendarDays,
  Link2,
  Mail,
  MapPin,
  MoreHorizontal,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { fmt } from "../components/analyze/ui";
import { RichText, useOpenLink } from "../components/xnative/RichText";
import { TeamSchedule } from "../components/xnative/Sports";
import { Timeline } from "../components/xnative/Timeline";
import { XTabs, XTitle } from "../components/xnative/XColumn";
import { FollowButton, SubscribeButton } from "../components/xnative/FollowButton";
import { useXPress } from "../components/xnative/useXPress";
import { Menu, MenuItem } from "../components/ui/menu";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import { Affiliate, Avatar, Verified } from "../components/xnative/XPostView";
import { engineAtom, type ProfileTab, profileSurface, userByHandle } from "../state/engine";
import {
  xBell,
  xBellPress,
  xEditProfile,
  xGo,
  xNavigate,
  xOverAtom,
  xProfileMenu,
  xProfileMenuPress,
  xProfileMessage,
  xUrlAtom,
} from "../state/x";

const TABS = [
  { id: "posts", label: "Posts", path: "" },
  { id: "replies", label: "Replies", path: "/with_replies" },
  { id: "reposts", label: "Reposts", path: "/reposts" },
  // X shows Subs for creators who offer Subscriptions and accounts you subscribe to.
  { id: "subs", label: "Subs", path: "/subs" },
  { id: "highlights", label: "Highlights", path: "/highlights" },
  { id: "articles", label: "Articles", path: "/articles" },
  { id: "media", label: "Media", path: "/media" },
  // X shows Likes on the user's own profile only.
  { id: "likes", label: "Likes", path: "/likes" },
] as const satisfies ReadonlyArray<{ id: ProfileTab | "likes"; label: string; path: string }>;
type Tab = (typeof TABS)[number]["id"];
const TAB_IDS: ReadonlySet<string> = new Set(TABS.map((t) => t.id));

const COPY_LINK = "Copy link to profile";
const ABOUT = "About this account";

/**
 * A profile's "...": X's own rows for this person, read from X's menu when it opens and pressed
 * there for the user's click. About is Xtend's screen of X's answer; X's other pages and dialogs
 * (Lists, Block, Report) show over the main area until X closes them.
 */
function ProfileMenu({ handle }: { readonly handle: string }) {
  const { pressRow, setToast } = useXPress();
  const navigate = useNavigate();
  const setOver = useAtomSet(xOverAtom);
  // Undefined while X's rows are read, null when X showed none.
  const [rows, setRows] = useState<ReadonlyArray<string> | null | undefined>(undefined);
  const read = (open: boolean) => {
    if (!open) return;
    setRows(undefined);
    void xProfileMenu(handle).then(setRows);
  };
  // Copy link stays Xtend's own: a clipboard write from the engine, off screen, is not reliable.
  const copy = () =>
    void navigator.clipboard
      .writeText(`https://x.com/${handle}`)
      .then(() => setToast({ text: "Copied to clipboard" }));
  return (
    <Menu
      label="Profile actions"
      align="end"
      onOpenChange={read}
      trigger={
        <button
          type="button"
          aria-label="More"
          className="grid size-9 cursor-pointer place-items-center rounded-full border border-white/[0.35] transition-colors duration-150 hover:bg-white/[0.06]"
        >
          <MoreHorizontal className="size-5" />
        </button>
      }
    >
      {rows === undefined ? (
        <MenuItem disabled onClick={() => {}}>
          Loading from X
        </MenuItem>
      ) : (
        (rows ?? [COPY_LINK]).map((label) => (
          <MenuItem
            key={label}
            onClick={() =>
              label === COPY_LINK
                ? copy()
                : label === ABOUT
                  ? void navigate({ to: "/u/$handle/about", params: { handle } })
                  : void pressRow(() => xProfileMenuPress(handle, label, setOver))
            }
          >
            {label}
          </MenuItem>
        ))
      )}
    </Menu>
  );
}

/**
 * X's post-notification bell for someone the user follows: X's own state, read from X's bell once
 * the engine shows this profile, and X's own bell pressed for the user's click. Draws nothing when
 * X draws none. `following` changes reread it: X adds or drops the bell with a follow.
 */
function ProfileBell({
  handle,
  following,
}: {
  readonly handle: string;
  readonly following: boolean;
}) {
  const { blocked, setToast } = useXPress();
  const xUrl = useAtomValue(xUrlAtom);
  const here = URL.canParse(xUrl)
    ? new URL(xUrl).pathname.split("/")[1]?.toLowerCase() === handle.toLowerCase()
    : false;
  // What X's bell said, for this profile and follow state; another key means not read yet.
  const key = `${handle.toLowerCase()}:${following}`;
  const [read, setRead] = useState<{ readonly key: string; readonly on: boolean | null }>();
  const [busy, setBusy] = useState(false);
  // X can take a while to draw the header; a read that found it not there yet tries again.
  const [retry, setRetry] = useState({ key: "", n: 0 });
  const tries = retry.key === key ? retry.n : 0;
  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- reads X's bell off the engine page once it shows this profile; only X's DOM knows it
  useEffect(() => {
    if (!here) return;
    let live = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    void xBell(handle).then((on) => {
      if (!live) return;
      if (on !== "away") return setRead({ key, on });
      if (tries < 10) again = setTimeout(() => setRetry({ key, n: tries + 1 }), 2000);
    });
    return () => {
      live = false;
      clearTimeout(again);
    };
  }, [handle, key, here, tries]);
  const on = read?.key === key ? read.on : null;
  if (on === null) return null;
  const press = async () => {
    const why = blocked();
    if (why !== null) return setToast({ text: why });
    setBusy(true);
    const done = await xBellPress(handle, !on);
    setBusy(false);
    if (done) setRead({ key, on: !on });
    else setToast({ text: "X did not take that. Try again in a moment." });
  };
  return (
    <button
      type="button"
      aria-label={on ? "Turn off post notifications" : "Turn on post notifications"}
      aria-pressed={on}
      disabled={busy}
      className="grid size-9 cursor-pointer place-items-center rounded-full border border-white/[0.35] transition-colors duration-150 hover:bg-white/[0.06]"
      onClick={() => void press()}
    >
      {on ? <BellRing className="size-5" /> : <BellPlus className="size-5" />}
    </button>
  );
}

/**
 * X's Subs tab heading, and X's prompt where a non-subscriber's posts would be, in X's words. Its
 * Subscribe is #83's: X's own button, and X's subscribe dialog over the main area.
 */
function SubsPrompt({
  name,
  user,
  prompt,
}: {
  readonly name: string;
  readonly user: EngineUser | undefined;
  readonly prompt: EnginePrompt | undefined;
}) {
  return (
    <section
      aria-label="Subscription posts"
      data-x="subs"
      className="border-b border-border px-4 py-3"
    >
      <h2 className="text-[20px] font-extrabold">{name}'s Subscription posts</h2>
      {prompt === undefined ? null : (
        <div className="mt-3 flex flex-col items-start gap-2">
          <p className="text-[17px] font-bold">{prompt.header}</p>
          <p className="text-[15px] leading-5 text-[#71767b]">{prompt.body}</p>
          {prompt.button === null || user === undefined ? null : <SubscribeButton user={user} />}
        </div>
      )}
    </section>
  );
}

const JOINED = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" });
const BIRTHDAY = new Intl.DateTimeFormat("en", { month: "long", day: "numeric", timeZone: "UTC" });
const BIRTHDATE = new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" });
const FOLLOWER_NAMES = new Intl.ListFormat("en");

function birthdayLabel(user: EngineUser | undefined, own: boolean, following: boolean) {
  const birthday = user?.profileDetails?.birthday;
  if (birthday == null) return null;
  const visible = (to: string | null) =>
    own ||
    to === "Public" ||
    (to === "Followers" && following) ||
    (to === "Following" && user?.followsYou === true) ||
    (to === "MutualFollow" && following && user?.followsYou === true);
  if (!visible(birthday.visibility)) return null;
  const showYear = birthday.year !== null && visible(birthday.yearVisibility);
  const date = Date.UTC(
    showYear ? (birthday.year ?? 2000) : 2000,
    birthday.month - 1,
    birthday.day,
  );
  return (showYear ? BIRTHDATE : BIRTHDAY).format(date);
}

/**
 * A profile, drawn by Xtend from the engine on x.com/<handle>: X's header (banner, bio, counts)
 * from the user X sent, and the chosen tab's posts. Xtend's score sits one click away.
 */
function ProfileScreen() {
  const { handle } = Route.useParams();
  const tab = Route.useSearch().tab ?? "posts";
  const navigate = useNavigate();
  const openLink = useOpenLink();
  const router = useRouter();
  const engine = useAtomValue(engineAtom);
  const current = TABS.find((t) => t.id === tab)!;
  const open = useCallback(
    () => void xGo(`https://x.com/${handle}${current.path}`),
    [handle, current.path],
  );
  // "Load again": a full load of the same page, since X's router does nothing on the page it shows.
  const reload = () => void xNavigate(`https://x.com/${handle}${current.path}`);

  // oxlint-disable-next-line xtend/no-unreasoned-state-sync -- moves the engine (the session view) to this screen's X page while it is open.
  useEffect(open, [open]);
  const user = userByHandle(engine, handle);
  // Before X sends the profile, any post of theirs gives a name and a face.
  const seen = [...engine.posts.values()].find(
    (p) => p.author.handle.toLowerCase() === handle.toLowerCase(),
  );
  // A tab's posts sit under the person's id. Until X names them the list stays empty (keyed by the
  // handle, which nothing fills) rather than showing whoever the engine fetched last.
  const userId = user?.userId ?? seen?.author.userId ?? `@${handle.toLowerCase()}`;
  const own = engine.viewer?.handle.toLowerCase() === handle.toLowerCase();
  // A follow X took before its capture says so: the bell follows it at once.
  const [followed, setFollowed] = useState<{
    readonly userId: string;
    readonly following: boolean;
  }>();
  // Once X's capture agrees, X's own state is the truth again, so a later change elsewhere shows.
  if (
    followed !== undefined &&
    user?.userId === followed.userId &&
    user.youFollow === followed.following
  )
    setFollowed(undefined);
  const tabs = TABS.filter(
    (t) =>
      (t.id !== "likes" || own) &&
      (t.id !== "subs" || user?.offersSubscriptions === true || user?.subscribed === true),
  );
  const surface = current.id === "likes" ? "likes" : profileSurface(current.id, userId);
  const prompt =
    current.id === "subs" && user?.subscribed !== true ? engine.prompts.get(surface) : undefined;
  const name = user?.name ?? seen?.author.name ?? handle;
  const following = followed?.userId === userId ? followed.following : user?.youFollow === true;
  const birthday = birthdayLabel(user, own, following);
  const category = user?.profileDetails?.category ?? null;
  const known = own ? undefined : engine.knownFollowers.get(userId);
  const { blocked, setToast } = useXPress();
  const setOver = useAtomSet(xOverAtom);
  const message = async () => {
    if (user === undefined) return;
    if (window.desktopBridge === undefined)
      return setToast({ text: "Message opens X's composer in the desktop app." });
    const why = blocked();
    if (why !== null) return setToast({ text: why });
    if ((await xProfileMessage(handle, setOver)) === null)
      setToast({ text: "X did not open the message composer. Try again in a moment." });
  };
  // X's own Edit profile over the main area; what X saves shows here from X's answer. X may end its
  // Set up profile on another page, so the engine comes back to this one after.
  const editProfile = async () => {
    if (window.desktopBridge === undefined)
      return setToast({ text: "Edit profile opens X's own dialog, in the desktop app." });
    const why = blocked();
    if (why !== null) return setToast({ text: why });
    const shown = await xEditProfile(handle, setOver);
    if (shown === false) setToast({ text: "X did not open Edit profile. Try again in a moment." });
    else if (shown === "imagine") void navigate({ to: "/imagine" });
    else if (shown) open();
  };

  const pill =
    "h-9 cursor-pointer rounded-full px-4 text-[15px] font-bold transition-colors duration-150";
  return (
    <Timeline
      surface={surface}
      keepPlace
      header={
        <XTitle
          title={
            <span className="flex items-center gap-1">
              {name}
              {(user?.verified ?? seen?.author.verified) === true ? (
                <Verified className="size-5" type={user?.verifiedType ?? null} />
              ) : null}
            </span>
          }
          detail={user?.posts == null ? undefined : `${fmt(user.posts)} posts`}
          onBack={() => router.history.back()}
        />
      }
      top={
        <div data-x="profile">
          {user?.bannerUrl == null ? (
            <div className="aspect-[3/1] bg-[#333639]" />
          ) : (
            <img src={user.bannerUrl} alt="" className="aspect-[3/1] w-full object-cover" />
          )}
          <div className="px-4 pb-3">
            <div className="flex items-start justify-between gap-2">
              <span className="-mt-[15%] block shrink-0 rounded-full border-4 border-black bg-black">
                <Avatar
                  url={user?.avatarUrl ?? seen?.avatarUrl ?? null}
                  size={133}
                  square={user?.avatarShape === "Square"}
                />
              </span>
              <div className="flex flex-wrap items-center justify-end gap-2 pt-3">
                {own ? null : <ProfileMenu handle={handle} />}
                {!own && user?.canMessage === true ? (
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          aria-label="Message"
                          className="grid size-9 cursor-pointer place-items-center rounded-full border border-white/[0.35] transition-colors duration-150 hover:bg-white/[0.06]"
                          onClick={() => void message()}
                        />
                      }
                    >
                      <Mail className="size-5" />
                    </TooltipTrigger>
                    <TooltipPopup>Message</TooltipPopup>
                  </Tooltip>
                ) : null}
                {own || user === undefined ? null : (
                  <ProfileBell handle={handle} following={following} />
                )}
                <button
                  type="button"
                  className={`${pill} border border-white/[0.35] hover:bg-white/[0.06]`}
                  onClick={() => void navigate({ href: `/scores?tab=report&handle=${handle}` })}
                >
                  Score
                </button>
                <FollowButton
                  user={user}
                  onFollowed={(userId, following) => setFollowed({ userId, following })}
                />
                {own ? null : user?.subscribed === true ? (
                  <span className="px-2 text-[14px] font-bold">Subscribed</span>
                ) : user?.offersSubscriptions === true ? (
                  <SubscribeButton user={user} />
                ) : null}
                {own ? (
                  <button
                    type="button"
                    className={`${pill} border border-white/[0.35] hover:bg-white/[0.06]`}
                    onClick={() => void editProfile()}
                  >
                    {/* X's words for a profile with no picture, bio or banner. */}
                    {user?.avatarUrl?.includes("/default_profile_images/") === true &&
                    user.bio === "" &&
                    user.bannerUrl === null
                      ? "Set up profile"
                      : "Edit profile"}
                  </button>
                ) : null}
              </div>
            </div>
            <p className="mt-3 flex items-center gap-1 text-[20px] leading-6 font-extrabold">
              {name}
              {(user?.verified ?? seen?.author.verified) === true ? (
                <Verified className="size-5" type={user?.verifiedType ?? null} />
              ) : null}
              <Affiliate user={user} />
            </p>
            <p className="flex items-center gap-1.5 text-[15px] text-[#71767b]">
              @{user?.handle ?? handle}
              {user?.followsYou === true ? (
                <span className="rounded bg-white/[0.08] px-1 text-[12px]">Follows you</span>
              ) : null}
            </p>
            {user === undefined || user.bio === "" ? null : (
              <p className="mt-3 text-[15px] leading-5 whitespace-pre-wrap">
                <RichText text={user.bio} />
              </p>
            )}
            {user === undefined ? null : (
              <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[15px] text-[#71767b]">
                {category === null ? null : (
                  <span className="flex items-center gap-1">
                    <BriefcaseBusiness className="size-[18px]" />
                    {category}
                  </span>
                )}
                {user.location === null || user.location === "" ? null : (
                  <span className="flex items-center gap-1">
                    <MapPin className="size-[18px]" />
                    {user.location}
                  </span>
                )}
                {user.website === null ? null : (
                  <a
                    href={user.website.url}
                    className="flex items-center gap-1 text-[#1d9bf0] hover:underline"
                    onClick={(e) => {
                      e.preventDefault();
                      openLink(user.website!.url);
                    }}
                  >
                    <Link2 className="size-[18px] text-[#71767b]" />
                    {user.website.display}
                  </a>
                )}
                {user.joinedAt === null ? null : (
                  <span className="flex items-center gap-1">
                    <CalendarDays className="size-[18px]" />
                    Joined {JOINED.format(new Date(user.joinedAt))}
                  </span>
                )}
                {birthday === null ? null : (
                  <span className="flex items-center gap-1">
                    <Balloon className="size-[18px]" />
                    Born {birthday}
                  </span>
                )}
              </p>
            )}
            {(user?.followers ?? seen?.author.followers) == null ? null : (
              <p className="mt-3 flex gap-5 text-[15px] text-[#71767b]">
                {user?.following == null ? null : (
                  <Link
                    to="/u/$handle/people"
                    params={{ handle }}
                    search={{ tab: "following" }}
                    className="hover:underline"
                  >
                    <b className="font-bold text-foreground">{fmt(user.following)}</b> Following
                  </Link>
                )}
                {/* X's own Followers link opens its Verified Followers tab. */}
                <Link
                  to="/u/$handle/people"
                  params={{ handle }}
                  search={{ tab: "verified_followers" }}
                  className="hover:underline"
                >
                  <b className="font-bold text-foreground">
                    {fmt(user?.followers ?? seen?.author.followers)}
                  </b>{" "}
                  Followers
                </Link>
              </p>
            )}
            {known === undefined ? null : known.count === 0 ? (
              <p className="mt-3 text-[13px] text-[#71767b]">
                Not followed by anyone you're following
              </p>
            ) : (
              <Link
                to="/u/$handle/people"
                params={{ handle }}
                search={{ tab: "followers_you_follow" }}
                className="mt-3 flex w-fit items-center gap-2 text-[13px] text-[#71767b] hover:underline"
              >
                {known.preview.length === 0 ? null : (
                  <span className="flex shrink-0 -space-x-1.5">
                    {known.preview.map((person) => (
                      <span key={person.userId} className="rounded-full ring-2 ring-black">
                        <Avatar url={person.avatarUrl} size={20} />
                      </span>
                    ))}
                  </span>
                )}
                <span>
                  Followed by{" "}
                  {FOLLOWER_NAMES.format([
                    ...known.preview.map((person) => person.name),
                    ...(known.count > known.preview.length
                      ? [
                          `${fmt(known.count - known.preview.length)} ${known.preview.length === 0 ? "people you follow" : "others you follow"}`,
                        ]
                      : []),
                  ])}
                </span>
              </Link>
            )}
          </div>
          <TeamSchedule userId={userId} />
          <div className="border-b border-border">
            <XTabs
              label="Profile"
              tabs={tabs}
              value={tab}
              onChange={(next) =>
                void navigate({ to: "/u/$handle", params: { handle }, search: { tab: next } })
              }
            />
          </div>
          {current.id === "subs" ? <SubsPrompt name={name} user={user} prompt={prompt} /> : null}
        </div>
      }
      empty={prompt === undefined ? `Loading @${handle} from X.` : null}
      onReopen={reload}
    />
  );
}

export const Route = createFileRoute("/u/$handle")({
  // Optional, so a link to a profile needs no tab: Posts is the default.
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } =>
    typeof s.tab === "string" && s.tab !== "posts" && TAB_IDS.has(s.tab)
      ? { tab: s.tab as Tab }
      : {},
  component: ProfileScreen,
});
