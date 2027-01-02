# Titan game servers: install and update

One script sets up a Titan TF2 server from a bare Ubuntu 22.04 machine, and the same script updates it in place. Nothing is copied by hand.

```bash
# new or existing server, as root
curl -fsSL https://raw.githubusercontent.com/titantf/titan/main/game/server/setup.sh | sudo bash
# later updates (same result)
sudo /srv/titan/src/game/server/setup.sh            # --ref <branch|sha>, --restart, --no-restart
```

On a new cloud VM, pass [`cloud-init.yml`](cloud-init.yml) as custom data and the server sets
itself up on first boot (log: `/var/log/titan-setup.log`, then `/srv/titan/setup.log`).

## What it installs

| Part | Where | Notes |
|---|---|---|
| TF2 dedicated server (app 232250) | `/srv/tf2/server` | user `tf2`; updated before every start; the check every 5 min restarts an empty server at once, and with players on warns in game (10, 5, 1 min) and restarts at the next map change or within 15 min, in an MvM run after the mission or 4 h later at most (`tf2-update.sh`, titan-server `tf2update.sp`, titantf/titan#940); the same check restarts an empty server once the game holds over 2 GB, because TF2 never frees what map changes load (titantf/titan#72) |
| This repo, sparse (`game/`, `packages/game-contract`) | `/srv/titan/src` | checked out at `--ref` (default `main`); the commit is in `/srv/titan/build/COMMIT` |
| Metamod, SourceMod 1.12, REST in Pawn | `tf/addons` | from `game/vendor/lock.json`, sha256 checked (`game/scripts/vendor.sh install`) |
| Plugins | `tf/addons/sourcemod/plugins` | compiled at setup with the pinned compiler (`vendor.sh fetch compiler`, `game/scripts/compile.sh`, warnings are errors): `titan-mapfetch` and `titan-chattag` ([Chat tag](#chat-tag-and-wording)) plus `TITAN_PLUGINS`; stock SourceMod plugins from `TITAN_SM_STOCK`; any other `.smx` is moved to `plugins/disabled` |
| `server.cfg`, `mapcycle.txt` | `tf/cfg` | written from `/etc/titan/server.env` and `/etc/titan/mapcycle.txt`: cheats off, uploads and server downloads off, FastDL `https://fastdl.titan.tf/tf/`. RCON listens on TCP on the game port and is protected by its generated password and the cloud firewall (no TCP rule for the game port); `sv_rcon_whitelist_address` is the machine's own address (`players.py address`) and only spares local scripts from failed-login bans, which would also stop `players.py`. titan-server blanks `rcon_password` a minute after each map start (website RCON goes through the Game API), so rcon works only in that first minute; the scripts count players with `players.py` (the public server query, sent to the VM's own address because TF2 ignores it on 127.0.0.1) instead |
| Secrets | `/srv/titan/secrets` (root, 600) | `rcon` (generated once), `join` (empty: no join password), optional `api-token` |
| Admins | `/srv/titan/admins/titan-admins.list` | one SteamID64 per line, kept only on the VM; written as group `titan-admins` (every flag but root, `a`-`t`, immunity 90; nobody gets `z`, #1312) |
| MvM missions | `tf/scripts/population` | the Machine Attacks popfiles from `game/custom/mvm/population` ([MvM x1000 server](#mvm-x1000-server)) |
| Map helper | `/srv/titan/bin/mapfetch.py`, `titan-mapfetch.service` | maps on demand, below |
| systemd | `titan-tf2`, `titan-mapfetch`, `titan-stac-watch`, `titan-console-feed` ([live console](LIVE-CONSOLE.md)), `titan-demo-upload` (only with `TITAN_SOURCETV=1`: [recorded games](DEMOS.md)), `titan-tf2-update.timer`, `titan-tf2-health.timer` ([health check](HEALTH-CHECK.md)), `titan-log-memory.timer` (the game's logs are in memory, with a copy in `/srv/titan/logs-on-disk` every 5 minutes: `log-memory.sh`, titantf/titan#2834). The plugins' local databases (`data/sqlite`) are on a file system of their own, `/srv/titan/database/image`, with a copy from the last stop in `/srv/titan/database/on-disk` (`database-disk.sh`, titantf/titan#2834) | plus a daily log and map clean-up (`/etc/cron.d/titan-tf2-clean`) and a limit of 2,000 MB for the system log (`/etc/systemd/journald.conf.d`, titantf/titan#2441). Login sessions (SSH, also with `sudo`) get one tenth of the game's processor share when both want it; on an idle processor nothing changes for them (`/etc/systemd/system/user.slice.d/titan.conf`, titantf/titan#2506) |

The firewall is the cloud's (Azure NSG): UDP only on the game port (never TCP: RCON listens on
TCP there), and SSH only from admin addresses. The script opens no ports. Any daily on/off
schedule is set on the VM in the cloud, not here.

For a production server, pin the commit: `TITAN_REF=<sha>` (or `--ref <sha>`) and the `curl`
URL at that sha instead of `main`, so a push to `main` does not reach the server's root shell on its next setup run.

`setup.sh` runs as root, but everything it writes under `/srv/tf2` (SteamCMD, the Metamod and
SourceMod install, plugins, configs, maps) is written by the `tf2` user. Root keeps only
`/srv/titan`, `/etc/titan` and systemd: root downloads and checks the vendor archives into
`/srv/titan/vendor-cache`, and `tf2` installs from there. As a second guard it stops (exit 3) when
a folder on the way, or anything under `tf/addons` or `tf/cfg`, is a symbolic link (a stock
install has none). Remove the link and run it again. Files that older versions left owned by
root are given back to `tf2` once (only with `fs.protected_hardlinks` on, the Ubuntu default).

### Settings: `/etc/titan/server.env`

Written with defaults on the first run and never overwritten (new keys are appended). Edit it and run `setup.sh` again.

| Key | Default | |
|---|---|---|
| `TITAN_HOSTNAME` | `titan.tf \| Test Server` | |
| `TITAN_PORT`, `TITAN_MAXPLAYERS`, `TITAN_MAP` | `27015`, `24`, `ctf_2fort` | The public x1000 and MvM servers run `32` slots, the most TF2 takes without `-unrestricted_maxplayers` (do not use that flag). Slots are a start argument: a change needs `--restart`, a map change is not enough. Check `systemctl cat titan-tf2` for a drop-in that sets its own `ExecStart`, because it wins over this file. At 32 on x1000 keep the edict guard loaded ("Edict guard" below). `TITAN_MAP` is the map of a first start only, see "The next map" |
| `TITAN_PLUGINS` | `titan-api titan-law titan-modes titan-server titan-chat titan-maps titan-seasonal titan-mvm` | the set that is safe without a Game API key; `titan-admin` is skipped while there is no key (`secrets/api-token` and `TITAN_API_URL`; it kicks every player without ban data), and built when the key is installed in the same run |
| `TITAN_SUPPLY` | `1` (not written to the file) | supply drops, vaults, chests, faucets and oddities: `setup.sh` adds `titan-supply` whenever `TITAN_PLUGINS` has `titan-economy` or `titan-consumables`; `0` keeps it off. The same for `TITAN_TF2LOADOUT`: `titan-tf2loadout` (TF2 loadouts, titantf/titan#1726) goes with `titan-robotweapons`. And for `TITAN_HUNT`: `titan-hunt` (The Hunt, titantf/titan#387) goes with `titan-economy`; it asks the website twice a minute and does nothing else until staff start a hunt. And for `TITAN_MERCHANTS`: `titan-merchants` (the merchants on the map, titantf/titan#340) goes with `titan-economy`; no extension needed. And for `TITAN_AUTOPLAY`: `titan-autoplay` (a bot plays for AFK players, titantf/titan#1417) goes with `titan-players`, on every server but an idle one |
| `TITAN_SM_STOCK` | the `keep` list of `game/vendor/stock-plugins.json` plus `mapchooser nominations rockthevote` | |
| `TITAN_MAP_CAP_GB` | `15` | most space downloaded maps may take |
| `TITAN_MIN_FREE_PCT` | `20` | share of the disk that stays free after a download |
| `TITAN_ROTATION_MIN_FREE_PCT` | `10` | the floor for a map in the rotation or the campaign, once every other downloaded map is gone (titantf/titan#1273) |
| `TITAN_MAP_KEEP` | `mvm_ma_*` | name patterns (space-separated) of downloaded maps that are never evicted: the Machine Attacks campaign |
| `TITAN_MAP_MAX_MB` | `600` | biggest single map download (compressed) |
| `TITAN_MAP_MAX_BSP_MB` | `2048` | biggest single map after decompressing; bigger is refused while decompressing |
| `TITAN_API_URL` | unset | Game API base URL, used with `secrets/api-token`. `TITAN_SOURCETV` (default `0`, not written to the file): `1` starts SourceTV with one slot more than `TITAN_MAXPLAYERS`, to record games ([DEMOS.md](DEMOS.md)); needs `--restart` |
| `TITAN_LOCK` | `1` | load `titan-lock` (below); `0` only on a production server that wants sprays and map server commands |
| `TITAN_MODE` | empty | (an idle server keeps it empty and sets `TITAN_IDLE=1`, and `TITAN_IDLE_TARGET` once it has a [farm target](IDLE-SERVER.md#the-farm-target): [IDLE-SERVER.md](IDLE-SERVER.md)) `x1000`: the TF2x1000 game mode (weapon stats x1000, `plugins/tf2x1000.sp`, stats from `configs/x1000.default.txt`) with tf2attributes 1.7.5.1 (built from `plugins/tf2attributes.sp`, upstream with an unload fix, #885; gamedata from the release, sha256 pinned in `setup.sh`). Every server runs the 32-bit `srcds_run`: tf2attributes, the anti-cheat and the crash dumps have no 64-bit build. It also sets up RTD (`!rtd`), as `TITAN_IDLE=1` does: RTD 2.5.5 (Phil25's, built from the commit pinned in `plugins/rtd/fork.env` with our fix, #1813: [plugins/rtd/README.md](plugins/rtd/README.md)) with its perks and phrases into `plugins/disabled/rtd.smx`, and `cfg/sourcemod/plugin.rtd.cfg` from this repo; with `TITAN_GAMEMODES=0` or `mvm` it also goes into `plugins/` (loads on every map), with `1` the game mode config loads it |
| `TITAN_GAMEMODES` | `0` | `1`: the old Hub's game modes, see [Game modes](#game-modes-old-hub); `mvm`: the MvM server's map configs and cash regen, see [MvM x1000 server](#mvm-x1000-server). Slender Fortress (`1`) and walking pets need `TITAN_CBASENPC=1`: a new settings file has it, an older one gets it by hand |
| `TITAN_HUB_PLUGINS` | empty | the old Hub's and Multi-Mod server's always-on plugins to load, by name from `plugins/disabled/hub/`, `plugins/disabled/` or `plugins/disabled/archive/{multi-mod,aot,freak-fortress,hub-aot,hub-dev}/`, see [Hub plugins](#hub-plugins) |
| `TITAN_SNOWFALL` | `0` | `1`: TF2's own snowfall at Christmas on normal maps, `2`: on MvM maps too (`titan_weather_snowfall`, at most 500 flakes for each player, only over open ground). A trial on one server until it is shown that nobody drops with it (titantf/titan#1326); it turns itself off when the games of two players go quiet within a minute and they drop, and `titan_snow_reset` in the server console lets it snow again. `TITAN_SNOWFLAKES=1` (default `0`): bigger flakes around each player with it (`titan_weather_snow`, at most 150 for each player); without them the snow is hard to see by day |
| `TITAN_MVM_DEFENDERS` | `6` | most human defenders (RED) on MvM maps, `6` to `10`; written to `cfg/titan-mvm.cfg` (run from `server.cfg`) as TF2's own `tf_mvm_defenders_team_size`, with `tf_mvm_max_connected_players 10`, through `sm_cvar`; leave room for the robots in `TITAN_MAXPLAYERS` (10 + 22 = 32). titan-mvm scales the robots to the human defenders on `mvm_` maps: 6 play as designed, fewer take robot health and damage down, more add robot health (`titan_mvm_scale*` convars, docs/game/CONVARS.md) |
| `TITAN_MVM_EXTENDED_UPGRADES` | `1` | `1`: many more upgrades at the station of every MvM map without an upgrade list of its own, `0`: TF2's own list there; written to `cfg/titan-mvm.cfg` as `titan_mvm_extended_upgrades`, read at the next map start (titantf/titan#1640). `TITAN_MVM_BUFFS` (default `1`): players spend leftover MvM cash on buffs for a wave with `!buffs`, `0`: no such menu; written there as `titan_mvm_buffs` (titantf/titan#2006) |
| `TITAN_SV_REGION` | `4` | Steam server browser region, written to `server.cfg` as `sv_region`: `0` US East, `1` US West, `3` Europe, `4` Asia, `255` world. The EU servers use `3` |
| `TITAN_PLACE` | empty | where the machine runs (`US`, `DE`, `HK`: 2 or 3 capital letters, always the country), shown instead of the region in the server name (`titan.tf US \| x1000`, the Machine Attacks name too) and written to `server.cfg` as titan-server's `titan_place`. Empty: `setup.sh` asks Azure's instance metadata for the VM's location and looks it up in `places.tsv` (generated from `packages/game-contract/src/server-places.ts` by `gen-sp.ts`, do not edit), and leaves it empty off Azure. `sv_region` and the website's region (HK/US/EU) do not change |

### Lock-down

titan-server sets `sv_allowupload 0` (Security hold), `sv_allowdownload 1` and `sv_allow_point_servercommand always`
on every map. That fits production, not an open test server that loads community maps from FastDL.
`titan-lock` (`plugins/titan-lock.sp`) hooks those cvars and `sv_cheats` and puts them straight back
to `0`, `0`, `disallow` and `0`, logging once per map when something changed them.

### Chat tag and wording

A chat line starts with `titan.tf | ` only when it answers the player who reads it: the answer to their command or
menu, a refusal or an error (#7027). A line to everybody, a game event, a reward, a hint and every line that shows a
player's name loadout have no tag. [CHAT-TAG.md](CHAT-TAG.md) has the rules for our own plugins (`Titan_PrintToChat`,
`Titan_PrintPlain`) and how `titan-chattag` changes the lines of stock and third-party plugins. Logs and console keep
`[SM]` for scripts.

Titan's own words for votes, nominate, rtv and menus are in `tf/addons/sourcemod/translations/`:
setup.sh installs them over the stock files on every run, so edit them here, not on the server. The
colour names in them (`{titanblue}`...) work in chat only. A player with another game language reads
SourceMod's own translation, with the same tag.

### The Game API key

Put the server token in `/srv/titan/secrets/api-token` (root, 600), set `TITAN_API_URL`, add the
plugins that need the key to `TITAN_PLUGINS`, delete `tf/addons/sourcemod/data/sqlite/titan_local.sq3`
(the offline queue) unless it should reach production, and run `setup.sh`. `api.cfg` is written
from those; it is never in git.

## Maps on demand

The FastDL holds thousands of maps (over 80 GB compressed), far more than a server's disk, so a
server keeps only:

- its rotation (`/etc/titan/mapcycle.txt`): every missing rotation map is fetched at setup;
- maps someone asked for, until the cap needs the room.

When `changelevel` (console or rcon), `sm_map`, `sm_setnextmap`, `sm_votemap` (admins) or
`sm_nominate` names a map that is not on disk, the `titan-mapfetch` plugin holds the command, the helper
downloads `<map>.bsp.bz2` (and its navigation mesh `<map>.nav.bz2`) from FastDL, and the command
runs again once the map is there. A map that
is not on FastDL, too big, or does not fit is refused with a chat message and nothing changes. A
missing map set with `sm_setnextmap` becomes the next map once it is there, and the map change waits
for it. Admins can prefetch with
`sm_fetchmap <map>`. Downloads run one at a time; a request that comes meanwhile waits in a queue
(at most 16) instead of being refused.

Map votes (Ultimate Mapchooser) work the same way. SourceMod refuses UMC's `SetNextMap` for a map
that is not on disk, so `sm_nextmap` would stay empty and the game would go to the first map of its
own `cfg/mapcycle.txt` instead. The plugin takes the winner from UMC's `UMC_OnNextmapSet` forward,
downloads it first in the queue and tells everyone. The map change waits for it: the game's
end-of-map `changelevel` and UMC's own change are held, with a chat line every 10 seconds, and go to
the winner once it is on disk. If the download fails, the server stays on the current map (it
becomes the next map) and the chat says why.

Workshop maps never come from the FastDL. The Hub's `umc_mapcycle.txt` lists them as
`"workshop_<id>" { "display" "<map> (Group)" }`; when one of the commands above (or `sm_fetchmap`)
names such a map by its name, in any letter case and with or without the group suffix, the plugin
runs it again with the id (`workshop/<id>`, or `workshop_<id>` for `sm_nominate`), and the game
downloads the map first (`[TF Workshop] ... download queued`): a map change waits for that, 60 seconds at most (titantf/titan#6327).
`workshop_<id>` and `workshop/<id>` work as typed. A map already on disk under exactly the typed
name loads from disk. `sm_workshopmaps` (change-map flag) lists every Workshop name the plugin knows
with its id; it rereads the map cycle and the Workshop folder at most every 10 seconds. A name that
is not on disk, not on FastDL and not in the Workshop list gets "no map has that name on this
server, the Titan FastDL or the Workshop map list".

Players without the change-map admin flag can only make the server fetch a map of the mapcycle,
through `sm_nominate`, once per `titan_mapfetch_player_cooldown` seconds (default 60); any other
name goes to `nominations.smx`, which refuses it. A player's download message goes only to that
player; admin and console downloads are announced to everyone.

### The next map

The map that was chosen is the map that loads (titantf/titan#714). In this order: an admin's change
(`sm_map`, the admin menu, `changelevel`), then the newest of a map vote (also RTV) and
`sm_setnextmap`, then the first nomination when no vote used it, then the rotation (maps that are not
on disk, and Christmas maps [outside their season](CHRISTMAS-MAPS.md), are skipped). `titan-mapfetch` does this on every server, with the stock map vote and with UMC
(UMC keeps its nominations and groups to itself).

After a won MvM mission TF2 asks for `mvm_decoy` on every tick, and SourceMod puts the next map in only
once. The plugin sends every ask to the chosen map and drops leftover ones on the new map, also right after
its own update. At the end of a game the change waits for a stock map vote that still runs (a vote without a
winner goes on to the next map), for a download and for an admin's `sm_map`. A change to any other map
than the next one or the game's own pick is never stopped, unless the map is [on hold](MAPS-ON-HOLD.md).

The plugin keeps the running map and the chosen next map in
`tf/addons/sourcemod/data/titan-map.txt`. After a crash, a restart or an update `titan-tf2.service` asks
`bin/boot-map.sh` for the map to start on: the chosen next map, else the map that was running.
`TITAN_MAP` is for a first start, for a map that is gone, for a workshop map (it cannot be the first
map) and for a map that was started 3 times in 10 minutes. The server also starts on `TITAN_MAP` when
`boot-map.sh` or its file is missing or broken.

```bash
journalctl -u titan-tf2 | grep -E 'boot map:|next map:|map change|map started:|leftover'   # which map and why
```

The helper (`mapfetch.py`, listening on 127.0.0.1 only):

- downloads to a temp file and checks the length, the MD5 against the FastDL ETag (when it is a plain
  MD5), the bzip2 CRCs and the BSP header and lump bounds, and only then renames it into `maps/`,
  so a half file never loads; the same goes for the map's `.nav`, which MvM robots and bots need
  (without it the wave never starts: "No Nav Mesh" in the log). A map already on disk without a nav
  gets it on the next `ensure` or `rotation`, or when it starts or is the next map; a nav FastDL does not have is asked again after a day
  (`TITAN_NAV_RETRY_S`). Decompression stops past `TITAN_MAP_MAX_BSP_MB` or when the disk
  would drop under half the free-space floor, so a small file that expands to many GB cannot fill the disk;
- keeps downloaded maps (with the navs it downloaded) under `TITAN_MAP_CAP_GB` and the disk at least `TITAN_MIN_FREE_PCT` % free,
  dropping the least recently played downloaded maps first;
- never deletes stock maps or anything it did not download, nor a rotation or campaign map (`TITAN_MAP_KEEP`),
  the current map or the next map. When room cannot be made it deletes nothing and refuses (`no_space`).

```bash
sudo -u tf2 python3 /srv/titan/bin/mapfetch.py status          # cap, use, downloaded maps
sudo -u tf2 python3 /srv/titan/bin/mapfetch.py ensure <map>    # fetch now
sudo -u tf2 python3 /srv/titan/bin/mapfetch.py evict           # apply the cap now
journalctl -u titan-mapfetch                                   # what it fetched and evicted
```

The FastDL's firewall lets the game's own user agent through, which the helper uses.

## Anti-cheat

Setup installs StAC 6.4.0 (titantf/titan#614, [sapphonie/StAC-tf2](https://github.com/sapphonie/StAC-tf2),
pinned release) with the extensions it needs on every server. It only watches: detections go to
`addons/sourcemod/logs/stac/` and to admins in the server console, and nobody is kicked or banned by it.
The settings are `game/server/cfg/stac.cfg`, installed again on each run. x1000 weapons and the MvM
plugins change fire rates, speed and view angles, which a strict setting would take for cheats. Its
`webcon` extension is left out.

StAC logs "unloaded" with a tamper alarm whenever SourceMod reloads it. Setup copies a file only when its
content changed, so a setup run no longer reloads StAC at the next map change, and `titan-lock` loads it again when
it stopped after `sv_cheats` was turned on (titantf/titan#995). A real unload alerts staff on Discord
(`stac-watch.py`): `staff-alert.py` sends it through our API, so it comes from the titan.tf bot (titantf/titan#1339). The same service reads StAC's own log and sends what it detected, for staff only (titantf/titan#2911).

If a limit in `stac.cfg` is turned on, StAC's bans go to the website through `titan-admin`, not to
`banned_user.cfg` (titantf/titan#673): 7 days for the account and the player's IP address, with a reason that starts
with `[StAC]`. Staff see and lift them on titan.tf/admin. `titan_anticheat_ban_ip 0` in
`cfg/sourcemod/titan-admin.cfg` leaves the address out. An admin's `sm_banip` and `sm_unban <ip>` in game use the
same list (titan.tf/admin/ip-bans); in the server console they stay local to that server.
If the ban event cannot be queued (the website is offline, or titan-api is not loaded), SourceMod's own `sm_banip` runs with the typed length, which can be permanent: after an outage, check `listip` in the server console.

## MvM x1000 server

Mann vs. Machine with TF2x1000, up to 10 defenders, and the Machine Attacks campaign (redmyclan's
story in hamn's New Version remakes, `game/custom/mvm/README.md`) in the rotation.
`/etc/titan/server.env`:

```bash
TITAN_MODE=x1000
TITAN_MAXPLAYERS=32        # 10 humans + 22 robots
TITAN_MVM_DEFENDERS=10
TITAN_MAP=mvm_decoy
TITAN_GAMEMODES=mvm
TITAN_HUB_PLUGINS="... cash comcycle mvm_killfeed mvm_mobileupgrades ..."
```

Keep `titan-mvm` in `TITAN_PLUGINS` (it is in the default set) and add `titan-mvm-challenges titan-revives titan-robotweapons titan-legends`. Files only a running server has: [NEW-SERVER.md](NEW-SERVER.md). Then copy the ready rotation, the
stock MvM maps, the Machine Attacks maps (fetched from FastDL at setup) and the normal maps Attack on
Teufort runs, and run setup (Machine Attacks only: `rotations/ma.txt`, see [MA-SERVER.md](MA-SERVER.md)):

```bash
sudo cp /srv/titan/src/game/server/rotations/mvm.txt /etc/titan/mapcycle.txt
sudo /srv/titan/src/game/server/setup.sh --restart
```

Only the repo's version of each Machine Attacks episode stays on a server, and every map of the rotation (titantf/titan#791, #1273): [MA-SERVER.md, Episodes on disk](MA-SERVER.md#episodes-on-disk).

Setup installs the Machine Attacks popfiles into `tf/scripts/population` on every server, and the upgrade stations of
episodes 7 and 8 (`scripts/ma_pu`), the extended upgrades of the other maps (`scripts/titan_upgrades`, `TITAN_MVM_EXTENDED_UPGRADES`)
and two soundscapes next to them; titan-mvm picks a random mission of the current map from them and the stock ones
(file names in any case: `mvm_TrainHouse_Exp_Expert.pop` is a mission of `mvm_trainhouse`). On `mvm_` maps `/mission`
(or `/missions`) opens a menu of the map's missions by difficulty with their wave counts (titantf/titan#683).
A pick starts a yes/no vote on TF2's vote panel (NativeVotes; a SourceMod vote without it) between
waves only; it passes with 60% of the votes cast (`titan_mvm_mission_vote_percent`), a failed vote
blocks the next for 60 s (`titan_mvm_mission_vote_cooldown`), and a vote that passes after a wave began
switches when that wave ends. An admin with the change-map flag (override `titan_mvm_mission`)
switches at once; `titan_mvm_mission_vote 0` leaves the switch to admins. The new mission starts at
wave 1. On Attack on Teufort maps `/mission` is AOT's own menu. The 10 defenders are TF2's
own limits (`tf_mvm_defenders_team_size 10`, `tf_mvm_max_connected_players 10` in
`cfg/titan-mvm.cfg`), so no plugin moves players between teams. Setup rewrites that file on every
run; the same two set by hand in `cfg/sourcemod/sourcemod.cfg` run later and win, so remove them
there once setup writes them.

`TITAN_GAMEMODES=mvm` (titantf/titan#590) builds `titan-mapconfigs` and installs
`game/custom/mvm/map-cfg` as `cfg/sourcemod/map-cfg`, replaced as a whole on each run:

- x1000 stays on for the stock and community MvM maps: `unload_gamemodes.cfg` loads `tf2x1000` and
  sets `tf2x1000_enabled 1` on every map.
- Robot scaling with x1000 (titantf/titan#915): the same file sets `titan_mvm_scale_x1000_health 5`,
  `titan_mvm_scale_x1000_cut 16` and `titan_mvm_scale_x1000_damage 1`, factors on top of the defender scaling while x1000 is on
  (docs/game/CONVARS.md; one defender gets x1 of the x5, `titan_mvm_scale_x1000_cut`, 8 get x5.5, `titan_mvm_scale_x1000_extra 5`; difficulty and upgrades count too, `titan_mvm_scale_progress_x1000_cap 1.1`, tanks take what robots take, `titan_mvm_scale_x1000_tank 1`, #1464, #1855). A robot with more than 10,000 health in its mission takes a quarter of the factor for the rest (`titan_mvm_scale_x1000_big`, `_big_share`). Every wave that ends logs `MvM wave result: won|lost wave <n>/<all> map=.. mission=.. difficulty=.. x1000=.. defenders=.. health=x.. damage=x.. seconds=..`. Legends and wave bosses do not follow it: `titan_legends_scale_x1000 3`, `titan_legends_scale_x1000_team 0.35` and `titan_mvm_bosses_x1000_health 2`. The wave-start line shows the final numbers and the x1000 factors. `tf2x1000`'s 210,000 health cap is for humans only. Weapons (titantf/titan#1517): the same file sets `tf2x1000_list mvm`, so `configs/x1000.mvm.txt` goes on top of the default list, on these servers only. A weapon in it replaces its whole default block. Each map logs `x1000 list "mvm" loaded: <n> weapons on top of the default, map <map>`; `sm_tf2x1000_getmod` names the list. `setup.sh` installs the file (`weapon-config-pull` only updates the default). `bun run x1000:cap` keeps every weapon of the list within the damage limits at its top (`--table` prints old and new; a new weapon needs a line in `scripts/game/x1000-weapons.txt`), and `tf2x1000` holds weapons kept from robots, giants and Legends to the same limits. Change the list and the robot scaling together. On Attack on Teufort maps (titantf/titan#6343) robots get 50% more health for each player after the second, times the mission's difficulty (`titan_mvm_scale_aot 50`, the default in the plugin); the log line there is `MvM scale on Attack on Teufort`.
- Machine Attacks maps (`mvm_ma_*`, also `mvm_machine_attacks_*` and `ma_*`) run with stock weapon
  stats: their configs set `tf2x1000_enabled 0` and unload `tf2x1000`.
- Cash regen, as on the old Titan MvM servers: `cash` (`sm_addcash`) and `comcycle` from
  `plugins/disabled/hub/` (server archive) in `TITAN_HUB_PLUGINS`; setup installs
  `game/custom/mvm/cfg/comcycle.cfg` (`sm_addcash @humans 500`), which `comcycle` runs every
  10 seconds (`sm_comcycle_time`).
- The old Titan MvM votes (titantf/titan#603), built from `plugins/` with the old sources ported to
  SourceMod 1.12: `mvm_restart_wave` (`/voterestart`, during a wave), `mvm_jumptowave` (`/wave <n>`)
  and `mvm_speedmode` (`/ready`, `/votespeed`, `/voteskip`, `/voteready`: a passed vote readies everyone up
  at once, until that wave is won or, with `/ready map`, for the whole map). They use NativeVotes: setup loads `nativevotes` from `plugins/disabled/hub/`
  without it being in `TITAN_HUB_PLUGINS`, only when its sha256 matches `game/vendor/plugins.json`.
  `plugins/include/nativevotes.inc` is NativeVotes 1.1's include (Powerlord, GPL-3.0) without two `return`s of
  void calls (1.12 compiler); a console vote has the server as initiator (titantf/titan#1576). A hub plugin of the same name as one built here
  (these three, `titan-mapconfigs`) is not copied over the build.
- Attack on Teufort (titantf/titan#612, [AttackonTeufort/AOT](https://github.com/AttackonTeufort/AOT),
  the release in [`plugins/aot/pin.env`](plugins/aot/README.md)): Mann vs. Machine on TF2's normal maps. `aot.smx` is always loaded; a normal map
  of the rotation (`cp_`, `pl_`, `koth_`, `ctf_`, `pd_`, `plr_`, `arena_`, `rd_`, `sd_` ...) becomes an MvM map while it
  loads, and `mvm_` maps are left alone. Each map's mission is in `configs/aot/maps/<map>.ini`; its settings are
  `game/custom/mvm/cfg/aot.cfg`. AOT keeps its own robot balance, so titan-mvm scales only `mvm_` maps.
  `sm_servertype` says which of the three runs: "MvM", "Attack on Teufort" or "Machine Attacks".
  `/voterestart` uses AOT's own wave restart there. The rotation takes only maps with a navigation mesh: the server makes
  none (`aot_nav_generate 0`), and AOT's own map sweep may pass a map because it made the mesh first.
- rafmod refuses every `tf_mvm_popfile` in the first ten seconds of a map on a fresh server. titan-mvm
  holds it back that long. With nobody on, the game clock stands still: it then sends the short name (#1894).
- `mvm_headshots` (titantf/titan#593): a player's hitscan bullet to a robot's head is a critical hit,
  as on the old Titan MvM servers. Not for robots, sentries or melee.
- `supersapper` (titantf/titan#6849): a sapper takes 30 health a second from a robot; a sapped giant only has its melee weapon.
- `translationhook` (titantf/titan#593): English story subtitles on the Machine Attacks maps, on screen and in chat, from
  `game/custom/mvm/maps_translation/<map>.cfg` (installed into `configs/maps_translation/`). The AcceptInput offset is
  SourceMod's own, so the old `gamedata/translationhook.txt` (offset 37, TF2 now has 39) is not used.
- `titan-matalk` (titantf/titan#715): shorter waits between the story lines of the Machine Attacks
  maps. Before a map's entities spawn, it changes the delays and text fade times that
  `game/custom/mvm/ma-talk/<map>.cfg` lists (installed into `configs/ma-talk/`, replaced as a whole
  by `setup-ma-talk.sh`), each only where the map still has the old value. A map without a file keeps
  its own timing. One log line per map (`titan-matalk: <map> applied <n> of <total> talk timing
  edits`); `sm_matalk_status` (generic admin flag) shows it for the current map. `titan_matalk_enabled`
  (default 1; 0 = off) is read when a map loads, so 0 takes effect from the next map. Not in docs/game/CONVARS.md
  (`game/plugins.txt` plugins only). Episode 15 music plays from our mp3 copies (`ma-music-files.txt`, titantf/titan#1882).
- `titan-ma-balance` (titantf/titan#1706): brings `ma-weapon-bans` the bans and `translationhook` the subtitles voted for on titan.tf.
- `titan-episodes` (titantf/titan#643): the next Machine Attacks episode starts when one ends. The map
  asks for it with a console command (`changelevel mvm_ma_ep8_3`), which `titan-lock` refuses, and
  under a name without the version. The plugin reads the ask, runs nothing of it, and five seconds later
  changes to the rotation's map of that episode (`mvm_ma_ep8_3_v4`). Only an `mvm_ma_` map can ask, and
  only for an episode in the rotation (the episodes branch, so not only the next one); the last one,
  16b, asks for episode 1. `nextmap` shows the next episode. The winner of a map vote or the map of
  `sm_setnextmap` goes first; the change waits for a vote that runs and for a picked map's download.
  The ask also tells `titan-mvm` that the episode ended: a won one is a finished mission, a lost or
  skipped one is not (titantf/titan#1789; `episode:` lines in the SourceMod log). An episode that is not on disk is downloaded first ([MA-SERVER.md](MA-SERVER.md#episodes-on-disk)).
  A picked name that is not a plain map name (letters, digits, `_`, `-`, `.`) is logged and skipped.
  Of the settings the maps send, the plugin sets only `tf_spells_enabled` and `tf_grapplinghook_enable`
  to 0 or 1 (spells in episode 10b, the grappling hook in episode 13), and the MvM
  `unload_gamemodes.cfg` sets both back on every map: spells off, the grappling hook on (the server's
  default since titantf/titan#902). A setting or an unknown episode is logged only
  when it changes. The plugin blocks nothing itself: every other command of a map stays refused
  because `titan-lock` (`TITAN_LOCK=1`) keeps `sv_allow_point_servercommand` at `disallow`. It reads
  the AcceptInput value with the 32-bit layout, so on a 64-bit server it stops at load
  (`gamedata/titan-episodes.txt`).

## Game modes (old Hub)

The old Titan Hub ran every game mode on one server: on each map, a loader ran the configs in
`cfg/sourcemod/map-cfg/` whose file name starts the map name (`dodgeball/tfdb_.cfg` for `tfdb_*`,
`classwars/arena_.cfg` for `arena_*`, and so on), and those configs loaded that mode's plugins from
`plugins/disabled/<mode>/`. `TITAN_GAMEMODES=1` brings that back:

- `plugins/titan-mapconfigs.sp` is the loader (myst's Map Configs, self-contained). On every map it
  runs `map-cfg/unload_gamemodes.cfg` first, then every matching config in path order. A match is
  left out when a longer match from another folder starts with `unload_gamemodes.cfg` (#708). Before the map changes, `map-cfg/unload_downloads.cfg` unloads plugins that add downloads, or the next map sends their files too (#4882).
- `game/custom/hub/map-cfg` is installed as `cfg/sourcemod/map-cfg`, replaced as a whole on each run.
- The plugins themselves are third-party builds from the server archive and are not in this repo: [NEW-SERVER.md](NEW-SERVER.md) copies them from a running server.
  They are installed once into `plugins/disabled/` (setup.sh never moves anything inside it), with
  their extensions, gamedata, translations and plugin configs added only where missing.
- Exception: WarioWare (`warioware_redux_v6rc`) comes from pinned releases, replaced on every run
  with `TITAN_MODE=x1000`: gemidyne MicroTF2 v6.0.0 (`plugins/disabled/warioware/AS-MicroTF2.smx`,
  `data/microtf2`, phrases) and tf_econ_data 0.19.1.8 (`plugins/disabled/tf_econ_data.smx` and its
  gamedata). Its TF2Items extension is the build `game/vendor/lock.json` pins (limetech's 1.6.4-hg279
  stopped loading after the 23 Nov 2026 TF2 update, titantf/titan#593). The gamedata of MicroTF2 and
  TF2Items is this repo's (`gamedata/microtf2.txt`, `tf2.items.txt`): the release's EquipWearable offset is one
  slot off for today's 32-bit server (440, not 439), checked against `bin/server_srv.so` on 15 Dec
  2026. The map comes from FastDL like any other.

- Also replaced on every run with `TITAN_MODE=x1000` (titantf/titan#593): TF2 Utils 1.5.1.2
  (`plugins/disabled/tf2utils.smx` and its gamedata, pinned release) and `plugins/disabled/tf2x10.smx`,
  built from `plugins/tf2x10.sp` without SteamTools and Updater, with its `configs/x10.default.txt` and
  `x10.vshff2.txt` (titantf/Freak-Fortress-x10).

- The game modes the #708 map sweep found broken, also replaced on every run with `TITAN_MODE=x1000` and
  `TITAN_GAMEMODES=1` (titantf/titan#593, `setup-addons.sh`, pinned releases, 32-bit, checked against
  `bin/server_srv.so` on 19 Dec 2026): Source Scramble 0.8.2.5 with MannVsMann 1.22.6 (`ctf_`; the plugin is our build, [plugins/mannvsmann](plugins/mannvsmann/README.md), titantf/titan#6331),
  BotController 0.1.0.29 and `socket.ext` v0.2 if none (`jse_jumpbot`, `jump_`), LoadSoundScript 1.1.0 (`tfgo`, `de_`), `tank.ext` of
  Stop That Tank 1.6.0 (`pl_`, `plr_`; two bytes of the extension are corrected after the unzip, titantf/titan#3579; the plugin stays the archive's, `gamedata/tank.txt` is this repo's),
  Randomizer 1.11.3.282 (`koth_`; the plugin is our build, [plugins/randomizer](plugins/randomizer/README.md), titantf/titan#2904), JSE Tracker 0.3.4 (`jump_`, our build, [plugins/jse-tracker](plugins/jse-tracker/README.md), titantf/titan#3540) and tfgungame-redux at commit 5644108 (`gg_` plugin maps, with its
  weapon list `data/gungame-data.txt` and its rounds `configs/gungame-series.cfg`, titantf/titan#6326). The gamedata of MannVsMann and Randomizer is this repo's, the
  release's files. `plugins/steamtools-noop.sp` gives `portalmod_gun` the one SteamTools native it calls
  (`Steam_SetGameDescription`, a no-op); `chill/trade_.cfg` loads it just before the portal gun.

- Sandbox (`gm_` maps): the archive's `TF2Sandbox-AIO` (`/build`, `/sandbox`, the build menu) was built
  with Updater as a required plugin and does not load without one (titantf/titan#970). Updater stays
  out (below); `plugins/sandbox-noupdater.sp`, built with `TITAN_GAMEMODES=1` into
  `plugins/disabled/` (like `tf2x10`), registers the library `updater` and its natives as no-ops, and updates
  nothing. `map-cfg/sandbox/gm_.cfg` loads it just before `TF2Sandbox-AIO`; `unload_gamemodes.cfg`
  unloads it after. `plugins/sandbox-limits.sp` (built the same way, loaded after `TF2Sandbox-Core`) keeps the prop counts and limits right (titantf/titan#3500, #3501, #3502, #3797; its header says how) and takes the place of `tf2items_giveweapon` on these maps, so that `/g` gives the physics gun (#3796).

- Freak Fortress 2 (`vsh_` and `ff2_` maps, titantf/titan#626) is FF2 Rewrite 1.3.319 (Batfoxkid) with
  its Blitzkrieg, Epic Scout and Gray Mann packs, pinned releases replaced on every run with
  `TITAN_MODE=x1000` into `plugins/disabled/freakfortress/`. `freak_fortress_2.smx` itself is our build of that release, [plugins/freakfortress](plugins/freakfortress/README.md) (titantf/titan#5209). The boss list is
  `data/freak_fortress_2/characters.cfg` (all 12 on every map, Gray Mann is out for now, #4710) and Titan's boss balance `configs/freak_fortress_2/*.cfg`,
  both from this repo (the release's configs with Titan's values, marked `// titan`). The three packs
  get Titan's health and rage curves times their own ratio to the release's standard boss, so Blitzkrieg
  stays a five-life boss and Gray Mann keeps his cash-menu rage. Titan Launcher's Freak Fortress pack
  (`mode-ff2`, titantf/titan#629) is built from the same two files: every file FF2 Rewrite sends for
  the listed bosses, plus the arena dome, so a new boss lands in the pack with its config. The release's
  player weapon rebalance (`loadout.cfg`, `weapons_*.cfg`) stays out: x10 is the only one. tf2x10 builds
  its FF2 code with `plugins/include/freak_fortress_2.inc`, so it leaves the boss team's weapons alone; Snipers climb walls there (`plugins/tf2x10/climb.sp`), and a Soldier's banner charges by the list's `rage giving scale` (`plugins/tf2x10/banner.sp`). `plugins/titan-ff2-abilities.sp` has FF2's slow motion abilities at normal speed: theirs turn achievements off (#3580). It also takes off the second body that FF2 leaves on Epic Scout (#4298), lets Seeman walk after two rages in a row (#4536), and gives the Blitzkrieg his damage settings (#4538) and rocket patterns (#4539) without two more add-ons. A boss who presses nothing in the first 15 seconds of a round is slain (#5304).
  `plugins/vshbots_move.sp` (the bots' walking, built into `freakfortress/` and `deathrun/`) finds
  `vshbots_logic` in its subfolder; the archive's build never did; `freerun.sp` goes into `deathrun/`. Valve's own `vsh_maul` and
  `vsh_outburst` run as official VS Saxton Hale (`map-cfg/vsh/`), without FF2.
- Slender Fortress (`slender_` maps, titantf/titan#43): built and installed by `setup-addons.sh`, see `plugins/slender/README.md`.

- TF2Ware is TF2Ware Ultimate (titantf/titan#636), a VScript map loaded from the workshop by id
  (`workshop_3413262999`, map `tf2ware_ultimate_fix`; never on FastDL, so it keeps updating). Its script
  starts rounds only with its author's plugin, which holds `sv_cheats 1` and fights titan-lock, so
  `plugins/titan-ware.sp` (built with `TITAN_GAMEMODES=1`, always loaded) answers it with cheats off. The
  game plays without its speed-ups. The old `tf2ware2_a4` and `mw_tf2ware` are gone.

The configs set `hostname` and cvars per mode, as the Hub did; `server.cfg` runs again on every map,
so the server's own name comes back on maps without a mode config.

## Hub plugins

The old Hub also loaded a set of plugins on every map (field of view, killstreaks, pets, the game
mode map vote...). Their builds sit in `plugins/disabled/hub/` (server archive, like the game modes).
`TITAN_HUB_PLUGINS` names the ones to load; setup.sh copies them into `plugins/`, installs
`game/custom/hub/cfg/*.cfg` into `cfg/sourcemod/` and the Hub's map cycle as `tf/umc_mapcycle.txt`.

With `umc-core` in the list, Ultimate Mapchooser (the `umc-*` names are built from `game/server/plugins/umc`, not the
archive) replaces the stock map vote: `mapchooser`, `nominations` and `rockthevote` go to `plugins/disabled/`. `!nominate` and `!rtv` then offer maps by
game mode. Votes can offer maps that are not on disk; `titan-mapfetch` downloads the winner before
the change ("Maps on demand" above). Map names in `umc_mapcycle.txt` must match the FastDL file
names letter for letter: the FastDL is case-sensitive (`jump_quba`, not `jump_QuBA`).

The set on the public x1000 server:

```
unrestricted_fov umc-core umc-nominate umc-rockthevote umc-endvote umc-endvote-warnings
umc-echonextmap umc-mapcommands umc-timelimits umc-votecommand umc-adminmenu killstreak sheens
footprints pets_tf2 engipads EdictLimiter extendmap votemute voicepitch spec
list_disconnections adminsmite tf2spafixer tf_botclassfix GiveBotsMoreCosmetics workshopbrowserstrip
setspawn SetSpell GiveItem
```

plus the set of the old Multi-Mod server (titantf/titan#593):

```
tf_tauntem default-dance smugdance idlesystem gamevoting nativevotes supersprayhandler preventnsfwsprays
trailgun GiveBotsMoreWeapons TF2_DrivableVehicles tfforceholidays destroybuildings necromash balls
BeMerasmus wheelofdoom dynamictargeting pose rainbowglow noisemaker buildinghats
win-panel tradechat bot_crash_fix csrd_bot_swap SendFileExploitFixV2 tf2-comp-fixes voiceannounce_ex
voice_amount downloadtable_statistics listcmd nuke addcond
```

and `clientprefs adminhelp` in `TITAN_SM_STOCK` (players still get the titan-players `!help` and `!settings`). setup.sh looks for a name in `plugins/disabled/hub/`,
then `plugins/disabled/`, then `plugins/disabled/archive/multi-mod/`, `archive/aot/`,
`archive/hub-aot/` and `archive/hub-dev/`. `!mm` and `!skin` belong to titan-cosmetics (#1486). `trailgun` needs
the VPhysics extension: setup-addons.sh installs the pinned build (gaejuck/vphysics v1.0.0-r100) when the
list names it. `GiveBotsMoreWeapons` stays always-on: some mode configs, Slender Fortress too, unload it for their map. `buildinghats` goes with `pets_tf2` on every server, also when the list does not name it (`addons_idle`, titantf/titan#1998); in MvM it shows equipped hats only, no random ones.

### Edict guard

The engine has 2048 edicts and hands a freed one out again only about a second later. On x1000, rockets,
drops and ragdolls free several hundred a second, and a full Slender round start had 1,155 in use and 893
waiting: a crash with `ED_Alloc: no free edicts` (titantf/titan#730, titantf/titan#1289). `titan-server` publishes the
count freed in the last 1.3 s as `titan_edicts_locked`, which `Titan_EntityRoom()` counts as used: Titan's
own cosmetic and loot spawns stop at 400 free (`TITAN_ENTITY_RESERVE`). Under 640 free it clears dropped
weapons and ammo packs. Under 256 it refuses new projectiles, drops, ragdolls and effects (a detour of
`CreateEntityByName`; one on `CEntityFactoryDictionary::Create` is never reached, CBaseNPC replaces it). Other
classes are never refused: the game uses some without a check and crashes. Under 128 the engine may hand out
the waiting ones at once (a detour of `ED_Alloc` that calls `ED_AllowImmediateReuse`). Edict Limiter's own
spawn block never triggers here, so do not rely on `ed_lowedict_block_threshold`. `sm_edicts` shows the numbers;
each map's highest use is in the SourceMod log (`Edicts on this map: up to ...`). Every 5 s it also removes
loadout weapons nobody holds (`titan_fix_orphan_weapons`, titantf/titan#39): a player the engine cannot hand a
weapon to leaves one in the world on every spawn and resupply.
`tf2-comp-fixes` has every fix off by default. `tf_econ_data` and `tf2items_giveweapon` stay out of the
list: `unload_gamemodes.cfg` loads the first on every map (TF2 loadouts, titantf/titan#1726), the mode configs the second.

The public MvM server also loads the set of the old MvM and Machine Attacks servers (titantf/titan#593):

```
fc customvotes gamevoting overflow mvm_norefunds dynamictargeting default-dance smugdance
tf_econ_data idlesystem supersprayhandler preventnsfwsprays tf_tauntem
```

`fc` is the bunny hop. The old `gravestones` plugin is off on every server: `titan-hud` has its own Gravestone Messages (titantf/titan#255). Its file stays in `plugins/disabled/`; never load both, or players see two gravestones. titan-players keeps the AFK state (`idlesystem` plus `!afk`) that the other Titan plugins read;
without `idlesystem` only `!afk` makes a player AFK. The Machine Attacks map configs load `ma-weapon-bans` (titantf/Machine-Attacks) from `plugins/disabled/`. `default-dance`
and `smugdance` are built from this repo (below); setup-addons.sh puts their models and music into `tf/` too.
Left out there: `stuckdetector` (knows only maps named `machine_attacks`), `comcycle2` (same as `comcycle`),
`sm_crashhelper` (Accelerator sends the crash reports) and `TF2MvMBotControl` (its own notes say it can crash).

`unrestricted_fov` (`!fov <n>`) is built from `plugins/unrestricted_fov.sp` when the list names it, not
copied from the archive: the old build threw "Tracker stack is out of bounds" (titantf/titan#593).
With titan-api loaded it saves the account's `fov` setting, which titan-players applies on every Titan
server; titan-players registers `!fov` itself where this plugin is not loaded (titantf/titan#418).
So is `addcond` (`plugins/addcond.sp`): the old build threw when anything but a player touched a trigger.
And `pets_tf2` (`plugins/pets_tf2.sp`, titantf/titan#123; copy `configs/pets.cfg` to the server by hand, no script does it), ported from the recovered Titan source: the old build
kept entity indexes, so after a round restart or a map change it could kill or drag along a map entity. At each map start
`[pets] animations: N pets checked, 0 with a wrong animation name` means every name in `pets.cfg` is in its model (titantf/titan#1606), and `[pets] acts: N pets that do things, N parts, 0 of their models or words missing` that the ones that do things have all they need (#1605).
And the dances (titantf/titan#916): `default-dance` (`!defaultdance`, `!dd`, `plugins/default-dance.sp`, from the
AlliedModders thread's source) and `smugdance` (`!smug`, `plugins/smugdance.sp`, from moonlydays/TF2_SmugDance, MIT).
They need neither tf2attributes (the old Default Dance could not load on the 64-bit servers) nor TF2Items, and
`plugins/dance/look.sp` puts the player's look back after the dance: an `!mm` skin shows the dance model while
dancing and comes back after. Their files are in the Titan Core pack and on the FastDL, each plugin adds its own
to the downloads list on the maps after somebody danced it here in the last 6 hours (titantf/titan#1690), and setup-addons.sh installs them into `tf/` from `dances.sha256`.
`specialragdolls` (`!ragdoll`, titantf/titan#50) is gone: Death Ragdolls are shop items now (titan-cosmetics, #1485). And, on every server, `brofist` (#917): a high five plays the BROFIST sound, shakes the screen and explodes (`sm_brofist`, docs/game/CONVARS.md); its text sprite is off by default.

Left out on purpose: `updater`, `UpdateCheck` and `auto_steam_update` (download and run code; setup.sh
and tf2-update.sh do updates), `sbpp_*` (titan-admin owns bans), `discord*` and `calladmin` (webhook
secrets; titan-admin has its own `!calladmin` and `!call`, #1875), plugins that Titan plugins replace (`serverhop`: its list points to
retired servers, `chat-processor`, `default_prefix`, `ignore` (needs chat-processor), `mapconfigs`,
`mostactive`, `core`, `base`, `role`), plugins that a game mode config loads itself (`rtd`: on x1000 see
`TITAN_MODE`; `tf_econ_data`, `tf2items_giveweapon`), and ones that do not work here: `ioncannon_alt`
(its buy command reads Counter-Strike money and throws on TF2), `thriller` (signature not found),
`roll_giveaway` and `gamedescoverride` (need SteamTools, which has no current build), `maprate`
(needs MySQL), `sourcescramble_manager` (needs the Source Scramble extension),
`achievement_mod` (unlocks Steam achievements), `spraytracenomenu` (`supersprayhandler` has
`sm_spraytrace`) and `plugin_mangler` (admin tool only).

TF2Items (`GiveItem`) is in the pinned runtime (`docs/game/VENDOR.md`).
`engipads` and `TF2_DrivableVehicles` are built from `game/server/plugins`: the archive's builds throw errors for players and seats that are gone (#593). `titan-law` registers the old core's library `titan` for an archived `engipads`. setup.sh
installs `game/tf/addons/sourcemod/data/*.cfg` (`projectile_replacer` stops on a map without its cfg).

## Rolling back

`setup.sh --ref <older sha>` installs an older commit. The previous plugin build stays in
`/srv/titan/build.old` until the next run.

## Plugin updates without a restart (plugins.titan.tf)

See [PLUGIN-UPDATES.md](PLUGIN-UPDATES.md).
