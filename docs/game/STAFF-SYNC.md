# Staff sync: server admins and bans from titan.tf

Staff manage server admins and bans on titan.tf only. Every game server takes them from the API,
so nobody edits `admins_simple.ini` or `admins.cfg` on a server again. Same data rules as
renown.tf (shared spec `staff-sync-spec.md`, Titan section); Titan keeps its own per-player
transport (snapshot sections), Renown mirrors the shape below with `GET /api/game/staff`.

Code: website `apps/server/src/routes/admin/staff.ts`, `routes/admin/users.ts` (ban),
`services/admin/staff.ts`, `services/admin/bans.ts`, `services/admin/ban-scope.ts`,
`services/admin/server-scope.ts` (website tools), `services/admin/staff-sync.ts` (push);
game side `services/game/server-admin/roles.ts`, `bans.ts`, `log.ts`; scope rules
`packages/db/src/lib/server-scope.ts`; contract `packages/game-contract/src/domains/server-admin.ts`
(generated reference: [api/server-admin.md](api/server-admin.md)); plugin
`game/tf/addons/sourcemod/scripting/titan-admin.sp` with `titan-admin/roles.sp`, `bans.sp` and
`late.sp`.

## Data rules

| Field | Rule |
| --- | --- |
| `flags` | SourceMod admin flag letters (`abcdefghijklmnortz`), stored on the core `RoleGrant` with the immunity as `letters:N` (`abcdefgjk:80`) |
| `immunity` | Integer 0 to 100 |
| `expiresAt` | Unix seconds in the game sections; `null` means permanent |
| `servers` | Where a grant or a ban applies. `["*"]` = every server (stored as no field). Otherwise a list of entries, each a `GameServer` id (24 hex) or a mode `tag:<tag>` (every server whose registry `tags` hold the tag, also servers added to it later). At most 100 entries |

Role presets (web form, flags editable per person after picking the role). The role's own letter
is always set and letters of a higher role are dropped on save:

| Role | Letter that makes the role | Preset flags | Immunity |
| --- | --- | --- | --- |
| `root` (owner) | `z` | `z` | 100 |
| `admin` | `b` | `abcdefgjk` | 80 |
| `mod` | `o` | `acdejko` | 50 |

`root` always has every server. Ban rights in game: `d` (or site role mod and up) bans, `e` (or
site role admin and up) unbans.

