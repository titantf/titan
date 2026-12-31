# Map pools, mission pools and the plugin switch on the game servers

How `titan-server` and `titan-mvm` follow what staff set in the admin panel for
one server (titantf/titan#690, missions: titantf/titan#1488). The website side is `GET /maps/pool`, `GET /plugins/wanted`
and `POST /plugins/report` in `/api/game/v1`.

## Map pool (`titan-server/mappool.sp`, `titan-server/mapvotes.sp`)

- Read 20 s after a map starts and every 5 minutes. `pool: null` means the server
  uses its own files again.
- The pool's maps, in order, become the map cycle file (`mapcyclefile`, below
  `cfg/`). Which missions a map plays comes from the mission pools below: the
  mission switches in a map pool do not change it.
- The Map pools page marks an `mvm_` map "No mission known" when the global
  mission list has none for it, and "No nav file" when a server said so the last
  time it played the map, or when staff uploaded the map without a `.nav`. The
  names are asked about once more before a save that adds such a map, and before
  a server gets a pool with one. It is a warning: "Save anyway" goes on.
- The map library (Servers > Maps > Library) shows the same marks, with a filter
  for them, and for each map its game mode, its missions, its pools and how many
  servers play one of those. The game mode is the one staff set on the map, or
  else the one its name starts with. The file size shows for maps that were
  added in the panel (Add maps); nobody measured the others.
- An admin can undo the last change of which servers play a pool or load a
  template, on the page of that pool or template or in the staff log. It puts
  each server back on what it had, all or none, and is refused once somebody
  changed one of them again. Changes from before this was built have no undo.
- Ultimate Mapchooser (Multi-Mod): each pool entry with a `group` goes into that
  vote group of every UMC map list named by `sm_umc_am/endvote/nominate/rtv/vc_cyclefile`.
  A group the server already had keeps its options (`maps_invote`,
  `default_min_players`) and each map its own keys (`display`); a new group is
  voted on (`maps_invote 1`). Entries without a group stay in the map cycle only.
