# Native shell

The window is the Xtend app. x.com is one `<webview>` inside it, on the account's cookie
partition: the user's own logged-in browser session. Browsing X through it costs nothing and
looks to X like an ordinary Chromium tab. Xtend's sidebar is the one navigation for X's pages
and the tools; X's own rail and right column are hidden by a CSS skin.

## Window and webview

`apps/desktop/src/window/MainWindow.ts`, rules in `window/guestPolicy.ts` (tested).

- The `BrowserWindow` loads the app (`preload.cjs`, `webviewTag: true`). On macOS the title bar
  is `hiddenInset`; the sidebar's top row is the drag region and clears the traffic lights.
- The app page creates the webview itself (`components/shell/XPane.tsx`), once, by hand rather
  than through React, so its partition is set before the first navigation and no render ever
  recreates it.
- `will-attach-webview` is the gate: `hardenXWebview` refuses anything but x.com on the current
  account's partition, and forces the overlay preload, `sandbox`, `contextIsolation` and no node
  integration, whatever the page asked for.
- `did-attach-webview` wires the guest: Chromium's user agent without the Electron and app
  tokens, the skin on every `dom-ready`, the window-open and navigation rules (x.com stays
  inside, Google and Apple sign-in get a popup on the same partition, everything else opens in
  the default browser), the context menu, downloads, the key rules, the capture and the desktop
  commands. A new guest (an account switch rebuilds the window) detaches the old one first.

## The engine

Home, Search, Post, Bookmarks and profiles are Xtend's own screens (`components/xnative/`), drawn from what the
session view receives, the way T3 Code draws Claude's work: X is the engine, Xtend the
interface. The screen moves the parked webview to the matching x.com page (and picks Home's
tab); the capture turns each GraphQL response into an engine batch (`xSession/engineBatch.ts`:
posts with media, cards, polls, notes and social context, plus people, notifications, trends,
Lists, Communities and Home's pinned tabs) and sends it to the app page on `xtend:engine`, never to the
service. `state/engine.ts` files each batch under the page it came from.

Traps that shaped this:

- One operation serves many pages: HomeTimeline is For you and every pinned topic tab (its tag
  rides in a POST body), SearchTimeline every query and tab. The capture keys a batch by the
  request's variables, and the store keeps one list per key (`search:Latest:<q>`,
  `profile:media:<userId>`, `post:<id>`, `tag:<id>`).
- `xGo` moves the engine through X's own router in about a second instead of a full reload, but
  X then serves a page it already holds from its cache and fetches nothing. A screen that empties
  its list before each visit would stay empty, so screens read the keyed list, which still holds
  what X sent the first time. `xNavigate` is the full reload.
- New posts are told from the next page by cursor, not by date: For you is ranked, so a next
  page can be all newer than the top. A fetch with the list's top cursor, or X reloading its
  first page under an open list, waits behind the pill; shown, the top takes X's order so the
  native list and X's page agree and X's buttons are at hand.
- A like, repost or bookmark presses X's own button where the post sits (`xAct`). X's article is
  the one whose timestamp links to the post, or to `/status/<id>/history` once it was edited; a
  quoting post links to it too. When X's page no longer draws it, the engine opens the post
  through X's router, presses there and goes Back, which restores X's list and scroll.
- X rate-limits an account per endpoint per 15 minutes, and every full load of x.com makes its
  calls again (Viewer among them, which answered HTTP 429 after a few hundred loads and left
  x.com on its splash, on every device of that account). Moving the engine with `xGo` instead
  of `xNavigate` is also what keeps a user clear of that; the benchmark spaces its runs
  (`--pause`) for the same reason.
- Premium features: X's code fetches the plan's features (GetUserClaims) on load and every four
  minutes, and the capture passes them on (`claims`), but some accounts' pages never send it. So
  a Premium gate takes X's claims when they come, else what X's page shows: the feature's own
  answers (a folder list) or X's answer without them. It never waits on claims alone.
