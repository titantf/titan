# Titan trade bot

The one Steam bot of titan.tf. It takes **TF2 Mann Co. Supply Crate Keys** and
**Refined Metal** for orders of the Gems exchange, and it takes **donations**.
It never gives items to anyone, with one exception that is **switched off**:
sending a gem withdrawal that staff approved (see [Withdrawals](#withdrawals)).
It can also send the offer that *asks* for an order's items, switched off too
(see [Offers for orders](#offers-for-orders)).
It declines every order offer it can't fully check.

```
user ──/gems──► POST /api/tradebot/orders  → order {code TITAN-XXXX-XXXX, give, count, expiresAt}
user ──Steam trade offer (items + code in message)──► bot account
bot  ──newOffer / 30 s poll──► validate ─► backend match/claim ─► accept ─► Accepted + trade Complete ─► backend fulfil
backend (one transaction): order fulfilled + payment ledger + gems, credits or Titan+ + notification
bot  ──daily for 30 days──► trade status re-check ─► rollback? backend reverses the payment
```

| Part | Where |
|---|---|
| Bot service | `apps/trade-bot` (this folder) |
| Backend API | `apps/server/src/routes/tradebot*.ts`, `apps/server/src/services/tradebot/*` |
| Models | `packages/db/src/models/tradebot.ts` (orders, payments, offers, donations), `commerce-payout.ts` (withdrawals) |
| Web | `/bank` (`apps/web/src/components/commerce/exchange/`), admin `/admin/commerce/key-payments` (`apps/web/src/components/tradebot/admin/`) |
| Jobs | `apps/server/src/jobs/pkg-tradebot.ts` (expires orders every 5 min, warns about stuck ones) |

## Orders and donations

Both run at the same time; a leftover `TRADEBOT_MODE` only gives a warning. To
stop taking new orders for a while, see [PAUSING.md](PAUSING.md).

- **An offer with an order code** is an order and is checked as below. Codes
  look like `TITAN-XXXX-XXXX`; open orders with an older `HYPE-` code still work.
- **An offer without a code** that gives items and asks for nothing goes to the
  backend (`POST /bot/donations/decide`). It says *gift* when the sender has no
  open order, none that ended less than an hour before the offer or later, and
  the message is not a mistyped code: the bot accepts it and the backend records
  it for that Steam account. Otherwise it is declined with the reason, so nobody
  gives away a payment by mistake. Any items from any game are welcome.
- An offer that asks the bot for an item is always **declined**
  (`SteamBot.accept` refuses it as a last line of defence), like an empty one.

A gift is recorded before it is accepted and completed once its trade is
Complete, so a restart or a backend outage loses and doubles nothing. A
confirmation request is never confirmed (alert
`offer.donation_needs_confirmation`, offer declined). A gift never pays for an
order. Audit lines: `offer.donation_accepted`, `offer.donation_received`,
`offer.donation_released`.

## Offers for orders

The bot can send the trade offer for an order itself, so the player only
accepts it. That needs `ORDER_OFFERS_ENABLED` (bot) **and**
`TRADEBOT_ORDER_OFFERS_ENABLED` (server), both `false` by default. With either
one off the player sends the items with the code, as above; that way always
stays open.

- **It only asks.** `src/steam-order-offers.ts` has no way to add an item of the
  bot, asks for exactly the items of the order and throws unless the switch is
  on. Every offer is read back from Steam: one that gives an item, asks for
  anything else or wants a confirmation is cancelled and staff are told.
- **One offer per order.** The backend hands an order out once. Before a send the
  bot looks on Steam for an offer with the order's text; a send that Steam did
  not answer is looked up for 10 minutes and never repeated blindly. If Steam
  shows two for one order, one counts and the other is taken back.
- **Accepted** = the order is claimed with that offer and paid when the trade is
  Complete, like any other. A player who also sent the code way pays once; items
  that pay nothing are a staff case (`order_offer.extra_payment`).
- **Cancelled, expired or paid the other way**: the bot takes its offer back. An
  offer accepted in that moment still pays the order, up to a day after the
  order ran out. Later it is a staff case (`PAID_LATE`).
- **Shown later than that**: the code in its text finds the order. Accepted, it
  pays (looked for every 10 minutes), or `order_offer.unknown_accepted` if no
  order fits; open, it is kept or taken back. A sent offer that gives an item,
  fits no order or cannot be checked is a compromise signal (see the runbook).

## Withdrawals

Gem withdrawals as Refined Metal are delivered **by staff, by hand**. The bot
can send them, but that is **off** and has four locks, all needed:

| Lock | Where | Default |
|---|---|---|
| `PAYOUTS_ENABLED` | bot | `false` |
| `TRADEBOT_PAYOUTS_ENABLED` | server | `false` |
| start date, 23 Dec 2026 15:35 SGT | server code (`services/tradebot/config.ts`) | fixed |
| `botWithdrawals` switch | `/admin/flags` | on |

**Do not switch it on before the Security review.** While the bot's switch is
off, `SteamPayouts.sendItems` throws before it creates an offer, and any offer
sent from the account is a compromise signal (see the runbook).

**To stop sending**, turn `botWithdrawals` off in `/admin/flags`. It works at
once, without a restart: nothing is approved, handed out or sent any more, and
offers that are already out are followed to their end. `TRADEBOT_ENABLED=false`
stops that as well, so it is not the switch for this.

With all four on: staff approve a withdrawal, the backend hands it out **once**,
the bot sends exactly that much metal to the trade link of the order, and staff
**confirm the offer in the Steam mobile app** (the bot has no `identity_secret`).
Only then is the player told. It is read again daily for 30 days: `reversed` = Steam took it back.
Declined, expired, countered, cancelled or not confirmed (3 days) gives the gems
back. Everything unclear goes to staff (`review`): the bot never sends twice.

- **Approving** needs a Steam sign-in from the last 10 minutes, never for your own
  withdrawal. The list shows a ban and what the player owes (root can clear it).
- **From `review` back to the bot** only when it stopped before it made an offer
  (`NOT_PREPARED`, `NO_METAL`, `BOT_ESCROW`). Staff finish every other one by
  hand and first confirm that they looked on Steam: no offer of the bot for it
  is open or accepted. That is logged with the offers known.
- **Before each send** the bot looks for an offer with the same text since the
  day of the order, reads the player's gem payments of the last 30 days on Steam
  again, and asks the backend once more. An offer that pays no withdrawal is
  saved on the order and cancelled until Steam shows it closed (alerts
  `payout.leftover_accepted`, `payout.leftover_in_escrow`).
- **After a send** it sends nothing else until the backend has the offer id. While
  the offer waits for the player, the bot asks the backend about it on every look:
  a clear no cancels it, no answer changes nothing.

**Items the player chose** go the same way, behind the same locks:

- The bot reports what it can send (`POST /bot/stock`, `src/stock.ts`) every 90
  seconds and after an offer changed: every tradable item that is in none of its
  open offers, by asset id and Steam name. Only while `PAYOUTS_ENABLED` is on. If
  Steam does not answer it reports nothing, never an empty list.
- An order has either `refined` or `items` (at most 50). The bot sends exactly
  those assets. If one is missing, not tradable, promised in another offer or has
  another name, it sends nothing and staff get the order (`ITEMS_GONE`).
- Metal in the backend's `reservedAssetIds` never pays a metal withdrawal.

### Tickets from Steam chat

Off unless `STEAM_CHAT_TICKETS=on`. A Steam friend of the bot can then write
`!bug <text>` or `!ticket <text>` in chat (`src/tickets-chat.ts`). The backend
opens the ticket for the website account of that Steam account, the bot answers
with its number and link, and staff replies and closes come back as chat
messages. It talks to `/api/tradebot/chat/*` only, with the token and key the
bot already has, and never touches a trade. The bot does not accept friend
requests, so only accounts already on its friends list can use it.

### Playing status

The bot goes Online and shows as playing `PLAYING_APP_ID` (440,
Team Fortress 2) after every logon (restart, reconnect, Steam update), and
re-sends it every 10 minutes. It never kicks another session: while the same
account plays a game elsewhere (e.g. a desktop client), Steam blocks the bot's
game and the profile shows the other session; the bot takes over
`PLAYING_YIELD_MS` (30 minutes) after that session stops playing, so a client
that restarts the game does not find the bot in its way. Starting a game on the
desktop client while the bot plays makes Steam ask that client whether to take
over; being kicked that way (`LoggedInElsewhere`) starts the same wait. The game
is never forced (no `kickPlayingSession`).

**Idling on the game server (#1332).** With `IDLE_SERVER_ID` (the server's id
on the site, set on the host only, never in the repo) the game carries the
address of that server's live record, so the profile and friends list show the
bot in TF2 on `IDLE_SERVER_NAME` (the Idle server) with Join Game. The record is
read every 5 minutes: a server that moves is followed, and one that is off the
list is not shown. `IDLE_SERVER` (`ip:port`) is a fixed address instead, or the
one to use until the record is read. It is presence only: no TF2 client runs.
The server gives one of its own bots the account's name meanwhile
(`game/server/IDLE-SERVER.md`). Work takes the game off at once
(an offer being checked, a withdrawal being sent, a Steam chat message), and
the bot goes back `IDLE_RESUME_MS` (2 minutes) after the last work. Log lines:
`idling on the game server`, `work came in: stepping away`, `no work: back to
the game server`. Needs `PLAYING_APP_ID` 440; ignored while it is 0.

## How an order offer is checked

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
   `steam-tradeoffer-manager` (`language: "en"`), never from the message. A key
   has `market_hash_name` exactly `Mann Co. Supply Crate Key`, amount 1, is
   `tradable` and `marketable`, has **no "( Not Usable in Crafting )" line**
   (uncraftable keys share the name and are worth less) and, when Steam sends
   `app_data`, def_index `5021` / quality `6`. Metal is `Refined Metal`, amount
   1, tradable, def_index `5002` / quality `6`; scrap and reclaimed are not
   taken. An offer holds one kind only. Missing descriptions or a glitched offer
   → **retry later** (never accept); still missing 30 minutes after the offer
   was created → declined `DESCRIPTIONS_UNAVAILABLE`.
5. The message must contain an order code (`TITAN-XXXX-XXXX`, case/spaces
   tolerated). No code → [donation or decline](#orders-and-donations).
6. **Backend match** (`partner` SteamID64 + code): order must be pending,
   unexpired (2 min grace) and belong to the offer's partner.
7. **Exact item and count** — the wrong item, over- and under-payment are declined (no partial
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
    which must be exactly the order's items (same checks as step 4), plus the
    trade id and status. The backend only accepts status `Complete`, never an
    asset id that already paid, and at most `TRADEBOT_MAX_FULFILS_PER_HOUR`
    bot fulfils per hour. Retried with exponential backoff + jitter; if the
    backend stays down the **reconciliation loop** (startup + every
    `RECONCILE_INTERVAL_MS`) finishes it later.
13. **Verify** (`GET/POST /bot/payments/verify`): every fulfilled trade is
    re-checked about daily for 30 days. A rollback (Steam Support, failed
    commit) makes the backend reverse the payment: refund flag, what was
    credited is taken back, payer notified and blocked from bot payments.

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
| `PAYOUTS_ENABLED` | `false` | sends approved withdrawals (see [Withdrawals](#withdrawals)); keep it off |
| `ORDER_OFFERS_ENABLED` | `false` | sends the offers that ask for an order's items (see [Offers for orders](#offers-for-orders)); keep it off |
| `STEAM_CHAT_TICKETS` | off | `on` takes tickets from Steam chat (see [Tickets from Steam chat](#tickets-from-steam-chat)) |
| `PLAYING_APP_ID` | `440` | game shown as playing; `0` = none |
| `PLAYING_YIELD_MS` | `1800000` | no game this long after another session of the account played or kicked the bot |
| `IDLE_SERVER_ID` | unset | id of the game server to idle on between jobs, address from its live record (host only); see [Playing status](#playing-status) |
| `IDLE_SERVER` | unset | fixed `ip:port` instead, or until the record is read (host only) |
| `IDLE_SERVER_NAME`, `IDLE_RESUME_MS` | `titan.tf HK \| Idle`, `120000` | server name for the logs; back on the server this long after the last work |
| `GAME_DETAILS_PUBLIC` | `false` | sets "Game details" of the bot's Steam profile to Public once (without it only friends see its game) and no other privacy setting; the log line `game details set to public` has all of them before and after. The file `game-details-public` in `DATA_DIR` keeps it from asking twice, also after a refusal |
| `BOT_API_TOKEN`, `BOT_HMAC_SECRET` | – | required, ≥ 32 chars |
| `BACKEND_URL` | – | required; https (http only for localhost/`server`; no `user:pass@`) |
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
ledger), `TRADEBOT_MAX_FULFILS_PER_HOUR` (30), and for withdrawals
`TRADEBOT_PAYOUTS_ENABLED` (false), `TRADEBOT_ITEMS_ENABLED` (false, picked
TF2 items too), `TRADEBOT_PAYOUT_MAX_REFINED` (50 for one
withdrawal) and `TRADEBOT_PAYOUT_DAILY_REFINED` (200 a day), and for offers the
bot sends for orders `TRADEBOT_ORDER_OFFERS_ENABLED` (false) and `TRADEBOT_ORDER_OFFERS_MAX_OPEN`
(1 under way at a time). Keys and refined are credited at the rates of the Gems exchange. Titan+ prices: every full year at the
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
  `offer.held`, `offer.credit_late` (items in, no credit after 5 minutes),
  `payment.reversed`, `inventory.soft_cap`, `inventory.hard_cap`,
  `security.sent_offer`, `bot.lease_lost`, `bot.fatal`, and with withdrawals on
  `payout.needs_confirmation` (confirm it in the Steam app),
  `payout.send_unclear`, `payout.offer_mismatch`, `payout.refused`,
  `payout.released`; with offers for orders on `order_offer.mismatch`,
  `order_offer.needs_confirmation`, `order_offer.extra_payment`,
  `order_offer.unknown_accepted`, `order_offer.refused`. Page on all of them.
- **Logs**: `event` field on audit lines (`audit: true`): `offer.claimed`,
  `offer.accept_sent`, `offer.fulfilled`, `offer.declined` (with `reason`),
  `offer.held`, `offer.released`, `offer.in_escrow`, `offer.trade_failed`,
  `payout.reversed`, plus the alert events above. Backend: `tradebot.action`.
- **Stuck "accepted" orders** (admin filter **stuck**, the expiry job warns,
  the user sees "taking longer than expected" after 10 min): the bot
  reconciles them automatically. If the keys arrived and the trade is
  **Complete** in the bot's Steam trade history but fulfilment was rejected,
  use **Manual fulfil** (requires a note; it records the bot's claimed offer
  id, never a different one). If the keys never arrived, **Close** the order
  (failed, slot free, no Titan+); refused while the bot's own offer is accepted.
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
  Never add other item-giving code to this bot (withdrawals are the only one),
  and never give it the cold account's credentials. Cold account: separate email, Mobile Authenticator,
  no API key, trade URL not published. Consider a 2nd admin reviewing sweeps
  against `/admin/commerce/key-payments` totals.
- **Compromise response** (in this order): set `TRADEBOT_ENABLED=false`
  (bot API off at once); in the Steam mobile app deauthorize all other
  devices/sessions; **move the authenticator** (remove it with the revocation
  code and add a new one) so `shared_secret` and `identity_secret` change —
  changing the password alone leaves them valid; change the password; sweep
  remaining items from a trusted device; rotate `BOT_API_TOKEN` /
  `BOT_HMAC_SECRET`; run `bun run login`; review `key_trade_offers` and
  `/admin/commerce/key-payments`. A bot that sees a *sent* offer that is not its own cancels
  it, alerts `security.sent_offer` and stops, also when its check got no answer. So look on Steam
  first: one that gives nothing and has that player's order code can be its own; if unsure, do it all.

## Security notes

- Bot API key: the bot never needs a Steam Web API key (it uses the web
  session / access token); don't add one.
- `accept()` re-fetches the offer and refuses anything with `itemsToGive` or
  `isOurOffer` (last line of defence); there is no confirmation code path.
- Two files can create an offer. `src/steam-payouts.ts`: nothing asked back, and
  it throws unless `PAYOUTS_ENABLED` is set. `src/steam-order-offers.ts`: only
  asks, never gives, and it throws unless `ORDER_OFFERS_ENABLED` is set.
- Dependencies of the credential-handling Steam libraries and `pino` are
  pinned exactly; the image installs with `--frozen-lockfile --ignore-scripts`.
  Review diffs before bumping them.
- Users can't IDOR orders (all user endpoints are scoped to the session user);
  order creation is rate-limited and idempotent (`Idempotency-Key`), one open
  order per user (partial unique index).
- Fulfilment is idempotent at three levels: unique `KeyPayment.tradeOfferId`,
  unique `KeyPayment.orderId`, unique `PaymentOrder.polarOrderId = tf2keys:<offer>`.

## Dependency audit

`bun run audit:deps` (CI job "Lint & audit") prints every moderate/low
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
