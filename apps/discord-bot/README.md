# Hype Discord bot

Slash commands for the community Discord server, in DMs with the bot and for members who
added the app to their own account (user install):

| Command | What it does |
|---|---|
| `/leaderboard [board]` | Top 10 of a leaderboard: top players, Dodgeball League or countries |
| `/rank` | Your own rank, level, XP, kills and KDR (needs a linked account) |
| `/rank user:@member` | The rank of a member who linked their account and turned sharing on |
| `/rank player:name` | Any public player by Steam name, SteamID or profile URL name |
| `/link` | Which Steam account your Discord is linked to, or how to link it |
| `/unlink` | Remove the link between your Discord and Steam accounts |
| `/sharing [state]` | Let others see your rank with `/rank user`, or stop it. Off by default |

`/rank` and `/leaderboard` answer with a PNG card in titan.tf's look (`src/cards`); errors,
notices and the link commands stay text. A plain DM to the bot gets a short help card
listing the commands (the presence service sends it, see "Presence").

```
member --/rank--> Discord --signed POST /interactions--> bot (this app)
bot --verify Ed25519 signature--> /api/discord/bot/* (Bearer token) --> hype API --> reply
```

| Part | Where |
|---|---|
| Bot service | `apps/discord-bot` (this folder) |
| Backend API | `apps/server/src/routes/discord.ts`, `apps/server/src/services/discord-bot/` |
| Linking | the website: Settings > Connections (Discord OAuth through Better Auth, `account` rows with `providerId: "discord"`) |
| Player help | `apps/fumadocs/content/docs/community/discord-bot.mdx` |
| Runbook | `docs/ops/discord-bot.md` |

## How it works

- **HTTP interactions, no gateway.** Discord POSTs every command to `POST /interactions`.
  The command bot has no websocket connection and holds **no Discord bot token**. The
  green "online" dot comes from a separate presence service (see "Presence" below), the
  only part that holds the bot token. Commands work without it.
- **Every request is verified** against the application's Ed25519 public key
  (`DISCORD_PUBLIC_KEY`) with a 5 minute timestamp window. Anything else gets 401, before
  the body is used. Bodies over 64 KB get 413.
- **Each interaction is accepted once.** The bot remembers the id of every interaction it
  answered for as long as its signature stays valid (about 10 minutes) and answers a
  second use with 409 `REPLAYED_INTERACTION`. The memory is per process, so run **one**
  bot instance.
- **Servers, DMs and user installs.** Every command is registered with
  `contexts: [0, 1, 2]` (server, DM with the bot, other DMs and group DMs) and
  `integration_types: [0, 1]` (server install and user install). None of them needs a
  server: the caller is `member.user` in a server and `user` elsewhere, and the answers do
  not depend on where they were asked. A command that ever needs a server must say so in
  `src/definitions.ts` and keep `contexts: [0]`.
- **Image cards.** For `/rank` and `/leaderboard` the bot first answers "thinking"
  (deferred, type 5, private when the reply is), draws the card with satori and
  `@resvg/resvg-wasm` and edits the reply through the interaction webhook (multipart,
  `payload_json` plus `files[0]`); that needs the interaction token, not a bot token. One
  card is drawn at a time, a card is kept 60 s, at most 20 wait. If drawing or the edit
  fails, the reply becomes the old embed. Avatars come only from Steam's avatar hosts
  (https, 1.5 s, 512 KB, JPEG or PNG), else the card shows the initial. `IMAGE_CARDS=off`
  turns it all off.
- **No database access.** The bot reads everything from the hype API
  (`/api/discord/bot/*`) with `BOT_API_TOKEN`. The API stores only the token's sha256
  (`DISCORD_BOT_API_TOKEN_SHA256`).
- **Linking happens on the website only**, so a link always proves both the Steam sign-in
  and the Discord account. The bot reads the link, `/unlink` removes the caller's own and
  `/sharing` changes the caller's own setting (the id comes from the signed interaction,
  never from an option).
- **Replies never ping anyone** (`allowed_mentions: { parse: [] }`) and player names are
  escaped, so a name cannot carry a mention, a masked link, markdown or a text direction
  override.
- **3 second budget.** Discord drops an interaction that is not answered in 3 s. One
  backend call may take `BACKEND_TIMEOUT_MS` (default 2500); after that the member gets a
  private "try again" notice. Leaderboards are kept 60 s in the bot (5 minutes in the API).

## Privacy

