# titan game servers: install and update

One script sets up a titan TF2 server from a bare Ubuntu 22.04 machine, and the same script
updates it in place. Nothing is copied by hand.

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
| TF2 dedicated server (app 232250) | `/srv/tf2/server` | user `tf2`; updated before every start and by the hourly check when nobody is on |
| This repo, sparse (`game/`, `packages/game-contract`) | `/srv/titan/src` | checked out at `--ref` (default `main`); the commit is in `/srv/titan/build/COMMIT` |
| Metamod, SourceMod 1.12, REST in Pawn | `tf/addons` | from `game/vendor/lock.json`, sha256 checked (`game/scripts/vendor.sh install`) |
| Plugins | `tf/addons/sourcemod/plugins` | compiled at setup with the pinned compiler (`vendor.sh fetch compiler`, `game/scripts/compile.sh`, warnings are errors): `titan-mapfetch` plus `TITAN_PLUGINS`; stock SourceMod plugins from `TITAN_SM_STOCK`; any other `.smx` is moved to `plugins/disabled` |
| `server.cfg`, `mapcycle.txt` | `tf/cfg` | written from `/etc/titan/server.env` and `/etc/titan/mapcycle.txt`: cheats off, uploads and server downloads off, FastDL `https://zeus.titan.tf/tf/`. RCON listens on TCP on the game port and is protected by its generated password and the cloud firewall (no TCP rule for the game port); `sv_rcon_whitelist_address 127.0.0.1` only spares local scripts from failed-login bans. titan-server blanks `rcon_password` a minute after each map start (website RCON goes through the Game API), so rcon works only in that first minute; the scripts count players with `players.py` (the public server query, sent to the VM's own address because TF2 ignores it on 127.0.0.1) instead |
| Secrets | `/srv/titan/secrets` (root, 600) | `rcon` (generated once), `join` (empty: no join password), optional `api-token` |
| Admins | `/srv/titan/admins/titan-admins.list` | one SteamID64 per line, kept only on the VM; written as group `titan-admins` (all flags except root `z` and rcon `m`, immunity 90), the same as the Renown servers |
| MvM missions | `tf/scripts/population` | the Machine Attacks popfiles from `game/custom/mvm/population` ([MvM x1000 server](#mvm-x1000-server)) |
| Map helper | `/srv/titan/bin/mapfetch.py`, `titan-mapfetch.service` | maps on demand, below |
| systemd | `titan-tf2`, `titan-mapfetch`, `titan-tf2-update.timer` | plus a daily log and map clean-up (`/etc/cron.d/titan-tf2-clean`) |

The firewall is the cloud's (Azure NSG): UDP only on the game port (never TCP: RCON listens on
TCP there), and SSH only from admin addresses. The script opens no ports. Any daily on/off
schedule is set on the VM in the cloud, not here.

For a production server, pin the commit: `TITAN_REF=<sha>` (or `--ref <sha>`) and the `curl`
URL at that sha instead of `main`, so a push to `main` does not reach the server's root shell on
its next setup run.

`setup.sh` runs as root, but everything it writes under `/srv/tf2` (SteamCMD, the Metamod and
SourceMod install, plugins, configs, maps) is written by the `tf2` user. Root keeps only
`/srv/titan`, `/etc/titan` and systemd: root downloads and checks the vendor archives into
`/srv/titan/vendor-cache`, and `tf2` installs from there. As a second guard it stops (exit 3) when
a folder on the way, or anything under `tf/addons` or `tf/cfg`, is a symbolic link (a stock
install has none). Remove the link and run it again. Files that older versions left owned by
root are given back to `tf2` once (only with `fs.protected_hardlinks` on, the Ubuntu default).

### Settings: `/etc/titan/server.env`

Written with defaults on the first run and never overwritten (new keys are appended). Edit it and
run `setup.sh` again.

| Key | Default | |
|---|---|---|
| `TITAN_HOSTNAME` | `titan.tf \| Test Server` | |
| `TITAN_PORT`, `TITAN_MAXPLAYERS`, `TITAN_MAP` | `27015`, `24`, `ctf_2fort` | |
| `TITAN_PLUGINS` | `titan-api titan-law titan-server titan-chat titan-maps titan-seasonal titan-mvm` | the set that is safe without a Game API key; `titan-admin` is skipped while there is no key (`secrets/api-token` and `TITAN_API_URL`; it kicks every player without ban data), and built when the key is installed in the same run |
| `TITAN_SM_STOCK` | the `keep` list of `game/vendor/stock-plugins.json` plus `mapchooser nominations rockthevote` | |
| `TITAN_MAP_CAP_GB` | `15` | most space downloaded maps may take |
| `TITAN_MIN_FREE_PCT` | `20` | share of the disk that stays free after a download |
| `TITAN_MAP_MAX_MB` | `600` | biggest single map download (compressed) |
| `TITAN_MAP_MAX_BSP_MB` | `2048` | biggest single map after decompressing; bigger is refused while decompressing |
| `TITAN_API_URL` | unset | Game API base URL, used with `secrets/api-token` |
| `TITAN_LOCK` | `1` | load `titan-lock` (below); `0` only on a production server that wants sprays and map server commands |
| `TITAN_MODE` | empty | `x1000`: the TF2x1000 game mode (weapon stats x1000, `plugins/tf2x1000.sp`, stats from `configs/x1000.default.txt`) with tf2attributes 1.7.5.1 (release build, sha256 pinned in `setup.sh`). tf2attributes has no 64-bit build, so this mode runs the 32-bit server (`srcds_run`). It also sets up RTD (`!rtd`): RTD 2.5.5 (Phil25's release zip, sha256 pinned in `setup.sh`) with its perks and phrases into `plugins/disabled/rtd.smx`, and `cfg/sourcemod/plugin.rtd.cfg` from this repo; with `TITAN_GAMEMODES=0` or `mvm` it also goes into `plugins/` (loads on every map), with `1` the game mode config loads it |
| `TITAN_GAMEMODES` | `0` | `1`: the old Hub's game modes, see [Game modes](#game-modes-old-hub); `mvm`: the MvM server's map configs and cash regen, see [MvM x1000 server](#mvm-x1000-server) |
| `TITAN_HUB_PLUGINS` | empty | the old Hub's always-on plugins to load, by name from `plugins/disabled/hub/`, see [Hub plugins](#hub-plugins) |
| `TITAN_MVM_DEFENDERS` | `6` | most human defenders (RED) on MvM maps, `6` to `10`; written to `cfg/titan-mvm.cfg` (run from `server.cfg`) as TF2's own `tf_mvm_defenders_team_size`, with `tf_mvm_max_connected_players 10`, through `sm_cvar`; leave room for the robots in `TITAN_MAXPLAYERS` (10 + 22 = 32). titan-mvm scales the robots to the human defenders on `mvm_` maps: 6 play as designed, fewer take robot health and damage down, more add robot health (`titan_mvm_scale*` convars, docs/game/CONVARS.md) |

### Lock-down

titan-server sets `sv_allowupload 1`, `sv_allowdownload 1` and `sv_allow_point_servercommand always`
on every map. That fits production, not an open test server that loads community maps from FastDL.
`titan-lock` (`plugins/titan-lock.sp`) hooks those cvars and `sv_cheats` and puts them straight back
to `0`, `0`, `disallow` and `0`, logging once per map when something changed them.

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
is not on FastDL, too big, or does not fit is refused with a chat message and nothing changes. When
the next map is set to a missing map, it is fetched in the background. Admins can prefetch with
`sm_fetchmap <map>`.

Players without the change-map admin flag can only make the server fetch a map of the mapcycle,
through `sm_nominate`, once per `titan_mapfetch_player_cooldown` seconds (default 60); any other
name goes to `nominations.smx`, which refuses it. A player's download message goes only to that
player; admin and console downloads are announced to everyone.

The helper (`mapfetch.py`, listening on 127.0.0.1 only):

- downloads to a temp file and checks the length, the MD5 against the FastDL ETag (when it is a plain
  MD5), the bzip2 CRCs and the BSP header and lump bounds, and only then renames it into `maps/`,
  so a half file never loads; the same goes for the map's `.nav`, which MvM robots and bots need
  (without it the wave never starts: "No Nav Mesh" in the log). A map already on disk without a nav
  gets it on the next `ensure` or `rotation`; a nav FastDL does not have is asked again after a day
  (`TITAN_NAV_RETRY_S`). Decompression stops past `TITAN_MAP_MAX_BSP_MB` or when the disk
  would drop under half the free-space floor, so a small file that expands to many GB cannot fill the disk;
- keeps downloaded maps (with the navs it downloaded) under `TITAN_MAP_CAP_GB` and the disk at least `TITAN_MIN_FREE_PCT` % free,
  dropping the least recently played downloaded maps first;
- never deletes stock maps or anything it did not download, nor a map in the rotation, the current
  map or the next map. When room cannot be made it deletes nothing and refuses.

```bash
sudo -u tf2 python3 /srv/titan/bin/mapfetch.py status          # cap, use, downloaded maps
sudo -u tf2 python3 /srv/titan/bin/mapfetch.py ensure <map>    # fetch now
sudo -u tf2 python3 /srv/titan/bin/mapfetch.py evict           # apply the cap now
journalctl -u titan-mapfetch                                   # what it fetched and evicted
```

The FastDL's firewall lets the game's own user agent through, which the helper uses.

## MvM x1000 server

Mann vs. Machine with TF2x1000, up to 10 defenders, and the Machine Attacks campaign (redmyclan's
MvM missions that titan hosted for years, `game/custom/mvm/README.md`) in the rotation.
`/etc/titan/server.env`:

```bash
TITAN_MODE=x1000
TITAN_MAXPLAYERS=32        # 10 humans + 22 robots
TITAN_MVM_DEFENDERS=10
TITAN_MAP=mvm_decoy
TITAN_GAMEMODES=mvm
TITAN_HUB_PLUGINS="... cash comcycle mvm_killfeed mvm_mobileupgrades ..."
```

Keep `titan-mvm` in `TITAN_PLUGINS` (it is in the default set). Then copy the ready rotation, the
stock MvM maps and the 21 Machine Attacks maps (fetched from FastDL at setup), and run setup:

```bash
sudo cp /srv/titan/src/game/server/rotations/mvm.txt /etc/titan/mapcycle.txt
sudo /srv/titan/src/game/server/setup.sh --restart
```

Setup installs the Machine Attacks popfiles into `tf/scripts/population` on every server; titan-mvm
picks a random mission of the current map from them and the stock ones. The 10 defenders are TF2's
own limits (`tf_mvm_defenders_team_size 10`, `tf_mvm_max_connected_players 10` in
`cfg/titan-mvm.cfg`), so no plugin moves players between teams. Setup rewrites that file on every
run; the same two set by hand in `cfg/sourcemod/sourcemod.cfg` run later and win, so remove them
there once setup writes them.

`TITAN_GAMEMODES=mvm` (titantf/titan#590) builds `titan-mapconfigs` and installs
`game/custom/mvm/map-cfg` as `cfg/sourcemod/map-cfg`, replaced as a whole on each run:

- x1000 stays on for the stock and community MvM maps: `unload_gamemodes.cfg` loads `tf2x1000` and
  sets `tf2x1000_enabled 1` on every map.
- Machine Attacks maps (`mvm_ma_*`, also `mvm_machine_attacks_*` and `ma_*`) run with stock weapon
  stats: their configs set `tf2x1000_enabled 0` and unload `tf2x1000`.
- Cash regen, as on the old titan MvM servers: `cash` (`sm_addcash`) and `comcycle` from
  `plugins/disabled/hub/` (server archive) in `TITAN_HUB_PLUGINS`; setup installs
  `game/custom/mvm/cfg/comcycle.cfg` (`sm_addcash @humans 500`), which `comcycle` runs every
  10 seconds (`sm_comcycle_time`).
- The old titan MvM votes (titantf/titan#603), built from `plugins/` with the old sources ported to
  SourceMod 1.12: `mvm_restart_wave` (`/voterestart`, during a wave), `mvm_jumptowave` (`/wave <n>`)
  and `mvm_speedmode` (`/ready`, `/votespeed`, `/voteskip`, `/voteready`: every player is readied
  after each wave). They use NativeVotes: setup loads `nativevotes` from `plugins/disabled/hub/`
  without it being in `TITAN_HUB_PLUGINS`, only when its sha256 matches `game/vendor/plugins.json`.
  `plugins/include/nativevotes.inc` is NativeVotes 1.1's include (Powerlord, GPL-3.0); two `return`s
  of void calls are dropped for the 1.12 compiler. A hub plugin of the same name as one built here
  (these three, `titan-mapconfigs`) is not copied over the build.

## Game modes (old Hub)

The old titan Hub ran every game mode on one server: on each map, a loader ran the configs in
`cfg/sourcemod/map-cfg/` whose file name starts the map name (`dodgeball/tfdb_.cfg` for `tfdb_*`,
`classwars/arena_.cfg` for `arena_*`, and so on), and those configs loaded that mode's plugins from
`plugins/disabled/<mode>/`. `TITAN_GAMEMODES=1` brings that back:

- `plugins/titan-mapconfigs.sp` is the loader (myst's Map Configs, self-contained). On every map it
  runs `map-cfg/unload_gamemodes.cfg` first, then every matching config in path order.
- `game/custom/hub/map-cfg` is installed as `cfg/sourcemod/map-cfg`, replaced as a whole on each run.
- The plugins themselves are third-party builds from the server archive and are not in this repo.
  They are installed once into `plugins/disabled/` (setup.sh never moves anything inside it), with
  their extensions, gamedata, translations and plugin configs added only where missing.
- Exception: WarioWare (`warioware_redux_v6rc`) comes from pinned releases, replaced on every run
  with `TITAN_MODE=x1000`: gemidyne MicroTF2 v6.0.0 (`plugins/disabled/warioware/AS-MicroTF2.smx`,
  `data/microtf2`, phrases), the TF2Items 1.6.4-hg279 extension and tf_econ_data 0.19.1.8
  (`plugins/disabled/tf_econ_data.smx` and its gamedata). The gamedata of MicroTF2 and TF2Items is
  this repo's (`gamedata/microtf2.txt`, `tf2.items.txt`): the release's EquipWearable offset is one
  slot off for today's 32-bit server (440, not 439), checked against `bin/server_srv.so` on 15 Dec
  2026. The map comes from FastDL like any other.

The configs set `hostname` and cvars per mode, as the Hub did; `server.cfg` runs again on every map,
so the server's own name comes back on maps without a mode config.

## Hub plugins

The old Hub also loaded a set of plugins on every map (field of view, killstreaks, pets, the game
mode map vote...). Their builds sit in `plugins/disabled/hub/` (server archive, like the game modes).
`TITAN_HUB_PLUGINS` names the ones to load; setup.sh copies them into `plugins/`, installs
`game/custom/hub/cfg/*.cfg` into `cfg/sourcemod/` and the Hub's map cycle as `tf/umc_mapcycle.txt`.

With `umc-core` in the list, Ultimate Mapchooser replaces the stock map vote: `mapchooser`,
`nominations` and `rockthevote` go to `plugins/disabled/`. `!nominate` and `!rtv` then offer maps by
game mode, but UMC lists only maps that are on disk: fetch a few per mode once
(`mapfetch.py ensure <map>`), or players get a short list.

The set on the public x1000 server:

```
unrestricted_fov umc-core umc-nominate umc-rockthevote umc-endvote umc-endvote-warnings
umc-echonextmap umc-mapcommands umc-timelimits umc-votecommand umc-adminmenu killstreak sheens
footprints pets_tf2 gravestones engipads EdictLimiter extendmap votemute voicepitch spec
list_disconnections adminsmite tf2spafixer tf_botclassfix GiveBotsMoreCosmetics workshopbrowserstrip
setspawn SetSpell GiveItem
```

Left out on purpose: `updater` and `auto_steam_update` (download and run code), `sbpp_*` (titan-admin
owns bans), `discord*` and `calladmin` (webhook secrets; titan has `!report`), plugins that titan
plugins replace (`serverhop`, `chat-processor`, `default_prefix`, `idlesystem`, `saysounds`, `stuck`,
`trails-chroma`, `trailgun`, `resize`, `tf_tauntem`, `destroybuildings`), plugins that a game mode
config loads itself (`rtd`: on x1000 see `TITAN_MODE`; `tf_econ_data`, `GiveBotsMoreWeapons`), and ones that need what this
server lacks (`tf2items_giveweapon`: TF2Items is installed for WarioWare, but that plugin is untested, `TF2_DrivableVehicles`, `mostactive`, `weddings`, `core`, `base`).

## Rolling back

`setup.sh --ref <older sha>` installs an older commit. The previous plugin build stays in
`/srv/titan/build.old` until the next run.

## Plugin updates without a restart (plugins.titan.tf)

A build host publishes compiled `.smx` files; each server pulls them and stages them for the next map
change. Nothing changes the map, reloads plugins or restarts the server: SourceMod reloads a plugin whose
file changed when the map changes. For a change to `titan-api.smx` (other plugins depend on it) a
restart is still the safe way.

- Publish (build host, key in `/srv/pool/secrets/r2-plugin-builds`, write access to the
  `titan-plugin-builds` bucket only): `python3 game/scripts/plugin-upload.py --target titan --version <sha> out/*.smx`.
  It uploads the files, then `plugins/<target>/manifest.json` (name, sha256, size per file).
  `--list` shows earlier manifests; `--restore <stamp>` makes one live again.
- Serve: Worker `titan-plugin-builds` at `https://plugins.titan.tf`, GET/HEAD only, answers only the
  game server IPs listed in its code; files are cached at the edge, the manifest never is.
- Pull (server, as `tf2`): `plugin-pull.py --target titan --plugins-dir <tf>/addons/sourcemod/plugins`
  downloads only changed files, checks size and sha256, swaps them in by rename and keeps the previous
  files in `<tf>/addons/sourcemod/plugin-pull-backup/<time>/` (last 5). `--dry-run`, `--status`,
  `--rollback` (puts back the files the last pull replaced). It never deletes a plugin.
- Install (timer OFF): `sudo sh game/server/plugin-pull-install.sh <instance> <target> <plugins dir>`.
  Turn on with `sudo systemctl enable --now plugin-pull@<instance>.timer` (every 5 min), off with
  `disable --now`. Logs: `journalctl -u plugin-pull@<instance>`.

`setup.sh` still moves any `.smx` that is not in `TITAN_PLUGINS`/`TITAN_SM_STOCK` to `plugins/disabled`,
so publish only plugins the server's settings list, or a later setup.sh run turns them off.
