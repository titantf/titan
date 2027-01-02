# Developing hype

TypeScript rewrite of the titan.tf community site (legacy PHP in a separate,
read-only repo). Bun workspaces + Turborepo. Architecture, platform standards
and package ownership live in [`docs/CONVENTIONS.md`](CONVENTIONS.md) (staff permissions: [`docs/staff-roles.md`](staff-roles.md));
read it before changing code.

## Apps and packages

| Path | What | Dev port |
| --- | --- | --- |
| `apps/server` | Hono API on Bun: `/api/<pkg>/*`, the Game API v1 (`/api/game/v1`), jobs, OpenAPI at `/api/openapi.json`, reference at `/api/docs` | 3000 |
| `apps/web` | Next.js 16 App Router site (shadcn/ui, monochrome). Proxies `/api/*` to the server, so browse this origin | 3001 |
| `apps/fumadocs` | Help, rules, commands, FAQ, legal (Fumadocs MDX) | 4000 |
| `apps/native` | Expo mobile app over the same REST API (push, deep links, offline mutations) | Expo |
| `apps/extension` | WXT browser extension (popup + unread badge) | – |
| `apps/trade-bot` | Steam bot that accepts TF2 keys for Titan+ (own Dockerfile and compose example, [README](../apps/trade-bot/README.md)) | 8080 (health) |
| `apps/desktop` | Tauri desktop companion: custom content installer, server browser ([README](../apps/desktop/README.md)) | 1420 (Vite) |
| `packages/db` | Mongoose connection, all models, wallet/ledger, transactions, fair RNG, SteamID, pagination helpers | – |
| `packages/auth` | Better Auth: Steam OpenID, Discord linking, Polar, roles | – |
| `packages/contracts` | Dependency-free shared types: errors, pagination, idempotency, client versions, per-package DTOs | – |
| `packages/ui` | Shared shadcn/ui primitives and global styles | – |
| `packages/game-contract` | Game API v1 contract: event/section schemas, generated docs (`docs/game/api`) and SourcePawn includes | – |
| `packages/config` | Shared TypeScript config | – |
| `game/` | TF2 server tree and the SourceMod plugins that call the Game API (`game/plugins.txt`; [README](../game/README.md), [architecture](game/ARCHITECTURE.md), [API](game/API.md)) | – |
# Development

