# Hype trade bot

Steam bot that accepts **TF2 Mann Co. Supply Crate Keys** as payment for
**Titan+**, or (donations mode) every item anyone gives it. It only ever
*receives* items: it never gives items, never sends offers, and in payments
mode declines anything it can't fully check.

```
user ──/plus → Keys tab──► POST /api/tradebot/orders  → order {code HYPE-XXXX-XXXX, keysRequired, expiresAt}
user ──Steam trade offer (keys + code in message)──► bot account
bot  ──newOffer / 30 s poll──► validate ─► backend match/claim ─► accept ─► Accepted + trade Complete ─► backend fulfil
backend (one transaction): order fulfilled + KeyPayment ledger + PaymentOrder + Titan+ grant + notification
bot  ──daily for 30 days──► trade status re-check ─► rollback? backend reverses the payment
```

| Part | Where |
|---|---|
| Bot service | `apps/trade-bot` (this folder) |
| Backend API | `apps/server/src/routes/tradebot.ts`, `apps/server/src/services/tradebot/*` |
| Models | `packages/db/src/models/tradebot.ts` (`KeyPaymentOrder`, `KeyPayment`, `KeyTradeOffer`, `TradeBotNonce`) |
| Titan+ grant | `grantPlusPurchase` in `apps/server/src/services/commerce/polar.ts` (same function as Polar) |
| Web | `/plus` → Keys tab (`apps/web/src/components/tradebot/key-payment/`), admin `/admin/commerce/key-payments` (`apps/web/src/components/tradebot/admin/`) |
| Expiry job | `tradebot-expire-orders` (every 5 min, `apps/server/src/jobs/pkg-tradebot.ts`; also warns about stuck accepted orders) |

## Modes

| `TRADEBOT_MODE` | What it does | Backend |
|---|---|---|
| `payments` (default) | Titan+ key payments, checked as below | required (lease, match, fulfil) |
| `donations` | accepts **every** received offer in which the bot gives nothing and gets at least one item: from anyone, any items, any game, no code needed | none |

In `donations` mode an offer that asks the bot for any item is **declined**
(and `SteamBot.accept` refuses it as a last line of defence), an empty offer is
declined, offers sent from the bot account are a compromise signal (see the
runbook), and a confirmation request is never confirmed (alert
`offer.donation_needs_confirmation`). Each accepted donation is an audit line
`offer.donation_accepted` with the partner, the item count and up to 20 item
names. A failed accept is retried on a later poll (after a minute); Steam's
"error but it went through" responses count as accepted.

### Playing status

In both modes the bot goes Online and shows as playing `PLAYING_APP_ID` (440,
Team Fortress 2) after every logon (restart, reconnect, Steam update), and
re-sends it every 10 minutes. It never kicks another session: while the same
account plays a game elsewhere (e.g. a desktop client), Steam blocks the bot's
game and the profile shows the other session; the bot takes over as soon as
that session stops playing. Starting a game on the desktop client while the
bot plays makes Steam ask that client whether to take over.

## How an offer is checked (payments mode)

For every incoming offer (`newOffer` event plus the poll sweep of active offers), in order:

1. **Ignore** offers sent by the bot and offers that are not `Active`.
2. **Already processed?** The backend stores every decided offer id
   (`key_trade_offers`). Declined/released offers are never accepted again;
   a `claimed` offer (bot crashed mid-way) resumes at the accept step.
