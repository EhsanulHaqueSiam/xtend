/**
 * Mock X's settings pages as X's own components draw them (bundle.Settings, SettingsRevamp,
 * SettingsInternals; strings from X's i18n en chunk): the detail section X labels by its header,
 * link rows, <label> checkboxes, and X's REST writes for each change (client.ts sends them from
 * the `data-mock-write` on a checkbox). Values live in `MockSettings`.
 */

export type MockSettings = Record<string, boolean>;

/** What a fresh mock account has set, by X's own field names. */
export const mockSettings = (): MockSettings => ({
  protected: false,
  protected_videos: false,
  universal_quality_filtering: true,
  filter_not_following: false,
  filter_not_followed_by: false,
  filter_new_users: true,
  filter_default_profile_image: true,
  filter_no_confirmed_email: false,
  filter_no_confirmed_phone: false,
  optInFiltering: true,
  optInBlocking: true,
  display_sensitive_media: false,
});

/** X's account/settings.json answer, which X's page reads on load and gets back from each change. */
export const accountSettings = (s: MockSettings) => ({
  screen_name: "mock",
  protected: s.protected,
  display_sensitive_media: s.display_sensitive_media,
  universal_quality_filtering: s.universal_quality_filtering ? "enabled" : "disabled",
});

/**
 * What X's typing pages change: mock X's own model of them. X's calls for them are not modeled, so
 * each save is a `/__mock/account` press (client.ts) that `saveAccount` applies.
 */
export interface MockAccount {
  /** The user passed X's password step for Account information. */
  confirmed: boolean;
  username: string;
  /** Where X's switch to a professional account is: its steps share one path. */
  proStep: "intro" | "category" | "type";
  professional: { readonly category: string; readonly type: string } | null;
  /** Handles invited as delegate members, pending until they accept. */
  invited: Array<string>;
  /** Everyone else on mock X: taken usernames, and whom a delegate invite finds. */
  readonly people: ReadonlyArray<{ readonly name: string; readonly handle: string }>;
}

export const mockAccount = (username: string, people: MockAccount["people"]): MockAccount => ({
  confirmed: false,
  username,
  proStep: "intro",
  professional: null,
  invited: [],
  people,
});

const esc = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

/** Below this width X draws its compact settings: one page, no list beside it (mock X's line). */
const WIDE = 1000;

/**
 * A settings page in X's layout for the window: wide, the detail section X labels by its header;
 * compact (read live, 2026-11-04, at 440px), the app bar with Back and the title, then the body.
 */
const layout = (width: number) => (title: string, body: string) =>
  width >= WIDE
    ? `<section aria-labelledby="detail-header" role="region"><div><div><button data-testid="app-bar-back" aria-label="Back">←</button></div><div><h2 id="detail-header" role="heading" aria-level="2" dir="ltr"><span>${title}</span></h2><div dir="ltr"><span>@mock</span></div></div></div><div>${body}</div></section>`
    : `<div><div><div><button aria-label="Back" role="button" data-testid="app-bar-back" type="button">←</button></div><div><div><h2 dir="ltr" aria-level="2" role="heading"><span>${title}</span></h2></div></div></div><div><div><div>${body}</div></div></div></div>`;
const link = (label: string, href: string, description = "") =>
  `<a href="${href}" role="tab" data-testid="pivot"><div><div dir="ltr"><span>${label}</span></div>${description === "" ? "" : `<div dir="ltr" data-testid="pivot-description"><span>${esc(description)}</span></div>`}</div></a>`;
const text = (t: string) => `<div dir="ltr"><span>${esc(t)}</span></div>`;
const heading = (t: string) =>
  `<h2 aria-level="2" role="heading"><div></div><div dir="ltr"><span>${esc(t)}</span></div><div></div></h2>`;

/**
 * A checkbox X saves through `write` (`<REST path>:<field>`), as X's SettingsCheckbox draws it.
 * `confirm` is X's confirm sheet before turning it on (Protect your posts?).
 */
const check = (
  s: MockSettings,
  field: string,
  write: string,
  label: string,
  help = "",
  confirm?: { readonly title: string; readonly body: string; readonly yes: string },
) =>
  `<div><label><div><div dir="ltr"><span>${esc(label)}</span></div><div><div></div><input type="checkbox" data-mock-write="${write}:${field}"${confirm === undefined ? "" : ` data-mock-confirm="${esc(JSON.stringify(confirm))}"`}${s[field] === true ? " checked" : ""}></div></div>${help === "" ? "" : text(help)}</label></div>`;