- **Sharing is opt-in.** `/rank user:@member` shows a member's Steam name, SteamID and
  stats only after that member ran `/sharing state:On`. A new link starts with sharing
  off, and so does every link that existed before this command.
- **One answer for everything hidden.** Not linked, sharing off and a private profile all
  get the same reply, so the bot never tells whether a member linked a Steam account.
  The API enforces this, not the bot: it answers `not_found` in all three cases.
- **Private profiles stay private.** The API returns a private profile only to its owner,
  and then the reply is visible to them alone. `/rank player:name` answers "No player
  found" for a private profile, as for a name nobody has.
- **`/unlink` removes the sharing choice with the link.** Linking again starts with
  sharing off.

### What is stored

| Where | What |
|---|---|
| Bot | Nothing on disk. In memory: leaderboard rows and drawn cards for 60 s, Steam avatars for 10 minutes, and the ids of answered interactions for about 10 minutes (an interaction id names no user) |
| Presence service | In memory: the ids of users who got the DM help card in the last 10 minutes (cooldown), nothing else |
| API database, `account` row of the link (written by the website's Discord sign-in) | The Discord id, the website user it belongs to, the Discord OAuth tokens and scope, creation and update time |
| Same row, written by `/sharing` | `shareRank`, true or false. Absent means off |

### What is logged

| Where | What | Never |
|---|---|---|
| Bot (JSON lines on stdout) | Which command ran, how long it took, whether it failed, and for a failure the backend error ("backend timed out", "backend answered 401"). At start: the backend origin, host and port | Who ran it, what they typed, player names, the token |
| API request log (one entry per bot call) | Method, path, status, duration and request id. For `/unlink` whether a link was removed, for `/sharing` the resulting state | The Discord id (it travels in the `X-Discord-User-Id` header, never in the path), the token |

The name typed for `/rank player:name` travels in the query string of the API call. The
API's request log records the path without the query, but a reverse proxy in front of the
API that logs full URLs records the searched name (not who searched for it).

## Configuration

`src/config.ts` validates the environment with zod (not a varlock app, like the trade bot).
Every variable can be given as `<NAME>_FILE=/run/secrets/<name>` instead. See `.env.example`.

| Variable | Required | Meaning |
|---|---|---|
| `DISCORD_PUBLIC_KEY` | yes | Public Key of the Discord application (64 hex chars, not a secret) |
| `BACKEND_URL` | yes | API origin. Must be https. http is accepted only for `localhost` and `127.0.0.1` |
| `BOT_API_TOKEN` | yes | Bearer token for `/api/discord/bot/*`, at least 32 chars (**the only secret**) |
| `SITE_URL` | yes | Public website origin used in buttons and embed links (same https rule) |
| `SITE_NAME` | no | Name in replies (default `Hype`) |
| `EMBED_COLOR` | no | Embed colour (default `#4bdeff`) |
| `BACKEND_TIMEOUT_MS` | no | 200 to 2800, default 2500 |
| `IMAGE_CARDS` | no | `on` (default): `/rank` and `/leaderboard` answer with a PNG card. `off`: embeds only |
| `HOST`, `PORT` | no | default `127.0.0.1:8080` (the image sets `0.0.0.0`) |

The token is sent on every API call, so the bot refuses to send it in cleartext to another
machine. A name on a Docker network (`http://api:3000`) is refused too: a resolver search
domain can point such a name at an outside host. In a container, use the https origin of
the API.

## Run

```sh
cd apps/discord-bot
cp .env.example .env      # fill in
bun run dev               # http://127.0.0.1:8080/interactions
bun test
```

Docker: `docker build -f apps/discord-bot/Dockerfile -t hype-discord-bot .` from the
repository root; `docker-compose.example.yml` shows a hardened service (read-only, uid
10001, no capabilities, token as a file secret).

## Presence (the online dot)

A bot that only answers interactions always shows as offline in Discord: only a Gateway
connection makes it show online. `src/presence.ts` is a small service that holds that one
connection and does nothing else. It is the same client as Renown's presence service.

- It identifies with **one intent, DIRECT_MESSAGES** (`1 << 12`), so Discord sends it
  only messages in DMs with the bot, and nothing from servers. `MESSAGE_CONTENT` is not
  asked for: it never reads what was written. A DM from a person (not a bot, a webhook or
  a system message) gets a short help card listing the commands, at most once per user in
  10 minutes and 20 a minute in all. `DISCORD_DM_HELP=off` identifies with no intents. It sets the bot's activity (default "Playing titan.tf"), heartbeats, and
  resumes or reconnects when Discord asks (op 7, op 9) or the connection goes quiet
  (no heartbeat ACK). Reconnects back off from 1 s, doubling to 60 s, with jitter.
- **A refused token stops it for good**: close code 4004 (wrong or reset token) or 4010 to
  4014 (shard, API version or intents) logs one `presence: FATAL gateway close <code>`
  line, sends nothing more, and `/health` answers 503 with the reason. It stays up instead
  of exiting, so a restart loop cannot send the refused token again and again. Fix the
  token and restart it.
- A value that is not shaped like a bot token, an unreadable token file, or both
  `DISCORD_BOT_TOKEN` and `DISCORD_BOT_TOKEN_FILE` set: it does not start
  (`presence: cannot start: ...`, exit code 1).
- `GET /health` on `127.0.0.1:3020` inside the container: `{"connected":true}` with 200
  while the bot is online, `{"connected":false}` with 503 while it connects. The Docker
  health check reads it. No port is published.
- The token is only in the IDENTIFY and RESUME frames: never logged, never in an error,
  never in the health answer. SIGTERM closes the connection (the bot goes offline at
  once) and exits 0.

| Variable | Required | Meaning |
|---|---|---|
| `DISCORD_BOT_TOKEN_FILE` | yes (or the next) | File with the bot token, owned by uid 10001, mode 400 |
| `DISCORD_BOT_TOKEN` | for local runs | The token itself. Not together with `_FILE` |
| `DISCORD_PRESENCE_TEXT` | no | Activity line, default `titan.tf`, cut at 128 characters |
| `DISCORD_PRESENCE_TYPE` | no | `0` Playing (default), `2` Listening, `3` Watching, `5` Competing |
| `DISCORD_DM_HELP` | no | `on` (default): answer plain DMs with the help card. `off`: no intents, no DMs |
| `HOST`, `PORT` | no | Health server, default `127.0.0.1:3020` |

Run it locally with `bun run presence` (token in the environment, never in a file in the
repository). Image: `docker build -f apps/discord-bot/Dockerfile.presence -t
hype-discord-presence .` from the repository root (one bundled script on the Bun base,
nothing installed). Tests: `test/presence.test.ts` and `test/presence-gateway.test.ts`
(fake socket and fake clock).

## Setup with Discord (once)

See `docs/ops/discord-bot.md` for the full runbook. In short:

1. Create (or reuse) a Discord application; copy its **Public Key** into `DISCORD_PUBLIC_KEY`.
2. Generate `BOT_API_TOKEN`, give the API its sha256 (`DISCORD_BOT_API_TOKEN_SHA256`), start the bot.
3. Register the commands from a trusted machine:
   `DISCORD_APPLICATION_ID=... DISCORD_BOT_TOKEN=... bun run register`
   (`--dry-run` prints them). The command bot never needs the bot token, only this step
   and the presence service do; `DISCORD_CLIENT_SECRET` (the OAuth2 client secret) works
   instead here. Register again
   after every change of `src/definitions.ts`. See "One command list" below.
4. Set the application's **Interactions Endpoint URL** to the public URL of `/interactions`.
5. Add the application to the server with the `applications.commands` scope.
6. Allow user install: Installation, Installation Contexts, tick **User Install** with the
   `applications.commands` scope (or `PATCH /applications/@me` with
   `integration_types_config: {"0": {...}, "1": {...}}`).

## One command list

An application has one **global** command list and one list **per server**. Discord shows
a server's members the global list plus that server's list, so a command that is in both
shows **twice** in that server's command picker. A `PUT` replaces only the list it goes
to and never clears the other one, so `bun run register` once without and once with
`--guild` doubles every command in that server. This happened on 10 Dec 2026.

`bun run register` now keeps the commands in one list:

| Command | What it does |
|---|---|
| `bun run register` | Normal for the live bot. Replaces the global list, then empties this application's list in every server it can read. |
| `bun run register --guild <id>` | Testing in one server only. Refuses while the global list has commands, and changes nothing. |
| `bun run register --guild <id> --clear-global` | Empties the global list first, then registers in that server. |
| `bun run register --check` | Reads only: prints every list and exits 1 if a command shows twice anywhere. |

Global commands can take up to an hour to show up; emptied server lists go away at
once. Tests: `test/register-sync.test.ts`.

If the same command names still show twice after `--check` is clean, a second
application with the same commands is in the server (for example an older copy of the
bot): the command picker groups commands by application, so the other one is the
duplicate. Removing an application from a server needs the server's Manage Server
permission.
