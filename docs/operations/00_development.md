# Development

## First checkout

Node 26 and pnpm 12 are pinned in `mise.toml`; `mise install` provides both. From the
repository root:

```sh
pnpm i
pnpm dev
```

`pnpm dev` runs the service (state in the gitignored `<repo>/.xtend`) and the web app, and
prints both URLs. The web app proxies `/ws` and `/api` to the service, so one origin works over
localhost and over the network alike. `pnpm dev:server` and `pnpm dev:web` start one of the two.

Each checkout gets its own port pair from `scripts/dev-runner.ts`, so several checkouts and T3
worktrees run at once. The main checkout starts at service 4820 and web 5820, a linked worktree
at an offset hashed from its path, and `XTEND_PORT_OFFSET=<n>` pins the offset. When a port of
the pair is taken, the next free pair wins. The runner hands the pair to the processes as
`XTEND_PORT` and `XTEND_WEB_PORT`; without the runner, `vp dev` and `pnpm --filter xtend dev`
keep 4820 and 5820.

`pnpm dev:desktop` bundles the Electron main process in watch mode and launches it against the
pair `pnpm dev` recorded in `.xtend/dev-ports.json`, reading the service token from this
checkout's `.xtend`. It expects `pnpm dev` to be running. Electron keeps its user data (x.com
session included) in `<home>/electron`, never the installed app's profile, so dev desktops of
several checkouts run beside the installed app.

### Signed-in dev desktop

A new profile is signed out of X. Sign in once, then save that session for every checkout, as
T3 Code's reusable dev credential does for its pairing cookie:

```sh
pnpm dev:x-session save                    # this checkout's dev desktop
pnpm dev:x-session save --from <checkout>  # another checkout's (or a user data dir)
pnpm dev:x-session save --installed        # the installed app's profile, read only
pnpm dev:x-session use                     # copy it into this checkout's profile
pnpm dev:x-session status                  # saved, here, and every other checkout
```

The copy lives in `~/.xtend-dev/x-session` (owner-only, never `~/.xtend`) without Chromium's
caches, a few MB. `pnpm dev:desktop` and the Setup Worktree action copy it into a signed-out
(or expired) profile on their own. `pnpm dev:desktop` will not launch on, and nothing copies
into, a profile that is inside `~/.xtend` or the installed app's profile by any path or case,
reached through a symlink, or held by a running desktop; when `ps` cannot confirm who holds a
profile's lock, it counts as held. It is
account 1's partition, which is what a dev home starts with. The installed app's profile is
`~/Library/Application Support/Xtend` on macOS and `~/.config/Xtend` on Linux.

The saved session is your real X login. Anyone with the folder acts as you on X: never commit
it, attach it to a PR, copy it to another machine or share it. `pnpm dev:x-session forget`
deletes it, with every staging copy and backup left beside it and beside this checkout's dev
profile partition, and lists what it removed (a plain `rm -rf` of the folder misses those);
signing out on x.com ends the session everywhere. Leftovers of a copy that died are removed by
the next `save` or `use` once their process is gone, unless one is the only usable session left
(a desktop started mid-copy and holds a signed-out profile in its place): that one is kept and
`status` names it; run `pnpm dev:x-session use` again once no desktop holds the profile. `save`
refuses a source whose desktop (or the installed app) is running, since the copy would be torn; quit it first.

The repo is public. Nothing from the real account goes into it, a PR body or a comment: the X
session, recordings that are not scrubbed (`pnpm engine-fixture scrub`), bench results or logs
with real handles, screenshots of the real account. PR evidence comes from fixtures
(`pnpm capture`). `node scripts/check-no-x-session.ts` runs in the pre-commit hook on staged
files and in CI's lint job on the whole tree. It rejects profile directories (`Partitions`,
`x-session`, `Local Storage`, ...), session and database files (`Cookies`, `*.sqlite*`,
`*.ldb`, `auth-token`), X cookie values, and engine fixtures with real ids, handles, `twimg.com`
images or t.co links.

### Dev processes

