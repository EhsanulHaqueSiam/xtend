/**
 * Everything the overlay knows about x.com's markup, in one place. X renames
 * test ids and reshuffles wrappers every few months; when the fixture test in
 * xDom.browser.test.ts fails, bump the version and fix the selectors here.
 */
export const X_DOM_VERSION = "2026-10";

const ARTICLE = 'article[data-testid="tweet"]';
const STATUS_LINK = 'a[href*="/status/"]';
const ACTION_ROW = 'div[role="group"]';
const USER_NAME = 'div[data-testid="User-Name"]';
const AVATAR = 'div[data-testid^="Tweet-User-Avatar"]';
const STATUS_ID = /\/status\/(\d+)/;
const PROFILE_LINK = 'a[data-testid="AppTabBar_Profile_Link"]';
const HANDLE_PATH = /^\/([A-Za-z0-9_]{1,15})$/;
const ACCOUNT_PICTURE = '[data-testid="SideNav_AccountSwitcher_Button"] img';
const TOOLBAR = 'div[data-testid="toolBar"]';
// The editable node itself: X wraps it in a "_label" and a "RichTextInputContainer" with the same prefix, and the label carries the placeholder.
const COMPOSER_TEXT = 'div[data-testid^="tweetTextarea_"][contenteditable="true"]';

export const findArticles = (root: ParentNode): ReadonlyArray<HTMLElement> =>
  Array.from(root.querySelectorAll<HTMLElement>(ARTICLE));

/**
 * The post id of an article: the permalink wrapping its timestamp. A quoted
 * post inside the article has no anchor around its time, so the first match
 * belongs to the outer post.
 */
export function articlePostId(article: Element): string | null {
  for (const link of article.querySelectorAll<HTMLAnchorElement>(STATUS_LINK)) {
    if (link.querySelector("time") === null) continue;
    const id = STATUS_ID.exec(link.getAttribute("href") ?? "")?.[1];
    if (id !== undefined) return id;
  }
  return null;
}

/** The reply / repost / like / views row; the strip goes right after it. */
export const articleActionRow = (article: Element): HTMLElement | null =>
  article.querySelector<HTMLElement>(ACTION_ROW);

/** The author's handle from the name block, without the @. */
export function articleAuthorHandle(article: Element): string | null {
  const names = article.querySelector(USER_NAME);
  const text = names?.textContent ?? "";
  return /@([A-Za-z0-9_]{1,15})/.exec(text)?.[1] ?? null;
}

/** Elements that open the hover card: avatar and the name block. */
export const articleHoverTargets = (article: Element): ReadonlyArray<HTMLElement> =>
  Array.from(article.querySelectorAll<HTMLElement>(`${AVATAR}, ${USER_NAME}`));

/** Every composer toolbar on the page (home inline, reply inline, the modal); the chips go between its icons and Post. */
export const composerToolbars = (root: ParentNode): ReadonlyArray<HTMLElement> =>
  Array.from(root.querySelectorAll<HTMLElement>(TOOLBAR));

/** The editable text of the composer a toolbar belongs to: the nearest ancestor holding one. */
export function composerText(toolbar: Element): HTMLElement | null {
  for (let node = toolbar.parentElement; node !== null; node = node.parentElement) {
    const text = node.querySelector<HTMLElement>(COMPOSER_TEXT);
    if (text !== null) return text;
  }
  return null;
}

/**
 * The signed-in account, from X's nav (still in the DOM while the skin hides it): the handle from
 * the Profile link, the name and avatar from the account switcher's picture. X's own Viewer call
 * carries them too, but X makes it only now and then.
 */
export function viewerFromNav(
  root: ParentNode,
): { handle: string; name: string | null; avatarUrl: string | null } | null {
  const href = root.querySelector<HTMLAnchorElement>(PROFILE_LINK)?.getAttribute("href") ?? "";
  const handle = HANDLE_PATH.exec(href)?.[1]?.toLowerCase();
  if (handle === undefined) return null;
  const picture = root.querySelector<HTMLImageElement>(ACCOUNT_PICTURE);
  const src = picture?.getAttribute("src") ?? "";
  return {
    handle,
    name: picture?.getAttribute("alt") || null,
    // The switcher shows the smallest size; every other avatar in the engine is _normal.
    avatarUrl: src.startsWith("https://pbs.twimg.com/")
      ? src.replace(/_mini(\.\w+)$/, "_normal$1")
      : null,
  };
}

/**
 * Whether X's composer lets the account bold and italicize, as X draws it: X's own gate (its
 * rich-text write check) drops the editor's max height only then. Null with no composer on the page.
 */
export function composerFormats(root: ParentNode): boolean | null {
  const editor = root.querySelector('[data-testid="tweetTextarea_0RichTextInputContainer"]');
  return editor === null ? null : getComputedStyle(editor).maxHeight === "none";
}

/** Direct messages never get a strip: the classic inbox and X's Chat, which replaced it in 2025. */
export const isDmPath = (pathname: string): boolean => /^\/(messages|i\/chat)(\/|$)/.test(pathname);

/**
 * X's composer controls the desktop presses for a post the user clicked, read live on 2026-11-02.
 * Who can reply opens a HoverCard in #layers, one <label> per row, matched by its text. X's GIF
 * search tiles name no id: a tile's picture, a CSS background, is the GIF's preview URL.
 */