- video.twimg.com answers 403 to a Referer that is not X's and `<video>` takes no
  `referrerpolicy`, so the app page sends no Referer at all (`index.html`).

Video plays from X's mp4 in Xtend's player, so fullscreen and picture in picture are the
browser's own.
Chat's sidebar count comes from the session view's `ViewerBadgeCounts` responses for the active
account. Chat messages and conversations are read from X's page itself: X's messages are end-to-end encrypted, X's
chat calls its own host (`api.x.com/graphql`, which the capture never reads) and draws from a
store in its page. Its embed draws into open shadow roots on X's host divs
(`[data-testid^="xchatEmbed"]`), and `state/chat.ts` reads those by X's test ids while the Chat
screen is open, or Engage's DMs while the side panel shows X's Chat, into an atom of its own: never an engine batch, the service, a log or the bench,
which counts rows only. Opening a conversation marks it read in X, so the engine opens one only
for the user's click (a reload, Back, Forward or relaunch opens nothing: a saved conversation URL
comes back as its Chat list) and leaves it when the screen goes. X's passcode screens (welcome,
create, confirm, enter) are drawn natively from X's markup; each key the user types goes straight
into X's own field as a keystroke, one at a time once X drew the one before, and only the count X's
field holds is read, so the passcode is never in Xtend's state, logs or the service. X's
conversation info is a dialog titled out of sight; its pages (info, a time, the safety number, the
nickname) are told apart by structure and X's icons, never by X's words, which follow the account's
language. A page Xtend does not draw shows as X's own over the main area. Calls cannot run in the
session view: X starts one in a popup on call.x.com (`xcalls-sfu-call` in X's embed), which the
session view's window handler never hosts and whose camera it denies, so Voice and Video show X's
own info for the user to start it from X. In the side panel's width X draws the inbox or
a conversation, never both, so the screen keeps the last inbox it read.
Writing presses X's own controls in those roots, never X's chat API. X draws a message's hover
bar only for a pointer over it, so the engine sends the bubble a `mouseover` first; X's row
labels follow the account's language, so rows are told apart by their icons (`data-icon`).
X's dialogs and menus draw inside the chat roots, where `holdOver`'s check cannot see them, so
chat presses pass their own (`xPressOver`). Text reaches X's composer as a keystroke does, and
only X's own mark (`data-send-status`) on the message it adds says it was sent. X's markup names
no conversation and X keeps its conversation screen mounted across them, so a send pins X's
composer node and the message ids X draws (each one conversation's own), checked before every
press, then pins the one new message with its text; with no message drawn there is no identity,
so a conversation's first message is written in X's page. One send at a time (`chatWriteAtom`).

Spaces play in X's own page. X's dock sits in X's app layout beside its main column, so it and
its audio (X's player, HLS into a `<video>`) live across X's router moves, the engine parked under
Xtend included; X leaves the Space when its page unloads. So while X's dock is up
(`watchSpaceDock`) a full load (`xNavigate`) moves through X's router instead, and ⌘R on the page
X already shows presses X's own nav link for it (X's refresh), the lists keeping what they hold. X's Space page
(`/i/spaces/<id>/peek`) and its cards only ask AudioSpaceById (X's cards poll it every 15 s
while a Space is live or not loaded, retrying errors, so a page of Space cards is X's own heavy
traffic; Xtend opens a Space's page itself at most once per Space, and shows X's error when X has
no Space for it); the user is a public listener only
once X's Start listening is pressed, which the engine does for that click alone. The dock has no
test ids: its controls are found by X's labels inside the box around its Leave, End or Close
beside its Collapse. X's Guests view (its Manage Space, where a host invites and removes) takes
the dock's place, header included, so while it is up the watcher keeps its last read instead of
taking the Space as left. X's answer for a Space does not carry its requests to speak, so the
dock reads them from that view's Requests to Speak while People is open and X's dock counts any. A live Space's captions are the lines of X's own panel there. A recording's
are X's own pages of its recording chat (`/live-chat?…&replay=1`, JSON lines), which X fetches by
playback time, and only while its captions are on: the capture reads them (once X's page has
read the body) and hands them to the app page alone, so a transcript fills in as it plays.

Grok is read from X's page too. X serves two Grok clients at `/i/grok` (its routes pick by the
`responsive_web_grok_xweb_replacement_enabled` switch and the account's grok.com link): the newer
one (`bundle.GrokXWeb`) calls grok.com's REST and streams from there, which the capture never
reads, and draws plain DOM with hooks of its own (`data-turn-id`, `data-quotable-message`,
`data-grok-composer`, Streamdown's `data-streamdown`, `data-icon`). `state/grok.ts` reads that DOM
into an atom while a Grok surface is open, as Chat's reads, and writes only through X's controls.
X draws its history only while its History panel is open, so the rail opens and closes it per read. Docked
Grok (Explain this post, Compose's Ask Grok) reads the same page: X's own Grok button on the post
opens X's drawer or Grok page, and the engine then shows X's Grok page, as X's drawer's full page
button does. X draws Grok's images from blobs of its own page, fetched with grok.com's credentials,
so X's page makes the copies the app draws.
The older client (`bundle.Grok`) has no such hooks: its history and answers come from X's own
GraphQL and stream the capture hands the window (`state/grokLegacy.ts`), and its controls are
found by X's English labels (the model button carries the model's name). Its grok.com REST
backend, for accounts X has moved there, is not read. X's grok.com link prompt (`/i/jf/grok`)
shows over the main area for the user to answer in X's own page.
Imagine (`bundle.Imagine`, X's route `/i/imagine`) is read the same way, by X's words
(`state/imagine.ts`). Edit profile's Edit with Imagine opens it with the photo and a callback in
X's route state, which only X's page holds: the engine is never moved onto it, `xEditProfile`
hands over to Xtend's screen when X goes there, and X's Update Profile hands the picture back to
X's Edit profile, over the main area for X's Save. X lays its pictures side by side in a clipped
scroller, so the one X shows is the picture most in view.

Articles are Xtend drafts written in Xtend's editor; X's own drafts are only read, off X's
Articles page (ArticleEntitiesSlice) and its preview (ArticleEntityResultByRestId). X's editor
is Draft.js and saves every change a few seconds after it (ArticleEntityUpdateContent), so
anything typed into it is X's at once: Xtend never edits an X draft. Publish now
(`articleThroughEditor` in the desktop's commands, for the click) presses X's pen for a fresh
draft, types the title, puts the cover through X's own file input and crop dialog, and fills
the body in order (`toSessionParts`): each run of text pasted as HTML with the caret at the end,
each photo set and GIF placed there through X's Insert menu (Media's dialog and its own file
input, or X's GIF search, the tile found again by its id) with X's caption under it. X's paste
handler keeps paragraphs, Heading, Subheading, quotes, lists, bold, italic, strikethrough and
links, and drops atomic blocks, which is why a body with code, LaTeX, a divider or a post goes
out through the API instead. A GIF block keeps the query and id it was picked with for that
search; the API has no GIF entity, so a GIF goes out only this way. Publish stays off
until X has saved. X's two Publish buttons have no test id, only X's word. The engine is usually
narrow, where X draws its compact layout: the crop step and the Publish sheet are whole routes, not
dialogs, so their parts are found by their own names; the sheet's Publish is pressed only inside a
sheet found for certain (its dialog, or the caption's container with X's reply select and none of
X's editor), never the editor's Publish, and waited for; with no such sheet nothing is pressed. X gates the pages on
`subscriptions_feature_article_composer`, which no claim the capture sees carries, and answers
them with "Page not found" without it, so access is read from X's page: its pen, or none.

X's settings are read from X's page too, not its traffic: X keeps them in its own store (its
notification filters for four minutes in the browser's storage), so its router often shows a
settings page without asking X again. `state/xSettings.ts` reads the open page only, X's words
in X's order, and presses X's own control there. X lays settings out by the engine's width: on a
wide window the page is a section labelled by its header beside X's list, beside Xtend's panel it
is X's compact page, its title in the app bar and its body after it in `main`; both are read. X's settings inputs carry no names, so a press
finds its control by place and checks the label X draws there before clicking. X's search index
(bundle.Settings) is Xtend's list of X's pages, so Settings search loads none of them. X's text
fields are drawn too: what the user types is set into X's own field the way typing there sets it
(the value's own setter, then an input event, so X's React state follows), so X's page checks a
username or finds people itself; only X's own button saves it, for the user's click. When a press
takes X to another page (a Save that goes back, Deactivate's password step), Xtend follows it
there. A page that asks for the account's password, and the pages X keeps for itself (password,
phone, two-factor, passkeys, sessions, Premium, Monetization, and every page off /settings but
X's switch to a professional account: `isXOnly`), show as X's page over the main area with
Xtend's bar and its Back. The rail's change log (`xsettings/XSettingsLog.ts`)
keeps, per account, the last value of each toggle or pick Xtend saw and every flip, so a
setting changed on the phone shows the next time its page is read; never what the user types.

Search's dropdown is read from X's page too. X's typeahead is a REST call the capture never reads,
and X keeps recent searches in its own page storage, so the dropdown X draws under its own box is
the one place both show. As the user types in Search or Explore, `xTypeahead` types the same text
into X's box on the engine's page and reads X's rows; it presses none of them, and a row picked
opens Xtend's own Search or profile. X's web has no saved searches.

The read-only benchmark (`apps/desktop/scripts/engine-bench.mjs`) checks every surface against a
dev desktop on the real account; its only write is a bookmark it removes again.

## Where x.com sits

`components/shell/AppShell.tsx` is a three-column grid: sidebar, main area, X panel. The pane
moves between them with CSS only, never in the DOM, because moving a webview reloads it.

| route             | pane                                                                      |
| ----------------- | ------------------------------------------------------------------------- |
| `/x` (and `/`)    | over the main area; the route renders nothing                             |
| a tool, panel on  | the right column, `xPanelWidthAtom` wide (360-760, dragged from its edge) |
| the same, < 900px | a 360px sheet over the main area's right side, over a dimmed tool         |
| a tool, panel off | parked under the app at the panel's width, session and scroll intact      |

Parked means under the app, at 1% opacity and click-through, never off screen, `invisible` or
at opacity 0: Chromium draws no frames for a frame outside the viewport, and skips drawing a
fully transparent or fully covered one, which then gets one frame a second. X's scroll events,
its redraw of a virtualized list, its infinite scroll and video all wait on frames, so an
engine step that scrolls X's page would outrun what X draws.

Below 900px (rail, the tool's 496 minimum and the panel's 360) a docked panel would squeeze the
tool, so the panel is a sheet: the webview sits over the tool in the same element, and the dimmed
tool, Esc or ⌘\ closes it. It opens only for the user: narrowing into it closes the panel, a section
change moves X without opening it, and a route sent from X closes it so its screen shows.

`⌘\` toggles the panel; from `/x` it returns to the last tool with the panel open. The panel
bar shows the path and has back, forward, reload, full size (`/x`), open in browser and close.
The sidebar's X rows open Xtend's own screens; a row for a page Xtend does not draw loads it in
the webview and goes to `/x`, only revealing a page the webview already shows (`loadURL` is a
full reload), and a second click where it shows reloads it.

The panel follows the open section (`XPanelFollow` in `AppShell.tsx`, the map is `xPageFor` in
`sections.ts`): a section with an X page opens the panel on it, one without closes it, and
browsing inside the panel never moves it back. A route sent from x.com (Reply with AI, Full
report) holds X where it is, because the user opened it from the post they are reading. Notifications shows X's unread count, read from the "(3) Home / X" page
title. `state/x.ts` holds the webview's functions (`xNavigate`, `xBack`, `xFind`) and atoms
(`xUrlAtom`, `xUnreadAtom`, the panel's open state and width, the skin switch).

## The skin

`apps/desktop/src/overlay/xSkin.ts`, inserted with `insertCSS` on every full load. CSS only, so
x.com's code runs untouched and nothing is clicked or fetched. It hides X's nav rail, its right
column and the Premium and Grok prompts, centres the timeline at 640px and styles scrollbars
and selection with Xtend's tokens. X serves two clients: the long-standing one keyed by
`data-testid` (what signed-in users get as of 2026-10) and a newer one built from `main` and
`aside` in a grid (what signed-out pages get). Each has its own block. `:has()` cannot nest,
which is why the newer client's row is found by its grid's `main + aside`; that pair also keeps
the rule away from the legacy client's layers div, where X's menus and modals live.
`xSkin.browser.test.ts` fails when a rule stops parsing. The app can switch the skin off
(`xSkinAtom`, `bridge.setXSkin`).

## Keys

In x.com (`before-input-event` on the guest, `guestKey`): `⌘K` palette, `⌘\` X panel and `⌘F`
find are sent to the app; `⌘[` `⌘]` go back and forward, `⌘=` `⌘-` `⌘0` zoom, `⌥O` toggles the
metrics strips. Single letters stay X's own (j, k, l, r). In the app (`ShellHotkeys`) the same
chords work, and letters outside text fields open screens: c Compose, p Plan, a Analyze,
e Engage, l Library, s Library search, r reply, x X.

## Channels

`apps/desktop/src/ipc/channels.ts`

- app -> main: `xtend:glance` (the composer chip's best time), `xtend:x-skin` (boolean),
  `xtend:open-external`, `xtend:emoji-panel` (the OS emoji picker, for Home's composer), the account and remote channels, `xtend:bridge-info` (sync).
- main -> app: `xtend:app-route` (deep links and the injections), `xtend:shortcut`
  (`palette`, `xPanel`, `find`), `xtend:session-download`.
- main <-> overlay preload: `xtend:overlay-data`, `xtend:overlay-toggle`, `xtend:overlay-hide`,
  `xtend:overlay-glance`, and `xtend:overlay-action` (`save` or `openRoute`) back.

The bridge the app sees (`apps/web/src/desktopBridge.ts`) adds `xPartition`, `xStartUrl` and
`initialRoute` (a deep link that arrived before the page loaded) to the service details.

## Native injections

`apps/desktop/src/overlay/overlayPreload.ts` runs in the webview's isolated world. It reads the
DOM X already rendered and never clicks, scrolls or fetches. Every X selector lives in `xDom.ts`
with its fixture test; a missing landmark drops that one injection.

| injection     | where                                       | does                                                                |
| ------------- | ------------------------------------------- | ------------------------------------------------------------------- |
| metrics row   | after each post's action row                | views, ER, views/h, followers, vs your average; Save, Reply with AI |
| Schedule chip | composer toolbar, before Post               | opens `/compose?text=` with what was typed                          |
| hover card    | on an author's avatar or name, after 400 ms | followers; Full report opens `/scores`                              |

They sit in closed shadow roots styled with Xtend's tokens and carry `data-xtend`. Routes they
open arrive through `xtend:app-route`, and the shell opens the X panel beside them so X stays in
view. The chip's best time comes from `GlanceSync`, which derives it from free reads only.

## Dev capture

`XTEND_REMOTE_DEBUG=<port>` on an unpackaged build opens DevTools; `node
apps/desktop/scripts/cdp.mjs shot|eval|click|type` drives it. The app page and the x.com webview
are separate targets (`localhost:<web port>` and `x.com`); a screenshot of the app page includes
the webview. Keys sent through DevTools skip `before-input-event`, so drive the chords on the
app page. `XTEND_SHOT_DIR` plus `kill -USR2 <pid>` writes the window to `<ts>.png`.

A dev desktop in a worktree uses its own Electron profile (`.xtend/electron`), so it starts
signed out of X. Copying `Partitions/x-session` from an installed app's profile (minus its
caches) into it signs it in.