`pnpm dev:ps` lists every checkout's dev run and dev desktop (`git worktree list`) with its PID,
ports, DevTools port, uptime and whether the PID is alive, from the records `pnpm dev` and the
desktop launcher keep in `.xtend/dev-ports.json` and `.xtend/dev-desktop.json` while they run.
It only prints. Stop a process from the terminal that started it, or by a PID listed for your
own checkout; never by name (AGENTS.md "Ways to hurt yourself").

`pnpm dist:desktop:dmg` builds the web app, the service bundle and the Electron main, verifies
the preloads, then runs electron-builder for macOS: a dmg and a zip for arm64 and x64 in
`apps/desktop/release`. `pnpm dist:desktop:dmg:arm64` and `pnpm dist:desktop:dmg:x64` build one
architecture; they name the `dmg zip` targets because the per-target arch list in
`electron-builder.yml` beats a bare `--arm64`. `pnpm build:desktop` is the same as
`pnpm dist:desktop:dmg`. Without `CSC_LINK` the build is unsigned; signing and notarization need
the environment variables listed in `apps/desktop/electron-builder.yml`.

`pnpm dist:desktop:appimage` builds the Linux AppImage (x64, for Arch or any glibc distro) into
the same directory. Linux needs no signing, and the updater reads `latest-linux.yml`. On Apple
Silicon the AppImage step runs an x86_64 tool, so it needs Rosetta
(`softwareupdate --install-rosetta`); CI builds it on Linux.

`pnpm release:smoke` checks every packaged app there: the Electron main and both preloads in
`app.asar`, the web app and the service bundle beside it. For an app built for this machine it
also copies the packaged files out and starts the service with the app's own Electron as Node,
waiting for `/api/health`, so a dependency the bundle expects but the app lacks fails here.

## Worktrees

T3 Code runs `scripts/setup-worktree.ts` when it creates a worktree (`t3.json`): a frozen
install, with `.t3/setup-running`, `.t3/setup-done` or `.t3/setup-failed` as markers for agents.
`.xtend` is never copied into a worktree: two services on one database would both run the
scheduler and post the same drafts. A session saved with `pnpm dev:x-session save` is copied into the new
worktree's dev desktop profile, so it starts signed in to X.

## CLI package

`pnpm build && pnpm cli:pack` writes `dist-cli/xtend-cli-<version>.tgz`: the bundled service with
the web app beside it, `xtend` as its command. `pnpm cli:pack --check` also installs it into a
throwaway prefix and checks the installed command serves the app. AI assist runs the user's own
`claude` or `codex` CLI, found on the login shell's PATH, so the package has no dependencies.
Releases carry the tarball, and `scripts/install.sh [tag]` installs
it from one through the GitHub CLI, since the repo is private. It needs Node 24 or newer.

## State

The service keeps everything under one base directory: `~/.xtend` by default, `--base-dir`
to override, `XTEND_HOME` as the environment equivalent. Dev always passes an explicit
`--base-dir` (`<repo>/.xtend`, or `pnpm dev --home <dir>`) so a development server never touches
the real data.
Traces, stalls and heap snapshots land in `<base-dir>/logs`; see [Observability](03_observability.md).

## Dev data and UI states

An empty database is a bad test. `pnpm dev` seeds a fresh home on its first start
(`apps/server/scripts/seed-dev.ts`): every screen has data (posts with metric history, drafts in
every status, rules with runs, people, lists, library, inbox, spend), times shifted to now, and
nothing that acts on its own: rules and agents off, nothing due, session posting off, pool
sharing off, no treg token.

- **Paid lanes are fake.** Dev points treg, the pool and AI assist at a local fake
  (`scripts/scenarios/fakeTreg.ts`, the one the scenarios use); the runner prints the lanes line.
  `--live` sends treg and the pool to the real services and spends the balance.
- **Seeds.** `--seed demo` (default, `XTEND_DEV_SEED`), `--seed real` copies `~/.xtend`
  read-only (`copy-dev-db.ts`: recent rows only, the same neutralizing, tokens and secrets dropped,
  never the auth token or the Electron profile), `--seed none` starts empty. A seed runs only when
  the home has no database; move `.xtend` aside to reseed.
- **Fixtures** reproduce one UI state: `pnpm dev --fixture <name> [--fresh]` seeds
  `.xtend-fixtures/<name>`, applies the fixture's SQL and prints the URL that shows it.
  A fixture is `scripts/fixtures/<name>.json` (`description`, `seed`, `frozen`, `sql`, `open`).
  Write one per bug or edge case worth seeing again; direct SQL is for visual states only.