Everything needed to work on hype day to day: requirements, environment
files per app, dev servers, checks, tests, CI and the full script list. The
short version is in the [README](../README.md#quick-start). Architecture and
code standards are in [CONVENTIONS.md](CONVENTIONS.md), demo data and test
sessions in [TESTING.md](TESTING.md).

## Prerequisites

- **Bun 1.4.5** (`packageManager` in `package.json`) and **Node 24.24.0**
  (`.nvmrc`; used by Next.js and Expo tooling).
- **MongoDB 8 as a replica set.** Every wallet write runs in a transaction,
  and transactions need a replica set; a standalone `mongod` fails on the
  first purchase. A single-node set is enough for development:

  ```bash
  # Docker
  docker run -d --name mongo -p 27017:27017 mongo:8.0 --replSet rs0 --bind_ip_all
  docker exec mongo mongosh --quiet --eval \
    'rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "127.0.0.1:27017" }] })'

  # or a local mongod
  mongod --replSet rs0 --dbpath ./.mongo --bind_ip 127.0.0.1 --fork --logpath ./.mongo/mongod.log
  mongosh --quiet --eval 'rs.initiate({ _id: "rs0", members: [{ _id: 0, host: "127.0.0.1:27017" }] })'
  ```

  Check with `mongosh --eval 'db.hello().isWritablePrimary'` (→ `true`). The
  connection string must name the set:
  `mongodb://127.0.0.1:27017/hype?replicaSet=rs0`.

## Setup

```bash
bun install          # also runs varlock codegen (src/env.ts per app)
```

Each app declares its variables in a committed `.env.schema` (varlock, with
comments) and reads them through typed `ENV`, never `process.env`. Put values
in the git-ignored `.env` next to the schema; after changing a schema run
`bun run env:generate`.

**`apps/server/.env`** (required):

```dotenv
DATABASE_URL=mongodb://127.0.0.1:27017/hype?replicaSet=rs0
BETTER_AUTH_SECRET=<random 32+ chars>
# The WEB origin, not the API port: /api/* (including /api/auth) is proxied there.
BETTER_AUTH_URL=http://localhost:3001
CORS_ORIGIN=http://localhost:3001
POLAR_SUCCESS_URL=http://localhost:3001/success?checkout_id={CHECKOUT_ID}
```

Optional server variables (Steam API key, Discord, Polar products, webhooks,
`JOBS_SECRET` / `CI_PATCH_SECRET` / `SUPPORT_RSS_TOKEN` / `DISCORD_API_KEY`
(≥32 chars each), `TRUSTED_PROXY_HOPS`, `CLIENT_IP_HEADER`, `JOBS_ENABLED`,
the trade bot's `TRADEBOT_*` / `TITAN_PLUS_KEYS_*`, the Game API's
`GAME_API_ALLOW_HTTP` / `GAME_REV_WATCHER` / `GAME_ADMIN_DISCORD_WEBHOOK`,
live updates (`LIVE_STREAM`),
staff email on Cloudflare Email Routing
(`CLOUDFLARE_EMAIL_ROUTING_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`,
`CLOUDFLARE_ZONE_ID`, `STAFF_EMAIL_DOMAIN`), clearing Cloudflare's copies of
deleted pictures (`CLOUDFLARE_CACHE_PURGE_TOKEN`), push
(`PUSH_ENABLED`, `EXPO_ACCESS_TOKEN`; browser notifications: `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`), desktop content (`CONTENT_CDN_HOSTS`) and the dev-only `HYPE_TEST_SESSIONS`) are
documented in `apps/server/.env.schema`. Steam sign-in needs
`STEAM_API_KEY` for profile names and avatars.

Browser notifications need a VAPID key pair (P-256, base64url: 87 characters
public, 43 private). Without one they are off. Make it once per environment and
keep it: a new pair ends every browser's subscription until its next visit.

```bash
node -e 'const {d,x,y}=require("node:crypto").generateKeyPairSync("ec",{namedCurve:"P-256"}).privateKey.export({format:"jwk"});const b=(s)=>Buffer.from(s,"base64url");console.log("VAPID_PUBLIC_KEY="+Buffer.concat([Buffer.from([4]),b(x),b(y)]).toString("base64url")+"\nVAPID_PRIVATE_KEY="+d)'
```

**`apps/web/.env`**: defaults work locally (`SERVER_URL=http://localhost:3000`,
`NEXT_PUBLIC_APP_URL=http://localhost:3001`,
`NEXT_PUBLIC_DOCS_URL=http://localhost:4000`). Set `ASSETS_DIR` to a local
copy of the legacy `assets/` folder (or `ASSET_ORIGIN` to a CDN) for item
images.

**`apps/fumadocs`** (build time only, no varlock runtime; documented in
`apps/fumadocs/.env.schema`): `NEXT_PUBLIC_DOCS_URL` (this site's public
origin: metadata, OG images) and `NEXT_PUBLIC_SITE_URL` (the web app:
"open on site" and API reference links). Both default to localhost and are
inlined by `next build`, so set them when building for an environment.

**`apps/native/.env`**: `EXPO_PUBLIC_SERVER_URL` (API URL reachable from the
device, e.g. `http://<LAN-IP>:3000`) and `EXPO_PUBLIC_SITE_URL` (web origin). Release
builds (EAS, `apps/native/eas.json`) also need `EAS_PROJECT_ID` at build time
(`app.config.ts` writes it to `expo.extra.eas.projectId`; push needs it); see
[Native releases](#native-releases).
(`app.config.ts` writes it to `expo.extra.eas.projectId`; push needs it), see
Native releases.

**`apps/extension`**: `WXT_PUBLIC_SITE_URL` at build time (defaults to
`http://localhost:3001`).

**`apps/trade-bot/.env`**: see `apps/trade-bot/.env.example` and its
[README](../apps/trade-bot/README.md) (the server side is `TRADEBOT_*` above).

**`apps/desktop`**: build-time `TITAN_SITE_URL` / `TITAN_UPDATER_*` (see its
[README](../apps/desktop/README.md)).

## Develop

```bash
bun run dev:server   # API on :3000 (hot reload, runs the job scheduler)
bun run dev:web      # site on :3001, open http://localhost:3001
bun run dev          # every app with a dev script (server, web, docs, native, extension, desktop UI, trade bot)
bun run dev:native   # Expo dev server
```

Docs: `cd apps/fumadocs && bun run dev` (:4000). Extension:
`cd apps/extension && bun run dev`. Desktop: `cd apps/desktop && bun run tauri dev`
(Rust toolchain + Tauri prerequisites). Trade bot: `cd apps/trade-bot && bun run dev` (needs `apps/trade-bot/.env`
from its `.env.example`; without it the bot exits with a config error, which
also ends `bun run dev`, so use `dev:server` + `dev:web` until it is set up).
Demo data for local browsing: `bun run db:seed:demo` ([docs/TESTING.md](TESTING.md)).

## Checks and tests

```bash
bun run check         # Ultracite (Biome) lint + format check; `bun run fix` applies fixes
bun run check-types   # tsrs (TypeScript 7 packages) or tsc in every package (web runs `next typegen` first)
bun run test          # turbo: every package with a `test` script
```

Tests need the replica set above. Test databases are per process
(`hype_test_<scope>_p<pid>`, docs/TESTING.md "Test databases"), so two
checkouts or `--parallel` workers never share one; `bun run test:db:sweep`
drops those left by exited runs. Run one package with
`bun run --cwd apps/server test` (`bun test --isolate --timeout 30000`: the
server suites share the mongoose connection, so they run isolated; Bun
ignores a bunfig `timeout`), or a single file with
`bun test src/routes/forum.test.ts`. Client unit tests:
`cd apps/native && bun run test`, `cd apps/extension && bun run test`.

```bash
bun run test:chaos    # fault injection (MongoDB fail points) on a private replica set
bun run test:e2e      # production builds + seeded hype_e2e DB + Playwright crawl and journeys
bun run test:e2e:docs # docs site build + Playwright (every page light/dark, axe, links, search, Markdown exports)
bun run test:e2e:native  # Expo app through its web target: every screen, mutations, account switch
bun run test:e2e:desktop # desktop UI (browser mock backend) in Chromium
bun run test:e2e:extension # built extension in Chromium against a stub site API
bun run test:e2e:webperf   # CLS at 4x CPU, phone drawer INP, API calls per render (Playwright)
bun run test:e2e:a11y      # a11y regressions: focus rings/recovery, 400% zoom, live regions (Playwright)
bun run check:bundle  # first-load JS budget per route (after `bun run --cwd apps/web build`)
bun run game:compile  # SourceMod plugins (needs spcomp64; see game/scripts/compile.sh)
bun run test:ops:image        # API image layout (dist + schema, no src/) boots, syncs indexes, drains
bun run test:ops:maintenance  # standalone web build: MAINTENANCE_MODE set at runtime answers 503
bun run smoke:prod -- --base https://<site>   # signed-out read-only smoke of a deployed origin
```

Demo data, sessions without Steam and the Playwright suite:
[`docs/TESTING.md`](TESTING.md).

CI:

| Workflow | Runs |
| --- | --- |
| [`ci.yml`](../.github/workflows/ci.yml), for a full run with [`ci-full.yml`](../.github/workflows/ci-full.yml) | Frozen install, `ultracite check`, `check-types` (every package, desktop UI included), `check:hygiene` (incl. the code-quality ratchets: desktop Tauri ACL, one copy of shared server helpers, env through `ENV`, no unused dependencies), a gitleaks secret scan, `turbo run test` against a MongoDB replica set (incl. the API contract ratchets, `test:api-contract`: explicit DTOs, stable error codes, OpenAPI response coverage), the fault-injection suite (`test:chaos`, job `chaos`), the dependency audit gate (`audit:deps`), builds of server, web, docs, the desktop UI and the extension (each shipping its `THIRD_PARTY_NOTICES.txt`: `check:notices`), an Android `expo export` of the native app (Metro + Hermes bundle; its license notices must be current), an e2e subset (journeys, the `a11y` regressions, the `webperf` suite in short mode and a three-project crawl), the web first-load JS budget (`check:bundle`, job `build`), the docs-site e2e (`test:e2e:docs`), the extension e2e (`test:e2e:extension`), the native app probe (`test:e2e:native`), the Game API protocol probe in short mode (`test:probe:game`, job `game-probe`), the ops runtime checks (job `ops-smoke`: `test:ops:image`, `test:ops:maintenance`), the image builds run read-only as uid 10001 (job `docker-images`: API with the `sync-indexes` one-shot until `/readyz` 200, web with maintenance on/off, docs, the trade bot's runtime deps; a CycloneDX SBOM per image and a grype scan failing on fixable high/critical), The **`CI OK`** job aggregates all of them (docs/ops/ci.md). The game and desktop suites below run beside it in [`suites.yml`](../.github/workflows/suites.yml) ("CI suites", aggregated by **`Suites OK`**) when their paths change, so the CI run autoship reads ends with its gate jobs |
| [`suites.yml`](../.github/workflows/suites.yml) | The game and desktop suites (next two rows). On main a suite runs when one of its files differs from the last commit where it passed, so the newest run also tests the pushes whose waiting runs it replaced (`scripts/ci/replaced.ts`) |
| [`game.yml`](../.github/workflows/game.yml) | Called by `suites.yml`: plugin compile (SourceMod 1.12 from `game/vendor/lock.json`, checksummed; warnings as errors, each standalone) + lint, plugin name collisions with the kept stock SourceMod plugins (`game:collisions --stock`) and include reachability (`game:includes`), contract/doc/include drift checks, titan-api's SQLite/regression gate (`game:test`), and a short fleet soak (`game:soak:ci`: 12 servers × 6 players, exactly-once verification) |
| [`desktop-check.yml`](../.github/workflows/desktop-check.yml) / `desktop.yml` | Called by `suites.yml`: UI build, `cargo clippy` + `cargo test` (`--locked`) on Linux/Windows/macOS, `cargo deny` (RustSec advisories, licenses, sources; `apps/desktop/src-tauri/deny.toml`), the desktop UI e2e (`test:e2e:desktop`); `desktop.yml` on `desktop-v*` tags: signed installers for Windows/macOS/Linux built with a read-only token, then a separate publish job drafts the release with `latest.json`, `SHA256SUMS`, a CycloneDX SBOM and the third-party license notices (UI packages + Rust crates) |
| [`desktop-mac-later.yml`](../.github/workflows/desktop-mac-later.yml) | Every push to main, and a timer: when GitHub had no Mac machine for the Mac build of the newest launcher, starts that build in the release's run again; the run adds it to the release (`scripts/release/mac-later.ts`) |
| [`android.yml`](../.github/workflows/android.yml) | On `android-v*` tags: builds the phone app, signs it with its own key, installs it on an emulator, opens the main pages and signs a demo player in, then drafts the release ("Android app" below). By hand: the same without the key, or a check of a release that is out |
| [`site-watch.yml`](../.github/workflows/site-watch.yml) | Every 5 minutes from outside: opens an issue when the API does not answer three times in a row, or when no game server got a heartbeat through in 5 minutes, and one when the home page, Play, Market or Docs does not load; comments when it works again. Try it on another address with its `url` input (writes no issue) |
| [`failed-workflows.yml`](../.github/workflows/failed-workflows.yml) | About every hour: opens one issue for each workflow that has been red on main for 3 hours, and closes it with the run that passes. Leaves out `ci.yml`, runs by hand and cancelled runs (`scripts/ci/failed-workflows.ts`). A failed test on a game server is told at once, see below |
| [`tsc-nightly.yml`](../.github/workflows/tsc-nightly.yml) | Every night: `tsc` next to `tsrs`, the quicker port that checks every push. Fails when `tsc` finds a type error that `tsrs` did not (`scripts/ci/tsc-nightly.sh`) |
| [`launcher-packs.yml`](../.github/workflows/launcher-packs.yml) | Every day and when a list changes: fails when a file of the servers' lists (`game/server/*files*.txt`, `*.sha256`) is not in the live launcher packs, so publish the pack before you push a list (`scripts/game/launcher-pack-files.ts`) |
| [`extension-store.yml`](../.github/workflows/extension-store.yml) | By hand: the browser extension's zips for the Chrome Web Store and Firefox Add-ons, the source package Mozilla asks for (built again and compared), and the store pictures of the real popup, as artifacts. It publishes nothing ([`apps/extension/store/LISTING.md`](../apps/extension/store/LISTING.md)) |
| [`mvm-presets.yml`](../.github/workflows/mvm-presets.yml) | When the mission code changes: opens and exports every one of Valve's MvM missions, read from titan.tf, and adds each of their waves, squads and robots to another mission. The files are the game's, so they are never kept |
| [`slender-upstream.yml`](../.github/workflows/slender-upstream.yml) | Every day: reports new commits and releases of the upstream Slender Fortress in an issue, one report per new state. It merges nothing (`game/server/plugins/slender/README.md`) |

### Tests on a game server

These tests start a real TF2 server on a GitHub machine, which takes half an
hour and more with the wait in line. Push first: the tests that cover your change
start by themselves after the push. Pushes that wait are tested together, at the
newest commit. A failed test does not stop a release.

- [`plugin-tests.yml`](../.github/workflows/plugin-tests.yml) runs the plugins'
  own tests (`scripting/tests/test-*.sp`) that include a file you changed. When
  no test does, no server starts.
- The other ones, such as [`law.yml`](../.github/workflows/law.yml), start when
  a path in their file changes.

Only these wait for their test **before** the push:

- money, trades, items and saved player data: `titan-api`, `titan-economy`,
  `titan-store`, `titan-items` and the other plugins that pay or save (`SAVED`
  in `scripts/ci/server-tests.ts`);
- code that can crash a server: hooks, calls into the game and its memory, and
  every file in `gamedata/`.

Ask which tests your change needs, and when:

```bash
bun scripts/ci/server-tests.ts                # what differs here from main
bun scripts/ci/server-tests.ts <file> <file>  # these files
```

When a test fails after a push, `failed-workflows.yml` opens an issue within
minutes. It lists the changes since the last run that passed, with their issues,
so it also shows in the issue you worked on. A run that fails while that issue is
still open adds a comment with the changes since the run before. If the change is
yours, mend it with a new push: the test starts again and the issue closes after
it passes.

## Scripts

| Command | Does |
| --- | --- |
| `bun run dev` / `dev:server` / `dev:web` / `dev:native` | Development servers |
| `bun run build` | Build all apps |
| `bun run check` / `fix` | Lint + format check / apply |
| `bun run check:hygiene` | Repository hygiene gate: no committed credentials or vendored binaries, game vendor pins + plugin provenance, game plugin include reachability, SHA-pinned actions, aggregated CI check, Dependabot coverage, supply chain (trusted install scripts, release-age cooldowns, digest-pinned images, the desktop release split) (docs/ops/ci.md) |
| `bun run mcp:install` / `bun run mcp:smoke` | Install the stdio MCP servers of `.mcp.json` / `.cursor/mcp.json` from `tools/mcp`'s own lockfile (frozen, no install scripts) / check each answers an MCP `initialize` (CI job `audit`) (docs/ops/ci.md) |
| `bun run check:notices` | After the desktop UI / extension builds: each bundle ships `THIRD_PARTY_NOTICES.txt` naming its packages (`scripts/supply/notices.ts`; also `notices.ts native` / `cargo` for the Expo app and the Rust crates) (docs/ops/ci.md) |
| `bun run check:bundle` | First-load JS budget of apps/web (shared chunks, any route, static shell pages) from `.next/diagnostics/route-bundle-stats.json`; CI job `build` runs it after `next build` ([docs/TESTING.md](TESTING.md#9-web-performance--bun-run-teste2ewebperf-check-bundle)) |
| `bun run check:bundle` | First-load JS budget of apps/web (shared chunks, any route, static shell pages) from `.next/diagnostics/route-bundle-stats.json`; CI job `build` runs it after `next build` ([docs/TESTING.md](TESTING.md#9-web-performance--bun-run-teste2ewebperf-checkbundle)) |
| `bun run audit:deps` | Dependency audit gate: `bun audit` against `.github/audit-allowlist.txt` (owner + expiry per entry; expired entries fail), trade-bot runtime moderates as warnings |
| `bun run check:logs <events.jsonl>` | Audit evlog wide events for PII that survived redaction (run automatically on the API's output by `test:e2e`) |
| `bun run check-types` | Type-check all packages |
| `bun run test` | All test suites |
| `bun run test:admin` | Staff console regressions (`apps/server/src/routes/admin`): every staff mutation requires an Idempotency-Key, website unban lifts in-game bans, the banned page's token + appeal, Discord announcements, Challenge Factory caps, type-scoped order actions, specific audit entries ([docs/staff-roles.md](staff-roles.md)); part of `bun run test` |
| `bun run test:chaos` | Fault-injection suites (lost commit acks, failing idempotency settle, transient DB errors) against a private replica set with MongoDB fail points ([docs/TESTING.md](TESTING.md)) |
| `bun run test:e2e` | Playwright crawl + journeys against production builds, then the log audit of the API's wide events ([docs/TESTING.md](TESTING.md)) |
| `bun run test:observability` | Request ids, wide event context, redaction, staff audit coverage, webhook/Polar failure events |
| `bun run test:e2e:docs` | Playwright checks of the docs site against a production build (no database) |
| `bun run test:e2e:native` | Expo app (web target) runtime probe against a seeded API ([apps/web/e2e/native](../apps/web/e2e/native/README.md)) |
| `bun run test:e2e:desktop` | Desktop UI in Chromium against the in-memory mock backend |
| `bun run test:e2e:extension` | Built extension in Chromium against a stub site API |
| `bun run test:e2e:a11y` | Accessibility regressions (Playwright project `a11y`, `apps/web/e2e/a11y`): focus-ring contrast and visible focus, dialogs at 400% zoom, focus kept or moved on purpose after actions, polite announcements, labelled fields, charts, sticky-header focus, landmarks, reduced motion, headings, reflow at 320 px; CI runs it in the e2e job. Static guards: `apps/web/src/lib/a11y-guards.test.ts`, `packages/ui/src/styles/focus-ring.test.ts` ([docs/TESTING.md](TESTING.md#3-playwright--bun-run-teste2e)) |
| `bun run test:e2e:webperf` | Web performance regressions (Playwright project `webperf`): CLS ≤ 0.1 at phone width with 4x CPU, server-rendered first data, the phone drawer's interaction cost, API calls per page render; CI runs it in the e2e job with `E2E_WEBPERF_RUNS=1` ([docs/TESTING.md](TESTING.md#9-web-performance--bun-run-teste2ewebperf-check-bundle)) |
| `bun run test:probe:game` | Game API v1 protocol probe: fuzzes `/api/game/v1` on a spawned production-mode API and its own test database ([docs/TESTING.md](TESTING.md#5-game-api-protocol-probe--bun-run-testprobegame)) |
| `bun run db:seed:demo` | Seed a demo database through the real API |
| `bun run test:e2e:webperf` | Web performance regressions (Playwright project `webperf`): CLS ≤ 0.1 at phone width with 4x CPU, server-rendered first data, the phone drawer's interaction cost, API calls per page render; CI runs it in the e2e job with `E2E_WEBPERF_RUNS=1` ([docs/TESTING.md](TESTING.md#9-web-performance--bun-run-teste2ewebperf-checkbundle)) |
| `bun run test:probe:game` | Game API v1 protocol probe: fuzzes `/api/game/v1` on a spawned production-mode API and its own test database ([docs/TESTING.md](TESTING.md#5-game-api-protocol-probe--bun-run-testprobegame)) |
| `bun run db:seed:demo` | Seed a demo database through the real API |
| `bun run game:compile` | Compile the SourceMod plugins (`game:gen-docs` / `game:gen-sp` regenerate the contract docs and includes) |
| `bun run game:test` | titan-api gate: its SQL against the real local schema (bun:sqlite) and pins for the r4 plugin fixes |
| `bun run game:soak` | Fleet soak of the game pipeline (real API process + Mongo proxy + plugin model, faults, exact verification; `-- --servers 24 --players 32 --minutes 30 --scenario full`); `game:soak:ci` is the short CI mode |
| `bun run env:generate` | Regenerate `src/env.ts` from each `.env.schema` |
| `bun run db:sync-indexes` | Sync MongoDB indexes (run on every deploy; prints the target host/db) |
| `bun run game:deps` | Every required extension/library of the listed plugins is in the pinned runtime (also in `check:hygiene`) |
| `bun run game:collisions` | One owner per command/convar/native/library name across the Titan plugins, the Hub plugins `setup.sh` builds, the live snapshot (`docs/game/live-commands/third-party.md`), the enabled vendored `.smx` and (`--stock <SM scripting dir>`) the stock plugins a server keeps (`game/vendor/stock-plugins.json`); overlaps only via `game/collisions.allow.json` (also in `game:test`; CI `game` adds `--stock`) |
| `bun run game:includes` | Every file under `scripting/include` is reached by a listed plugin in compile.sh's include order (unused ones live in `scripting/legacy/include`; also in `check:hygiene`) |
| `bun run test:ops:image` / `test:ops:maintenance` | Runtime checks of the API image layout and of maintenance mode on a standalone web build |
| `bun scripts/ci/check-times.ts [<day>]` | How long trials and game server tests waited in the last 24 hours or on a UTC day, and how often `ci.yml` was red on main, as Markdown. Needs `GH_TOKEN`; about 16 requests |
| `bun run smoke:prod -- --base <url>` | Signed-out, read-only smoke of a deployed origin (cutover §4, after deploys) |

There are no git hooks; run `bun run check`, `bun run check-types` and
`bun run check:hygiene` before pushing (CI enforces all three, plus a gitleaks
scan: docs/ops/secret-scanning.md). Security
reports and secret rotation: [SECURITY.md](../SECURITY.md).

## UI

Shared shadcn/ui primitives live in `packages/ui` (style `base-nova`, Base UI
`render` prop instead of `asChild`); tokens in
`packages/ui/src/styles/globals.css`. Add primitives with
`cd packages/ui && bunx shadcn@latest add <name>` and import them as
`@hype/ui/components/<name>`.

## Version numbers

Titan has one version, `major.minor.patch.release`, on the site, the plugins, `!version` and the admin Builds page. It is the newest plugin release (`plugins-v<version>`), numbered by `game/scripts/release_version.py`; nobody types it in.

- **Minor** goes up on the first release with a new feature in a week (Monday to Sunday, UTC), and patch goes back to 0. A new feature is a commit that starts with "Add", "New" or "feat:", also after an area ("MvM: add ...").
- **Patch** goes up on the first release of a day when minor did not.
- **Release** counts every release and never resets.
- **Major** is raised by hand: `START` in that script.

The Titan Launcher, the phone app and the extension keep their own numbers (below).

## Native releases

### Android app on GitHub

Players download the Android app as an `.apk` from this repository's releases
([`android.yml`](../.github/workflows/android.yml), #3077). To release:

1. Raise `expo.version` in `apps/native/app.json` and write
   `apps/native/release-notes/<version>.md`.
2. Try it without the key: `gh workflow run android.yml --ref main`.
3. Tag the commit on main: `git push origin <commit>:refs/tags/android-v<version>`.
   Only admins can make these tags.
4. Look at the pictures of the job `check`, then publish the draft with
   `gh release edit android-v<version> --draft=false --latest=false`. It must
   never be "Latest": the launcher's download uses that mark.
5. Change the version in `apps/web/src/components/downloads/catalogue.ts`.

Every version is signed with the same key, because Android refuses an update
with another one. It is in the environment `android-release`, with a copy
outside GitHub; never make a new one. `scripts/release/android/certificate.sha256`
is its public fingerprint, and a file with another one is not released.

Push notifications (#6347) need two settings of this repository. With neither,
the app is built without push; with only one the build stops.

- Variable `EAS_PROJECT_ID`: the id of the project on expo.dev.
- Secret `GOOGLE_SERVICES_BASE64`: `google-services.json` of a Firebase project
  with the Android app `tf.titan.hype`. Every APK holds this file; as a secret
  its API key stays out of the public build log:
  `base64 -w0 google-services.json | gh secret set GOOGLE_SERVICES_BASE64`.

Firebase's service account key goes only into the Expo project (Credentials,
Android, FCM V1), never into this repository.

### Stores (not in use)

`apps/native` builds with EAS (`apps/native/eas.json`: `development`
dev client, `preview` internal, `production` store builds with remote
versioning). Bundle id / package: `tf.titan.hype` (`app.json`; final before
the first store upload). One-time setup, from `apps/native`:

```bash
bunx eas-cli login
bunx eas-cli init            # creates the EAS project; note its id
```

Set the id as `EAS_PROJECT_ID` for every build (an EAS environment variable
for cloud builds, your shell for `expo run:*`): `app.config.ts` writes it to
`expo.extra.eas.projectId`, which push registration requires (`lib/push.ts`
reports push as unsupported without it). `preview` and `production` builds
also need `EXPO_PUBLIC_SERVER_URL` and `EXPO_PUBLIC_SITE_URL` as EAS
environment variables (https for production): `apps/native/.env` is
gitignored and never uploaded, and `app.config.ts` refuses those profiles
without them rather than shipping a build that talks to localhost. Then `bunx eas-cli build --profile
production --platform all` and `bunx eas-cli submit`. The server sends push
with `EXPO_ACCESS_TOKEN` from the same Expo account.

Before the first store upload (and when the brand changes), check the app's
identity: `bun test lib/app-identity.test.ts` in `apps/native` guards it:

- Display name `titan.tf` (`expo.name`), icon `assets/images/icon.png`
  (1024², opaque), Android adaptive layers (`android-icon-foreground` /
  `-background` / `-monochrome`, background colour `#000000`), splash
  `splash-icon.png` with the dark variant `splash-icon-dark.png`, and the
  white-on-transparent Android status-bar icon `notification-icon.png`
  (`expo-notifications` plugin `icon`). The images are drawn from the
  titan.tf mark (`apps/desktop/src-tauri/icons/source.png`).
- Store listings for the "update required" notice: `EXPO_PUBLIC_IOS_STORE_URL`
  (no button on iOS without it) and optionally `EXPO_PUBLIC_ANDROID_STORE_URL`
  (default: the Play page of `tf.titan.hype`), as EAS environment variables.
- Universal Links / App Links (https site links opening the app) are not set
  up yet: they need `ios.associatedDomains`, Android `intentFilters` with
  `autoVerify`, and `apple-app-site-association` / `assetlinks.json` on the
  site with the Apple team id and the release signing certificate.

Keep the Expo SDK packages on the patch versions the SDK expects:
`cd apps/native && bunx expo install --check` (`--fix` updates them).

## Deploy

| Piece | Where |
| --- | --- |
| API image (Bun, `dist/` + production deps, `bun dist/sync-indexes.mjs` one-shot) | [`apps/server/Dockerfile`](../apps/server/Dockerfile) |
| Web image (Next standalone; **build per environment**) | [`apps/web/Dockerfile`](../apps/web/Dockerfile) |
| Docs image (Next standalone; build per environment) | [`apps/fumadocs/Dockerfile`](../apps/fumadocs/Dockerfile) |
| Trade bot image + compose | [`apps/trade-bot/Dockerfile`](../apps/trade-bot/Dockerfile), [`docker-compose.example.yml`](../apps/trade-bot/docker-compose.example.yml) |
| Whole stack: replica-set Mongo, index sync, 1 scheduler + N API replicas, web, docs, trade bot, Caddy edge | [`docker-compose.prod-example.yml`](../docker-compose.prod-example.yml), [`docker/Caddyfile.example`](../docker/Caddyfile.example) (behind Cloudflare: [`Caddyfile.cloudflare.example`](../docker/Caddyfile.cloudflare.example)) |
| Secrets as files (`NAME_FILE=/run/secrets/x` → `NAME`) | [`docker/env-from-files.sh`](../docker/env-from-files.sh) (entrypoint of the API and web images) |
| Legacy import day (maintenance, import, verify, DNS, rollback) | `docs/ops/cutover.md` |
| Game servers: register + token, install/update the titan-* plugins, `api.cfg`, convars, first boot, rollback | `docs/ops/game-servers.md` ([convars](game/CONVARS.md), [staff commands](ops/staff-commands.md)) |
| Logs (OTLP drain), `/metrics`, health checks and alert rules | `docs/ops/monitoring.md` |
| Backups, restore, restore drill | `docs/ops/backup.md` |

Health endpoints: API `GET /livez` / `GET /readyz` / `GET /healthz` (JSON checks), web `GET /healthz` / `GET /readyz`,
docs `GET /`, trade bot `GET /healthz` (port 8080). Each image declares a `HEALTHCHECK`
(API: `/readyz`, web: `/healthz`).

Images build from the repository root (`docker build -f apps/<app>/Dockerfile .`).
Web and docs inline their URLs at build time (`SERVER_URL`, `ASSET_ORIGIN`,
`NEXT_PUBLIC_*`, and every non-sensitive web variable such as
`TRUSTED_PROXY_HOPS`/`CLIENT_IP_HEADER`), so build one image per environment;
a staging image cannot be promoted to production. `next build` with
`NEXT_OUTPUT=standalone` produces the self-contained server the images use;
plain `next start` keeps working without it.

## Production checklist

- **Run every varlock app from the directory that holds its `.env.schema`.** varlock only reads env vars that the schema in the working directory declares: the server started from elsewhere ignores the real environment and crashes at boot (`ENV.BETTER_AUTH_URL` undefined). The images set `WORKDIR /app/apps/server` (or `apps/web`) next to the copied schema; `.dockerignore` keeps `**/.env.schema` and drops `.env` / `.env.*`. Next apps read their schema at build time too.
- Run the server with `NODE_ENV=production` (`bun run start` sets it). The server refuses to boot when `BETTER_AUTH_URL` is https and `NODE_ENV` is not `production`.
- Run `bun run db:sync-indexes` on every deploy (production disables mongoose `autoIndex`; the server refuses to start when a declared unique index is missing). `DATABASE_URL` must be a replica set.
- Topology: edge proxy → web (`next start` / standalone) → `/api` rewrite → API. The Hono port must only be reachable from the web tier: in production the API binds `127.0.0.1` unless `HOST` is set (containers set `HOST=0.0.0.0` and must not publish the port).
- Set `CLIENT_IP_HEADER` (a header the edge **overwrites**, e.g. `cf-connecting-ip`, `x-real-ip`) or `TRUSTED_PROXY_HOPS` (proxies in front of the web app that **append** to `X-Forwarded-For`; `0` = none) explicitly, with the same values for `apps/server` and `apps/web`. The server refuses to boot in production when neither is set: a wrong default lets clients choose the IP that by-IP rate limits and session records use. Behind Cloudflare's proxy, run the edge with [`docker/Caddyfile.cloudflare.example`](../docker/Caddyfile.cloudflare.example): it accepts `CF-Connecting-IP` only from Cloudflare's addresses and still hands the app `X-Real-IP`, so `CLIENT_IP_HEADER=x-real-ip` stays (set `cf-connecting-ip` directly only when the origin's 80/443 are firewalled to Cloudflare).
- `JOBS_ENABLED=true` on exactly one API instance (the scheduler) and `false` on every request-serving replica. The Mongo job lock prevents double runs, but one scheduler keeps load predictable.
- `PUBLIC_SITE_URL` (server) = the public web origin used in Discord embeds, RSS and notification links (defaults to `BETTER_AUTH_URL`).
- Polar: `POLAR_ACCESS_TOKEN`, `POLAR_SERVER=production`, the `POLAR_PRODUCT_*` ids, and a webhook endpoint `https://<site>/api/auth/polar/webhooks` whose signing secret is `POLAR_WEBHOOK_SECRET`. Endpoint: format `raw`, API version `2026-10`, events `order.paid`, `order.refunded`, `subscription.active`, `subscription.canceled`, `subscription.updated`, `subscription.revoked`. Titan+ is one product with a fixed monthly price; /plus shows the price that is set on it. Leave `POLAR_PRODUCT_GIFTCARD`, `POLAR_PRODUCT_EXP_PACK`, `POLAR_PRODUCT_GEMS` and `POLAR_PRODUCT_EXCHANGE` empty to keep those card payments off. `POLAR_PRODUCT_GEMS` is one one-time product with a fixed price and the metadata field `gems` (how many gems the pack has); the Bank shows both from the product. Polar sends no refund event for a lost chargeback: with `POLAR_TAKE_BACK_LOST_DISPUTES=true` (default `false`) an hourly job reads the lost disputes and takes back what those orders granted, for every card product and all past disputes too; the token then needs the scope `disputes:read`. The whole path (Titan+: pay, renew, fail, cancel, refund; a gem pack: pay, refund) runs against Polar's sandbox with `.github/workflows/polar-sandbox.yml`.
- Secrets: env vars, or `NAME_FILE` paths (Docker/Kubernetes secrets) through the images' `env-from-files` entrypoint.
- `SERVER_URL` is baked into the web build (the `/api` rewrite); set it at build time.
- Maintenance: `MAINTENANCE_MODE=true` on the web container (read from the running process at request time, not baked into the build, so a restart applies it) answers every page with the maintenance page and 503 + `Retry-After`, and `/api/*` with 503 `MAINTENANCE`, except for `MAINTENANCE_ALLOW_IPS`. Used by the cutover and restore runbooks; `bun run test:ops:maintenance` checks it on a standalone build.
- API down (automatic, no switch): when the web cannot reach the API, pages answer 503 with "titan.tf is updating." (or "titan.tf is importing data." when Infra set a planned stop) instead of "Something went wrong (ref N)", and come back by themselves. How it works and how Infra sets the planned stop (a JSON status file, no restart): production.md, "API down".
- Observability: set `OTEL_EXPORTER_OTLP_ENDPOINT` (API and web) to ship every wide event to a collector, scrape `GET /metrics` on the API port from inside the network (optionally `METRICS_TOKEN`), and alert on the rules in docs/ops/monitoring.md. Without a drain, logs live only in the containers' capped `json-file` stdout.
- MongoDB in the compose example runs with auth (`--keyFile`, root password secret); the API connects as the least-privilege `hype_app` user through `DATABASE_URL_FILE`, backups use `backup`/`restore` (`docker/mongo-init/01-users.js`). It is published on `127.0.0.1:27017` only, for the host-side import and backups (`directConnection=true`).
- Backups: continuous/PITR or nightly `mongodump --oplog` from a secondary, encrypted off-site, quarterly restore drill (docs/ops/backup.md).
- Legacy art: upload only `assets/images/` and `assets/skins/` from the legacy site (css/js/data/downloads/examples are not used), and with each new `items/<path>` picture its WebP copies `items-256/<path>.webp` and `items-512/<path>.webp` (at most that many pixels wide, never enlarged, none for a GIF), to a bucket with `Cache-Control: public, max-age=31536000, immutable`, and set `ASSET_ORIGIN` for the web app. `/assets/*` is an external rewrite, so **Next proxies every image byte** unless a CDN caches it: put a CDN rule in front of the web origin that caches `/assets/*` (honouring the bucket's `Cache-Control`). Without `ASSET_ORIGIN`/`ASSETS_DIR`, `/assets/*` returns 404 (item tiles fall back to a placeholder). Smoke check after deploy: `curl -sI https://<site>/assets/images/items/sandvich.png` returns `200` with a long `max-age`. In development set `ASSETS_DIR` to a local copy instead.
- Use a separate secret per integration: `JOBS_SECRET`, `CI_PATCH_SECRET`, `SUPPORT_RSS_TOKEN`, `DISCORD_API_KEY` (≥32 chars each).
- API changes must stay backwards compatible for installed app/extension builds (see "Compatibility" in `apps/fumadocs/content/docs/api/index.mdx`); raise `MIN_CLIENT_VERSIONS` in `packages/contracts/src/client.ts` only after the deprecation window.
- API reference: `/api/docs` (every route, OpenAPI at `/api/openapi.json`) and the public reference on the docs site under `/docs/api`, built from `apps/fumadocs/openapi.json` (`bun run openapi:export` in `apps/server` refreshes it).
- Probes: API `GET /livez` (process up), `GET /readyz` (503 while booting, draining, when MongoDB does not answer `hello` within 1 s, or when it is not a writable replica-set primary (game events and the ledger need transactions, the game rev watcher change streams)) and `GET /healthz` (the same verdict as JSON per check, plus the game rev watcher: `running` / `unavailable` → `degraded`, never 503 / `disabled` on replicas with `GAME_REV_WATCHER=false`, and `jobs.overdue`: jobs whose last success is older than 3 × their schedule → `degraded`); web `GET /healthz` and `GET /readyz` (ready when the API is). Point load-balancer health checks at `/readyz`.
- Deploys: the server drains on SIGTERM/SIGINT: it still serves for 3 s while every answer closes its connection, so the web proxy sends nothing more on one that is about to close (#2355), then `/readyz` turns 503, in-flight requests finish (25 s deadline, under the usual 30 s grace period), running jobs (the game API's included) are aborted and their locks released, the game rev watcher's change stream closes, then it exits 0. Idle keep-alive sockets stay open 120 s, longer than the web proxy's keep-alive. The web and docs servers keep idle sockets 130 s (`next start --keepAliveTimeout 130000`, `KEEP_ALIVE_TIMEOUT` in the standalone images), longer than the edge proxy's idle timeout (Caddy: 2 min; keep the load balancer's below that), so the proxy never reuses a socket Next is closing.
- Live updates: `GET /api/live` is a long response (Server-Sent Events) through the whole chain, Cloudflare, then the edge proxy, then web (the `/api` rewrite), then an API replica. It sends `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`, and a comment line every 15 s. No proxy in the chain may buffer or compress it or close it while it is idle for less than a minute; check with `curl -N https://<site>/api/live` (the `ready` event arrives at once, then `: hb` every 15 s). The API must see the client's address (`CLIENT_IP_HEADER` / `TRUSTED_PROXY_HOPS`), or every visitor shares the 30 streams of the proxy's address. `LIVE_STREAM=true` on the API replicas, `false` on the scheduler (the compose example sets it per service); the kill switch is `LIVE_STREAM=false` and a restart (404, clients poll). On a deploy the replica ends its streams first, so the drain does not wait for them.
- Game API: game servers reach `https://<site>/api/game/v1` through the edge, so `GAME_API_ALLOW_HTTP` stays `false`; `GAME_REV_WATCHER=true` on the scheduler only (the compose example sets it per service). Server tokens are issued and rotated in the server registry (`/admin/servers`); `/admin/servers/game-api` shows installs, sessions and events.
- Trade bot: the API's `TRADEBOT_API_TOKEN_SHA256` is the sha256 of the bot's `BOT_API_TOKEN` and `TRADEBOT_HMAC_SECRET` equals its `BOT_HMAC_SECRET` (the compose example shares the bot's secret file); `TRADEBOT_ENABLED=true` plus the bot's trade URL and SteamID turn key payments on.
- Jobs: the scheduler runs one cron slot once across replicas (Mongo lock + per-slot claim). Run it on one or two replicas only: set `JOBS_ENABLED=false` on the others.
- Job failures go to the staff tickets channel (`DISCORD_FEED_CHANNELS`, else `SUPPORT_DISCORD_WEBHOOK_URL`), once a day per job and problem, in plain words without the raw error; a failed run only when the job has not worked for 90 minutes (#2247). A job that was due and has not finished since, without an error (it did not start, hangs or is cut off by each release), is told by the job `late-jobs` (#2420): two intervals after it was due, at least 90 minutes and at most 6 hours. With `JOBS_ALERT_WEBHOOK_URL` (a Discord webhook for ops) they go there as well, with the raw error: a failed run posts there once per job per hour across all replicas and restarts (claimed on the job's `JobRun`), and again after the job has succeeded in between; jobs raise their own alerts the same way with `ctx.alert` (stuck trade-bot key orders). Every run is a structured event (`action: "job.run"` with duration and result, or `action: "job.failed"` with the error) to alert on in your log platform; `GET /api/jobs` (admin) shows each job's last status, last success, duration, error and `overdue` flag.
- Staff on Discord: bans, strikes, skipped ban checks and staff item grants go to `staff-log`, the staff announcement page (`/admin/discord`) to `news`, `rules` and `updates`. Each is a name in `DISCORD_FEED_CHANNELS` (posted by the titan.tf bot), else a webhook (`GAME_ADMIN_DISCORD_WEBHOOK`, `DISCORD_WEBHOOK_NEWS`, `_RULES`, `_UPDATES`), which is also used when Discord refuses the bot. With neither it is off. Give `staff-log` a staff-only channel of its own.
- Game server alerts: the job `game-server-watch` tells staff in the tickets channel (`DISCORD_FEED_CHANNELS`, else `SUPPORT_DISCORD_WEBHOOK_URL`) when a game server misses `SERVER_ALERT_MISSED_HEARTBEATS` heartbeats (3), restarts without a planned stop, uses `SERVER_ALERT_ENTITY_PERCENT` of its entity limit (90), or has more players than the number set in Admin → Servers → Config or Edit server (#409): docs/game/SERVER-STATUS.md "Alerts".

## Dependency audit

CI runs `bun run audit:deps` (job "Lint & audit", `scripts/supply/audit-gate.ts` over `bun audit --json`); every accepted high/critical advisory is listed in `.github/audit-allowlist.txt` with an owner, an expiry (at most a year out) and its reason, and anything new, or an expired entry, fails the build. Moderate/low advisories in the trade bot's production dependency closure are printed as warnings. The Rust tree of the desktop app has its own gate (`cargo deny`, desktop-check.yml). Root `overrides` move the trade bot's `steam-user` → `steam-appticket` to 2.0.1 (protobufjs 7 instead of 6), `steamcommunity` → `request` to the maintained fork `@cypress/request` 4.0.1 (tough-cookie 5, form-data 4), `steamcommunity` → `cheerio` to 1.2.0 (its `parse5` to 8.1.1) and `adm-zip` to ≥0.6.1; `plist` 5.1.2 is for Expo's `xcode` → `simple-plist`. `apps/trade-bot/test/runtime-deps.test.ts` pins the resolved versions and smoke-tests the calls those libraries make (cookie jar, form/JSON posts and redirects against a local HTTP server, app-ticket parsing), and the `docker-images` job asserts the same versions inside the trade-bot image. Drop an override once `steamcommunity` / `steam-user` widen their ranges.

Remaining advisories:

- **Trade-bot runtime** (`apps/trade-bot`): `image-size` (via `steamcommunity`, ICNS parser loop) only sizes our own avatar uploads; `domutils` 3 (via `cheerio`, no fixed 3.x release) parses only Steam's own pages.
- **Build/dev tooling** (not shipped): `braces` via `micromatch`, `postcss-selector-parser` via `shadcn` / `@tailwindcss/typography`, `@expo/cli`'s own `zod@3.25.76`.

Re-check with `bun run audit:deps` when Dependabot proposes updates, and drop allowlist lines once an upgrade fixes them (the gate warns about stale ones).
