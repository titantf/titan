# Native app runtime probe (Expo web target)

Runs `apps/native` in Chromium through its web target against a local API
with seeded demo data, signed in with `test:session` cookies (on web the app
uses the browser's cookie jar where native uses SecureStore). Covers: every
tab and stack screen renders seeded data without runtime errors or failed API
calls, the key mutations (claim daily, RSVP, favourite server, list item,
accept trade) send an `Idempotency-Key` and a retried attempt reuses it, a new
forum thread, a comment, an answer and a notification's link to it work, the
persisted offline cache and paused mutations are cleared when another account
signs in, sign-out clears the cache and its owner, and one regression check
per r3 finding (`native findings`: pull-to-refresh lists mount, item images
under `/assets/`, automatic dailies have no claim button, the inventory
header, favourites cannot be listed, confirm dialogs run/cancel on web) and
per r5 finding (`r5 native findings`: an uncached screen opened offline says
"You're offline" and loads on reconnect, a mutation queued offline is
announced and sent on reconnect, every visible focusable element has a role
and a name, thread comments / the forum feed / the inventory page through the
query cache, the theme choice survives a reload, a crashing screen offers
"Go home", no local-reminder button on web). The web export loads each
route's code on demand, so offline checks open a route once while online.

The build itself (`expo export`) loads `metro.config.js` the way every
platform build does; `apps/native/lib/metro-config.test.ts` checks the same
in the unit tests.

Not covered by the web target: SecureStore, push, haptics, the Android/iOS
native views. `Platform.OS === "web"` branches differ from native ones.

## Run

```sh
bun run test:e2e:native                       # build + seed + API + serve + probe
bun run test:e2e:native -- --grep "native findings"   # args → playwright test
bun run test:e2e:native -- --skip-build       # reuse the export (NATIVE_E2E_DIST)
bun run test:e2e:native -- --keep             # keep the database
```

`scripts/e2e-native.ts` reseeds `NATIVE_E2E_DATABASE_URL` (default
`hype_e2e_native`, dropped afterwards), starts the API from source on
`:3300` with `HYPE_TEST_SESSIONS=true`, builds the static web export with
`build.sh` (`EXPO_PUBLIC_SERVER_URL=http://localhost:3300`), serves it on
`:3302` with `serve.ts` and runs `playwright.config.ts` here. The site origin
(`EXPO_PUBLIC_SITE_URL`, `:3301`) is not served: item art and avatars fail to
load, which the probe ignores.

Env: `NATIVE_E2E_DATABASE_URL`, `NATIVE_E2E_API_PORT`, `NATIVE_E2E_WEB_PORT`,
`NATIVE_E2E_DIST`, `NATIVE_PROBE_OUT` (Playwright results dir),
`E2E_CHROMIUM`. CI: job `native-e2e` in `.github/workflows/ci-full.yml`.

By hand: `apps/web/e2e/native/build.sh <out>`, `bun apps/web/e2e/native/serve.ts
<out> 3302`, then `cd apps/web && NATIVE_API_URL=… DATABASE_URL=… bunx
playwright test -c e2e/native/playwright.config.ts` (sessions are minted with
`apps/server`'s `test:session` against `DATABASE_URL`).
