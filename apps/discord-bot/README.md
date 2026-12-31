# Hype Discord bot

Slash commands for the community Discord server, in DMs with the bot and for members who
added the app to their own account (user install):

| Command | What it does |
|---|---|
| `/leaderboard [board]` | Top 10 of a leaderboard: Career, Dodgeball League or countries |
| `/rank` | Your own rank, level, XP, kills and KDR (needs a linked account) |
| `/rank user:@member` | The rank of a member who linked their account and turned sharing on |
| `/rank player:name` | Any public player by Steam name, SteamID or profile URL name |
| `/profile [user] [player]` | Level and XP to the next one, playtime, guild and badges; same lookups and rules as `/rank` |
| `/season` | The current season, your standing and next reward, the top players |
| `/contracts` | Your running daily, market and campaign contracts with progress, and the daily limits (needs a linked account) |
| `/challenge` | This week's community goal: progress, your points and place, the top players |
| `/guild tag` | A guild by tag: members, XP, playtime, last week's place and the top members |
| `/guild tag accept:True` | Join that guild with the invite it sent you (private; needs a linked account) |
| `/item name` | An item found by name: shop price, cheapest listing, other matches |
| `/market name` | An item's market: listings, top buy order, medians and sales |
| `/inventory` | Your item count, value and most valuable items (always private; needs a linked account) |
| `/wallet` | Your credits, gems and lucky coins with the 24 hour change (always private) |
| `/events` | Events running now and the next ones in the coming two weeks |
| `/servers` | Servers that are up, with join buttons |
| `/bug` | A form that files a bug report, with up to three files (needs a linked account) |
| `/ticket` | The same for a support ticket |
| `/link` | Which Steam account your Discord is linked to, or how to link it |
| `/unlink` | Remove the link between your Discord and Steam accounts |
| `/sharing [state]` | Let others see your rank and profile with the `user` option, or stop it. Off by default. The choice also counts for global chat, where a linked member shows by default |
| `/help` | Every command with what it does (private) |

Commands that show something answer with a PNG card in titan.tf's look (`src/cards`); errors,
notices and the link commands stay text. `/rank` and `/leaderboard` have a card of their own.
Every game command is one file in `src/game` that says what to show as blocks
(`src/cards/panel.ts`); the card and its text version follow from them. A figure with a `currency`
shows that currency's icon before it (`src/cards/currency.ts`). A plain DM to the bot gets a short help card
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
- **Join buttons.** Discord buttons take web links only, so `/servers` links to
  `GET /api/servers/{id}/connect`, which redirects to the Play page. The page opens Steam, or
  says why it cannot (a phone, a server that is down or gone).
- **Image cards.** For a command with a card the bot first answers "thinking"
  (deferred, type 5, private when the reply is), draws the card with satori and
  `@resvg/resvg-wasm` and edits the reply through the interaction webhook (multipart,
  `payload_json` plus `files[0]`); that needs the interaction token, not a bot token. One
  card is drawn at a time, a card is kept 60 s, at most 20 wait. If drawing or the edit
  fails, the reply becomes an embed. Pictures come only from Steam's avatar hosts, from
  `SITE_URL/assets/` and from `media.titan.tf/looks/` (Titan 3D avatars on their backdrop)
  (https, 1.5 s, 1 MB, JPEG, PNG, GIF or WebP), else the card shows the initial. `IMAGE_CARDS=off`
  turns it all off.
- **Tickets.** `/bug` and `/ticket` (`src/tickets`) answer with a Discord form (modal,
  type 9). The sent form is an interaction of its own (type 5): the bot answers "thinking",
  privately, calls `POST /api/discord/bot/tickets` (up to 60 s) and edits that reply with
  the ticket's number and link. The API fetches the files itself, only from Discord's file
  hosts, and keeps pictures, short videos and text logs up to 10 MB each; what it leaves
  out is named in the reply. At most 20 forms are handled at a time.
- **Guild invites.** A guild invite sent as a DM has Accept and Decline buttons
  (`src/invite-buttons.ts`). A press comes here as an interaction (`src/game/invite-answer.ts`)
  and goes to `POST /api/discord/bot/guild/invites/{id}/answer` for the Discord account that
  pressed it. A settled or closed invite loses its buttons.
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

- **Sharing is opt-in.** `/rank user:@member` and `/profile user:@member` show a member's
  Steam name, SteamID, stats, guild and badges only after that member ran `/sharing state:On`. A new link starts with sharing
  off, and so does every link that existed before this command.
- **Global chat shows linked members by default.** What a linked member writes in the chat
  channel shows as their titan player. It stops when they run `/sharing state:Off`, turn off
  **Show me as my Titan player in chat** in Settings > Connections, or have a private profile.
  Whoever does not show as a player shows with their Discord name and username.
- **One answer for everything hidden.** Not linked, sharing off and a private profile all
  get the same reply, so the bot never tells whether a member linked a Steam account.
  The API enforces this, not the bot: it answers `not_found` in all three cases.
