# Runtime testing: demo data, test sessions, Playwright

Unit/integration suites (`bun run test`) are described in
[CONVENTIONS.md → CI](./CONVENTIONS.md#ci). This page covers the runtime
foundation: a realistic demo database, signed-in sessions without Steam, and
the Playwright crawl + journeys against production builds.

## 1. Demo data — `bun run db:seed:demo`

```sh
bun run db:seed:demo                                   # DATABASE_URL from apps/server/.env
DATABASE_URL='mongodb://127.0.0.1:27017/hype_demo?replicaSet=rs0' bun run db:seed:demo
bun run db:seed:demo -- --reset                        # drop + reseed (asks for --yes unless the
                                                       # db name contains demo/e2e/test/seed)
bun run db:seed:demo -- --only forum,social            # selected sections (in order)
bun run db:seed:demo -- --ids-out ids.json             # ids for the e2e route manifest
bun run db:seed:demo -- --heartbeat [--bot-token T]    # keep demo game servers (and the
                                                       # trade bot) live until Ctrl+C
```

Entry: `scripts/seed-demo.ts` → `apps/server/src/scripts/seed-demo/` (runs with
apps/server's env; refuses `NODE_ENV=production`).

**How rows are written.** Users are created like a Steam sign-in (Better Auth
internal adapter + `ensureProfile`); the seed then mints a session per user
and drives the **real HTTP API in-process** (`createApp().request`) as the user
who would act — validation, idempotency keys, ledger, notifications, activity
and audit logs all come from the production code paths. Draws that wait for
the clock (jackpot, lottery, giveaways) run through the same services the cron
jobs call with `now` moved past the deadline; other jobs (`daily-raid`,
`community-challenge-refresh`, `stats-snapshot`, `save-server-stat`, …) run via
`runJob`. Only data with no API (store catalogue definitions, challenge
categories/law modules, couples, quest/battle-pass progress, Novus/MvM stats —
written by the game plugins in production) uses the models directly. The seed's
own sessions are deleted at the end.

**What you get** (deterministic names/amounts/relations; ids and timestamps
are relative to the run):

| Section | Content |
|---|---|
| users | 40 Steam users (`Titan` root, 2 admins, 3 mods, 34 players), placeholder avatars (`apps/web/public/demo/avatars`), bios/handles, trade URLs, balances (credits/gems/lucky coins/tokens via the admin console), Titan+ grants + cosmetics, game stats |
| catalog | 61 store items on real legacy asset paths (trails, reactions, tags, consumables, chests, gift cards, Titan+ pass, EXP packs, voting ticket), with the legacy ids the rules key on: level-up chests 870/2515–2518, birthday Mystery Box 2839, the Item_Mystery bundle contents 2330/2331, trading cards 3201–3209 (pinned by `seed-demo/data.test.ts`) |
| economy | shop purchases + cart checkouts, gifts, EXP pack, opened chests, loadouts, favourites, collection book, buy-backs |
| market | ~25 listings (some sold, one withdrawn), bundles (one bought), trade offers accepted/declined/cancelled/pending |
| casino | coinflips settled/open/cancelled, a drawn Super Jackpot + live pot, a drawn lottery + current week, Break the Safe attempts, giveaways running/ended |
| servers | 7 game servers (5 live via plugin heartbeats on `POST /api/game/v1/heartbeat`, 2 offline), Game API trust tiers (4 official, 3 community), connects/disconnects/playtime on the legacy alias (official servers only), seed call, version, in-game news, commands, maps, map requests, favourites |
| game | Game API v1 on two servers (MvM #1 official, Dodgeball US community): `ping` + `bootstrap` with a stable install id, one `events:batch` each (`session.start` per player in the heartbeat list, their `counters.delta` — playtime/stats —, and a player who already left: `session.start` → `session.end`), the corroborating heartbeat and a `players:revs` poll. `/admin/servers/game-api` shows the installs, open sessions and events |
| chat | emotes (+favourites), global chat, couples + proposals |
| forum | 6 categories, 18 threads (pinned, locked, 3 polls with votes), comments with replies, likes, emote reactions, subscriptions |
| social | blog posts (+ hidden draft), patch notes, activity posts with comments/likes, profile wall comments |
| progression | quests (+ progress), contracts with task templates + rewards (restocked, so the Contracts tab has offers), 3 battle pass campaigns (live/ended/upcoming) with rewards + levels, dailies claimed, challenge sets/challenges (public + event code `TANKS2026`), community challenge weeks |
| events | staff and user events (one pending approval, one weekly repeat), RSVPs, comments, calendar posts, daily raid |
| workshop | 7 submissions (all types; accepted/closed/open) with ratings + comments, a filter, 3 votes (official/community/closed) with ballots |
| support | tickets open/answered/closed with staff replies, player/bug reports, YouTube sponsorship, sponsored-server orders (one paid + live, one awaiting payment) |
| admin | a ban, site alerts, coupons (+ redemptions), referral, gem exchange stock + orders, Titan+ key order (when the trade bot is enabled), read/unread notifications |
| cards | a full trading-card set + duplicates for `u06` (craftable on `/inventory/cards`), part of a set for `u07`, a Festive Mystery Bundle for `u08` (drop-only items, granted with the inventory service) |
| stats | classic MvM and Novus datasets (tours, players, maps, missions, 14 games each with per-wave stats + completions), statistics snapshots |

**Idempotent.** Each finished section is recorded in `seed_demo_state`; a
re-run skips it (users are always upserted by SteamID). Bump a section's
`version` in `sections/index.ts` to re-run it on existing databases, or use
`--reset`.

Images: item art uses legacy paths (`/assets/images/items/...`, served from
`ASSETS_DIR` = a copy of the legacy `assets/` folder, or `ASSET_ORIGIN`).
Fields the API requires as **https** URLs (emotes) point at
`https://cdn.example.com/hype-demo/...`; Playwright serves that host from
`apps/web/public/demo`, a normal browser shows the image fallback. Banners and
avatars are served by the web app itself (`/demo/...`).

## 2. Signed-in sessions without Steam — `bun run test:session`

Dev/test only. Creates a real Better Auth session (the same row a Steam
sign-in writes) for a seeded user and prints the signed cookie:

```sh
cd apps/server
HYPE_TEST_SESSIONS=true bun run test:session --user u06            # Cookie header value
HYPE_TEST_SESSIONS=true bun run test:session --role admin --format json
HYPE_TEST_SESSIONS=true bun run test:session --user root --format storage-state \
  --origin http://localhost:3001 --out admin.json                  # Playwright storageState
curl -H "Cookie: $(HYPE_TEST_SESSIONS=true bun run --silent test:session --user u06)" \
  http://localhost:3001/api/core/me
```

`--user` takes a demo key (`root`, `u01`…`u39`), a SteamID64 or a user id;
`--role user|mod|admin|root` picks the first unbanned demo user with that role.
Guards: refuses unless `HYPE_TEST_SESSIONS=true` (declared in
`apps/server/.env.schema`, default false), and always refuses with
`NODE_ENV=production` or an https `BETTER_AUTH_URL`. There is **no HTTP
endpoint** — only this script (and the e2e global setup, which calls it).
Implementation: `apps/server/src/scripts/lib/test-session.ts`.

Demo accounts used by the e2e suite: `u06` **Pyrolysis** (user), `u07` **Sir
Sandvich** (second player), `u04` **Brickwall** and `u05` **Nightjar**
(moderators), `u01` **Vexillum** (admin), `root` **Titan**.

## 3. Playwright — `bun run test:e2e`

```sh
bun run test:e2e                                  # build + seed + serve + crawl + journeys
bun run test:e2e -- --project flows               # only the journeys (args → playwright test)
E2E_ROUTES='^/forum' bun run test:e2e -- --skip-build --grep crawl
bun run test:e2e -- --skip-build --serve --keep   # seed + serve on :3101 for debugging, then
cd apps/web && E2E_BASE_URL=http://localhost:3101 DATABASE_URL=… bunx playwright test --ui
```

`scripts/e2e.ts` builds the API (`tsdown`) and web (`next build`), reseeds
`E2E_DATABASE_URL` (default `hype_e2e`, dropped afterwards unless `--keep`),
starts the API bundle with `NODE_ENV=production` on `:3100`, the heartbeat loop
(demo game servers + a signed trade-bot heartbeat so Titan+ key orders work)
and `next start` on `:3101`, runs Playwright from `apps/web`, merges the crawl
records and stops everything. The API's stdout (its production wide events)
is teed to `apps/web/e2e/.logs/api-events.jsonl`; after Playwright,
`scripts/log-audit.ts` audits it and the run fails when PII survived the
production redaction (raw IPv6, emails, `?key=`/`token=` query secrets, server
tokens, cookies) or a request id is oversized. One environment is shared by every process
(auth secret, origins, `TRADEBOT_*`, `HYPE_TEST_SESSIONS=true`, `JOBS_ENABLED=false`).
Chromium: `/opt/pw-browsers/chromium` when present (or `E2E_CHROMIUM`),
otherwise Playwright's own (`bunx playwright install chromium` in CI).
After a run: `rm -rf apps/web/.next apps/server/dist` to reclaim disk.

CI (`.github/workflows/ci-full.yml`, job `e2e`) runs the same script in five parallel
parts: `journeys-1` and `journeys-2` (each half of `flows` and `a11y`, the second also
`webperf`) and one part per crawl (`crawl-signed-out-light-1440`, `crawl-user-dark-390`,
`crawl-admin-light-1440`: every page for three role/theme/viewport combinations). Each
part uploads its HTML report and `crawl-results.json`, and a crawl prints its findings by
cause (`e2e/findings.ts`) in the log and on the run's page, also when the time limit stops
it. Only `e2e-one.yml` sets `E2E_PROOF_SHOTS=1`: some flows then take pictures of every
view. CI has no legacy `assets/` folder: item art falls back to placeholders and the crawl
records those `/assets/*` 404s as expected (`no-legacy-assets`) only when neither
`ASSETS_DIR` nor `ASSET_ORIGIN` is set. Run the full 12-project crawl locally before
changing layouts, theming or access rules. For the staff console, `e2e-one.yml` with suite `staff` (`design-proof/staff-*.spec.ts`, #1956, #2002) opens every staff page and every page where staff review something as a moderator, an admin and root, light and dark at 1440, 820 and 390 px: one run, six machines, a set of pictures from each. It finds a new page, and a new kind of the Item Designer, by itself.

Native app: `bun run test:e2e:native` probes `apps/native` through its web
target (static export, API from source on `:3300`, its own `hype_e2e_native`
database, every screen, the key mutations, account switch and the native
regressions). Details: [`apps/web/e2e/native/README.md`](../apps/web/e2e/native/README.md);
CI job `native-e2e`.

Layout (`apps/web/e2e`):

- `global-setup.ts` — mints `user` / `user2` / `mod` / `modNew` / `admin`
  storage states via `test:session`; signed-out uses an empty state.
- `routes.ts` — the **route manifest**: every `src/app/**/page.tsx` (route
  groups stripped), dynamic segments resolved from the seed's ids
  (`.auth/seed-ids.json`), and an access level per page (`public`, `user`,
  `staff`, `root`, `editor`, `owner`) that sets the expected outcome per role.
  Pages are discovered, never listed: the game API staff page
  (`/admin/servers/game-api`) and any later page are crawled automatically.
  `routes.test.ts` (in apps/web `bun run test`) pins that, and that no two
  route groups resolve to the same URL.
- `crawl.spec.ts` — 12 projects (`crawl-<signed-out|user|admin>-<light|dark>-<1440|390>`)
  × every route: status / expected redirect or 404 (a rendered error boundary,
  marked `data-error-boundary` in `error.tsx`/`global-error.tsx`, is outcome
  `error` even when streamed with 200; a not-found screen with a non-404
  status is a soft 404), console errors, hydration warnings, server-render
  failures (React #419/#441), failed requests (4xx/5xx/network; signed-out 401s and per-user 429s
  from crawling one account in parallel are recorded as expected), horizontal
  overflow at 390 px (measured against the 390 px layout width: `isMobile`
  emulation grows `window.innerWidth` to the content), axe-core serious/critical
  violations, full-page screenshot in `e2e/__screenshots__/<role>/<theme>-<viewport>/<route>.png`.
  Each visit appends a JSON record to `e2e/.results/*.ndjson`; the runner
  merges them into `crawl-results.json` (`E2E_RESULTS_OUT`). The classifiers
  live in `e2e/checks.ts` and are unit-tested (`bun run test` in apps/web,
  including the overflow check in real Chromium with mobile emulation).
- `flows/journeys.spec.ts` — buy an item (and replay the exact request:
  `Idempotent-Replayed`, no second charge, `IDEMPOTENCY_KEY_REUSED` on a
  different payload), list + buy on the market, forum thread + reply,
  coinflip create/join/settle, ticket create → staff reply → owner reply,
  admin ban, Titan+ key order create/cancel.
- `flows/lost-ack.spec.ts` — mutations whose answer is lost (the request
  reaches the API via `route.fetch()`, the answer becomes `503
  OUTCOME_UNKNOWN`): a cart checkout refetches the cart and a changed cart
  checks out with a new Idempotency-Key (never a false replay), a trade card
  stops offering Accept and a fresh-key retry answers `accepted`; a final
  `409` retires the shop item's key; an ended session shows one "Sign in"
  toast and the top bar signs out.
- `flows/game-api.spec.ts` — the seeded Game API servers on
  `/admin/servers/game-api` (trust tiers, installs, applied `session.start`
  events, no hydration/console errors); a user gets 404 / 403.
- `flows/apply-admin.spec.ts` — `/apply` at 1440 and 390 px as a player (admin
  comes after moderator, no form), a moderator who is 30 days short on the team
  (the failed line, Submit stays off) and a moderator who meets every line (the
  form opens). `apps/server/src/scripts/test-staff-record.ts` (dev/test only)
  gives the two moderators their record. No application is sent.
- `two-step/two-step.spec.ts` (`E2E_TWO_STEP=1 bun run test:e2e -- --project
  two-step`; CI: `e2e-one.yml` with suite `two-step`): staff two-step sign-in
  with the real server script, from an owner with nothing set up to a lost
  phone, with the code by email and a moderation button on a post, and its
  screenshots. It switches the rule on for the whole site, so it
  runs alone and is no part of a full run.
- `polar/*.spec.ts` (CI only, `polar-sandbox.yml`): Titan+ (`polar.spec.ts`) and a gem pack (`gems.spec.ts`) by card on Polar's sandbox. `push-proof.yml` (by hand): real notifications (#1532). `trade-trust/trade-trust.spec.ts` (`e2e-one.yml`, suite `trade-trust`): trade ratings, reports and trade bans as two players and staff, with screenshots. `auto-slot/auto-slot.spec.ts` (`e2e-one.yml`, suite `auto-slot`): the collection book's Auto slot from the choices to the result after a reload, on a desktop and a phone, with screenshots. `social-proof/*.spec.ts` (`e2e-one.yml`, suite `social-proof`): edit history (#908), party invites (#494), nested forum replies (#224), the Contributor badge with GitHub shown and hidden (#489), and reposts and quote posts on the home, guild and profile feeds (#789), the same way. `new-marks/*.spec.ts` (suite `new-marks`): the "!" marks of every section (#1869), the same way. `pets/pets.spec.ts` (suite `pets`): pets (#1608) from buying an egg to a sale as two staff with two-step sign-in, each step clicked twice and sent again, and what a player sees, the same way.
- `touch/*.spec.ts` (`E2E_TOUCH=1`, suite `touch`): an iPad mini in WebKit (#2888). In a simulator: `ipad.yml`.
- `in-game/in-game.spec.ts` (project and `e2e-one.yml` suite `in-game`): a player
  signed in from the game opens every menu page, takes an everyday action, and
  gets "Continue with Steam" where it is needed, with screenshots. A new page
  that needs the normal Steam sign-in goes in the spec's `NEEDS_STEAM`.
- `flows/ux.spec.ts` — UX regressions: the ⌘K / Ctrl K palette opens by click
  and keyboard without the error boundary, one `<main>` + a "Skip to content"
  link (site and admin shells), labelled balances (account menu at phone
  width), dailies (Claim only on manual tasks), no raw activity type keys on
  Home, the first profile tab reachable at 390 px, inline form validation
  (ticket, thread: `aria-invalid`, focus, enabled submit), coinflip lobby
  counts and the server `<h1>`.
- `a11y/*.spec.ts` (project `a11y`, `bun run test:e2e:a11y`; CI `e2e`
  job) — accessibility regressions: light-theme focus rings ≥ 3:1 (shared
  primitives, shop cards, sidebar) and a visible change on focus, the shop
  item dialog reachable at 320×180 (400% zoom), focus kept on a pending
  button / moved on purpose after Ban, Cancel, Start chatting, Dismiss,
  polite announcements (`#hype-announcer`, the coin's status line), the
  bell's unread count in its name, sell-dialog tiles (`aria-pressed`,
  keyboard tooltips, inline "Pick an item"), axe `label` on pages with
  search / tag / admin fields, named charts with a data table, focus clear of
  the sticky top bar, `Main` / `Staff console` nav landmarks, reduced motion,
  the editor toolbar as one Tab stop, `aria-sort` + caption, one `<h1>` and
  no skipped heading levels, no horizontal scroll at 320 px, no button in a
  link, static notices without `role="alert"`, and the chat `role="log"`.
  Static guards run with `bun run test`: `apps/web/src/lib/a11y-guards.test.ts`
  (named fields, `outline-none` only with a focus style, no hard-coded smooth
  scrolling, no per-dialog `vh` caps, scoped live regions, Alert / Button
  defaults), `apps/web/src/components/a11y-components.test.tsx` and
  `packages/ui/src/styles/focus-ring.test.ts` + `globals.contrast.test.ts`
  (ring tokens ≥ 3:1 in both themes, no `ring-ring/50`).

Authorization of the API itself is tested in-process (`bun run test` in
apps/server): `src/foundation.test.ts` checks that every non-game GET that
answers 401 is documented as secured in `/api/openapi.json`, and
`src/routes/game/authz.test.ts` enumerates every `/api/game/v1/*` and
`/api/servers/game/*` operation from the spec and probes it with no token, an
unknown token, a user / admin cookie and a suspended server's token (401 /
403 `SUSPENDED`), checks staff routes refuse server tokens, and that a second
server's valid token cannot claim or acknowledge another server's RCON
commands, post through its install (`INSTALL_BOUND`), read its players'
private sections (`NOT_PRESENT`) or mint their MOTD links.

## 4. Docs site — `bun run test:e2e:docs`

```sh
bun run test:e2e:docs                          # build apps/fumadocs + next start :4105 + Playwright
bun run test:e2e:docs -- --skip-build          # reuse apps/fumadocs/.next
bun run test:e2e:docs -- --project docs-light  # args → playwright test
```

`scripts/e2e-docs.ts` builds the docs with `NEXT_PUBLIC_DOCS_URL` = the local
origin and `NEXT_PUBLIC_SITE_URL` = `DOCS_E2E_SITE_URL` (default
`https://titan.example`), serves them and runs `apps/web/e2e/docs` (projects
`docs-light`, `docs-dark`; no database): every page in the sitemap (status,
console errors, failed requests — a missing favicon included — and axe
serious/critical, so code-block colour contrast is covered), favicon /
`robots.txt` / `sitemap.xml`, every internal `/docs` link and `#anchor`,
search ranking (the page a query names comes first), and the Markdown
exports (`/docs/<page>.md`, `/llms-full.txt`: no raw MDX components, main-site
links absolute). CI job `e2e-docs`. After a run: `rm -rf apps/fumadocs/.next`.

The facts the player docs quote from the server (provably-fair formulas —
the JS and Python verifier snippets are executed against the server's own
functions —, casino/market/trade limits, sell-back rule, Titan+ key plans,
push categories, XP boosts and supercharge tiers, gem/lucky-coin rates, the
level curve, the challenge limit, gem exchange rates, in-game casino stakes
and Towers table, API body limits, the `/commands` seed) are unit-tested in
`apps/server/src/docs-parity.test.ts`. The command and convar references are
generated from the plugins and checked by `bun run docs:check` /
`scripts/game/docs-gen.test.ts` (part of `bun run game:test`).

Screenshots, sessions, seed ids, reports and traces are gitignored.

## 4. Desktop and extension — `bun run test:e2e:desktop` / `test:e2e:extension`

No database or API needed; both start what they use and clean up.

```sh
bun run test:e2e:desktop       # apps/desktop/e2e: Vite dev server on :1430 + Chromium
bun run test:e2e:extension     # apps/extension/e2e: wxt build --mode development + Chromium
```

- **Desktop** (`apps/desktop/e2e/desktop.spec.ts`) drives the React UI against
  the in-memory mock of the Rust commands (`src/lib/mock.ts`) at the minimum
  window size (900×600). Scenarios come from the URL: `?mock=no-tf2`,
  `signed-in`, `account-offline`, `servers-error`, `no-auto-update`
  (comma-separated; also handy in `bun run dev`). It checks every page for
  console errors / warnings, failed requests and axe serious+critical
  violations, then the flows: Install all vs. a running install (auto-update
  or a row), TF2-missing and unavailable-folder states, the offline account
  screen, the Servers table at 900 px, favorites, the concurrency input and
  the labelled switches. The mock returns structured clones, like IPC.
  The native side stays in `cargo test` (`apps/desktop/src-tauri`, run on
  Linux, Windows and macOS by `.github/workflows/desktop-check.yml`).
- **Extension** (`apps/extension/e2e/extension.spec.ts`) builds the
  extension against a stub site API on a random local port (development mode:
  production builds require an https `WXT_PUBLIC_SITE_URL`), loads it unpacked
  into Chromium and checks the popup signed out
  (`/api/core/viewer/brief`, no 401s) and signed in, the badge poll backing
  off while signed out and returning to once a minute, and that a service-worker restart keeps the alarm schedule.

CI: `desktop-check.yml` job `ui-e2e` (called by `suites.yml` and `desktop.yml`), `ci-full.yml` job `extension-e2e`. Outputs
(`test-results`, `playwright-report`, `.output`) are gitignored.

## 5. Game API protocol probe — `bun run test:probe:game`

Property-based fuzzing of `/api/game/v1` against a **running** API
(`apps/server/scripts/game-probe`): it spawns `apps/server` as its own
process (`NODE_ENV=production`, `GAME_API_ALLOW_HTTP=true`) on
`PROBE_DATABASE_URL` (default `hype_test_game_probe`, must contain `test`;
dropped first and at the end unless `--keep`), registers fresh game servers
and checks: docs vs the live route table, token handling and throttle, token
rotation, body/payload limits (UTF-8 bytes), random batch shells, per-event
envelope mutations (NUL / `$` / dotted keys, deep payloads, lone surrogates)
with replay → duplicate, unknown types, raw `occurredAt` overflow, a
`MAX_SAFE_INTEGER` seq, the `newUsers` budget on a community token and a
poison event next to a valid one. Global properties: no 5xx anywhere and
bounded server RSS. Exit 1 on any failed check.

```sh
bun run test:probe:game                                  # random seed, 40 rounds
bun run test:probe:game --seed 1 --rounds 8 --out r.json # CI short mode (~1 min)
bun run test:probe:game --only envelope,headofline --port 3480
```

The server log goes to `$PROBE_LOG_DIR/game-probe-server-<port>.log`
(default `/tmp`). The same contract rules are pinned in-process by
`apps/server/src/services/game/core/contract-hardening.test.ts` and
`apps/server/src/routes/game/docs-routes.test.ts` (part of `bun run test`).
CI: `ci-full.yml` job `game-probe` (short mode; uploads the report and server log
on failure).

## 6. Fault injection — `bun run test:chaos`

```sh
bun run test:chaos                                   # private replica set with test commands
CHAOS_DATABASE_URL='mongodb://127.0.0.1:27017/?replicaSet=rs0' bun run test:chaos  # an existing one
```

`apps/server/src/chaos/*.test.ts` drive the real API (`createApp()`, real
sessions) while MongoDB `failCommand` fail points break things as production
does: a commit whose majority acknowledgement is lost, a finished response that
is not stored, a profile read failing in the middle of a Polar `order.paid`
webhook, reads that drop their connection or hit `ShutdownInProgress`, a slow
or missing database (`outage.test.ts`). Clients retry with the same
Idempotency-Key. Each test asserts what the caller saw (503
`OUTCOME_UNKNOWN` / `DATABASE_UNAVAILABLE` + `Retry-After`, then 409
`IDEMPOTENT_REPLAY_UNAVAILABLE` or the caller's own result, never `SOLD` /
`ENDED`) and the money invariant (one ledger entry, one order, no "failed"
paid order).

Fail points need `--setParameter enableTestCommands=1` and are global to the
mongod, so the script starts a private single-node replica set (mongod from
`MONGOD_BIN`, `PATH` or `/opt/mongo/bin`) on a free port in a temporary
directory and removes it afterwards; it never touches the shared dev replica
set. Every fail point is scoped to the suite's own `appName`. Under plain
`bun run test` (no test commands) the suite skips with a warning;
`HYPE_REQUIRE_FAILPOINTS=1` (set by the script and CI) turns that into a
failure. Unknown commits give up after 0.5 s in the suite
(`setDefaultCommitBudget`) instead of the production 12 s.

CI: `ci-full.yml` job `chaos` (a mongo container with test commands, ~1 min).

## 7. Ops runtime checks — `test:ops:*`, `smoke:prod`

No Docker needed; each cleans up after itself (own `hype_test_ops_image`
database, build output removed unless `--keep-build` / `--skip-build`).

```sh
bun run test:ops:image          # API image layout: dist + package.json + .env.schema in a
                                # read-only dir without src/ or .env → sync-indexes one-shot,
                                # boot, /readyz 200, SIGTERM drain, nothing written
bun run test:ops:maintenance    # standalone web build (maintenance OFF at build time) staged
                                # like the image; MAINTENANCE_MODE=true at runtime → pages and
                                # /api 503, allow-listed IP passes; unset → 200
bun run smoke:prod -- --base https://<site>   # signed-out, read-only: every static page,
                                # /healthz, /readyz, /api/client-versions, robots.txt, sitemap and
                                # feeds; fails on links to the old site address (no seed, no sessions)
```

CI: job `ops-smoke` runs the first two; job `docker-images` builds the real
API/web/docs images and runs them like the compose example (API read-only as
uid 10001 with the `sync-indexes` one-shot until `/readyz` is 200, web with
maintenance on and off, docs). `bun run test:e2e` ends with `smoke:prod`
against its own build, so the production smoke keeps working.


## 8. Authorization harness — `bun run test:authz`

```sh
bun run test:authz                               # apps/server/src/authz (≈ 60 s, part of `bun run test`)
AUTHZ_IDOR=1 bun run --cwd apps/server test:authz # + the IDOR sweep over a fresh demo seed (slow, opt-in)
```

`matrix.test.ts` enumerates every Hono route and probes it as anon, two
users, mod, admin, root, a game server token, an in-game MOTD session and an
Expo session; the expected allow/deny comes from the route's auth metadata,
and any mismatch must be listed in `KNOWN` with a reason. It also checks CSRF
on every cookie mutation, the MOTD scope on every Better Auth endpoint and
that user mutations are rate-limited (or reviewed in `REVIEWED_UNLIMITED`).
`auth-surface.test.ts` runs with Better Auth's own origin checks on
(`NODE_ENV=development`): cross-site POSTs and off-site redirects (the
`@better-auth/expo` authorization proxy is blocked). `targeted.test.ts` holds
one regression test per fixed authz finding (MOTD links never replace a full
session, Titanium grants are admin-only and capped on the market). The
matrix is one test per `/api/<package>` (reads probe every persona at once,
mutations one persona at a time with a session refresh after). The files use
the run's shared test database (§11). CI: the `test` job (`bun run test`).


## 9. Web performance — `bun run test:e2e:webperf`, `check:bundle`

```sh
bun run test:e2e:webperf                       # build + seed + serve + Playwright project `webperf`
E2E_WEBPERF_RUNS=1 bun run test:e2e -- --skip-build --project webperf   # CI short mode
bun run --cwd apps/web build && bun run check:bundle   # first-load JS budget
```

`apps/web/e2e/webperf/webperf.spec.ts` (needs the e2e environment of §3):

- **CLS** at 412 px with 4x CPU throttling (CDP), `E2E_WEBPERF_RUNS` fresh
  loads (default 3) of the pages that shifted (`/workshop`, `/u/[steamId]`,
  `/maps`, `/shop`, `/notifications`, `/inventory/[user]`, `/forum`, `/`):
  every load ≤ 0.1. The crawl also records `cls` per visit and fails above
  0.1 at 390 px (`cumulativeLayoutShift` in `e2e/checks.ts`, unit-tested).
- **First data in the HTML**: shop grid (first row `fetchpriority=high`),
  notification list, profile activity (no deferred Suspense template),
  inventories.
- **Phone drawer**: no tooltip tree inside it, kept mounted after the first
  open, click → paint ≤ 300 ms (Event Timing) at 4x CPU.
- **API calls per render**: each page is requested with its own
  `X-Request-Id`; the API's events (`apps/web/e2e/.logs/api-events.jsonl`,
  `E2E_API_EVENTS`) with that prefix must not repeat a call (metadata + page
  share one request through React `cache` in `apiGet`) nor read the public
  site alerts / forum categories past Next's data cache.

`scripts/webperf/bundle-budget.ts` gzips every first-load chunk from
`apps/web/.next/diagnostics/route-bundle-stats.json` and fails when the chunks
shared by every route, any route, or a static shell page (`/terms`,
`/privacy`, `/rules`) exceed `BUDGETS`. CI: job `build`, after `next build`.

Related unit checks (`bun run test`): `apps/web/src/lib/public-reads.test.ts`
(a `PUBLIC_READS` endpoint read with `apiGet*` instead of `apiGetPublic*`),
`apps/server/src/public-reads.test.ts` (every `PUBLIC_READS` sample answers
`Cache-Control: public` for at least its `revalidate`),
`apps/web/src/components/site/shell-bundle.test.ts` (shell imports),
`apps/web/src/lib/varlock-browser-loader.test.ts`,
`packages/auth/src/role-rank.test.ts` (import-free role helpers).

## 10. Query plans — `bun run test:query-plans`

```sh
bun run test:query-plans   # query-plans + datamodel-plans suites (≈ 15 s)
```

`apps/server/src/services/query-plans.test.ts` and `datamodel-plans.test.ts`
run the real service functions against a few thousand rows with the MongoDB
profiler on and assert no `COLLSCAN`, no blocking `SORT` and a bounded
`docsExamined` (public histories and logs, trade history, workshop lists and
`$text` search, the game-event compaction job, userId-prefixed unique
indexes, the forum like-notification dedupe). They also hold the coupon
`codeKey` uniqueness checks. Each run uses its own `hype_test_*` database
and drops it. CI: the `test` job, step "Query plans".

## 11. Test databases — `@hype/db/testing`, `bun run test:db:sweep`

Every MongoDB-backed suite (`apps/server`, `packages/db`, `packages/auth`) names its database with `testDatabaseUrl("<scope>")` →
`hype_test_<scope>_p<pid>`: per process, so two checkouts on one mongod,
`bun test --parallel` workers (one process each) and turbo's concurrent
package tasks never drop each other's data.

- **Server suites share one database per run.** The preload
  (`apps/server/src/test-setup.ts`) points `DATABASE_URL` at
  `hype_test_server_p<pid>`. Under `--isolate` every file of the run reuses
  it: importing the app (`src/services.ts`) or calling `resetTestDatabase()`
  deletes the documents and ensures the indexes of every model whose
  collection changed since the last reset (the first file builds them all, a few seconds), awaited. Never `dropDatabase()` it (the hygiene check
  refuses): only suites that tamper with indexes or the profiler (query
  plans, critical indexes, text search…) use their own scope and drop it.
- **CI loads the app once per shard** (`bun run --cwd apps/server test:shared`): database, environment, request limits, spies
  and clock are put back between files (`src/testing/shared-process.ts`), state inside a module is not, nor are the settings in
  `src/testing/shared-settings.ts`. A file that fails runs again with `--isolate`, and only that run counts. The slow files are
  spread over the shards by their seconds (`SLOW` in `src/scripts/test-shared.ts`), any other file by its path alone. A full CI run keeps every file on its own.
- **No background index builds in tests.** `createDb` under
  `NODE_ENV=test` and the server preload turn mongoose's autoIndex and
  autoCreate off; a build still running after `afterAll` used to recreate
  dropped databases.
- **Timeouts.** Bun ignores `[test] timeout` in bunfig.toml: the scripts
  pass `--timeout 30000` and the server preload calls
  `setDefaultTimeout(30_000)`. Per-case fixtures go in `beforeEach`, not the
  timed test body.
- **Cleanup.** The last file of a run cannot know it is last, so the
  apps/server test scripts run `bun test` through
  `src/scripts/test-run.ts`, which drops exactly that process's
  `hype_test_*_p<pid>` databases once it exits (pass or fail). A run that
  was interrupted, or `bun test` called directly, leaves its database until
  the next run's preload (or `bun run test:db:sweep`) drops databases whose
  process has exited on this host (owner marker `__hype_test_owner`; live
  runs and other hosts are never touched).
- `scripts/hygiene/test-suites.test.ts` (`bun run check:hygiene`, CI) pins
  the rules: `--timeout` on every DB-backed `bun test` script, no bunfig
  `timeout`, no fixed `hype_test_*` URL, server suites drop only their own
  database. `packages/db/src/testing.test.ts` covers the helpers (names,
  reset rebuilding a dropped or changed index, the sweeper).
