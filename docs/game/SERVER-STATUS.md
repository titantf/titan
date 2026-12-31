# Live server status

How the website knows which game servers are up, what they play and who is on them. Replaces
the heartbeat ping system (one `heartbeat_pings` row per server per minute plus one
`heartbeat_players` row per player, a server live while its newest row was under 180 s old).
Decided 1 Dec 2026 (owner seq 2077). Code: `apps/server/src/services/servers/live-state/`,
`apps/server/src/services/game/server-admin/status.ts`, plugin
`game/tf/addons/sourcemod/scripting/titan-server/status.sp` and `heartbeat.sp`.

## Sources

| Source | What it gives | When |
| --- | --- | --- |
| A2S poller (job `server-status-poll`) | Liveness, server name, map, players, bots, max players, password, game version; player names, scores and times (A2S_PLAYER) when the plugin has not listed the players recently | Every 15 s, every enabled server in parallel, 1 s timeout per packet, with the challenge handshake |
| Plugin events (`server.map`, `server.round`, `server.player`) | Map and MvM mission, round state, waves, SteamIDs, teams, classes, names, scores, who is AFK, plugin and SourceMod versions | The moment something changes, through the titan-api outbox |
| Plugin snapshot (`server.heartbeat`) | Everything above in one event: the reconcile; also the entity slots in use, the uptime of the server process and how the one before it ended | Every 5 minutes, and 60 s after a map start; also when another mission is loaded on the same map, 2 s after the API answers again, and within 5 s of a change in the number of slots kept for Titan+ (#4821) |
| Legacy `POST /heartbeat` | The same snapshot, from plugins deployed before these events | Every 60 s, until every server runs the new plugin |

Steam's Web API (`IGameServersService/GetServerList`) was rejected: it returns a delayed copy of
the same A2S data, needs a key and has a daily call limit. A2S is the same protocol, real time,
free, keyless and works whatever plugin a server runs.

## The live document (`server_live`, model `ServerLive`)

One document per server (unique `serverId`), updated in place. Fields: `online`, `since` (last
online/offline transition), `downSince` (when the last outage began), `lastSeenAt`, `map`, `mission`, `status`, `currentWave`,
`totalWaves`, `players`, `connecting`, `bots`, `slots`, `reserved` (last free slots still kept for Titan+ and staff,
from the plugin: those on the server fill them first), `locked`, `hostname`, the three
versions, `playerList` (steamId, name, team, class, score, joinedAt, afk), `left` (recent departures),
`a2s` and `plugin` telemetry, and `stamps`: which source last set each part (`info`, `counts`,
`list`, `round`, `versions`) with its order key.

Rules (pure, `reduce-a2s.ts`, `reduce-plugin.ts`, `players.ts`):

- **Online** = A2S answered. **Offline** after 3 missed polls in a row (45 s), `since` = the last
  answer. Back online at the first answer. A plugin event in the last 45 s also proves the server
  alive (a server whose UDP is blocked does not flap). Going offline clears the player list, the
  mission, the round state and the waves.
- **Silent plugin.** A server that answers A2S while its plugin sent nothing for 6 minutes shows no
  mission, round state or wave: the last ones it named can be long over.
- **A list with gaps.** After an outage (`listPartial`) or a silence of 6 minutes, single player
  events name only some of the players. Until the next snapshot such a list never lowers the A2S
  count, and nobody missing from it counts as gone.
- **Readers** use `isLive`: the poller's verdict while it runs (polled within 60 s); without a
  running poller (jobs off in development) the old rule on plugin data, live if under 180 s old.
- **Order keys.** Two events of the same plugin install are ordered by their outbox seq, anything
  else by time. Every part, every player row and every departure keeps the key of its last write,
  so a late older event never undoes a newer one, and a redelivered event changes nothing. The
  outbox already applies each event id once (`GameEvent` unique index).
- **Shared fields.** Name, slots, password and game version come from A2S while it answered in
  the last 45 s; the plugin's values only fill in when A2S is silent. Playing bots (SourceTV and
  MvM robots excluded) and the SteamID list come from the plugin while it reports. Connecting
  players are those A2S counts beyond a complete list, so the seat count and the list agree at
  every poll; the snapshot's own number is up to 5 minutes old. When A2S sees a new map first, the old map's round state is cleared.
- **Reconcile.** A snapshot refreshes every row it lists, removes rows older than itself that it
  does not list (a missed leave), adds missing players (a missed join) and never touches rows
  written after it or re-adds a player who left after it.
