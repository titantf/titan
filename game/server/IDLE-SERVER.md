# Idle server

A server to leave the game open on (titantf/titan#1530). titan-mvm-2, before that HK 2 MvM, is the
first one since 23 Dec 2026. It starts on `achievement_engineer`; players vote for the other maps (see Maps below),
on the 32-bit `srcds_run` like every other server (the 64-bit one crashed it and ran without the anti-cheat).

`TITAN_IDLE=1` writes `titan_idle 1` to `server.cfg`. titan-server (`titan-server/idle.sp`) then:

- respawns a dead player at once (0.1 seconds, no death animation or freeze cam);
- fills the match to 8 with bots, split over both teams (see Bots below);
- takes away the time limit and the team limit, and keeps all talk off;
- turns the grappling hook on and sets the air control of the x1000 servers (titantf/titan#3577);
- names the server `titan.tf <place> | Idle` and its gamemode `Idle`.

Players damage each other as on any server. An AFK player gets no protection in the spawn room, on an idle
server and on every `achievement_*` map (`titan-players/idle.sp`); normal maps keep it.

Nobody is kicked for being AFK, as on every Titan server, and the other AFK rules are the same as elsewhere.

## Maps

`rotations/idle.txt` has the maps players can vote for with `!rtv` or `!nominate` (titantf/titan#1814). The map never
changes by itself: there is no time limit, and an empty server, the daily restart and an update load the same map again
(`Idle_ReloadMap` in `titan-server/idle.sp`). A Map Ballot cannot be used here.

| Map | Bots | Source |
| --- | --- | --- |
| `achievement_engineer` | yes | |
| `bowl_alley_rc1` | no | ours, by Sretzo and Brad: [titantf/Bowling](https://github.com/titantf/Bowling) |
| `gmodtech_hotel_v1` | no | [Steam Workshop 1573106923](https://steamcommunity.com/sharedfiles/filedetails/?id=1573106923), from the GmodTech server that closed |
| `ach_idle_superbox_v1` | with its mesh on FastDL | [GameBanana 72396](https://gamebanana.com/mods/72396) by Flusak1235, CC BY-NC-ND 4.0; the page says to ask before sharing it on other sites |
| `trade_what_fix` | no | [GameBanana 73857](https://gamebanana.com/mods/73857) by Conne, CC BY-NC-ND 4.0 |
| `trade_houseofchaos2` | no | [GameBanana 73720](https://gamebanana.com/mods/73720) by Conne, CC BY-NC-ND 4.0 |
| `dm_mariokart2_b3`, `dm_mariokart3_v1` | no | from the x1000 servers, on FastDL since before titan#3577 |

- `bowl_alley_rc1` has the bowling game: `setup-addons.sh` installs the [Bowling](https://github.com/titantf/Bowling)
  plugin in `plugins/`, and `server.cfg` sets `bowling_shared 1`. The plugin does nothing on the other maps.
  - The ten pins of a lane are bots that join when a match starts and leave when it ends. A match needs 14 free slots;
    the server has 32 (`TITAN_MAXPLAYERS=32`), so 12 people fit next to the pins of both lanes.
    With fewer than 2 left for people the match ends and its pins leave, so nobody loses a place to a pin.
  - A bowler goes to BLU, stands at the lane with one ball in his turn, and nobody can hurt him there. Everybody else
    keeps their team, weapons and farm spot, and cannot hit a pin.
  - The log says `Bowling: on, shared with what else people do here` at the start of the map. `sm_bowl_pincheck` puts
    the pins up, hits one on each lane and logs the result. It needs 24 free slots.
- The RED spawn points of `bowl_alley_rc1` are in closed rooms, where the pins stand, so an idle server moves them into
  the alley (`titan-server/idle-maps.sp`). The log says `Idle server: 9 RED spawn points moved out of the closed rooms`.
- `gmodtech_hotel_v1` has spawn rooms that only teleports lead out of. Its round ends after 6 hours and starts again
  on the same map. Buttons that need the old server's plugins do nothing. The supply cabinets of its spawn rooms push
  people away, so an idle server switches that off: `Idle server: 2 push points in supply cabinets switched off`.
- `trade_what_fix` and `trade_houseofchaos2` come with a `.nav` that was made for an older build of the map, on FastDL and
  inside `trade_houseofchaos2.bsp`. An idle server does not use such a mesh, and the log says so.
- A spinning part of a map stops for good at 360,000 degrees, on `ach_idle_superbox_v1` after one hour. An idle server
  takes the full turns off once a minute (titantf/titan#6246): `Idle server: full turns taken off a spinning part at ...`.
- No code is tied to one map: farm perks, `!farmspot` and strange farming learn each team's spawn on every map start.

To add a map: put it on FastDL, give it a mesh (see Bots), add it to `rotations/idle.txt`, to the map pool of the site's
template "Idle" (Admin, Map pools) and to the table on the Servers page of the docs.

## Achievements and strange farming

`game/server/plugins/achievement_strange.sp` runs on idle servers only: `setup.sh` installs it with
`TITAN_IDLE=1`, and it does nothing while `titan_idle` is 0. Plugin releases build it for everyone, but an
update never adds a plugin that a server does not have.

- `!giveall` unlocks every achievement for the player who types it, `!giveitems` the general ones and those of
  the class they play. Both ask to be typed twice, because Steam cannot lock an achievement again. `!giveall`
  takes about 10 seconds, then the player has their own class back.
- An AFK player (60 seconds without a key, or `!afk`) stands in the enemy spawn with 10 health and cannot move,
  so players can level strange weapons on them. Any key brings them back to their own spawn. Bots still leave
  them alone.
- Kills pay nothing here, see What pays below. Strange weapons still level up.
- While a player holds a strange weapon, a block on the left of the screen shows its rank and name, its count and
  this session's, the next rank, and its strange parts when there is room (`strange_hud.sp`). `!strangehud` turns
  it off and on, kept on the account. It needs `tf2attributes`, which `setup.sh` installs with `TITAN_IDLE=1`. It
  only reads the counts Steam gives the server and never writes one: a kill of a player shows at once, and Steam's
  count follows some seconds later. A custom name cannot be read, so the weapon's own name shows.
  The names and ranks are in `strange_data.sp`; run `bun run game:strange <tf folder>` after a TF2 update that adds
  weapons. The log shows `Strange display: on, tf2attributes is loaded` on every map start.

### Farm perks

`!farmshop` sells time for perks that help to farm strange kills (titantf/titan#1754): rate of fire, infinite
ammo, god mode, crits, speed and the teleport `!farmspot` to the targets. The prices and rules are in
`packages/game-contract/src/domains/farm-perks.ts`; the website charges and keeps the time, the plugin
(`farm_perks.sp`, `farm_shop.sp`, `farm_menu.sp`, `farm_spot.sp`) shows it and makes the perks work. Titan+ has all of them free.

- Time runs down only while the player is not AFK and has the perk on. The plugin reports the seconds with the
  counter `farmtime:<perk>`, so a restart loses a few seconds at most, in the player's favour.
- An AFK player never has god mode. On the target spot they earn 1 minute of all perks for every 10, up to 60 a
  UTC day.
- It needs `tf2attributes`, like the strange display. Kills still pay nothing.
- Strange weapons count players and not bots, so AFK players are the targets, and our own Steam account when it is
  there (titantf/titan#1950, see The farm target). `farm_target.sp` puts it on the target spot of the team that has
  no AFK player there, and back on it after each kill. `!farmspot` goes to AFK players first, then to our own.
- Kills of our own target count on the player's account with the counter `farmkill:target`. `!farmshop` shows this
  visit, the total and a top 10 (`farm_top.sp`, `GET /farm/targets/top`). They pay nothing. Until it has been here
  the menu leaves these lines out.
- `!farmshop` says who is a target now, also before a purchase, and that there is none when only bots are there.
- `include/titan/idle_farm.inc` tells other plugins who stands on the target spot.
- The log shows `Farm perks: on, 6 perks` on every map start, `Farm perks: first use` once a map, and a line for
  each purchase. Once a map it also shows `Farm target: ... stands on the target spot`, `a player killed ...` and
  `came back to the target spot ... seconds after its death`.

`sm_mod_enabled 0` turns it off, `sm_mod_flag` limits the two commands to an admin flag, and
`configs/strange_config.txt` has the rest. The log shows `Achievements and strange farming: on` on every map start.

## Farm market

`!farmmarket` (`titan-hire`, titantf/titan#1758) lets players hire each other as targets, by the minute, for gems.
The site has the same offers and jobs. The API holds the full price from the start and pays or refunds it;
the plugin only says who is on the server, on which team and at the target spot.

- The clock runs while both are on the server, on opposite teams, and the target is in place. When the target
  moves away or changes team it stops, and the job ends after 5 minutes.
- A player who leaves has 5 minutes to come back. After a map change, restart or crash both have 15.
- When a job ends, the full minutes worked go to the target, minus the fee, and the rest goes back to the hirer.
- Staff see all jobs, end one with a fair split and set the fee in the admin portal.

`titan-hire` does nothing while `titan_idle` is 0. `setup.sh` adds it with `TITAN_IDLE=1`; an update never adds it
to a server that does not have it. The log shows `[hire] Farm market: on, !farmmarket, ...` on every map start, and a line for each job that
starts, goes on or ends.

## !rtd, !glow and tips

**`!rtd`** (titantf/titan#1816) is the RTD of the x1000 servers with a list of its own. `setup.sh` builds and installs
it with `TITAN_IDLE=1`.

- Only the perks in `include/titan/rtd_idle.inc` are on: 41 of the 82 that touch nobody but the player who rolled.
  Off are the perks that hurt, move, freeze or shake others or build something (27), and those that add damage, speed
  or protection or work on the whole team, which `!farmshop` sells (14). A perk the list does not know is off.
- `titan-admin/rtdguard.sp` turns the others off in RTD before each roll and each `!forcertd`, so they cannot be
  forced either. The Pocket RTD item uses the same list, and the slot prize "a perk for everyone" is not drawn here.
- Nobody rolls on the target spot and no perk is forced on a player there, so AFK targets stay as they are.
- A roll pays nothing.
- The log shows `Idle server RTD on: 41 perks can be rolled, 41 are off` on every map start, or
  `Idle server RTD off: rtd.smx is not loaded`.

**`!glow`** is the outline saved on the account. The other servers draw it with `rainbowglow.smx`, which has no source,
so on an idle server without that file `titan-cosmetics/glow.sp` draws it. The log shows
`Idle server glow on: titan-cosmetics draws the outline of !glow` on every map start.

**Tips** (titantf/titan#1815) are in `titan-chat/tips_data.sp`. `{{IDLE}}` shows a tip only here, one of every three;
`{{not:IDLE}}` keeps one off that is wrong here. `{{open:withdrawals}}` shows the Refined Metal tip only while the
site's own switch for withdrawals is on; a change takes up to 5 minutes. A player who turned **Tips** off in
`!settings` sees none. The log shows `Idle tip shown: ...` the first time each is sent on a map.

## Hook, bunny hop, hats on buildings and dances

From titantf/titan#3577, all as on the x1000 servers:

- **Grappling hook:** `titan_idle 1` sets `tf_grapplinghook_enable 1`. Players put the hook in their Action slot.
- **Bunny hop:** `fc.smx`, with `sv_airaccelerate 150`. `!bhop` turns it off or on for the player, kept on the account.
- **Building hats:** `buildinghats.smx`, `!buildinghats` and `!rerollhat`.
- **Dances:** `!smug` and `!defaultdance`. A player downloads them at the next map change after somebody asks for one.
- `setup-addons.sh` (`addons_idle`) adds `fc` and `buildinghats` with `TITAN_IDLE=1`, also when the settings file is older. `buildinghats` goes with `pets_tf2` on the other servers too.
- **`sm_fly`** is for staff only (admin flag `b`), as everywhere: flying through walls is not for players.

## What pays

Play pays nothing on an idle server (titantf/titan#1728): no kill, assist, objective or round win gives XP,
credits, drops, or contract, quest and challenge progress, on players and on bots, AFK or not.

Still paid: time played (XP with its daily cap, gems, lucky coins, the item timer, "play for" contracts),
strange weapon levels, `!giveall` and `!giveitems`.

One kind of play counts: a pin knocked down in a Bowling match (`bowl_pin`, titantf/titan#4916) moves contracts,
quests and challenges, because `bowl_alley_rc1` is in no other map list. It gives no XP, credits or drops.

- **Plugins:** one rule, `TitanNoPay_Is` (`include/titan/nopay.inc`): `titan_idle 1`, or `sm_servertype` with
  "Idle" or "Sandbox" in it. A plugin that pays for play asks it and never reads the cvar itself.
- **API:** refuses the same for a server with the tag `idle` or `sandbox` (`services/game/core/idle-server.ts`),
  so the tag of step 6 below must be set. Counters are ignored, events are `rejected IDLE_SERVER`.
- **Join:** a chat line tells each player that play pays nothing here.
- **Log:** `titan-economy: idle server, a kill by a player paid nothing (first on this map)`, and at the map's end
  `titan-economy: idle server, nothing paid on this map: ...` with the number of kills and other awards.

## Bots

One bot leaves for each player who joins a team, so there is always a free slot, and an empty server has no bots.
Bots leave AFK players alone: they do not aim at them, and a stray hit does nothing. Players can still attack AFK
players (`titan-server/idle-bots.sp`). A bot that gets nowhere for 30 seconds, such as at a locked door, spawns again. Bots
do not go for the flag, so they keep fighting; players can still take it. The log line `Idle bots: ...` counts players and bots when that changes.

Bots need a navigation mesh, `maps/<map>.nav`; without one, or with one made
for another build of the map, the map has no bots, and the log says so. Make one for a map that joins the idle rotation:

1. Run the workflow "Navigation mesh": `gh workflow run nav-mesh.yml -R titantf/titan -f map=<map>`. It makes the mesh on a
   throwaway TF2 server, never on a live one, plays on it with bots, and keeps it as the artifact `nav-<map>`. For maps
   of other modes give one or more names, `-f map="<map> <map>" -f play=false`: no bots play then, but both teams must be
   able to walk from their spawn to at least half of each mesh. The mesh of a map that fails is in the folder
   `failed` of the artifact, to find out why: never publish it.
   Where the mesh misses a way that players can go, such as a deep drop, add a line to `game/tests/nav-mesh/links.txt`:
   every run puts that link in the new mesh.
2. Put `maps/<map>.nav` on FastDL with a content release (`.github/workflows/fastdl-content.yml`).
3. A server fetches it when it next asks for the map (`game/server/mapfetch.py`), and uses it from the next map start.

Both steps skip a mesh that is there already: a content release never replaces a file on FastDL, and a server keeps the
`.nav` it has. A changed mesh needs `scripts/game/fastdl-sync.ts --apply --overwrite` with the FastDL key, and then the old
file deleted on the server before `mapfetch.py ensure <map>`.

Only publish a mesh from a run that passed. With a bad one the bots stand still, which is worse than no bots. The runs of
24 Dec 2026 for `bowl_alley_rc1` and `gmodtech_hotel_v1` failed: their teams start in rooms
that the mesh does not join to the rest of the map.

## The titan Steam bot

While the trade bot has no work, its Steam account shows TF2 on this server (`apps/trade-bot`, "Playing status"),
and one of the server's own bots carries its name (`titan-server/idle-name.sp`, titantf/titan#1332). It is a normal
TF2 bot: BOT in the player list, counted as a bot, earns nothing. It counts toward the 8 of the match, and it stays
when 8 or more players are on. It leaves when the Steam bot goes to work or plays here itself, when the last player
leaves, and when the server is full. There is never more than one, and it takes the place of a nameless bot, so the match stays at 8:
`titan-server` knows it by its user id from the moment it joins, and `titan-chat`, which gives the other bots random
player names, leaves its name alone (titantf/titan#1864).

The server asks Steam for the public status of that account once a minute, so the named bot is up to about three
minutes behind. Without an answer for 5 minutes it leaves. The log says `Idle bots: Steam shows ...`,
`Idle bots: Titan Bot joins, ...` and `Idle bots: Titan Bot leaves (...)`.

## The farm target

Our own Steam account can stand on this server as a real player, so that Strange weapons count the kills
(`titan-server/farm-target.sp`, titantf/titan#1950). It is not in use yet: `titan_idle_target` is empty,
so nobody is the target and `!farmshop` says that there is none.

- `titan_idle_target` is the SteamID64 of the account: `TITAN_IDLE_TARGET` in `/etc/titan/server.env`, never in this
  repository. It can be the account of the trade bot or a separate one.
- It never moves or shoots, and takes damage as anyone does.
- When it is the trade bot's account, trading comes first. The server asks `GET /api/tradebot/farm-target` every 5 seconds while it is here:
  `{"wanted": false}`, or no answer for a while, and it leaves.
- The website says yes only when the trade bot reported within the last 90 seconds that it works and is not paused, and nothing
  waits for it: no open order, no offer of its own still out, no unfinished withdrawal, no metal order a player still has to
  send, no gift it is accepting. Everything else is a no, also an error. The answer is up to 2 seconds old and never says why
  (`apps/server/src/services/tradebot/farm-target.ts`).
- It leaves before players need the last free slots (titantf/titan#1864), and there are no bots while it is alone.
- It is not a player: the player count, playtime, XP, votes, leaderboards and rewards leave it out. Plugins ask
  `TitanFarmTarget_Is` (`include/titan/farmtarget.inc`); the heartbeat sends it as `hidden`.
- The log says `Farm target: ... is here as a target`, `... stands on the target spot`, `a player killed ...`,
  `... came back to the target spot ... seconds after its death` and `... leaves (...)`.
- On the account's own Windows machine `scripts/game/farm-target/watch.ps1` starts and closes TF2. It asks the same
  address every 5 seconds: TF2 starts on a yes and closes on a no, or after 15 seconds without an answer. It starts TF2 only
  when the server has at least 8 free slots, and at most twice in 10 minutes. It only starts and closes programs: no key
  presses, no mouse, nothing in the game's memory or files.
- The watcher is off until a person makes the file `ON` in its folder; without it TF2 is closed. After 5 faults in an hour,
  or when Steam waits for a sign-in, it writes `state/STOPPED` with the reason and waits for a person. `state/status.json`
  says what it does now. Only an administrator may change the scripts and the folder, except `state`. `farm-watch.yml` tests it on Windows with stand-ins for Steam and the game.

## Turn a server into an idle server

1. Keep the old settings: `sudo cp -a /etc/titan /srv/titan/state/backup-idle-$(date +%Y%m%d)`, and
   `/etc/plugin-pull` next to it.
2. Change these lines of `/etc/titan/server.env`. Leave out the x1000 and MvM plugins
   (`titan-mvm titan-mvm-challenges titan-revives titan-robotweapons titan-legends`) and the ones that need
   fights (`titan-bounty titan-missions`) from `TITAN_PLUGINS`. Setup adds `titan-hire`, and `titan-tf2loadout`
   with the `tf_econ_data` it needs, by itself:

   ```bash
   TITAN_HOSTNAME="titan.tf HK | Idle"
   TITAN_MAP=achievement_engineer
   TITAN_MODE=
   TITAN_GAMEMODES=0
   TITAN_IDLE=1
   TITAN_HUB_PLUGINS="unrestricted_fov killstreak sheens pets_tf2 EdictLimiter votemute voicepitch spec list_disconnections adminsmite tf2spafixer workshopbrowserstrip dynamic_motd trails-chroma stuck idlesystem default-dance smugdance supersprayhandler preventnsfwsprays tf_tauntem fc buildinghats"
   ```

3. `sudo cp /srv/titan/src/game/server/rotations/idle.txt /etc/titan/mapcycle.txt`. Setup fetches these maps from
   FastDL, and maps in this file are never deleted to make room. Set `sm_mapvote_exclude "0"` in
   `cfg/sourcemod/mapchooser.cfg`: with its 5, `!nominate` refuses every map of a list this short once it was played.
4. x1000 weapon settings must not come back: `sudo systemctl disable --now weapon-config-pull.timer`. In the
   server's `/etc/plugin-pull/*.sources`, remove the `Machine-Attacks` line and keep `titan stable`.
5. With nobody on, run `sudo /srv/titan/src/game/server/setup.sh`. It moves every plugin that is not named
   to `plugins/disabled/`, and plugin updates never put one back from there.
6. On the site (Admin, Server templates) move the server to the template "Idle". In the server's settings set
   the tag `idle` and take `mvm` off, so the server list and matchmaking stop treating it as an MvM server.
   Until then the site keeps sending the old template and its map pool, and the server leaves its map.

The log shows `Idle server on: ...` on every map start. To go back, copy the kept files back, turn the timer
on again and run setup when nobody is on.

An admin can do the same with the server template "Idle" (Admin, Server templates): it sets `titan_idle 1`,
the map pool with the maps of `rotations/idle.txt`, and turns the x1000 and MvM plugins off. It applies at the next map change.