// oxlint-disable-next-line xtend/no-em-dash-copy -- X's own words, as its i18n en chunk spells them.
const FILTERS_ABOUT = "Choose the notifications you’d like to see — and those you don’t.";
const ACCOUNT = "/i/api/1.1/account/settings.json";
const FILTERS = "/i/api/1.1/mutes/advanced_filters.json";
const SEARCH = "/i/api/1.1/strato/column/User/1700000000000000001/search/searchSafety";

/** X's text field as its TextInput draws it: a <label> with its name over the input. */
const field = (label: string, input: string, extra = "") =>
  `<label><div><div dir="ltr"><span>${esc(label)}</span></div>${extra}</div><div>${input}</div></label>`;
const radio = (group: string, name: string, value: string, hint = "") =>
  `<label><div><div id="${name}-${esc(value)}" dir="ltr"><span>${esc(value)}</span></div>${hint === "" ? "" : `<div id="${name}-${esc(value)}-hint" dir="ltr"><span>${esc(hint)}</span></div>`}</div><input type="radio" name="${name}" value="${esc(value)}" aria-labelledby="${name}-${esc(value)}"${hint === "" ? "" : ` aria-describedby="${name}-${esc(value)}-hint"`} data-mock-item></label>`;
/** A step of one of X's flows or dialogs, labelled by its header as X's modal is. */
const modal = (title: string, body: string) =>
  `<div role="dialog" aria-modal="true" aria-labelledby="modal-header" data-mock-form><div><button data-testid="app-bar-close" aria-label="Close">✕</button><h2 id="modal-header" role="heading" aria-level="2"><span>${esc(title)}</span></h2></div><div>${body}</div></div>`;
const submit = (label: string, name: string, disabled = true) =>
  `<button type="button" data-mock-submit="${name}"${disabled ? " disabled" : ""}>${esc(label)}</button>`;

// X's professional categories, the first of its list (Mobbin: Switching to professional account).
const CATEGORIES = [
  "Entertainment & Recreation",
  "Event Venue",
  "Dance & Night Club",
  "Automotive",
  "Aviation",
  "Marine",
];

/** X's switch to a professional account (/i/flow/convert_to_professional), at its current step. */
export function professionalFlow(a: MockAccount): string {
  if (a.proStep === "category")
    return modal(
      "Select a category",
      text(
        "Choose the category to display on your profile. Pick the one that best describes your account. This will be shown on your public profile.",
      ) +
        `<input type="search" placeholder="Search categories" data-mock-filter><div role="radiogroup" aria-label="Categories">${CATEGORIES.map((c) => radio("Categories", "category", c)).join("")}</div>` +
        submit("Next", "pro_category"),
    );
  if (a.proStep === "type")
    return modal(
      "Select an account type",
      text(
        "Choose the one that best aligns with your profession. Don’t worry, you can change this later.",
      ) +
        `<div role="radiogroup" aria-label="Account type">${radio("Account type", "type", "Business", "Best fit for brands, retail shops, service providers, and organizations")}${radio("Account type", "type", "Creator", "Best fit for public figures, artists, and influencers")}</div>` +
        submit("Next", "pro_type"),
    );
  return modal(
    "X for Professionals",
    text(
      "Get access to the tools you need to better connect with your audience, grow your brand, and increase your profits.",
    ) +
      text("By tapping “Agree & continue”, you are agreeing to our Professional Account policy.") +
      submit("Agree & Continue", "pro_agree", false),
  );
}

