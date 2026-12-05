# Architecture

Xtend keeps the user's X session in the desktop and everything else in a service. Clients
control the service over WebSocket RPC; the service never holds X cookies.

## Ownership boundaries

- **The service** (`apps/server`) owns SQLite, the scheduler, automations, agents, and every
  treg and X API call. It serves the web app and the RPC on one port.
- **The desktop** (`apps/desktop`) owns the window, which loads the app, and the x.com webview
  inside it, plus the capture pipeline. It reads GraphQL responses the webview already received
  through the Chrome DevTools Protocol and posts normalized observations to the service over
  HTTP. It does not inject scripts into x.com's world and never replays requests to X.
- **The web app** (`apps/web`) is the UI for both the browser and the desktop. In the desktop
  its sidebar lists X's pages and the tools, and it places the x.com webview over the main area
  or beside a tool (see [03_native-shell.md](./03_native-shell.md)); in a browser it has the same
  sidebar without X, and Home shows what the session observed.

The [RPC contract](../../packages/contracts/src/rpc.ts) is the boundary between independently
versioned clients and the service.

## Why observations are passive

Reading what x.com sent to the user's own browser is indistinguishable from the browser
itself, so it carries no suspension risk. Automation that writes to X goes through the official
API via treg, where it is declared and billed. The desktop's session-posting toggle is the one
deliberate exception and is off by default.

## Why CDP and not a preload hook

A preload runs in an isolated world and cannot see the page's `fetch`. Patching `fetch` in the
main world is visible to x.com's scripts. The DevTools Protocol reads response bodies after the
fact without touching the page. It breaks when X renames GraphQL operations, which is why the
normalizer walks for tweet-shaped objects instead of knowing paths, and why unknown shapes yield
nothing rather than wrong numbers.

## Service auth

Every mutating surface of the service needs a bearer token: the WebSocket RPC upgrade and
`POST /api/observations`. `GET /api/health` stays open. The token is generated on first start
and kept at `<base dir>/auth-token` (mode 600); whoever can read the base dir can drive the
service, and a page served from anywhere else cannot. On top of the token the service checks
`Origin` against the dev URL (`--dev-url`) and its own origin, so a leaked token from a foreign
page is still refused. Non-browser callers send no `Origin` and pass on the token alone.

How each client gets it:

- **Desktop**: reads `<base dir>/auth-token`, where the base dir is `--base-dir`, then
  `XTEND_HOME`, then `~/.xtend`, in the same order the service resolves it. `XTEND_SERVICE_TOKEN`
  overrides the file, and a remote service's token comes from the desktop's own config. The
  capture pipeline sends it as `Authorization: Bearer`, and the preload hands it to the web app.
- **HTTP API, CLI, MCP**: `POST /api/rpc/<method>` with the bearer token; see
  [api.md](../operations/02_api.md).
- **Remote browser**: opens the service URL once with `?token=`; the client keeps it in
  sessionStorage and strips it from the address bar, even when another token wins.
- **Packaged web app**: the service serves `index.html` itself and injects
  `<meta name="xtend-token">`; the client reads the tag and opens `/ws?token=`.
- **Web dev server**: the page POSTs `/api/auth/dev-token`, which the service only serves when a
  dev URL is configured and only to that origin (Vite proxies the call; browsers always send
  `Origin` on POST).

The treg token is encrypted at rest in SQLite with a key at `<base dir>/secret-key` (mode 600),
so a copied database does not leak it.

Remote debugging (`XTEND_REMOTE_DEBUG`) is honoured only in unpackaged desktop builds: with the
port open, any local process can attach to the x.com target and read its cookies.

## Service supervision

The desktop makes sure a service answers before it opens its window
(`apps/desktop/src/service/ServiceSupervisor.ts`): a remote URL is only probed, a service
registered with the OS supervisor (launchd, systemd or Task Scheduler) is waited for, and otherwise the service runs as a child of
the desktop (Electron as Node, `XTEND_SUPERVISOR=child`), restarted with backoff and killed on
quit. The child also exits when the desktop's end of its stdin pipe closes, so a crashed desktop
leaves no service holding the port; OS service and shell runs ignore stdin. `xtend service install` registers the OS service so schedules fire with the app closed.
The service reports `supervisor` in `server.info`; Settings shows it together with how the
desktop reached the service (child, launchd, systemd, schtasks, remote, none).

The desktop keeps its own `config.json` in userData with the remote service URL and token, so
a window can point at a Mac mini or VPS without the local DB knowing. Changing it relaunches
the app. The same file holds the desktop's device id, which it keeps across services.

## Devices

Two services never share data: each runs its own scheduler, so syncing their databases would
post every queued draft twice. A second desktop joins the first one's service instead. The
service hands out a single-use pairing code (in memory, ten minutes); the joining desktop
trades it at `POST /api/pair` for a token of its own, which `ServiceAuth` accepts by its
SHA-256 hash next to the base-dir token, so signing one device out revokes only it. A device's
own preferences (Clean X, update channel) live in the `devices` table so any client can edit
them; the desktop applies them on `devices_changed`. Session actions stay a shared setting:
`DesktopChannel` sends every session command to the newest connected desktop, not to the one
whose window was clicked.

## Accounts

`accounts` plus `settings.current_account_id` (migration 014). Every per-account table has an
`account_id`; reads compare it with `(SELECT current_account_id FROM settings)` and an insert
trigger stamps new rows with the current account, so a switch is one UPDATE. Selecting an
account also sets `settings.handle`, which every handle-scoped screen reads. The desktop
opens one session partition per account (`persist:x-session-<id>`; account 1 keeps the
original `persist:x-session` so an existing login survives) and rebuilds the window on a
switch. A switch publishes `account_switched`, and every other client reloads (or rebuilds its
window) onto the new account. It is refused while a draft of the current account is posting,
since the rest of a thread's media posts would go through the new account's session. Each
observation batch names the account whose session captured it, so a batch queued before a
switch is filed under that account. Scheduled work (queued drafts, agent and rule ticks) runs for
the current account.

## Money

`apps/server/src/budget/Budget.ts` is the one budget gate. Treg and Assist reserve the quoted
price under a semaphore before a call and settle what the provider charged afterwards, so
concurrent callers cannot overshoot the monthly budget. When treg sends no cost, the quoted price
is charged rather than zero, and so is a call that timed out or whose caller went away mid-flight,
since it may have been served. Prices live only in `XClient.RATE_CARD`; clients ask the
`costs.quote` rpc for the rate card and per-action quotes, which also say when the read cache
would make a click free.

## Time

`settings.timeZone` (IANA, default: the service machine's zone) is the zone for posting slots,
the calendar, schedule triggers, the best-time heatmap and the spend meter's day and month (the
budget's month with it). The service does every conversion;
clients render instants in that zone and never use the browser's.