3. **Decline** if `itemsToGive` is not empty (no gifts, counter-offers or "trade
   me your items" offers), or it is a real-time trade, or it contains no items,
   or any item is outside appid `440` / contextid `2` (known from the offer
   itself, no descriptions needed).
4. Item identity comes **only from Steam's asset descriptions** loaded by
   `steam-tradeoffer-manager` (`language: "en"`), never from the message:
   every item must have `market_hash_name` exactly `Mann Co. Supply Crate Key`,
   amount 1, `tradable` and `marketable`, **no "( Not Usable in Crafting )"
   line** (uncraftable keys share the name and are worth less) and, when Steam
   sends `app_data`, def_index `5021` / quality `6`. Missing descriptions or a
   glitched offer → **retry later** (never accept); still missing 30 minutes
   after the offer was created → declined `DESCRIPTIONS_UNAVAILABLE`.
5. The message must contain an order code (`HYPE-XXXX-XXXX`, case/spaces tolerated).
6. **Backend match** (`partner` SteamID64 + code): order must be pending,
   unexpired (2 min grace) and belong to the offer's partner.
7. **Exact count** — over- and under-payment are declined (no partial
   refunds, no disputes).
8. **Escrow** — `getUserDetails()`: if either side has `escrowDays > 0`, decline
   (or `ESCROW_POLICY=hold`: the order is **held** for this offer, the offer is
   left open for staff, see the runbook).
9. **Claim** the order for this offer at the backend (persists the processed
   id *before* accepting; one offer per order, one order per offer).
10. **Accept.** The bot never confirms anything (it has no `identity_secret`):
    if Steam asks for a mobile confirmation, the offer is cancelled, the order
    released (`CONFIRMATION_REQUIRED`) and an alert raised.
11. Wait for `Accepted` **and** for the exchange behind it
    (`GetTradeStatus`) to be `Complete`. An accepted offer is not payment:
    its trade can still fail or roll back. `Init/PreCommitted/Committed` →
    keep waiting (reconcile later); `Failed`, `Rollback*`, `EscrowRollback`,
    support rollbacks, offer `Invalid*/Canceled*/Declined` → order **released**.
12. **Fulfil** (`POST /bot/fulfil`) with the **received** items' new asset ids,
    which must be exactly `keysRequired` keys (same checks as step 4), plus the
    trade id and status. The backend only accepts status `Complete`, never an
    asset id that already paid, and at most `TRADEBOT_MAX_FULFILS_PER_HOUR`
    bot fulfils per hour. Retried with exponential backoff + jitter; if the
    backend stays down the **reconciliation loop** (startup + every
    `RECONCILE_INTERVAL_MS`) finishes it later.
13. **Verify** (`GET/POST /bot/payments/verify`): every fulfilled trade is
    re-checked about daily for 30 days. A rollback (Steam Support, failed
    commit) makes the backend reverse the payment: refund flag, Titan+
    removed, donation removed, payer notified and blocked from key payments.

Declines are recorded at the backend first (audit + user notification with the
reason: the backend finds the payer's order by the matched order, the code in
the message, or the partner's open order), then declined on Steam.

## Secrets & Steam Guard

The bot account must have the **Steam Mobile Authenticator** (keep the maFile,
`shared_secret`, `identity_secret` and the revocation code **offline**, in a
password manager / vault). The running bot only *receives* items, so it needs
**none of them**:

- **Token-only mode (recommended):** run `bun run login` once (on a trusted
  machine, or `docker compose run --rm -it trade-bot bun run login`). It
  prompts for the password and a Steam Guard code, stores only the refresh
  token in `DATA_DIR` (0600) and exits. The host then holds no password, no
  `shared_secret`, no `identity_secret`: a full compromise of the bot can
  log in, but cannot confirm any outgoing trade or market listing. If Steam
  rejects the token the bot **stops** (non-zero exit, alert) instead of
  falling back to a password; run `bun run login` again.
- **No terminal, or no mobile code:** `bun run login:session` (steam-session,
  SteamClient platform) reads the password from `STEAM_PASSWORD_FILE`, prints
  the Steam Guard types Steam offers and then, for up to 10 minutes, waits for
  the sign-in to be **approved in the Steam mobile app**, or for a code (email
  or mobile) written to `STEAM_GUARD_CODE_FILE` (read once, then deleted), or
  uses `STEAM_SHARED_SECRET(_FILE)` when set. It stores only the refresh
  token; remove the password file afterwards.
- Legacy fallback: `STEAM_PASSWORD` + `STEAM_SHARED_SECRET` (both or neither)
  let the bot re-login by itself. The bot warns at start; prefer token-only.
- `STEAM_IDENTITY_SECRET` is no longer read (a leftover value only produces a
  warning): the bot never confirms anything.

| maFile field | where |
|---|---|
| `account_name` | `STEAM_ACCOUNT_NAME` |
| `Session.SteamID` | `BOT_STEAM_ID` (**required**: the bot stops on any other account) |
| `shared_secret`, `identity_secret`, revocation code | offline only |

Never commit secrets: only `.env.example` lives in git (`.gitignore` blocks
`.env*`, `data/`, `secrets/`, `*.maFile`).

Every secret can be passed as `NAME` or `NAME_FILE=/run/secrets/name`
(Docker/K8s secrets; the bot warns when such a file is group/world-readable).
Config is validated with zod at start; errors name the key, never the value.
Logs are JSON (pino) with path redaction, value scrubbing of every secret and
its URL-encoded form (including the refresh token and the web session cookies
/ access token once known), and errors reduced to name/message/code/eresult
(library errors carrying whole HTTP responses never reach the logs).

### Bot ↔ backend authentication

Two independent secrets (a leak of the server's token hash alone is not
enough; the bot holds both, so treat the bot host as able to mint payments
and keep `/api/tradebot/bot/*` reachable only from the bot, e.g. by an IP
allowlist or private network at the reverse proxy):

```bash
TOKEN=$(openssl rand -hex 32); HMAC=$(openssl rand -hex 32)
# bot
BOT_API_TOKEN=$TOKEN  BOT_HMAC_SECRET=$HMAC
# server (apps/server/.env) — only the hash of the token
TRADEBOT_API_TOKEN_SHA256=$(printf %s "$TOKEN" | sha256sum | cut -d' ' -f1)
TRADEBOT_HMAC_SECRET=$HMAC
```

Each request carries `Authorization: Bearer`, `X-Bot-Timestamp` (ms),
`X-Bot-Nonce` (random) and `X-Bot-Signature = HMAC-SHA256(secret,
ts\nnonce\nMETHOD\npath?query\nsha256(body))`. The server compares the token
hash and signature in constant time, rejects > 5 min skew and replayed nonces
(Mongo TTL store), and fulfilment is idempotent per `tradeOfferId` (unique index).
`TRADEBOT_ENABLED=false` turns **every** bot route off (503) even with the
secrets still set. The server accepts comma-separated `new,old` values of
`TRADEBOT_API_TOKEN_SHA256` / `TRADEBOT_HMAC_SECRET` for a rotation without
downtime.

## Configuration

Bot (`apps/trade-bot/.env`, see `.env.example`):

| Var | Default | Notes |
|---|---|---|
| `STEAM_ACCOUNT_NAME`, `BOT_STEAM_ID` | – | required; the bot stops if logged into another account |
| `STEAM_PASSWORD`, `STEAM_SHARED_SECRET` | – | optional legacy fallback (both or neither); prefer `bun run login` |
| `TRADEBOT_MODE` | `payments` | or `donations` (see [Modes](#modes)) |
| `PLAYING_APP_ID` | `440` | game shown as playing; `0` = none |
| `BOT_API_TOKEN`, `BOT_HMAC_SECRET` | – | ≥ 32 chars; payments mode only |
| `BACKEND_URL` | – | https (http only for localhost/`server`; no `user:pass@`); payments mode only |
| `ALERT_WEBHOOK_URL` | – | https webhook for page-worthy events (`{ text }`) |
| `INVENTORY_SOFT_CAP` / `INVENTORY_HARD_CAP` | `50` / `200` | keys held: alert / pause new orders until swept |
| `DATA_DIR` | `./data` | refresh token (0600), poll data, instance lock; `none` = keep nothing |
| `ESCROW_POLICY` | `decline` | or `hold` |
| `POLL_INTERVAL_MS` | `30000` | min 30 s; backs off automatically on poll failures |
| `RECONCILE_INTERVAL_MS` | `300000` | also runs the payment verification |
| `WEB_SESSION_REFRESH_MS` | `1800000` | proactive cookie refresh |
| `HEALTH_HOST` / `HEALTH_PORT` | `127.0.0.1` / `8080` | `/healthz`, `/livez` (the Docker image sets `0.0.0.0`) |
| `HEALTH_VERBOSE` | `false` | `true` adds login/poll/uptime details to `/healthz` |
| `LOG_LEVEL` | `info` | |

Server (`apps/server/.env.schema`): `TRADEBOT_ENABLED=true`,
`TRADEBOT_TRADE_URL` (bot trade URL, shown to users), `TRADEBOT_BOT_STEAMID`,
`TRADEBOT_API_TOKEN_SHA256`, `TRADEBOT_HMAC_SECRET`,
`TITAN_PLUS_KEYS_PER_MONTH` (1), `TITAN_PLUS_KEYS_PER_YEAR` (10),
`TRADEBOT_MAX_MONTHS` (12), `TRADEBOT_ORDER_TTL_MINUTES` (30),
`TRADEBOT_KEY_VALUE_CENTS` (180, USD value per key written to the donation
ledger), `TRADEBOT_MAX_FULFILS_PER_HOUR` (30). Prices: every full year at the
yearly price, remaining months at the monthly price but never more than one
more year (a longer order never costs less than a shorter one; a yearly price
that is not cheaper than 12 months is ignored). Until the bot is configured
the old manual instructions are shown; once configured, `TRADEBOT_ENABLED=false`
shows "key payments are paused" (never the manual instructions) and users still
see and can cancel their open order. New orders also need a fresh bot
heartbeat (the Keys tab says "temporarily unavailable" while the bot is down
or paused). Lifetime Titan+ users cannot create key orders.

## Run

```bash
bun install
cp apps/trade-bot/.env.example apps/trade-bot/.env   # fill in
cd apps/trade-bot && bun --env-file=.env run start
bun test                                             # no Steam login in tests
```

Before the first start, `bun run login` stores the refresh token; starts and
reconnects use it. If Steam rejects it the bot stops with a non-zero exit (or,
with the legacy password fallback configured, logs in with password + TOTP).
Rate-limited logins back off (≥ 10 min).

Every fatal condition (wrong account, email Steam Guard, rejected token,
another instance, a sent offer, an uncaught exception) stops the processor,
timers, Steam and the health server and exits **non-zero** (1; 70 for a crash,
75 when another instance holds the lease, 78 for bad config), so
`Restart=on-failure` and exit-code alerts work.

### Docker

```bash
docker build -f apps/trade-bot/Dockerfile -t hype-trade-bot .
cd apps/trade-bot && docker compose -f docker-compose.example.yml up -d
```

The image runs as the non-root `bot` user with the fixed uid/gid `10001`
(own secret files `chown 10001:10001`, `chmod 400`; never make them
world-readable) and contains only `package.json`, `src/` and production
`node_modules` — never `.env`, `data/` or `secrets/` (excluded by
`Dockerfile.dockerignore` *and* the root `.dockerignore`, for builders that do
not read per-Dockerfile ignore files). Keep the compose secrets directory
outside the repository (`/etc/hype-trade-bot/secrets`). The compose example
sets `read_only: true`, drops all capabilities and mounts only the `/data`
volume (0700) writable.

**Exactly one** instance per Steam account is enforced: a lock file in
`DATA_DIR` and a backend lease (`POST /bot/heartbeat`, renewed every 30 s,
taken over 90 s after the holder stopped). A second instance waits up to two
minutes, then exits 75; repeated `LoggedInElsewhere` kicks stop the bot
instead of flapping.

## Operational runbook

- **Health**: `GET /healthz` → 200 when logged on, web session set, a poll
  succeeded within 4 intervals and intake is not paused; 503 otherwise.
  `/livez` is process-only. Alert on sustained 503.
- **Alerts** (`ALERT_WEBHOOK_URL`, plus `alert: true` log lines; repeats
  suppressed for 15 min): `offer.fulfil_rejected`, `offer.receipt_mismatch`
  (keys received but not exactly the paid keys), `offer.confirmation_required`,
  `offer.held`, `payment.reversed`, `inventory.soft_cap`,
  `inventory.hard_cap`, `security.sent_offer`, `bot.lease_lost`,
  `bot.fatal`. Page on all of them.
- **Logs**: `event` field on audit lines (`audit: true`): `offer.claimed`,
  `offer.accept_sent`, `offer.fulfilled`, `offer.declined` (with `reason`),
  `offer.held`, `offer.released`, `offer.in_escrow`, `offer.trade_failed`,
  plus the alert events above. Backend wide events carry `tradebot.action`.
- **Stuck "accepted" orders** (admin filter **stuck**, the expiry job warns,
  the user sees "taking longer than expected" after 10 min): the bot
  reconciles them automatically. If the keys arrived and the trade is
  **Complete** in the bot's Steam trade history but fulfilment was rejected,
  use **Manual fulfil** (requires a note; it records the bot's claimed offer
  id, never a different one). If the keys never arrived, **Close** the order
  (marks it failed, frees the user's order slot, no Titan+).
- **Chargebacks / reversed trades**: Steam rollbacks of a fulfilled trade are
  detected by the daily verification and reversed automatically
  (`payment.reversed`). For anything else, "Flag refund" on the payment: it
  removes the donation (monthly goal, top supporters, billing), marks the
  billing row refunded and the order, and optionally removes the Titan+ time
  (the ledger records what was actually removed; "Revoke Titan+" stays
  available on a payment flagged without revoking).
- **Held offers** (`ESCROW_POLICY=hold`, admin filter **held**): the order is
  held for that offer (the user sees "on hold, do not send another offer";
  other offers with the code are declined). Review it in Steam. **Never use
  manual fulfil for it** (refused): either decline it in Steam (the bot
  releases the order) or accept it once any trade hold allows and let the bot
  fulfil it when the trade is **Complete** — during a trade hold either side
  can still cancel and the keys would go back.
- **Inventory caps**: above `INVENTORY_SOFT_CAP` keys an alert asks for a
  sweep; above `INVENTORY_HARD_CAP` the bot reports itself paused and the
  backend stops taking new orders until the keys are swept.
- **Steam outage**: nothing to do — polling backs off, logins retry with
  jittered exponential backoff, reconciliation catches up. Users' orders
  expire after the TTL; offers sent late are declined with `ORDER_EXPIRED`
  and the user can create a new order.
- **Rotate secrets**: generate a new token/HMAC pair, set the server to
  `TRADEBOT_API_TOKEN_SHA256=<new>,<old>` and `TRADEBOT_HMAC_SECRET=<new>,<old>`,
  restart the bot with the new pair, then drop the old values from the server.
  Steam password change ⇒ run `bun run login` again.
- **Key inventory sweeping**: the bot account should hold as little value as
  possible. Regularly (e.g. daily) move received keys to the cold-storage
  account **manually from a trusted device** (Steam client + mobile app).
  Never add item-giving code to this bot, and never give it the cold
  account's credentials. Cold account: separate email, Mobile Authenticator,
  no API key, trade URL not published. Consider a 2nd admin reviewing sweeps
  against `/admin/commerce/key-payments` totals.
- **Compromise response** (in this order): set `TRADEBOT_ENABLED=false`
  (bot API off at once); in the Steam mobile app deauthorize all other
  devices/sessions; **move the authenticator** (remove it with the revocation
  code and add a new one) so `shared_secret` and `identity_secret` change —
  changing the password alone leaves them valid; change the password; sweep
  remaining items from a trusted device; rotate `BOT_API_TOKEN` /
  `BOT_HMAC_SECRET`; run `bun run login`; review `key_trade_offers` and
  `/admin/commerce/key-payments`. A bot that sees an offer *sent* from its
  account (it never sends any) cancels it, alerts `security.sent_offer` and
  stops.

## Security notes

- Bot API key: the bot never needs a Steam Web API key (it uses the web
  session / access token); don't add one.
- `accept()` re-fetches the offer and refuses anything with `itemsToGive` or
  `isOurOffer` (last line of defence); there is no confirmation code path.
- Dependencies of the credential-handling Steam libraries and `pino` are
  pinned exactly; the image installs with `--frozen-lockfile --ignore-scripts`.
  Review diffs before bumping them.
- Users can't IDOR orders (all user endpoints are scoped to the session user);
  order creation is rate-limited and idempotent (`Idempotency-Key`), one open
  order per user (partial unique index).
- Fulfilment is idempotent at three levels: unique `KeyPayment.tradeOfferId`,
  unique `KeyPayment.orderId`, unique `PaymentOrder.polarOrderId = tf2keys:<offer>`.

## Dependency audit

`bun run audit:deps` (CI job "Dependency audit") prints every moderate/low
advisory in this app's production dependency closure as a warning; the
accepted high/critical ones are in `.github/audit-allowlist.txt` with
`owner=trade-bot` and an expiry. Open follow-ups, owned here:

- **Overrides** (root `package.json`): `steam-appticket` 2.0.1 (protobufjs 7
  instead of 6), `request` → `@cypress/request` 4.0.1 (tough-cookie 5,
  form-data 4, no `qs` 6.5 / `uuid` 3), `cheerio` 1.2.0 and `adm-zip` ≥0.6.1.
  `test/runtime-deps.test.ts` pins the resolved versions and smoke-tests the
  calls steamcommunity makes (local HTTP server) and app-ticket parsing; the
  `docker-images` CI job asserts the same versions inside the image. Remove an
  override once `steamcommunity` / `steam-user` widen their ranges.
- **Steam CM protocol**: both `SteamUser` constructors use
  `protocol: WebSocket` (`src/steam-options.ts`). Under Bun the TCP
  (netfilter) channel cipher of `@doctormckay/steam-crypto` loses its last
  AES block, so a TCP CM fails the HMAC check and crashes the process; a
  `test.failing` canary in `test/runtime-deps.test.ts` starts passing (and
  fails CI) once Bun fixes it, which is the cue to report back / reconsider.
- **Egress**: the bot only needs the Steam hosts and the API
  (`BACKEND_URL`); restrict the container's outbound traffic to those at the
  host/network layer.