/** Mock X's settings page at `path` as HTML at the window's `width`, or undefined for one it does not draw. */
export function settingsPage(
  s: MockSettings,
  a: MockAccount,
  path: string,
  width: number,
): string | undefined {
  const page = layout(width);
  switch (path) {
    case "/settings/account":
      return page(
        "Your Account",
        text(
          "See information about your account, download an archive of your data, or learn about your account deactivation options",
        ) +
          link(
            "Account information",
            "/settings/your_twitter_data/account",
            "See your account information like your phone number and email address.",
          ) +
          link("Change your password", "/settings/password", "Change your password at any time.") +
          link(
            "Deactivate your account",
            "/settings/deactivate",
            "Find out how you can deactivate your account.",
          ),
      );
    case "/settings/your_twitter_data/account":
      // X asks for the password before it shows the account's details.
      if (!a.confirmed)
        return page(
          "Account information",
          `<div data-mock-form>${heading("Confirm your password")}${text("Please enter your password in order to get this.")}<label><span>Password</span><input type="password" name="current_password"></label>${submit("Confirm", "confirm", false)}</div>`,
        );
      return page(
        "Account information",
        link("Username", "/settings/screen_name", `@${a.username}`) +
          link("Phone", "/settings/phone") +
          link("Email", "/settings/email", "mock@example.com") +
          link("Automation", "/settings/account/automation", "Manage your automated account.") +
          link(
            "Parody, commentary and fan account",
            "/settings/account/parody",
            "Manage your parody, commentary and fan account",
          ),
      );
    case "/settings/screen_name":
      // X checks the name as it is typed and enables Save for a free one (client.ts).
      return page(
        "Change username",
        `<div data-mock-form>${field("Username", `<span>@</span><input name="screen_name" value="${esc(a.username)}" data-mock-username="${esc(a.username)}" data-mock-taken="${esc(a.people.map((p) => p.handle).join(","))}">`)}<div dir="ltr" data-mock-error hidden><span>That username has been taken. Please choose another.</span></div>${submit("Save", "screen_name")}</div>`,
      );
    case "/settings/account/automation":
      // The managing account signs in on X's own flow; its path here is mock X's guess.
      return page(
        "Automation",
        text("Manage your automated account.") +
          link(
            "Set up account automation",
            "/i/flow/automated_account",
            "Connect a managing account so your automated account receives an automated account label. All automated accounts must be connected to a managing account.",
          ),
      );
    case "/settings/delegate/members":
      return page(
        "Members you’ve delegated",
        (a.invited.length === 0
          ? text("When you invite people to share your account, they show up here.")
          : a.invited.map((h) => text(`@${h} · Pending`)).join("")) +
          `<button type="button" data-mock-open="invite">Invite members</button><template data-mock-dialog="invite">${modal(
            "Invite members",
            `<input type="search" role="combobox" placeholder="Search people" data-mock-filter="typeahead"><div role="listbox">${a.people
              .filter((p) => !a.invited.includes(p.handle))
              .map(
                (p) =>
                  `<div role="option" aria-selected="false" data-value="${esc(p.handle)}" data-mock-item hidden><div dir="ltr"><span>${esc(p.name)}</span></div><div dir="ltr"><span>@${esc(p.handle)}</span></div></div>`,
              )
              .join("")}</div>${submit("Invite", "invite")}`,
          )}</template>`,
      );
    case "/settings/deactivate":
      return page(
        "Deactivate account",
        heading("This will deactivate your account") +
          text(
            "You’re about to start the process of deactivating your X account. Your display name, @username, and public profile will no longer be viewable on X.com, X for iOS, or X for Android.",
          ) +
          heading("What else you should know") +
          text(
            "You can restore your X account if it was accidentally or wrongfully deactivated for up to 30 days after deactivation.",
          ) +
          `<button type="button" data-mock-go="/settings/deactivate/confirm">Deactivate</button>`,
      );
    case "/settings/deactivate/confirm":
      // X's final step: its password, then its own Deactivate. Mock X records nothing for it.
      return page(
        "Confirm your password",
        heading("Confirm your password") +
          text(
            "Complete your deactivation request by entering the password associated with your account.",
          ) +
          `<label><span>Password</span><input type="password" name="password"></label><button type="button">Deactivate</button>`,
      );
    case "/settings/password":
      return page(
        "Change your password",
        `<label><span>Current password</span><input type="password" name="current_password"></label><button>Save</button>`,
      );
    case "/settings/privacy_and_safety":
      return page(
        "Privacy and safety",
        heading("Your X activity") +
          link(
            "Audience, media and tagging",
            "/settings/audience_and_tagging",
            "Manage what information you allow other people on X to see.",
          ) +
          link(
            "Content you see",
            "/settings/content_you_see",
            "Decide what you see on X based on your preferences like Topics and interests",
          ),
      );
    case "/settings/audience_and_tagging":
      return page(
        "Audience, media and tagging",
        text("Manage what information you allow other people on X to see.") +
          check(
            s,
            "protected",
            ACCOUNT,
            "Protect your posts",
            "When selected, your posts and other account information are only visible to people who follow you.",
            {
              title: "Protect your posts?",
              body: "This will make them visible only to your X followers.",
              yes: "Protect",
            },
          ) +
          check(
            s,
            "protected_videos",
            "/i/api/graphql/oe9_UzzuQUeSU4qYVtMwQg/AudienceAndTaggingAllowVideoDownloadsMutation",
            "Protect your videos",
            "If selected, videos in your posts will not be downloadable by default. This setting applies to posts going forward and is not retroactive",
          ) +
          link("Photo tagging", "/settings/tagging", "Anyone can tag you"),
      );
    case "/settings/content_you_see":
      return page(
        "Content you see",
        text("Decide what you see on X based on your preferences like interests") +
          link("Explore settings", "/settings/explore") +
          link("Search settings", "/settings/search"),
      );
    case "/settings/search":
      return page(
        "Search settings",
        check(
          s,
          "optInFiltering",
          SEARCH,
          "Hide sensitive content",
          "This prevents posts with potentially sensitive content from displaying in your search results.",
        ) +
          check(
            s,
            "optInBlocking",
            SEARCH,
            "Remove blocked and muted accounts",
            "Use this to eliminate search results from accounts you’ve blocked or muted.",
          ),
      );
    case "/settings/notifications":
      return page(
        "Notifications",
        text(
          "Select the kinds of notifications you get about your activities, interests, and recommendations.",
        ) +
          link("Filters", "/settings/notifications/filters", FILTERS_ABOUT) +
          link(
            "Preferences",
            "/settings/notifications/preferences",
            "Select your preferences by notification type.",
          ),
      );
    case "/settings/notifications/filters":
      return page(
        "Filters",
        text(FILTERS_ABOUT) +
          check(
            s,
            "universal_quality_filtering",
            ACCOUNT,
            "Quality filter",
            "Choose to filter out content such as duplicate or automated posts. This doesn’t apply to notifications from accounts you follow or have interacted with recently.",
          ) +
          link("Muted notifications", "/settings/notifications/advanced_filters"),
      );
    case "/settings/notifications/advanced_filters":
      return page(
        "Muted notifications",
        heading("Mute notifications from people:") +
          check(s, "filter_not_following", FILTERS, "You don’t follow") +
          check(s, "filter_not_followed_by", FILTERS, "Who don’t follow you") +
          check(s, "filter_new_users", FILTERS, "With a new account") +
          check(s, "filter_default_profile_image", FILTERS, "Who have a default profile photo") +
          check(s, "filter_no_confirmed_email", FILTERS, "Who haven’t confirmed their email") +
          check(
            s,
            "filter_no_confirmed_phone",
            FILTERS,
            "Who haven’t confirmed their phone number",
          ) +
          `<div dir="ltr">These filters won’t affect notifications from people you follow. <a href="https://support.x.com/articles/20169398"><span>Learn more</span></a></div>`,
      );
  }
  return undefined;
}