- **Away.** A player row with `afk` shows as away everywhere the website shows who is online
  (`liveCrowd` in `read.ts`; #200). titan-server sends the row again when the player goes AFK or
  comes back. A row without `afk` (an older plugin) is not away. The plugin sends `afk` only to an
  API whose bootstrap says `server.readsAfk`: an older one refuses the whole row.
- **Nobody there.** One answer that counts no client at all changes nothing: a full server can say
  0 for a moment while it changes map, and the join queue would give every seat away (#2202).
  When the next answer says the same, the counts are 0 and rows older than one poll are removed: those
  players left without a leave event (a crash, a quick restart, a leave during a map change), and
  an empty server hibernates, so its next snapshot may be far away.
- **Writes** are compare-and-set on `version` (poller and plugin may write at once). Plugin
  events are applied after their event transaction commits: the live document is a projection,
  never value, and a lost write is repaired by the next snapshot.

## Map changes in chat

titan-api sends `server.changing` when a server leaves its map for another one, and `server.map`
follows once the new map runs. The other servers' chat then reads "(EU - MvM x1000) is changing to
Upward" and "is now on Upward" (`services/chat/map-lines.ts`, collection `chat_map_lines`). A start
without the first line (a crash, a restart) is only shown when the map is different or the server
was away for 5 minutes (`since` and `downSince`). A change with nobody on the server is not shown,
nor is a server's second change within 2 minutes. None of it is stored as a chat message. The
website shows both lines in Global and in the server's own channel.

## Joins, leaves and hops in chat

`session.start` and `session.end` become one line each: "Kiwi joined HK - MvM x1000", "Kiwi left
...", or "Kiwi moved from SG - x10 to HK - MvM x1000" (`services/chat/player-lines.ts`, collection
`chat_player_lines`, kept 90 days). A leave waits 45 s and a join 4 s before it is written, so a
hop is one line and a reconnect, a map change or a server restart is none. Servers that are not on
the public list, players with a private profile and bots are never named. A player causes at most 4
lines per 5 minutes; more than 3 players who do the same on one server within 2 s share a line ("5
players joined ...").

The website keeps every line, in Global and in the channels of the servers it is about, without the
players a viewer blocked. The game servers print at most 10 lines a minute from the whole network,
only while the `crossServerChat` flag is on, never on a server the line is about, and only to
players who have "Global chat" on. The lines are not chat messages: stats, contracts, unread counts
and notifications do not see them. Lines still waiting when the API restarts are lost.

## Change notification

A write that changes what readers see bumps `revision` (and `updatedAt`) and calls the one
in-process publish function, `publishServerLiveChange` (`live-state/publish.ts`); subscribe with
`onServerLiveChange`. Poll times, round-trip times, misses and scores do not bump it. Browsers
hear of it through `GET /api/live` (docs/CONVENTIONS.md "Live updates"): each API replica reads
the bump from its change stream and sends a `servers` hint with the server's id, at most one per
3 s, and the client then reads `GET /api/servers` again. A client without a stream polls that
route, whose response carries `revision` (changes when any server changes) and `revision` and
`updatedAt` per server.

## Readers

Server list (`getServerViews`), navbar top servers, player count, RCON picker, favourites, global
search, event pages, sponsored-server status, seeding alerts, statistics, Discord seed messages,
XP boosts, the chat server directory and stats sampling (`server_stat` keeps its 5-minute samples,
now taken from the live documents) all read the live documents. The admin servers page shows per
server: online or offline since when, last A2S answer, last plugin event, sources and the A2S
round-trip time.

Chat members ("In this channel", `chat-directory.ts` `playersIn`) are the server's own list
(`ownSteamIds`). Open game sessions only fill in for a server whose list is missing or late, never
for one that lists its players, is empty or is offline: a session whose end event was lost stays
open for 10 minutes.

## Alerts

The job `game-server-watch` (`game/server-admin/server-watch.ts`) reads the live documents every
minute and checks each enabled server with a game API key that is not `dev` or suspended:

| Game alert | When | Closed |
| --- | --- | --- |
| `serverSilent` | `SERVER_ALERT_MISSED_HEARTBEATS` heartbeats in a row are missing (default 3, plus a minute: 16 min) | At the next heartbeat |
| `serverCrashed` | The server process started again and the one before it did not stop as planned: it crashed, or the machine died | An hour later |
| `entitiesHigh` | The most entity slots in use since the last heartbeat reached `SERVER_ALERT_ENTITY_PERCENT` of the engine's limit (default 90) | At the first heartbeat below it |
| `playersHigh` | More players are on the server than the number staff set | When fewer than that number are on it |

- **Restarts.** A heartbeat carries `uptimeS`, so a process that started after the previous
  heartbeat is a restart; a map change or a plugin update keeps the process. `lastExit` says how
  the old one ended: on every stop `game/server/crash-capture.sh` writes `/srv/titan/last-exit`
  (`<unix time> clean` or `crash`). A `systemctl` stop or restart, the daily restart and a TF2
  update are clean and never alert; a restart by `health-check.sh` after a hang counts as a crash.
  On a host that does not write the file nothing alerts. titan-server logs what it read at its first
  map: `Heartbeat: process up 85 s (-1 = unknown), 412 of 2048 edicts in use, last exit clean at 1798071829`.
- **Our own outages.** A heartbeat only counts when it arrives live, so missing ones are not
  judged until the API has run for 6 minutes.
- **Player count** (#409). The number for every server is in Admin → Servers → Config ("Player
  count alert", 0 = off, the default); Edit server has a number of its own for one server (empty =
  the number for every server, 0 = never). Each time the count goes over it is one post, also
  within the hour: dropping below the number re-arms it. At exactly the number, while players are
  still connecting after a map change and while the server does not answer, nothing changes.
- **Posts** (`server-alerts.ts`, for any check of a server) go to the staff tickets channel, the
  one ticket alerts use: one post per alert, at most one an hour per server and kind (the same
  claim as job alerts; `playersHigh` starts again when it closes), and what one run finds is one
  message. The post is noted before it is sent, so a restart never sends it twice.
- **The host's own alerts.** `game/server/staff-alert.py` sends what only the server's machine can
  see (StAC is off: `stac-watch.py`; our gamedata or SourceMod's own does not fit a TF2 update:
  `tf2-update.sh`; a TF2 update does not install for 30 minutes: `tf2-update.sh`, #3188; the disk is 92% full: `health-check.sh`, #2422) to `POST /server/staff-alert` with the server's API key, and the API posts it in
  the same channel as the titan.tf bot (#1339). No game server holds the bot's token.
- **The plugins' alerts** (#3159). A stalled MvM wave (`titan-mvm/stall.sp`) and a join without a ban or
  role check (`titan-admin`) take the same route through `titan/staff-alert.inc`, so a server needs no
  `admin` capability and no player on it to tell staff. The alert waits in the plugin and is sent again
  each minute for half an hour while the website does not answer; the server log ends with `staff alert
  sent` or the reason it was not. One open alert is one post: a stall that was quiet for 30 minutes, or a
  skipped check that was quiet for a day, is a new one. With the capability a skipped check goes as
  `admin.log`, which also names the player in the staff log; both share the open alert.
- **What the anti-cheat saw** (#2911). StAC only logs (`cfg/stac.cfg`, no bans). `stac-watch.py` reads
  its log and sends what one player did to `POST /server/anticheat-detections`: a minute after the
  first detection, then at most every 30 minutes. `anticheat-detections.ts` keeps one row per player
  and server until 6 hours pass without a detection, and posts one alert for it in the same channel,
  plus one more when another kind of detection comes in. Rows are staff only (`/admin/users/<id>`,
  tab Moderation) and go after 12 months.
- **Player calls** (#1875). `!calladmin` or `!call` in game (`titan-admin/call.sp`, `call_send.sp`) goes to
  `POST /server/staff-call`: the call is kept as a player report (`/admin/reports`) and posted in the
  same channel with the server, map, both players, the reason and a join link. A player waits 3
  minutes between two calls, and one player called for on one server is one alert per 10 minutes
  (`staff-call.ts`). When the alert is given up both waits end at once; when it is queued the feed
  tries again for 15 minutes. The answer leaves within 6 seconds, before the plugin hangs up (10 s): when
  Discord is slower the player reads "did not confirm" and the post goes on. Staff on that server read
  the call in chat, also while the website does not answer.
- A server that is switched off for good must be disabled in the registry; that closes its alerts.

## Presence

Snapshots now come every 5 minutes instead of 60 s, so `game-presence-sweep` first refreshes the
open sessions of the players a live document lists (`presence-live.ts`, once a minute) before it
closes sessions silent for 10 minutes. MOTD tokens (2 min) and the supersession trust check
(3 min) keep working for idle players. Corroboration of `session.start` reads the `server_stat`
samples around the event's time and the live count; a snapshot replayed more than 180 s late (an
outage backlog) raises the `server_stat` sample of its own time instead of the live document.

## Old collections

`heartbeat_pings` and `heartbeat_players` get no new rows. They stay readable for old history and
clear themselves through their 7-day TTL index; a later cleanup can drop them.