No root tier in game (#1312): the role levels are for display and the website. On the game
servers every admin and root gets every SourceMod flag but root, `a` to `t` (`ADMIN_GAME_FLAGS`
in `services/admin/staff.ts`), whatever letters the grant holds; root also gets immunity 100.
`z` stays on the website only: the `roles` section never carries it, the plugin ignores it, and
the `titan-admins` group (`game/server/setup-admins.sh`) is `a` to `t` too. Mods keep the letters
of their grant. The commands that needed root now need an admin flag (`m` rcon for server
internals, `i` config for events and reloads, `n` cheats for spawning and god mode, `g` for
`sm_restartmap`). Dev Cmds (`sm_ent`, `sm_scmd`, ...) is the exception: only an account with the site role
`root` may use it, through the group `titan-owners` that titan-admin adds it to (#1765). Proof on a server: `sm_adminflags` (server console or rcon) prints each admin's
flags and how many admin commands they can use, and logs
`adminflags: summary admins N, root holders 0, admin commands N, needing root 0`. On the website mods and up may ban and
unban players they outrank (unchanged).

Staff whose grant is limited to some servers ban inside it only:

- On the website they must pick servers their grant covers (an entry of the grant, or a server
  one of its modes covers). A ban for every server, which is also the website ban, is refused
  with `OUTSIDE_STAFF_SCOPE` (403).
- In game their ban takes the scope of their grant and is game only (no user mirror, sign-out,
  trading closure, renewal stop or email). Their unban never clears a website ban.
- An expired grant keeps its scope: until the expiry job has demoted the site role it gives no
  rights on servers it did not cover.

The website tools that act on one game server follow the same server limit
(`services/admin/server-scope.ts`). Staff whose grant is limited to some servers use them on
the servers the grant covers only; anything else is refused with `OUTSIDE_STAFF_SCOPE` (403),
also for a server id that is not in the registry. Lists show only the covered servers.

| Tool | Route | With a limited grant |
| --- | --- | --- |
| Console commands | `GET`, `POST /api/servers/admin/rcon` | Picker and recent commands of the covered servers; commands go to those only |
| Reload plugins | `POST /api/servers/admin/plugin-reloads` | Covered servers only; `GET` shows only the reloads you sent |
| Registry | `GET /api/servers/admin/registry`, `PATCH /registry/:id` | Lists and edits the covered servers |
| New server | `POST /api/servers/admin/registry` | Refused: a new server is in no grant yet |
| Plugin token | `POST /api/servers/admin/registry/:id/token` | Covered servers only |
| Map pool servers | `PUT /api/servers/admin/map-pools/:id/servers` | Adds and removes covered servers only; the others stay as they are |
| Add a map | `POST /api/servers/admin/map-adds`, `POST .../map-adds/:id/start`, `POST .../map-adds/:id/retry`, `DELETE .../map-adds/:id` | Every server it reaches must be covered: picked ones, those of a picked template and those that play a picked pool |
| Maps of sponsors | `POST /api/servers/admin/sponsored-maps/:id/approve`, `POST .../sponsored-maps/:id/refuse`, `GET .../sponsored-maps/:id/files/:name` | Approve as for a map you add; refuse and download: the sponsored server must be covered |
| Plugins of sponsors | `POST /api/servers/admin/sponsored-plugins/:id/approve`, `POST .../sponsored-plugins/:id/refuse`, `GET .../sponsored-plugins/:id/files/:index`, `GET .../sponsored-plugins/:id/source/:index` | The sponsored server must be covered |
| Map of the week | `PUT /api/servers/admin/map-week/weeks/:week`, `PUT .../map-week/list`, `PUT .../map-week/live` | Refused: it is about every server |
| Game API events | `GET /api/game/v1/admin/events` | Events of the covered servers |
| Game API sync, trust, suspend, unsuspend | `GET /api/game/v1/admin/servers/:id/sync`, `POST .../trust`, `POST .../suspend`, `POST .../unsuspend` | Covered servers only |
| Install binding | `POST /api/game/v1/admin/installs/:installId/bind` | Both the server it is bound to now and the new one must be covered |

Not limited by the grant, because they are not about one server: the root only tools (remove
a server, integration settings, plugin version, staff), shared content (commands list, maps,
builds, news, map requests, the maps of a pool) and the read lists for mods (seeds, connects).
These follow the site role (mod, admin) alone. A grant for every server, and staff with no
grant row, are never limited.

A scope may only name registered servers and modes at least one server carries; anything else
is refused with `UNKNOWN_SERVER` (400), and an empty list is refused by the schema.

A ban for every server is also a website ban: it is mirrored onto `User.banned*`, signs the
player out, closes trading and stops renewals. A ban limited to some servers is game only: the
`Ban` row, the staff vote and the `bans` section of the servers it covers, nothing on the website.
In-game bans (`admin.ban` / `admin.unban` events) by staff with a grant for every server are for
every server. The title races (`services/titles/scores.ts`) follow the same rule: only a ban
for every server takes a player out of them.

## Game-facing shape (snapshot sections, private)

`roles`, computed for the calling server:

```json
{
  "flags": "abcdefghijklmnopqrst",
  "group": "",
  "immunity": 80,
  "expiresAt": null,
  "servers": ["*"],
  "siteRole": "admin"
}
```

- `flags` only holds what applies on the calling server, never `z`; admins and root get `a` to `t`. A grant limited to other servers gives
  no staff flags there and no site-role fallback either; Titan+ (`rt`) still applies.
- `servers` is the grant's scope, informational for the plugin.

`bans`, computed for the calling server:

```json
{
  "banned": true,
  "active": {
    "banId": "6650f1c2a9e4b1d2c3e4f5a6",
    "reason": "Cheating",
    "permanent": false,
    "expiresAt": 1765900000,
    "servers": ["tag:mvm"]
  }
}
```

- Only bans for every server and the ones whose scope covers the calling server are returned.
- The plugin kicks with the reason and end time, adding "on this server" when `servers` is not `["*"]`.

`shadowBan` (#261), for official servers; any other server always reads `active: false`:

```json
{ "active": true, "expiresAt": 1765900000 }
```

- The player keeps playing, deals no damage to other players, half damage to MvM robots and the
  tank, and takes double damage from others (`titan-admin/shadowban.sp`). Staff give and lift it on
  the player's staff page, with a reason and an end date; there is no command in game.
- It works only while the player does not know. No reason is sent to the server, and nothing in
  game, in a public log or on a page outside the staff console may mention it.
- It fails open: only a live answer counts, never the copy titan-api cached.

`comms`, for official servers; any other server always reads `null` twice:

```json
{ "gagUntil": 1765900000, "muteUntil": null }
```

- Staff mutes, gags and silences last until these times on every server, through a reconnect and
  a map change (`titan-admin/comms.sp`): basecomm alone forgets them at both. The length is the
  minutes after the name (`sm_gag <player> <minutes>`, at most 7 days), else 60 minutes.
- titan-admin sends each one as `admin.comms`; 0 minutes lifts it, from any server.
- One from a player vote or the server console stays on its server and is not in the section.
- With the API down the mute holds on the server where it was given; other servers follow when
  the event arrives.

Renown's flat `GET /api/game/staff` list maps one to one: `admins[]` = `roles` per player
(`flags`, `immunity`, `role` = `siteRole`, `servers`), `bans[]` = `bans.active` per player
(`reason`, `expiresAt`, `servers`).

## Refresh

1. Plugin start and every map change: titan-api reloads the player's cached snapshot from SQLite
   and fetches a fresh one (`Players_LoadCache` then `Players_FetchSnapshot` at
   `OnClientAuthorized`, which runs again for every player on a map change).
2. After every website change (grant added, edited or removed, ban, unban, ban lifted by a vote):
   the player's `roles`/`bans` revs are bumped (the long poll pushes them), and
   `sm_reloadadmins` is queued through the RCON command queue (`RconCommand`, issuer job
   `staff-sync`) on every ONLINE server the change covers, old and new scope both. titan-admin
   answers it by refetching `roles,bans` for every connected player: new flags apply, a newly
   banned player is kicked. A server with the command already waiting is not queued twice.
   Offline servers need nothing: they fetch fresh sections when players join.

## Partner servers (Renown, AOT)

Titan's staff are SourceMod admins on partner servers Titan trusts too (#57), without a hand-edited
`admins_simple.ini`. Staff set `titanStaff: true` on the server's row
(`PATCH /api/admin/partner-servers/:id`); its titan-partner plugin then pulls
`GET /api/partner/v1/staff` (signed with the partner key like the XP reports, empty payload) at
every map start and every 5 minutes, and adds the list in `OnRebuildAdminCache`, rebuilding the
admin cache when it changed. The list is the site's mods, admins and root with the `roles` flags
of a server in no mode (`services/partner-xp/titan-staff.ts`): grants limited to some servers or
modes give nothing there, admins and root get `a` to `t`, never `z`, Titan+ is left out. A staff
change reaches a partner within 5 minutes (no RCON queue: Titan has no RCON on those servers).
titan.tf down keeps the last list; a revoked key (401) or `titanStaff: false` empties it. Proof
on the server: the log line `titan-partner: N titan.tf staff are SourceMod admins on this server`
and `sm_titan_partner`. Test: `apps/server/src/services/partner-xp/titan-staff.test.ts`.

## Fail open

- A join is never blocked on an API error. Without a live `bans` answer the player joins,
  `banCheckSkipped` is logged and alerted, and the check retries in the background.
- Without a live `roles` answer the player keeps the flags of the last good snapshot cached in
  titan-api's SQLite store (`snapshot_values`; a failed section leaves the cached rows alone,
  caches older than 30 days are purged at map start), or none on a first join. The join is
  logged once per player as `admin.log {kind: "rolesCheckSkipped"}`, which opens the server's
  `rolesCheckSkipped` alert (staff game API page and the staff Discord channel), the same path
  as `banCheckSkipped`.
- A late answer is not a failure (#4174). While the API is online, a fast join can come before the
  API knows the player's session (`NOT_PRESENT`). The server then asks again and applies the live
  roles and bans when they come; staff are alerted when there is still no live `roles` answer after
  120 s, or no `bans` answer at the third retry (105 s). With the API down the alert goes at once.
  SourceMod log: `roles check: the live answer for ... came late`, `ban check: ...`.
- Tests: `scripts/game/staff-sync.test.ts` (roles with the API down keep the cached flags, in
  real SQLite with titan-api's own statements), `apps/server/src/services/game/server-admin/staff-scope.test.ts`,
  `apps/server/src/routes/admin/staff-sync.routes.test.ts`,
  `apps/server/src/routes/servers/admin/staff-server-scope.routes.test.ts` (website tools and
  the server limit), `apps/server/src/services/titles/region.test.ts` (title races and bans).

## Audit

Every add, edit, remove, ban and unban on the website writes the staff audit log
(`logStaffAction`, `ServerLog` with hostname `Website`), shown on /admin/logs, with the scope
in words ("on mode mvm", "on server #12"). Unbans are logged with their reason.

- A staff command or admin menu item that changes something calls `LogAction` after it worked:
  that line is the staff log on the website (`titan-admin/log.sp`, event `admin.log`).
  `LogMessage` and `ShowActivity` do not reach it. When it changes nothing it says why.
  `ReplyToCommand` in a menu callback goes to the console, so set
  `SetCmdReplySource(SM_REPLY_TO_CHAT)` around it. `scripts/game/staff-log.test.ts` checks the
  commands it lists; add a new one there.

## Plugin safety

titan-admin only uses SourceMod's admin API (`CreateAdmin`, `SetAdminFlag`,
`OnClientPreAdminCheck`, `NotifyPostAdminCheck`) and `KickClient`. The one exception is
`shadowban.sp`: it hooks damage with SDKHooks and takes single buttons away in
`OnPlayerRunCmd`, both only acting on a shadow banned player. No hooks into client memory or
anything anti-cheat related.