- **Private profiles stay private.** The API returns a private profile only to its owner,
  and then the reply is visible to them alone. `/rank player:name` and `/profile player:name` answer "No player
  found" for a private profile, as for a name nobody has.
- **`/unlink` removes the sharing and chat choices with the link.** Linking again starts with
  sharing off and with the player shown in global chat.

### What is stored

| Where | What |
|---|---|
| Bot | Nothing on disk. In memory: leaderboard rows and drawn cards for 60 s, Steam avatars for 10 minutes, and the ids of answered interactions for about 10 minutes (an interaction id names no user) |
| Presence service | In memory: the ids of users who got the DM help card in the last 10 minutes (cooldown). With staff answers on, the few it is sending right now |
| API database, `chat_messages` | A message written in the global chat channel: its text, the name used in Discord, and the member's SteamID when they show as their titan player. For everyone else a hash instead of the Discord id, and the Discord username when it differs from the name. Kept and deleted like every other chat line |
| API database, support tickets | A ticket from `/bug` or `/ticket`: what the member wrote, the files, and that it came from Discord. Kept and deleted like every other ticket |
| API database, `account` row of the link (written by the website's Discord sign-in) | The Discord id, the website user it belongs to, the Discord OAuth tokens and scope, creation and update time |
| Same row, written by `/sharing` | `shareRank`, true or false. Absent means off for the lookups and shown in global chat |
| Same row, written by Settings > Connections | `messageMe`, true or false: the bot may send guild invites as DMs. Absent means off |
| Same row, written by Settings > Connections | `showInChat`, true or false: global chat shows the member as their titan player. Absent means shown unless `shareRank` is false. `/sharing` removes it, so the newest choice counts |

### What is logged

| Where | What | Never |
|---|---|---|
| Bot (JSON lines on stdout) | Which command ran, how long it took, whether it failed, and for a failure the backend error ("backend timed out", "backend answered 401"). For a sent form: bug or ticket, the number of files and the outcome. At start: the backend origin, host and port | Who ran it, what they typed, player names, the token |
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
| `SITE_NAME` | no | Name in replies (default `Titan`) |
| `EMBED_COLOR` | no | Embed colour (default `#4bdeff`) |
| `BACKEND_TIMEOUT_MS` | no | 200 to 2800, default 2500 |
| `IMAGE_CARDS` | no | `on` (default): commands that show something answer with a PNG card. `off`: embeds only |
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
  once), finishes the work in hand (chat lines, counted activity, log posts, starboard)
  for at most 6 seconds, and exits 0.

| Variable | Required | Meaning |
|---|---|---|
| `DISCORD_BOT_TOKEN_FILE` | yes (or the next) | File with the bot token, owned by uid 10001, mode 400 |
| `DISCORD_BOT_TOKEN` | for local runs | The token itself. Not together with `_FILE` |
| `DISCORD_PRESENCE_TEXT` | no | Activity line, default `titan.tf`, cut at 128 characters |
| `DISCORD_PRESENCE_TYPE` | no | `0` Playing (default), `2` Listening, `3` Watching, `5` Competing |
| `DISCORD_DM_HELP` | no | `on` (default): answer plain DMs with the help card. `off`: no intents, no DMs |
| `BACKEND_URL` | no | The API origin, as for the command bot. Together with the next one it turns staff answers on |
| `BOT_API_TOKEN_FILE` | no | File with the command bot's `BOT_API_TOKEN` (or `BOT_API_TOKEN` itself for local runs, not both) |
| `DISCORD_COMMUNITY_GUILD_ID` | no | The community server's id, needed by the next two |
| `DISCORD_ROLE_SYNC` | no | `off` (default) or `on`: keep the roles of linked players |
| `DISCORD_ACTIVITY` | no | `off` (default) or `on`: count who is active, for credits |
| `DISCORD_CHAT_CHANNEL` | no | The id of the channel that carries global chat. Off when unset |
| `HOST`, `PORT` | no | Health server, default `127.0.0.1:3020` |

**Staff answers as DMs** (`src/dm-relay.ts`): every 15 s the service asks the API for staff
replies and closes on tickets that came from Discord, sends each as a DM and reports whether
it arrived. Off when neither setting is there. A wrong setting turns only this part off and
logs a warning; the bot stays online. Guild invites for players who turned on "Titan may
message me on Discord" come through the same queue, one DM per invite, with Accept and
Decline buttons. The API hands one out only while the invite is open and the player allows it.
An invite the service fetched but never reported (it stopped in between) is tried again for
a few minutes, while Discord still drops a repeat by its nonce, and then left out.

