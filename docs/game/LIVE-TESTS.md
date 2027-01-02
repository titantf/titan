# Live tests of the Titan plugins

The live tests run the Titan plugins on a real TF2 dedicated server on a developer PC, fully scripted. One command builds the plugins, installs them like on a game server, starts a local hype API with a throw-away test database, boots the server, drives it over RCON and reads the results back from the server console. No one has to join the game.

```sh
TF2DS_DIR=E:/tf2ds-hype bun run game:live
```

Exit code 0 means every check passed. Exit code 1 means a check failed, a suite did not finish, or SourceMod wrote an error.

## What a run does

1. Downloads the Windows builds of the pinned runtime (SourceMod 1.12, Metamod 2.0, REST in Pawn 1.3.2) once into a cache and checks each sha256 against `game/vendor/local-windows.json`.
2. Compiles every plugin of `game/plugins.txt` plus the test plugins in `game/tests` with the pinned compiler, as a test build (`--define TITAN_LIVETEST`).
3. Empties the test database, registers a test server in it and writes that server's token into `configs/titan/api.cfg`.
4. Installs a clean Titan server into `TF2DS_DIR`: runtime, kept stock plugins, vendored plugins, gamedata, translations, configs and the fresh plugin builds. Old Titan plugins, logs and local SQLite files are removed first.
5. Starts `apps/server` on `127.0.0.1` (port + 5) against the test database.
6. Starts `srcds.exe` (LAN only, console mirrored to `tf/console.log`) on `cp_badlands` and waits for RCON.
7. Runs the suites in order, then reads the SourceMod error log.
8. Saves `console.log`, `sourcemod-errors.log` and `report.json` to `build/game/live`, stops the server and the API.

## Suites

