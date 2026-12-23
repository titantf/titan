# Machine Attacks only server

The DE server on titan-mm-eu-1 runs Machine Attacks only since 21 Dec 2026 (titantf/titan#1193); before
that it ran the old Multi-Mod modes as "x1000". Its US twin, titan-mm-us-1, is
[closed](CLOSED-SERVERS.md) since 23 Dec 2026. It is set up like HK 2 MvM
([MvM x1000 server](README.md#mvm-x1000-server)), with the same `TITAN_PLUGINS`, `TITAN_SM_STOCK`,
`TITAN_HUB_PLUGINS`, 32 slots and 10 defenders. Its copies of the MvM hub plugins (`comcycle`,
`mvm_mobileupgrades` ...) sit in `plugins/disabled/archive/hub-aot/` and `hub-dev/`, which setup also
searches; they are the same builds as HK 2's `plugins/disabled/hub/`. These lines of `server.env` differ:

```bash
TITAN_HOSTNAME="titan.tf DE | Machine Attacks"
TITAN_MAP=mvm_ma_ep1_3_v4
TITAN_GAMEMODES=mvm
TITAN_MVM_DEFENDERS=10
```

The rotation is [`rotations/ma.txt`](rotations/ma.txt): the Machine Attacks episodes of `mvm.txt`, in the
same order. `titan-episodes` changes to the next episode when one ends. `sv_tags` come from TF2 and
titan-server (`24/7,fast,mvm,titan`), the same as HK 2.

```bash
sudo cp /srv/titan/src/game/server/rotations/ma.txt /etc/titan/mapcycle.txt
sudo /srv/titan/src/game/server/setup.sh --restart
```

Plugin updates keep coming through `plugin-pull@x1000` (the instance name only names the sources file,
which pins the same release as HK 2). The old drop-in `titan-tf2.service.d/infra3-startmap.conf` (a
whole `ExecStart` with `+map cp_orange_transport_alpha3`) was removed in the switch, as HK 2 has none:
the unit from `setup.sh` starts on `TITAN_MAP` through `boot-map.sh`. A copy is in
`/srv/titan/state/backup-1193-20261221/`.

`TITAN_PLUGINS` must list `titan-revives` (#901). The release follower only updates plugins a server
already has, and setup moves every Titan plugin it is not told to load into `plugins/disabled/`, so
without it a setup run turns revive markers off. The line was added to `server.env` on all seven servers
on 21 Dec (they had the hand-copied file only).

## Episodes on disk

This goes for every server with Machine Attacks maps, HK 2 MvM too. Only the repo's version of each
episode stays: setup (`setup-ma-latest.sh`) deletes every other `mvm_ma_ep*` map, nav, AI graph,
download list, popfile, subtitle file and soundscape, also under `tf/custom` (titantf/titan#791). Older
copies were picked by the map vote, by admins' short names (`sm_map ma_ep3`) and by the empty-server
change. A new version ships by renaming its popfile in `game/custom/mvm/population` (`<map>.pop` or
`<map>_<nor|int|adv|exp>_<mission>.pop`); the old version's files go at the next setup, each one named
in the setup log. A map in `/etc/titan/mapcycle.txt` always stays: when the popfiles got their mission
names, the old rule matched no map and setup deleted the campaign (titantf/titan#1273).

`titan-episodes` does not pass over an episode that is not on disk (#1273): it becomes `sm_nextmap`,
`titan-mapfetch` downloads it and holds the map change. The log shows `episode <map> is not on disk:
titan-mapfetch downloads it`, then `episode <map> is on disk now`. Only when the download fails, or has
not ended after 15 minutes, does the episode after it come next: the error log gets `Machine Attacks
episode <map> skipped: its download failed (<reason>)`, and staff in game (change-map flag) are told,
once an hour per map. `sm_fetchmap <map>` tries again once there is room. The map helper never evicts a
campaign map (`TITAN_MAP_KEEP`, `mvm_ma_*`), and one may take the disk down to
`TITAN_ROTATION_MIN_FREE_PCT` (10) % free once every other downloaded map is gone.

## Banned weapons

Machine Attacks maps take some weapons away because their upgrades crash the server or other players
(titantf/titan#1201): the Hitman's Heatmaker, the Cow Mangler 5000 and the Machina. The list, with the
reason for each, and the plugin `ma-weapon-bans` live in the public repo
[titantf/Machine-Attacks](https://github.com/titantf/Machine-Attacks); change the list there. The map
configs (`game/custom/mvm/map-cfg`) load it from `plugins/disabled/`, `setup-addons.sh` installs its first
release, and `plugin-pull` keeps it on the newest one: every Machine Attacks server's sources file has
the line `Machine-Attacks stable`. Players see the list with `!weaponbans`, in `!help`, This server, and on
titan.tf (rules page and the server's page), which reads `weapon-bans.json` from the repo.

On titan.tf the two servers have an empty registry `alias` and the tag `mvm` (admin servers page). The
site then names them by their live hostname, as the alias field only takes a connect address now.