- A Multi-Mod pool (titantf/titan#1511) is a whole `umc_mapcycle.txt`: categories
  in their order with all options, maps with theirs, notes, and categories and
  maps that are switched off (commented out in the file). The answer then has
  `pool.umc`: `lines`, the finished file from the writer the website uses too
  (`packages/contracts/src/umc-file.ts`), and `hash`. The plugin writes the lines
  as they are to every UMC map list; nothing of the server's own file is mixed in.
  A list with no map in it, or one KeyValues cannot read, is not used. A map on
  hold is commented out.
- The last such list is kept as `<file>.last`. While titan.tf is away nothing
  changes, and when `setup.sh` has written the server's own list again in that
  time, the last list is put back. It is deleted when the server gets another
  kind of pool, or none.
- UMC as built here does not read `group_weight`, `default_min_players`,
  `default_max_players`, `default_allow_every`, `min_players`, `max_players` and
  `allow_every`: umc-weight, umc-playerlimits and umc-postexclude are not in the
  build. They are kept in the pool and in the file, and do nothing.
- Every file written here starts with `// titan map pool <id> version <revision>`
  (with ` list <hash>` behind it for a Multi-Mod pool).
  The server's own file is kept next to it as `<file>.own`, byte for byte, and is
  put back when the pool is taken away.
- A map name or group the server cannot use changes nothing. Group names
  may not hold `"`, `{`, `}`, `\` or `/` (KeyValues reads `/` as a path), nor
  start or end with a space; the website should refuse them too.
- Map of the week (titantf/titan#377, Servers > Map of the week): the `map-week`
  job looks every 5 minutes. While an admin has it switched on, it puts the
  week's map in each pool that has maps of the same game mode, with a normal
  save of the pool, and takes the same entry out again after the week. So it
  reaches a server like any edit: no map change and no restart. A pool that had
  the map keeps it. Before that, each server of the pool is asked over RCON with
  `maps <name>`, which only lists files; one without the file, offline or with
  no answer yet keeps the pool out, and the page says which one.
- Log lines: `Map pool: N maps written to ...`, `Map pool: N maps in vote groups
  written to ...`, `Map pool: N maps in vote categories written to ...`,
  `Map pool: no answer from titan.tf, ... has the last vote categories again`, `Map pool: ... is the server's own map list again`.

## Mission pool (`titan-mvm/mission-pool*.sp`)

Which MvM missions a server plays (Servers > Mission pools). The website side is
`GET /mvm/missions`, `GET /mvm/missions/file` and `POST /mvm/missions/report`.

- The list has every mission that is on, for all maps. An installed mission that
  is not on it is off: not in the random pick, not in `!mission`, and TF2's own
  Change Mission vote for it is refused.
- **A map in no pool plays all its installed missions**: a map with none of its
  missions on uses all of them. **A new mission that ships with the servers goes
  on in the pool for all servers by itself**, once, when the site with it starts
  (`services/servers/mission-pools/shipped.ts`). Taken out by staff, it stays out.
- Without a list, or with an empty one, every installed mission plays.
- Missions in `configs/missions-pulled.txt` (#708) never play, also when they
  are on in a pool.
- The random pick goes by weight, 1 to 10: a mission with weight 3 comes up
  three times as often as one with weight 1.
- Read 20 s after an `mvm_` map starts and every 5 minutes, and kept in
  `data/titan_missions.txt`: first line the hash of the list, then name, weight,
  shown name, maker and sha256 with tabs between. While titan.tf is away the
  last list stays. A new list is used from the next map start, never during a map.
- An admin can upload one mission file (`.pop`) for a map that is there already
  (Servers > Mission pools > Upload mission). Its name says which map it is for.
  It must pass the checks a mission sent in by a player gets, a name in use is
  refused, and it goes on in the pools of the places the admin picks.
- Missions made or uploaded on titan.tf do not ship with the servers. The server fetches
  their files in parts to `data/titan_missions/<name>.<first 12 of the sha256>.pop`
  and copies them to `scripts/population/` at the next map start. Files that are
  no longer on the list are deleted there too. A failed download is tried again
  with the next answer of the list.
- The menu and the vote show such a mission as "Name by Maker".
- Once per map the server reports the list it uses: how many missions it plays,
  which ones are on but have no file here, whether the map has a nav file and
  whether rafmod runs. The admin panel makes its warnings from this.
- Log lines (`titan-mvm`): `Mission pool: N missions on, M installed here, K not
  on this server, O off, ... map X plays Y` at every map start (K: for maps this
  server has), `Mission pool: a new list of N missions is used from the next map
  on`, `Mission pool: fetched ...`, `Mission pool: could not fetch ...`.

## Plugin report and switch (`titan-server/plugins.sp`, `titan-server/pluginreport.sp`)

- 15 s after a map starts, the server reads `GET /plugins/wanted` and then posts
  `{plugins, revision}`: every plugin SourceMod has (`running` or `failed` with its
  error), each file SourceMod could not load (from the `Errors:` part of
  `sm plugins list`), and each file it switched off (`disabled`, with the name and
  version it had). At most 150 entries; a file name the website does not take is
  left out and logged.
- The off list is read again every 5 minutes. Changes happen at the map end, never
  during a round: an off file moves from `plugins/` to `plugins/disabled/` (also
  off after a restart), and a file this server moved comes back when it is no
  longer off. SourceMod unloads and loads them at the map change; the next map
  start checks that it did.
- A feature flag (Admin > Site features) can name the plugin that is the feature
  and nothing else (`plugin` in `packages/contracts/src/flag-registry.ts`; today
  `wearLoadouts`: `titan-tf2loadout`). While the flag is off, the plugin is in the
  off list of every server, above every template and exception. With the flag on
  again it comes back at the next map end (#329).
- Never switched, on any level: the core plugins (`PLUGIN_CORE_FILES`: what other
  plugins need, bans, moderation, staff rights, sign-in, saved items and credits,
  and the libraries of the game modes) and files that already are under
  `disabled/`. A file is never overwritten.
- A plugin another one needs (`PLUGIN_NEEDED_BY`, such as `titan-law` for
  `titan-quests`) stays on while that one is on. The website leaves it out of the
  list, and the server checks again with what it really has. The game has both
  lists in `titan-server/plugin-rules.sp`; `scripts/game/plugin-rules.test.ts`
  keeps them equal and reads the needs from the plugin sources.
- No answer, an error, or an answer without a whole off list: the last list stays.
- What this server moved is kept in `data/titan_plugins_moved.txt`. `setup.sh` reads
  it: an installed new build of such a plugin goes to `plugins/disabled/`.
- The report needs `TitanAPI_Post` (titan-api): one call with a JSON body, no
  outbox and no retry of its own; offline, the callback gets `httpStatus` 0. A
  report that did not arrive (0, 429 or 5xx) is made again after the next
  5 minute read of the off list; a refused one (4xx) waits for the next map.
- Log lines: `Plugins: reported N plugins (switch revision R)`,
  `Plugins: the report did not arrive (...)`,
  `Plugins: <file> is off`, `Plugins: <file> is on again`,
  `Plugins: <file> stays on, <other> needs it`.

## File list (`titan-server/filereport.sp`, #1076)

- 40 s after a map starts the server sends the names, sizes and times of its
  other files to `POST /plugins/files`: `gamedata/`, `translations/`,
  `configs/`, `extensions/` and `data/` below `addons/sourcemod/`, and the
  game's `cfg/`. Never contents. Staff see them on the server's **Files** tab.
- One folder per half second, at most 2400 files. They go in parts of at most
  600 files and about 56 KB: part 0 replaces the last list, the next ones add
  to it. `more` says how many were left out or are still to come. A phrases
  file of another language is a language on the main file, not a row. Files with
  a long number in the name (a SteamID, a date) are not listed. Files with other
  characters in the name (a space) are not listed and not in `more`: no upload
  can have such a name.
- The website drops names of files with keys or passwords before it keeps the
  list. It says who puts a file there: an upload (with "not there yet" and
  "another size"), Titan or SourceMod, or the server itself.
- A list that did not arrive (0, 429 or 5xx) is made again after 5 minutes.
- Log lines: `Files: reported N files (M left out)`,
  `Files: N files have a name the list cannot take, the first is <path>`,
  `Files: the list did not arrive (...)`.

## Uploaded plugins (#1749)

Admins upload a plugin, alone or with its gamedata, phrases, configs and data
files, at `/admin/servers/plugins/uploads` (staff API
`/api/servers/admin/plugin-uploads`), and pick servers, server templates or game
modes. Every upload of the same plugin is a new version; 50 are kept. Files
without a plugin are fine too (#1076): when an upload already has one of them
they are its next version, else an upload of their own, which counts as loaded
once a map started with them.

- `GET /plugins/uploads` is the server's own list (path under
  `addons/sourcemod/`, sha256, size), `GET /plugins/uploads/files/:sha` one of
  its files, and `POST /plugins/uploads/state` says what the host installed.
  `game/server/plugin_uploads.py` uses them every minute on the host
  (`game/server/PLUGIN-UPDATES.md`); the game server plugins do not.
- Files load at the next map change. A plugin that is switched off, or that a
  server has only for a game mode, goes to `plugins/disabled/`; for a game mode
  `GET /configs/current` loads it on that mode's maps.
- Loaded or failed comes from the plugin report above. A version that fails goes
  back to the last one that worked on that server, or off when there is none,
  and the staff log says why. So does one after which the server stays silent
  for 10 minutes. A plugin the map or its game mode has off is not judged on
  that map.
- Refused: Titan's own plugins and files (`titan*`, the core plugins, everything
  the release repos manage), files with keys, other file types, any path outside
  `plugins`, `gamedata`, `translations`, `configs` and `data`, over 8 MB
  together, over 100 files.

## Server templates

A server template is a map pool, plugins on or off, settings and game modes, kept
as one under Servers > Templates (`/admin/servers/templates`, staff API
`/api/servers/admin/templates`), with a tab for each. Admins make, edit, assign
and restore templates; moderators can look. Every change is in the staff audit
log, and every save is a version that can be taken back.

What a server runs is made of levels; a later one wins:

1. **All servers** (`/admin/servers/templates/all`): the base of every server.
2. **Its template**.
3. **The game mode** of the map (`/admin/servers/templates/modes/<id>`): map rules
   such as `vsh_*` with their own plugins and settings. Several templates can use
   the same game mode.
4. **Its exceptions** (`/admin/servers/<id>/exceptions`).
5. **The single map**, on the page of the game mode.

The page of a server shows the result for a map and where each value comes from.

- A server is on one template at most. Assigning it to a template moves it off
  the one it was on.
- An edit, a restore or a new server list reaches the servers at their next map
  change, never during a round. The revision goes up by one with every save.
- The template's pool wins over the pool staff gave the server itself; a
  template without a pool leaves the server on its own pool or rotation file.
  On the Map pools page such a server shows "From template <name>", and its
  pool cannot be chosen there.
- A plugin the template has off is off on every server of it: it is added to
  the server's `off` list in `GET /plugins/wanted`, and the Plugins page links to
  the page that has it off. All servers and the exceptions work the same way. Core plugins and names below
  `disabled/` are never off. "Fill from a server's last plugin report" puts
  every file the server reported in the template as on.
- Game modes come only from the server's template.
- An admin can mark a template for sponsors. `GET /api/servers/sponsor/templates`
  lists the marked ones, and
  `PUT /api/servers/sponsor/servers/:id/template` refuses any other. The owner
  and co-admins of a sponsored server pick one at
  `/servers/sponsored/manage/<server id>` (API `/api/servers/sponsored`), and
  what they change there is kept in the exceptions of their own server, never
  in the template.
- A pool or a game mode a template uses cannot be deleted, and a template with
  servers cannot be deleted.
- The list shows each server as `Running rN` (its last plugin report names this
  template and revision), `rN at next map change` or `No report yet`.

What the game API gives (`TemplateRef = {id, name, revision}`):

- `GET /maps/pool` and `GET /plugins/wanted` add `template: TemplateRef | null`.
  The `revision` of `/plugins/wanted` changes whenever staff change its `off`
  list, a template edit included; a feature flag changes `off` alone.
- `POST /plugins/report` takes an optional `template: {id, revision} | null`:
  what the server applied at this map start.
- `GET /configs/current?map=<map name>` (ETag and 304, a rate limit per server):
  `{template, settings: [{name, value}], plugins: [{name, on}]}`. `plugins` holds
  only what a game mode or a map line decides; what holds for the whole server
  is in `/plugins/wanted`. With no template and nothing set the answer is
  `{template: null, settings: [], plugins: []}`.

On the game server (`titan-server/template.sp`):

- Reads `template` from `/maps/pool` and `/plugins/wanted`.
- Calls `GET /configs/current?map=<map>` after the map configs ran and applies
  the per-map plugins, then the settings (a second later when it loaded a
  plugin, so that plugin's own config file does not undo them). A plugin that is
  off for the whole server is loaded from `plugins/disabled/` for the map. All
  of it is undone at the map end. When the website does not answer, the server
  asks again every 10 seconds during the first minute;
  `sv_cheats` and `rcon*` are never applied.
- Sends `template: {id, revision}`, or `null`, in `POST /plugins/report`.
- A template change shows one chat line and applies at the next map change.
- Log lines: `Template: <name> rN ...`,
  `Plugins: reported N plugins (switch revision R, template <id> rN)`.