| Suite | What it checks |
| --- | --- |
| boot | Every extension loads; no gamedata signature fails (`Sigscan for ... failed` in the console or SourceMod error log: SourceMod's own gamedata must match the pinned build); every plugin of `game/plugins.txt` is loaded and running |
| api | titan-api goes Online against the local API, the clock syncs, heartbeat events reach the database as applied, a heartbeat ping with the current map and the SourceMod and plugin versions is stored, the outbox drains, no dead letters, no rejected or expired events |
| arcade | The casino gate (`include/titan/arcade.inc`): its decision for each `arcade` section the API can send (no linked answer or under 18, 18+, API down, not in game, unknown; the old `enabled` field never allows or refuses), the refusal line for each reason (only a live "not confirmed" asks to confirm, only a stored "none" opens the in-game 18+ question, under 18 gets no link), its link (titan.tf/arcade) and length, and the rate limit of the refetch after a refusal (once per 10 s per player); then every gated casino, coinflip, bounty, chest, lottery and giveaway command run by a bot with the gate forced (test build only, `titan_livetest_arcade`): refused answers with the line, 18+ passes |
| taunts | One bot of each of the 9 classes; every `!taunt` menu entry plays on every class that can use it |
| skins | One bot of each of the 9 classes; every `!skin` entry a class is offered goes on at once and comes off at once, with the class, health and weapons unchanged: a skin of the class's own skeleton merged onto the hidden class model, a Titan+ skin of another skeleton as the custom model. Each free skin fits one class, the Civilian all nine (a fitted model per class, #1591), and every skin model has animations. The Fox Tail, where its files are on the server, is a wearable with the class model visible (#368). On the Spy: disguised shows the plain class model (also for a skin picked during the disguise), cloaked shows nothing of the skin, uber changes nothing, death gives the ragdoll the skin, and after each the skin is back (#716, #109) |
| names | With Rafmod only, on an MvM map, so it is skipped on a clean server: no cover of the Golden, Silver or Ice skin is in the list of item names in the key hint panel. Nine bots of its own, one per class, wear every cover a player gets; each buys once for every slot and reads all pages of the inspect key, on itself and on a teammate, and the game's item in each slot is no cover. Neither is it in the text while one of the three Huntsman bows is out as a Golden Wrench (#1594) |
| ipmask | titan-admin turns every IPv4 address in a staff log line (`sm_banip`, `sm_rcon addip 0 <ip>`) or a ban reason into `[address]`, as the website does; version numbers and SteamIDs stay |
| rtdguard | titan-admin refuses `sm_forcertd` (chat `!forcertd`) when its perk query names a perk of `sm_rtd2_disabled`: the same token in any case, a part of 3 letters or more, or a query that contains it (#728) |
| chatcolors | `Titan_TidyChatLine` (`include/titan/common/chat.inc`), which every titan-chat line and the shared print helpers go through: a colour code at the end of a line goes (the TF2 client draws its hex digits, so a mention at the end read "is AFKFFFFFF"), the text after a mention is in the sender's chat paint or white again (no paint, paint; one-colour, gradient and back-tag names; mention at the start, middle and end), and a line is cut to one SayText2 (252 bytes) at a whole UTF-8 character without a half colour code (#747) |
| mvm | On the run's map when it is an `mvm_` map, else it changes to `mvm_decoy` (so it runs last): titan-mvm lists every mission of the map with a name and a wave count; 4 RED bots open `!mission` and `!missions`, pick a mission, vote it through NativeVotes and TF2 runs it, three times; a failed vote changes nothing and the next one waits for the cooldown; a vote that passes after a wave began switches when the wave ends; an admin's pick switches without a vote (SourceMod gives bots no admin access, so the test build marks the bot as admin) |

Run some suites only with `--suites boot,api,arcade`.

## Setup on a new PC

1. Install a TF2 dedicated server that nothing else uses, for example with `steamcmd +force_install_dir E:\tf2ds-hype +login anonymous +app_update 232250 +quit`. The run overwrites its Titan files and its `server.cfg`.
2. Install Git for Windows (the compile script needs its bash; WSL bash cannot run the Windows compiler). Set `LIVE_BASH` to use another bash.
3. Have a MongoDB replica set on this PC. The default is `mongodb://127.0.0.1:27017/hype_test_game_live?replicaSet=rs0`. Point elsewhere with `LIVE_DATABASE_URL` or `--db`. The database name must contain `test`, because the run drops it.
4. `bun install` in the repo.

## Options

| Option | Env | Default |
| --- | --- | --- |
| `--server DIR` | `TF2DS_DIR` | required |
| `--db URL` | `LIVE_DATABASE_URL` | local `rs0` on 27017, database `hype_test_game_live` |
| `--port N` | `LIVE_PORT` | 27400 (game UDP and RCON TCP) |
| `--api-port N` | `LIVE_API_PORT` | port + 5 |
| `--map NAME` | | `cp_badlands` |
| `--suites a,b` | | all |
| `--keep` | | off |
| | `LIVE_CACHE_DIR` | `build/game/live/cache` |

`--keep` leaves the server and the API running after the suites and prints the RCON password of the run, so you can poke at it by hand. Ctrl+C stops the API; stop `srcds.exe` yourself.

## Adding a test

Checks run inside the plugins and print lines the harness reads (`game/tests/include/titan/test.inc`):

```
[TITAN TEST] PASS <suite>: <check>
[TITAN TEST] FAIL <suite>: <check> (<detail>)
[TITAN TEST] DONE <suite> checks=<n> failed=<n>
```

1. Add a server command that runs the checks with `TitanTest_Begin`, `TitanTest_Check` and `TitanTest_End`. Put it in `game/tests/titan-livetest.sp` when it only needs public natives and commands. When it needs a plugin's internals, put it in that plugin under `#if defined TITAN_LIVETEST`, as `titan-cosmetics/livetest.sp` does.
2. Add the suite to `scripts/game/live/suites.ts`: the RCON commands that set the scene, the command that runs the checks, and any check the harness makes itself (for example in the database).
3. A suite must always print its `DONE` line, also when a check fails early, or the run waits for it until the timeout.

Release builds never define `TITAN_LIVETEST`, so test code never ships.

## Unit tests

`bun test scripts/game/live` runs the unit tests of the console and error log parser (`report.test.ts`) without a server.

## Found by the live tests

- SourceMod 1.11 on the servers refused plugins compiled by the 1.12 compiler ("code is too new"). The pinned runtime is now SourceMod 1.12 with its own gamedata (`game/vendor/lock.json`), so the stock gamedata files are no longer kept in the repo.
- REST in Pawn 1.3.1 sent request bodies in chunks that its Windows build encodes wrongly, so the API refused every event batch. 1.3.2 sends a Content-Length.
- titan-law marked `FriendlySimple_IsFriendly` optional too late, so titan-law and every plugin that needs it failed to load without the friendlysimple plugin.
- Every `!taunt` menu entry silently did nothing: `Taunt_Execute` built its temporary item with TF2Items, which is not in the pinned runtime. It now builds the item as a plain `tf_wearable_vm`, and all 350 menu entries (each class's own taunts plus the all-class ones) play on a bot of each class.

## Notes on bots

- Test bots are added with `noquota`, or TF2's bot quota manager kicks them again within a second.
- titan-livetest turns off `tf_bot_reevaluate_class_in_spawnroom` (a cheat cvar, so server.cfg cannot), and server.cfg sets `tf_bot_keep_class_after_death 1`, so each bot keeps its class.
- Partner taunts (High Five, Rock Paper Scissors and the like) need open space in front. The taunt suite turns a bot through four directions, then moves it to the spot where another class last played a taunt and tries again, up to three spots, before it counts a taunt as failed.

## Soak (throwaway server, before anything goes live)

Rule since 13 Dec 2026: no add-on or SourceMod change goes live before it ran at least 1 hour with bots and 0 crashes on a throwaway test server. The live suites above check behaviour; the soak checks that the server stays up under load. `game/tests/soak/` holds both halves:

- `titan-soak.sp`: a test-only plugin (not in `game/plugins.txt`, not picked up by the live harness, which installs only `game/tests/*.sp`). It fills the server with TF bots, forces a share to Engineer (`titan_soak_engineer_pct`, default 50) and puts bots on every ready teleporter entrance every 5 s, so `CObjectTeleporter::PlayerCanBeTeleported` and SourceMod's teleporter detour run (it listens to `TF2_OnPlayerTeleport`, which is what installs the detour). It also makes bots switch weapons every 3 s, rolls RTD on a random bot every 20 s when RTD is loaded (`sm_forcertd`), and changes map every 10 min through `titan_soak_maps` (default starts with `cp_orange_plaza`, matched as a prefix). Every minute it prints and logs a `[soak] ...` line with uptime and counters. Settings: `cfg/sourcemod/titan-soak.cfg`.
- `soak.sh`: counts crashes and uptime and ends with `SOAK_RESULT PASS|FAIL minutes=... crashes=...`. `soak.sh --unit titan-tf2 --minutes 60` watches a server installed by `game/server/setup.sh` (automatic restarts, crash lines in its journal, kernel segfault lines; read-only). `soak.sh --srcds <dir> --minutes 20` runs `srcds_linux` itself and starts it again after each crash (pool VMs, containers).

Compile the plugin with the pinned compiler (`spcomp64 game/tests/soak/titan-soak.sp -i<sourcemod include> -E -O2 -o titan-soak.smx`), put `titan-soak.smx` in `addons/sourcemod/plugins/` of the throwaway server, restart it, then run `soak.sh`. Local bots only and nothing on any client, so nothing can trip VAC. Run each change on its own and then combined with whatever ships with it.

## Super Zombie Fortress maps (by hand, throwaway server)

`.github/workflows/szf-maps.yml` loads Workshop maps on a GitHub-hosted runner before they go in the map cycle. The map's name loads `szf_.cfg` and the plugin as on a live server, 12 fake players start a round, then a frenzy and a tank come. A crash, a plugin error, a map that does not load, a plugin that stays off or a round that never begins fails the run; missing content is only listed. The fake players stand still, so somebody still has to play the map once.

```sh
gh workflow run szf-maps.yml -f maps="2936066992 2880167405 3380093008" -f plugin=installed
```

`plugin=installed` builds the version the live servers have (4.4.0.483); `plugin=newest` takes upstream's release, for a map that needs it. Steps: `game/tests/szf/szf-maps.sh`.

## Every map of the Multi-Mod vote

`.github/workflows/map-pools.yml` plays every map of `game/custom/hub/umc_mapcycle.txt` on a GitHub-hosted runner (#6320): the map loads with its mode's plugins, 12 fake players fill it, a round starts, ends and starts again, then the next map comes. The maps come in a mixed order, so most changes go from one mode to another. The run's page lists the maps that did not load, start or end a round, crashed or stood still for long, and the plugins with script errors. Each part keeps its console logs as the artifact `map-pools-<part>`. All maps are 8 jobs of up to two hours, so start it by hand and only for a group when that is enough:

```sh
gh workflow run map-pools.yml -f only="Dodgeball, MGE"
```

Many mode plugins are not in this repository. Where the author published one, the test takes that build (`game/tests/map-pools/builds.tsv`), which can be another version than the live one. The page names those that were still missing: their maps were only tested for loading and changing. The fake players stand still or walk, so a map where nobody can win still needs a person. Steps: `game/tests/map-pools/map-pools.sh`.

## Extra health on the normal x1000 maps (by hand, throwaway server)

`.github/workflows/x1000-health.yml` lets 18 bots fight on a GitHub-hosted runner with the weapon list of the normal x1000 maps, once for each value of `tf2x1000_basehealth`. It checks that every class gets exactly that much more health and loses it again at 0, and makes a table: kills a minute, the share of one-hit kills and how long a fight lasts. Bots carry stock weapons only, so the table compares the values with each other; it does not say how a game with people feels.

```sh
gh workflow run x1000-health.yml -f values="0 500 1000 2000" -f seconds=240
```

Steps: `game/tests/x1000-health.sh`.

## The Shortstop's health and the Force-A-Nature (throwaway server)

`.github/workflows/x1000-fan.yml` puts two Scouts (bots) on a GitHub-hosted runner with the weapon list of the normal x1000 maps. One goes from the Shortstop to the Force-A-Nature in every way a player can: the Titan loadout, a weapon from the ground, a locker and a respawn. The Shortstop's extra health may not come along. Then it shoots the other one from 100 to 1,000 units, and a table says how fast, how high and how far that one flies. It runs when `tf2x1000.sp` changes; `knockback` tries other numbers than the list has, in pairs of look and z:

```sh
gh workflow run x1000-fan.yml -f knockback="1000 1000 500 500"
```

tf2x1000 gives stats to people only, so the test builds it with bots counted as people. Steps: `game/tests/x1000-fan.sh`.

## Weapon hooks and a plugin update (throwaway server)

`.github/workflows/hookkeep.yml` unloads titan-server's weapon hooks and then the last plugin with SourceMod's critical hit forward, as a plugin update does at a map change, and looks whether the server stays up ([#5181](https://github.com/titantf/titan/issues/5181)). It also swaps the plugin at two real map changes while another plugin keeps SourceMod's hook on. It does so with the version before the fix too, which has to stop: else the test shows nothing. It runs when these hooks change, or by hand:

```sh
gh workflow run hookkeep.yml
```

Steps: `game/tests/hookkeep.sh`.

## The first Workshop map after a server start (throwaway server)

`.github/workflows/workshop-first.yml` downloads Steam Workshop maps on a GitHub-hosted runner. The first download after a start makes Steam write reports of itself while the game waits ([#5205](https://github.com/titantf/titan/issues/5205)); without titan-mapfetch the test has to show that, else it shows nothing. With titan-mapfetch the reports come right after the start, and the next download writes none. Then it asks for two map changes ([#6327](https://github.com/titantf/titan/issues/6327)): to a Workshop map that Steam cannot deliver (the server has to stay as it is) and to one that is not here (download first, then the change). It runs when `workshop.sp` changes, or by hand:

```sh
gh workflow run workshop-first.yml
```

Steps: `game/tests/workshop-first.sh`.

## Crits, clips, damage and weapon changes of x1000 (throwaway server)

`.github/workflows/x1000-limits.yml` puts a Spy and a Scout (bots) on a GitHub-hosted runner with the weapon list of the normal x1000 maps. A new Revolver has its 6,000 shots, and a locker does not change that. The Diamondback shoots 49 earned crits, of which TF2 counts 34 at a time. A hit of 100,000 keeps its real number on the server; the players get a copy with 32,767, the most that TF2 can send. No player is on this server, so the number on a player's screen needs a look in the game. Then three bots try the weapon changes that no stat can make (`tf2x1000/rework.sp`): bleeding, health per head, a stomp without a weapon, fire on Darwin's Danger Shield, a Detonator flare on its own Pyro, Mmmph, Crit-a-Cola and the Amputator taunt. It runs when `tf2x1000.sp` or `tf2x1000/` changes. Steps: `game/tests/x1000-limits.sh`.

## Snipers climb walls (throwaway server)

`.github/workflows/ff2-climb.yml` puts bots at a wall on a GitHub-hosted runner, first in the real Freak Fortress 2 with the real tf2x10, then on Valve's own `vsh_maul`. In Freak Fortress a Sniper climbs with the melee weapon, for 15 health and about 1.56 seconds apart; the rifle, the floor, 15 health, a Soldier and the boss do not climb. On Valve's map every class climbs for free. It runs when tf2x10 changes, or by hand:

```sh
gh workflow run ff2-climb.yml
```

Steps: `game/tests/ff2-climb.sh`.

## Boss abilities without slow motion (throwaway server)

`.github/workflows/ff2-abilities.yml` plays Ninja Spy's strike and Epic Scout's dodge with bots in the real Freak Fortress 2 on a GitHub-hosted runner. The strike slows and hits the player that the boss looks at, no shot hits in the dodge, both end, and the game keeps its speed: slow motion needs cheats on, and that turns achievements off for every player. Then six rounds of boss vs boss with the x10 weapons: each team has a boss when the rule says so, every player but the bosses has the weapons, two players get one boss each, and a round that runs keeps its kind when a setting changes. It runs when `titan-ff2-abilities.sp` or its test changes, or by hand:

```sh
gh workflow run ff2-abilities.yml
```

Steps: `game/tests/ff2-abilities.sh`.

## Every boss against one player (throwaway server)

`.github/workflows/ff2-bosses.yml` plays one round with every Freak Fortress 2 boss of `characters.cfg` against one lone player, with the boss packs and the bot numbers of the live server. FF2 must find every file that a boss names, the voice command must use the rage, and the round must end whoever dies. Epic Scout may wear only one body with a weapon in hand, and none with his shield out. The Gentle Spy must stun the player, Seeman must walk after two rages in a row, and the Blitzkrieg's damage settings and rocket pattern must work. It writes down what each rage does. It runs when a boss config or its test changes, or by hand:

```sh
gh workflow run ff2-bosses.yml                                # add -f patch=<base>:<blob> for a change that is not on main
```

Steps: `game/tests/ff2-bosses.sh`.

## Missing files of the maps in a vote (no server)

`.github/workflows/map-missing.yml` reads maps from our FastDL and lists the wall materials, props, pictures and sounds that are neither packed in the map nor part of the game: players see purple squares or ERROR signs there. It needs no game and takes a few minutes. By hand only:

```sh
gh workflow run map-missing.yml -f vote="Freak Fortress"
gh workflow run map-missing.yml -f maps="koth_a cp_b"
```

Steps: `game/tests/maps/map-missing.py`.