**Global chat** (`src/chat-bridge.ts`, off until `DISCORD_CHAT_CHANNEL` is set; needs the
backend settings, `GUILD_MESSAGES` and the privileged `MESSAGE_CONTENT` intent, View Channel,
Send Messages and Read Message History): every line of global chat, from the game servers and the website, is
posted in that channel, and what people write there shows in game and on the website, marked
"Discord". Posts ping nobody and show no link previews. A member who
linked their account appears as their titan.tf player, unless they turned that off or the
profile is private; everyone else under their Discord name with their username beside it,
without a profile. A ban, gag or mute of the linked player holds in both directions, shown
or not. The bot's own messages,
other bots and webhooks are never read back. Deleting a message in Discord takes it out of
global chat. Commands (`!` or `/` first) are not sent. A restart loses no line of the last
two minutes: the API keeps how far the channel is posted (`discord_chat_places`), and at a
new session the bot reads the newest messages of the channel.

**Community server** (`src/community.ts`), both parts off by default. Each needs its switch
above, the backend settings, and its own setting in the API:

- **Roles** (`src/role-sync.ts`, API `DISCORD_ROLE_RULES`): once a minute the API names up to
  25 linked members and the roles each should have: the highest level tier reached, Titan+,
  donor, the best season rank tier, and a role for each Maniac title held. The service compares that with Discord and changes
  only what differs, and only roles the rules name. Needs the Manage Roles permission and a
  bot role above the ones it gives. Titan+ (`plus=`) needs no opt-in: every linked
  subscriber gets it, also with a private profile, and loses it when Titan+ ends or the link
  goes. The other roles go only to members who ran `/sharing state:On`, never to a private
  profile. A banned player gets none. A Titan+ start, renewal or end, a link, `/unlink`,
  an unlink on the website and a sharing change are looked at within a minute or two, the
  end of Titan+ on time, a Maniac title won or lost after the daily run, everything else
  again every 6 hours. Someone who joins the server is looked at within a minute or two while
  the member log is on (`DISCORD_LOG_MEMBERS_CHANNEL`, the only part that asks Discord for
  joins), else within 6 hours. Each change is logged by the
  role's name (`presence: roles: added "Titan Plus"`), never a user id. Taking a role out
  of the rules, or switching the part off, leaves the roles already given where they are.
  **Maniac roles** (`src/maniac-roles.ts`): while `DISCORD_ROLE_RULES` is set and an admin has
  switched the Maniac titles on (`/admin/progression/maniacs`), the bot makes these roles
  itself, each one once a player who may have it holds the title: the title's name, one
  colour, no permissions, at the bottom of the list and so below the bot's own role. The API
  keeps their ids (`discord_maniac_roles`). The bot never changes or deletes a role, so staff
  may rename, recolour or move them (below the bot's role). One deleted in Discord is not made
  again. When Discord refuses, the bot tries again after an hour. To use a role of your own for
  a title, add the rule `maniac:<title>=<role id>`, where `<title>` is the last part of the
  title key: `maniac:titan`, `maniac:orange`, `maniac:mvm`, `maniac:zombie`, `maniac:scout`…
  (`packages/contracts/src/maniac-titles.ts` has them all). A wrong name switches the role
  rules off with a warning at boot. A role goes when its title goes, some days after the player
  last qualified.
- **Activity** (`src/activity.ts`, API `DISCORD_ACTIVITY_CREDITS`): asks for `GUILD_MESSAGES`
  and keeps in memory, per five minutes and channel, only the ids of who wrote. A channel
  counts when at least two people wrote in it. The API pays a linked player once per five
  minutes up to a daily cap, if the Discord account is older than 30 days and the player is
  level 5 or higher and not banned. It stores per player and day the amount and the paid
  slots, for three days.

Run it locally with `bun run presence` (token in the environment, never in a file in the
repository). Image: `docker build -f apps/discord-bot/Dockerfile.presence -t
hype-discord-presence .` from the repository root (one bundled script on the Bun base,
nothing installed). Tests: `test/presence.test.ts`, `test/presence-gateway.test.ts`
(fake socket and fake clock), `test/dm-relay.test.ts`, `test/drain.test.ts`,
`test/community.test.ts`, `test/maniac-roles.test.ts` and `test/chat-bridge.test.ts`.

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
5. Add the application to the server as a bot, with both the `bot` and the
   `applications.commands` scope. With `applications.commands` alone Discord installs the
   commands but no bot member joins, so the bot can't hold a role and role sync can't work
   (#806). The titan.tf application (client id `1579168657454530781`, a public value) is
   added with this link, opened by someone with Manage Server on the community server:

   https://discord.com/oauth2/authorize?client_id=1579168657454530781&scope=bot+applications.commands&permissions=2416036864&integration_type=0

   `permissions=2416036864` is View Channels, Send Messages, Embed Links, Attach Files,
   Read Message History, Manage Roles and Use Application Commands, nothing else. Adding
   it again keeps the registered commands. Then, in Server Settings, Roles, drag the bot's
   own role above every role it gives (level tiers, Titan+, donor, season ranks, Maniac):
   Discord lets a bot hand out only roles below its own.
6. Set the same default for the Add App button: Installation, **Guild Install** with the
   `bot` and `applications.commands` scopes and the permissions above; **User Install**
   with `applications.commands` only (or `PATCH /applications/@me` with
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
