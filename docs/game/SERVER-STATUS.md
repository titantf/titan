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
| Plugin events (`server.map`, `server.round`, `server.player`) | Map and MvM mission, round state, waves, SteamIDs, teams, classes, names, scores, plugin and SourceMod versions | The moment something changes, through the titan-api outbox |
| Plugin snapshot (`server.heartbeat`) | Everything above in one event: the reconcile | Every 5 minutes, and 60 s after a map start |
| Legacy `POST /heartbeat` | The same snapshot, from plugins deployed before these events | Every 60 s, until every server runs the new plugin |

Steam's Web API (`IGameServersService/GetServerList`) was rejected: it returns a delayed copy of
the same A2S data, needs a key and has a daily call limit. A2S is the same protocol, real time,
free, keyless and works whatever plugin a server runs.

## The live document (`server_live`, model `ServerLive`)

One document per server (unique `serverId`), updated in place. Fields: `online`, `since` (last
online/offline transition), `lastSeenAt`, `map`, `mission`, `status`, `currentWave`,
`totalWaves`, `players`, `connecting`, `bots`, `slots`, `locked`, `hostname`, the three
versions, `playerList` (steamId, name, team, class, score, joinedAt), `left` (recent departures),
`a2s` and `plugin` telemetry, and `stamps`: which source last set each part (`info`, `counts`,
`list`, `round`, `versions`) with its order key.

Rules (pure, `reduce-a2s.ts`, `reduce-plugin.ts`, `players.ts`):

- **Online** = A2S answered. **Offline** after 3 missed polls in a row (45 s), `since` = the last
  answer. Back online at the first answer. A plugin event in the last 45 s also proves the server
  alive (a server whose UDP is blocked does not flap). Going offline clears the player list.
- **Readers** use `isLive`: the poller's verdict while it runs (polled within 60 s); without a
  running poller (jobs off in development) the old rule on plugin data, live if under 180 s old.
- **Order keys.** Two events of the same plugin install are ordered by their outbox seq, anything
  else by time. Every part, every player row and every departure keeps the key of its last write,
  so a late older event never undoes a newer one, and a redelivered event changes nothing. The
  outbox already applies each event id once (`GameEvent` unique index).
- **Shared fields.** Name, slots, password and game version come from A2S while it answered in
  the last 45 s; the plugin's values only fill in when A2S is silent. Connecting players, playing
  bots (SourceTV and MvM robots excluded) and the SteamID list come from the plugin while it
  reports. When A2S sees a new map first, the old map's round state is cleared.
- **Reconcile.** A snapshot refreshes every row it lists, removes rows older than itself that it
  does not list (a missed leave), adds missing players (a missed join) and never touches rows
  written after it or re-adds a player who left after it.
- **Writes** are compare-and-set on `version` (poller and plugin may write at once). Plugin
  events are applied after their event transaction commits: the live document is a projection,
  never value, and a lost write is repaired by the next snapshot.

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