- **X screens without the desktop.** `?engine=home,post` (or `all`) on any dev URL replays engine
  fixtures from `apps/web/test/fixtures/engine` into the native screens; `window.xtendDev` has
  `replay(name)` and `fixtures()`. `pnpm engine-fixture synth` rewrites the made-up set;
  `cdp.mjs record` / `dump` on a running dev desktop records real batches outside the repo, and
  `pnpm engine-fixture scrub <recording> <name>` replaces every id, handle, name, text and image
  before anything is committed.
- **Inspecting state.** `node apps/server/scripts/xtend-sqlite-state.ts query|exec --base-dir <home>
  --sql ...`: `query` is read-only; `exec` refuses `~/.xtend` and an open database and backs up
  first.
- **Evidence.** `pnpm capture --routes /a,/b [--viewports 1440x900,390x844] [--clock <iso>]
  [--label before|after]` screenshots the running dev app into `~/Pictures/xtend-ui/<branch>/` and
  prints Markdown embeds. Before/after: the same fixture and clock on main's checkout and on the
  branch. A `frozen` fixture with `--clock 2026-10-28T09:00:00Z` (the seed's clock) captures the
  same pixels every run. Upload images for a PR; never commit them.

## Checks

- `pnpm check:changed` is the local version of CI for your branch: format and lint of the
  changed files (every file when a lint rule or the config changed), typecheck of the packages CI's
  change detection picks for them (`.github/scripts/ci-changes.cjs`), knip, the tests beside the
  changed files, the payload budgets when the service is affected, and a lockfile and patch check
  when a manifest, the lockfile or `patches/` changed. Steps run in parallel within the machine's
  budget (`--concurrency`, `--timeout`); a rerun on identical input prints the last passing summary.
  Pass a ref to compare against something other than the closest remote `main`.
- `pnpm typecheck` runs tsc-rs across the workspace (`scripts/` and `evals/` are packages too). Do
  not use `npx tsc`.
- `vp test run <files>` runs focused tests. Anything that renders React or touches the DOM is
  `*.browser.test.{ts,tsx}` and runs in headless Chromium; the first run downloads it with
  `pnpm exec playwright install chromium`.
- `pnpm lint` and `pnpm fmt`. A pre-commit hook (`.vite-hooks/pre-commit`, installed by
  `pnpm i`) formats the staged files.
- `pnpm knip` fails on an unused file, export or dependency.

## Screen tests

`render(ui, { service })` from `apps/web/test/render.tsx` runs the tree against a fake service:
`service` maps rpc names to handlers typed by the contracts, and `test/fakeService.ts` puts
Effect's in-memory rpc client and server behind them, so atoms go through the same request
path as in production. Live events default to none. An rpc the test did not answer dies with
its name. `installFakeBridge` from `test/fakeBridge.ts` plays the desktop.
`src/components/shell/GlanceSync.browser.test.tsx` is the worked example.

## Desktop checks

Both need `pnpm build` first.

- `pnpm --filter @xtend/desktop verify:bundles` runs the two preloads in a stand-in for
  Electron's sandbox. It fails when a preload requires anything but `electron` and the few
  modules a sandboxed preload may load, when `desktopBridge` lacks a function declared in
  `apps/web/src/desktopBridge.ts`, or when the x.com preload stops listening on a channel main
  sends it.
- `pnpm --filter @xtend/desktop smoke-test` boots the built app on a throwaway state dir, user
  data dir and port. It passes once the supervisor's service answers, the app has rendered
  and its webview has loaded x.com. Linux needs `xvfb-run`.
- `node apps/desktop/scripts/cdp.mjs shot|eval|click|type` drives a dev desktop started with
  `XTEND_REMOTE_DEBUG=9223` on a host without a display. See
  [native-shell.md](../internals/03_native-shell.md#dev-capture) for its limits.
- `cdp.mjs net x.com [seconds] [--eval <expr>] [--bodies <dir>]` prints every X GraphQL call the
  webview makes as `op  variables`, for learning what an X page requests. `--eval` runs first,
  usually a navigation; each one is a real page load on the account, so keep them few.
  `--bodies` writes the responses to a directory outside any git checkout: they are your data.
- The engine bench (`engine-bench.mjs`) refuses to start while session actions are off: its
  press checks go through the app's X buttons. A seeded dev home starts with them off; turn on
  Settings, X session, "Act through my X session for what I click" in the dev desktop. Each run's
  results go to `~/Pictures/xtend-ui/bench/<branch>/<time>.json` (every check's pass, time and
  detail, the commit and flags) for comparing runs and citing in a PR. Against an installed build
  they go to `bench/v<version>/` instead, beside a one-line release note (see
  [Nightlies](#nightlies-bench-then-keep-or-roll-back)).
- The bench paces itself across invocations from those files (any branch, matched by a hash of
  the signed-in user id): each round records the X calls it made, and a round waits, saying until
  when, while the account's rounds in the last 15 minutes plus its own estimate would pass 2,800
  calls (about two full rounds). A one-check `--only` round fits almost always. `--no-wait` exits
  instead; `--force` runs anyway with a warning. When five or more checks fail with the engine's lists
  empty, X is likely rate-limiting the account: wait 15 to 30 minutes before the next run.
- macOS has no `timeout` command. Bound a command with its own limit (`cdp.mjs net <seconds>`,
  `check:changed --timeout`, `curl --max-time`) or `perl -e 'alarm shift; exec @ARGV' 30 <cmd>`.

## Mock X

`scripts/scenarios/mockX` is a local x.com for the engine: X's pages (Home with its tabs, an Article's reader, a post and its
reply sorts, profiles, search tabs, Bookmarks, Notifications, Explore, Lists and a List's people,
Post activity, your own post's Post Analytics, your account analytics with its range buttons, or X's paywall with `premium: false`, the Follow page, a news story and its tabs, the NBA league page, Communities with their search, a Community's tabs and search, a Space's page, Create your Space, X's Space dock and a recording's player, Space and Live analytics) with X's markup and test ids, X's client-side routing and page
cache, and X's GraphQL answers built from the made-up people and posts of `synth()`. Presses
change its state and land in a press log; nothing is sent anywhere, and its images are `data:`
URLs. `XTEND_MOCK_X=<origin>` on an unpackaged desktop serves `https://x.com` from it on the
in-memory `x-mock` partition, on a fresh temporary profile each launch (it never hands over to a
running Xtend), so main's gating and capture run unchanged and no request leaves
the machine; a packaged build ignores it.

- `pnpm mock-x --desktop` (with `pnpm dev` running) opens the dev desktop on mock X: UI work on X
  screens with no account. It starts Electron itself, never through `pnpm dev:desktop`, so the
  saved X session is never copied in. `pnpm mock-x` alone prints the origin for `XTEND_MOCK_X`.
- `pnpm test:engine` builds the web app and the desktop, then drives Xtend's screens on the
  desktop with mock X as the engine (`scripts/scenarios/engine`). CI runs it in the build job under
  `xvfb-run`.
- `pnpm bench:scroll` reads For you at a steady pace through a long mock feed whose reads answer
  after a delay (`--pages`, `--latency`, `--speed`, `--photo-every`), and reports the time spent
  stuck at the list's end, frames, and each process's memory and heap. Run it before and after a
  change to infinite scroll (`--out` then `--compare`). Working set moves 10 to 20% run to run;
  heap and DOM counts are the stable memory numbers. Mock X keeps every post in its DOM, so the
  engine's numbers there are not X's.
- `graphql.test.ts` holds the contract: every request mock X's pages make, read by the
  capture's `renderEngineBatch`, is the matching `synth()` batch. A capture change that drifts
  from X's shapes fails there or in `engineBatch.test.ts`.

Which tier proves what:

| tier                            | proves                                                                      |
| ------------------------------- | --------------------------------------------------------------------------- |
| fixtures replay (`?engine=`)    | how a native screen draws engine data, in a plain browser                   |
| mock X (`pnpm test:engine`)     | the engine loop: X's page, the capture, the store, Xtend's screens, presses |
| live bench (`engine-bench.mjs`) | that x.com itself still sends and draws what the mock assumes               |

PR screenshots and recordings come from mock X or the fixtures, never the real account: the repo
is public.

## CI and releases

`.github/workflows/ci.yml` runs on `ubuntu-24.04`, each job set up by `.github/actions/setup`:

| job   | runs                                                                                                       |
| ----- | ---------------------------------------------------------------------------------------------------------- |
| lint  | rejects committed PR evidence (`.github/pr-assets`), then `fmt:check`, `lint`, `knip`                      |
| build | `typecheck`, `build`, the route tree is current, `verify:bundles`, the desktop smoke test under `xvfb-run` |
| test  | `pnpm test` split per runner: server, web, desktop, and `rest` (every other package, root scripts, e2e)    |
| Check | passes only when every job above passed or was skipped because its gate said so                            |

`.github/workflows/pr-pictures.yml` fails a pull request that changes how a screen looks when its
Verification part has no picture or recording labelled Before and After. "Before: there was no such
screen." covers a new one, and "Nothing looks different." a change nobody can see.

A `changes` job first reads the changed paths of a pull request against its base, and
`.github/scripts/ci-changes.cjs` decides what runs; a push to `main` runs everything as the
backstop. `lint` always runs. Docs, root `*.md`, `.agents/` and `.vite-hooks/` alone run nothing
else; root `scripts/` alone run `test` but not `build`; the lint plugin reaches only itself. Any
other change in `apps/` or `packages/` runs both: the smoke test boots the server and renders the
web app. Contracts, a manifest, the lockfile, a root config, `.github/` or any path the script
does not know runs everything, as does a base it cannot read. `pnpm check:changed` typechecks the
packages the same mapping returns. The script is tested by `node --test .github/scripts`.

`.github/workflows/payload-budget.yml` compares `apps/server/src/payloadBudget.json` with main's
and fails when a WebSocket payload grew, unless the PR has the `payload-increase` label.

Runners stay pinned. `ubuntu-latest` moved to 26.04 before Playwright supported it, and every
run failed at the browser install.

`.github/workflows/release-desktop.yml` ships two channels, as T3 Code does. A push to `main`
that touches the app is a **nightly**: version `X.Y.Z-nightly.YYYYMMDD.RUN`, where `X.Y.Z` is one
patch past the newest `vX.Y.Z` tag, published as a GitHub prerelease. Merges in a row cancel the
older run, so only the newest builds. A `vX.Y.Z` tag is **stable**, published as the latest
release; to promote a nightly, tag its commit. CI runs on the commit being shipped (`ci.yml` as a
reusable workflow) beside the builds, not before them, so a release takes about four minutes and
the publish job warns past ten. A stable tag must point at a commit already on `main`. Preflight picks the version once. Build JS bundle runs `pnpm build` once,
so every target ships the same JavaScript, and packs and checks the CLI tarball. Then
`.github/workflows/desktop.yml` runs once per target (macOS, Linux and Windows, each arm64 and
x64), on a runner of that OS and arch: Build packages the bundle with electron-builder, and
Verify starts the packaged service on a fresh runner of the same kind from the unpacked app
alone (`release-smoke.ts --boot`, which fails if nothing for that machine started). Only when
every target and CI pass does Publish GitHub Release upload the files. Both arches of macOS and
of Windows write one updater feed (`latest-mac.yml`, `latest.yml`); Publish joins their file
lists, and electron-updater picks the file whose name holds the machine's arch, which is why
Windows installers carry it. electron-builder names the feeds after the channel in the version:
`latest-*.yml` for stable, `nightly-*.yml` for nightlies. After Publish, these jobs fan out, each
waiting for its repository secrets and saying so in the run when one is missing:

| job                         | secrets                                                        | what it does                                                                                           |
| --------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Publish CLI to npm          | `NPM_TOKEN`                                                    | `npm publish` of the CLI tarball as `xtend-cli` with provenance, under `nightly` or `latest`           |
| Publish AUR package         | `AUR_SSH_PRIVATE_KEY`                                          | stable only: fills `apps/desktop/packaging/aur/PKGBUILD`, builds it with `makepkg`, pushes `xtend-bin` |
| Deploy hosted web app       | `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_WEB_PROJECT_ID`       | stable only, after npm: the release's `apps/web/dist` as the Vercel project's production deployment    |
| Deploy marketing site       | `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_MARKETING_PROJECT_ID` | every release: `apps/marketing` as its project's production deployment                                 |
| Announce release on Discord | `DISCORD_WEBHOOK_URL`                                          | stable only: posts the release link                                                                    |

Build hosted web app and Build marketing site package each site in Vercel's prebuilt output
format beside the desktop builds; Deploy uploads it with `vercel deploy --prebuilt --prod`, so
Vercel builds nothing and needs no project settings beyond an empty project. Until a custom
domain exists, each project's `*.vercel.app` hostname is the site. A marketing-only change starts
no release, so it goes live with the next one.

The AUR package builds even without its key, so a broken PKGBUILD shows up before the key exists. A manual run builds the same
files as workflow artifacts and publishes nothing.

The app (`apps/desktop/src/updates.ts`) follows the channel it was built on until the user picks
the other in Settings, Service, checks at start and hourly, and shows "Restart to update" once a
build is downloaded. CI signs macOS builds once the `CSC_LINK` and `CSC_KEY_PASSWORD` secrets
exist and notarizes them once `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` do
(`gh secret set <name>`). Squirrel.Mac installs only into a Developer ID signed app, so the app
asks `codesign` at start and, unsigned, links to the release instead. The repo is public, which the updater needs: GitHub Releases of a
private repo need a token the app must not carry.

### Nightlies: bench, then keep or roll back

Each nightly is benched as installed, not only as a dev desktop, and its release says how it went.
Its notes open with `Engine bench: not run on this build yet.`; CI cannot run the bench, which
needs your signed-in X account.

1. Install the nightly the usual way (Restart to update, or download it from the release). Quit
   Xtend, tray included: a second launch hands over to the running one.
2. Start it with the DevTools port open. While it is open, any local process can read the X
   session, so quit and start Xtend normally when the bench is done.
   - Linux: `./Xtend-<version>-x86_64.AppImage --remote-debugging-port=9223`
   - macOS: `open -a Xtend --args --remote-debugging-port=9223`
   - Windows: `& "$env:LOCALAPPDATA\Programs\Xtend\Xtend.exe" --remote-debugging-port=9223`
3. Run the bench the way you would on a dev desktop, from any checkout:
   `XTEND_REMOTE_DEBUG=9223 node apps/desktop/scripts/engine-bench.mjs --runs 3 --pause 300`.
   It reads the build's version from the app, writes to `~/Pictures/xtend-ui/bench/v<version>/`,
   and ends with `release note -> <time>.md`: one line with the build, the machine and the pass
   counts, never a handle or a post.
4. Put that line in the release in place of the placeholder:

   ```sh
   v=0.0.3-nightly.20261204.41
   note=$(ls -t ~/Pictures/xtend-ui/bench/v$v/*.md | head -1)
   { cat "$note"; gh release view "v$v" --json body -q .body | grep -v '^Engine bench:'; } > notes.md
   gh release edit "v$v" --notes-file notes.md && rm notes.md
   ```

A failing nightly is rolled back on the machine that runs it:

- **Linux.** Before the updater replaces the AppImage it deletes the running one, so the app first
  keeps it beside the new one as `Xtend-previous.AppImage` (a hard link, `keepPreviousAppImage` in
  `apps/desktop/src/rollback.ts`). To roll back, quit Xtend and run `Xtend-previous.AppImage`. That
  build never updates itself, or it would reinstall the build you left; start the newer AppImage
  again once a fixed nightly is out. Installing by hand, keep the old file until the new one is
  benched.
- **Windows.** Run the previous release's `Xtend-<version>-<arch>.exe`; it installs over the
  newer one. The app downloads the newest nightly again and installs it when you quit, so this
  rollback lasts until then.
- **macOS.** Drag the previous release's app from its `.dmg` over the installed one. An unsigned
  build never installs updates, so it stays; a signed one updates on quit, as on Windows.

Every nightly stays on the Releases page as a prerelease, so any earlier build can be installed
the same way.

`.github/workflows/desktop-preview.yml` builds an unsigned arm64 macOS app and the AppImage for
every pull request that touches the app, runs `pnpm release:smoke` on each, and uploads them as
artifacts for 14 days, linked from the run summary. A manual run picks macOS, Linux or both.
Runner minutes are free on a public repo.