// X's settings writes, by the path X's page sends each to.
const WRITES =
  /^\/i\/api\/(?:1\.1\/(account\/settings|mutes\/advanced_filters)\.json|1\.1\/strato\/column\/User\/\d+\/search\/(searchSafety)|graphql\/[^/]+\/(AudienceAndTaggingAllowVideoDownloadsMutation))$/;

/** Which of X's settings writes a POST to `pathname` is, or undefined for any other call. */
export const settingWrite = (pathname: string) => {
  const m = WRITES.exec(pathname);
  return m === null ? undefined : (m[1] ?? m[2] ?? m[3])!;
};

/**
 * Applies one of X's settings writes as X sends it (`field` in the form, the search safety body,
 * the video downloads mutation's variable), answering as X does.
 */
export function writeSetting(s: MockSettings, name: string, input: Record<string, unknown>) {
  const flag = (v: unknown) => v === true || v === "true" || v === "enabled";
  if (name === "AudienceAndTaggingAllowVideoDownloadsMutation") {
    const vars = (input.variables ?? {}) as Record<string, unknown>;
    s.protected_videos = !flag(vars.isAllowed);
    return { data: { user_preferences_put: "Done" } };
  }
  for (const [k, v] of Object.entries(input)) if (k in s) s[k] = flag(v);
  return name === "mutes/advanced_filters"
    ? Object.fromEntries(Object.entries(s).filter(([k]) => k.startsWith("filter_")))
    : name === "searchSafety"
      ? { optInFiltering: s.optInFiltering, optInBlocking: s.optInBlocking }
      : accountSettings(s);
}

/**
 * Applies one save from X's typing pages (`name`, the form's `fields`), as mock X models it, and
 * says where X's page goes next, if anywhere.
 */
export function saveAccount(
  a: MockAccount,
  name: string,
  fields: Record<string, unknown>,
  handle: string,
): { readonly next?: string } {
  const value = (k: string) => (typeof fields[k] === "string" ? fields[k] : "");
  switch (name) {
    case "confirm":
      a.confirmed = true;
      return {};
    case "screen_name":
      a.username = value("screen_name");
      return { next: "/settings/your_twitter_data/account" };
    case "pro_agree":
      a.proStep = "category";
      return {};
    case "pro_category":
      a.professional = { category: value("category"), type: "" };
      a.proStep = "type";
      return {};
    case "pro_type":
      a.professional = { category: a.professional?.category ?? "", type: value("type") };
      a.proStep = "intro";
      return { next: `/${handle}` };
    case "invite":
      a.invited.push(value("picked"));
      return {};
  }
  return {};
}