export const X_COMPOSER = {
  replyButton: 'button[aria-label="Everyone can reply"]',
  /** The same button whatever it names: every label X gives it ends so. */
  anyReplyButton: 'button[aria-label$=" can reply"]',
  replyButtonFor: (label: string) => `button[aria-label="${label}"]`,
  replyPopover: '[data-testid="HoverCard"]:has([role="radiogroup"])',
  replyRow: '[data-testid="HoverCard"] [role="radiogroup"] label',
  /** Read live 2026-11-02: the button names the audience ("Everyone"); its card lists the rows. */
  audienceButton: 'button[aria-label="Choose audience"]',
  audienceCard: '[data-testid="HoverCard"]:has([role="menuitem"])',
  audienceRow: '[data-testid="HoverCard"] [role="menuitem"]',
  /** X's toggle once a Community is picked: a label of X's string around its checkbox. */
  shareLabel: "Also share with followers",
  addPoll: '[data-testid="createPollButton"]',
  choice: (n: number) => `input[name="Choice${n}"]`,
  addChoice: '[data-testid="addPollChoice"]',
  pollDays: 'select[data-testid="selectPollDays"]',
  pollHours: 'select[data-testid="selectPollHours"]',
  pollMinutes: 'select[data-testid="selectPollMinutes"]',
  removePoll: '[data-testid="removePollButton"]',
  /** Unconfirmed: the × on an attached image, video or GIF. */
  removeMedia: '[aria-label="Remove media"]',
  /**
   * X's image description (Mobbin's "Adding a description"): each attached image's own "Edit"
   * opens X's media editor, whose "ALT" tab holds the Description box and Save. Unconfirmed: the
   * attachments' test id and the box being the editor's only textarea.
   */
  mediaEdit: '[data-testid="attachments"] :is(button, [role="button"])',
  altTab: '[role="tab"]',
  altText: "textarea",
  altSave: ':is(button, [role="button"])',
  gifButton: 'button[data-testid="gifSearchButton"]',
  /** X's GIF search's own route, in either layout; each query searched there is a history entry. */
  gifRoute: "/i/foundmedia/search",
  gifSearch: 'input[placeholder="Search for GIFs"]',
  gifTile: 'div[data-testid="gifSearchGifImage"]',
  /**
   * The search's Back is the nearest one around its field: X draws the search as a dialog on a
   * wide window and, in its compact layout (the engine's width), as a page whose only Back it is.
   */
  gifBack: '[data-testid="app-bar-back"]',
} as const;

/**
 * X Premium's Edit post, as X's code names it: the "..." row (loader.TweetCurationActionMenu's
 * testID "edit", "Edit post"), X's composer in edit mode, whose Post button reads "Update"
 * (bundle.Compose's isEdit), and the confirm X asks before the last edit ("This is your last
 * edit"), whose button reads "Update" too.
 */
export const X_EDIT = {
  caret: '[data-testid="caret"]',
  row: '[role="menuitem"][data-testid="edit"]',
  button: 'button[data-testid="tweetButton"]',
  word: "Update",
  lastEditConfirm: '[data-testid="confirmationSheetConfirm"]',
} as const;

/**
 * X's reply row for each setting and the label its button takes once picked. X's "Accounts you
 * follow and who they follow" has no ReplySettings value (nor one in X's API), so it is never
 * picked; "Everyone" is X's default and never pressed.
 */
export const X_REPLY_ROWS = {
  following: { row: "Accounts you follow", label: "Accounts you follow can reply" },
  mentionedUsers: {
    row: "Only accounts you mention",
    label: "Only accounts you mention can reply",
  },
  verified: { row: "Verified accounts", label: "Only Verified accounts can reply" },
} as const;

/**
 * X's Article editor (bundle.TwitterArticles), as its code names its parts. X's Publish buttons
 * carry no test id, only X's word, so they are found by it (English accounts).
 */
export const X_ARTICLE = {
  /** X's Articles page; an account without X's article composer gets X's "Page not found". */
  home: "https://x.com/compose/articles",
  /** X's pen in the page's header: it creates an empty draft and opens its editor. */
  create: '[aria-label="create"]',
  editRoute: /^\/compose\/articles\/edit\/(\d+)$/,
  /** The editor's only plain text field: X's title (its name and hint follow the account's language). */
  title: "main textarea",
  body: '[data-testid="composer"] [contenteditable="true"]',
  /**
   * X's Insert in the editor's toolbar, its menu's rows for a photo set or video and for a GIF
   * (Mobbin's "Adding a media"); only X's words name them.
   */
  insertWord: "Insert",
  insertRow: '[role="menuitem"]',
  mediaWord: "Media",
  gifWord: "GIF",
  /** Every file input X draws: Insert's Media opens one more, in X's "Insert" dialog. */
  fileInput: 'input[type="file"]',
  /** What X draws in the body for each placed photo, video or GIF. */
  bodyMedia:
    '[data-testid="composer"] [contenteditable="true"] img, [data-testid="composer"] [contenteditable="true"] video',
  /** "Provide a caption (optional)" under a placed block; X's Publish sheet has its own. */
  blockCaption: '[data-testid="composer"] textarea[placeholder="Provide a caption (optional)"]',
  /** X's cover picker, the one file input X draws until Insert's Media opens another. */
  coverInput: 'main input[type="file"]',
  /** X's crop step after a cover is picked (a dialog, or the whole route when compact); its Apply uploads it. */
  coverApply: '[data-testid="applyButton"]',
  /** X's cover once it is saved on the Article: X's own image host. */
  coverSaved: 'main img[src^="https://pbs.twimg.com/"]',
  publishWord: "Publish",
  replyControl: 'select[data-testid="convoControl"]',
  caption: 'textarea[name="articleTweetText"]',
  /** Where X goes once it published: the Article's post. */
  publishedRoute: /^\/[^/]+\/status\/(\d+)/,
} as const;

/** X's values in its Publish dialog's "Who can reply?" for each setting (X's `conversationControl`). */
export const X_ARTICLE_REPLIES = {
  following: "Community",
  verified: "Verified",
  mentionedUsers: "ByInvitation",
} as const;
