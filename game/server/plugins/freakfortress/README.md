# Freak Fortress 2

Freak Fortress 2 Rewrite 1.3.319 by Batfoxkid
([Batfoxkid/Freak-Fortress-2-Rewrite](https://github.com/Batfoxkid/Freak-Fortress-2-Rewrite), GPL-3.0): the mode in which one
player is a boss and the others fight him. Servers with `TITAN_MODE=x1000` and `TITAN_GAMEMODES=1` run our build of its main
plugin, `freak_fortress_2.smx` (titantf/titan#5209). Its abilities, bosses and configs are the release's.

| File | What it is |
|---|---|
| `pin.env` | Upstream's repository, commit and build number |
| `respawn.patch` | The changes: a round start respawns nobody twice, the players win when they and the boss die together, a second backstab with the Kunai keeps half its damage, `/ff2weapons` answers, no song is named to a player with the music off, and boss parties, `/ff2diff` and the queue points menu do what they say, and it reads the attributes of weapons at a lower cost |
| `include/` | What upstream builds against, as it was on the day of the release (below), without spaces at line ends |

`tf2attributes.inc` and `tf_econ_data.inc` are the same files as Randomizer's: the build takes them from `../randomizer/include`.

## Why

When a round starts, the game respawns every player. FF2 runs just before that in the same step and puts everybody but the boss
on one team. It also respawned each of them there, whether they changed team or not, so with 32 players the server did 63
respawns in one frame, with everything our plugins do for a respawn. That frame stopped the game for a moment.

Now it leaves those alone who are on the right team already, and the game's own respawn is the only one they get. A player who
does change team, such as the boss of the round before, is moved and respawned as before. The same goes for a round of boss vs
boss (titantf/titan#7058), where FF2 deals the players out to both teams.

When the last player and the boss died in the same moment, FF2 found no team with somebody alive and ended the round in a draw
(titantf/titan#5360). The boss is dead then, so the players win now. A round whose time is up still is a draw, and so is one with
bosses on both sides.

A backstab soon after another one on the same boss does less damage: 75% with the stock knife and 50% with the Kunai. FF2 works
that out from the Spy's max health. Our weapon list leaves a Spy with the Kunai 1 health, so it came to 19%
(titantf/titan#5934). It never goes below 50% now.

Our weapons are in the x10 list and FF2's own list, `loadout.cfg`, is empty, so `/ff2weapons` and `/weapons` opened nothing
for a player who is not the boss (titantf/titan#5936). Now they name the page with the weapons.

A player can turn the boss's music off with `/ff2music`. The line in chat with the song and its artist still came for each song
(titantf/titan#6117). Now it comes only for who hears it.

Four small faults in the menus (titantf/titan#6531). A party kept no boss when its leader left, and the invitation named the boss
of the invited player (#6639). `/ff2diff` with a name always took the first modifier, because it searched in the text it
was writing to (#6640). "-500" in the queue points menu took 100 (#6642).

Freak Fortress itself was the most expensive plugin of a full server (titantf/titan#6833). It reads an attribute through a
line of VScript, and the game compiled that line again for every read: many times for each hit on the boss, and once for each
weapon switch. Now each attribute gets a script function, which is made again once a minute and at the start of a map, and a
read only calls it. A check after each of those makes sure that the game answers such a call; without an answer, it reads as
before. It also looks for the wearables of the players once a tick and not for every attribute, asks for "provide on active"
only on a weapon that has the attribute, and looks at a new weapon once a frame. What is read stays the same.

## Change the plugin

- `respawn.patch` is a `git diff -U0` against upstream's source with LF line endings. It has no context lines, so make it again
  for another upstream commit.
- A newer upstream version: change `pin.env`, the release in `game/server/setup-addons.sh` (`F_NEW` and the boss packs) and the one
  in `game/tests/ff2-server.sh`, and look whether the includes changed.
- An include that is missing takes the support for that plugin or extension out of FF2 without an error, so
  `game/scripts/compile-ff2.sh` stops when one is not there.

The script builds it, in CI, in the plugin releases, in `setup-addons.sh` and for the tests that play Freak Fortress
(`game/tests/ff2-server.sh`).

| Include | From | Commit |
|---|---|---|
| `SteamWorks.inc` | ExperimentFailed/SteamWorks | `fc4a04b9` |
| `cwx.inc` | nosoop/SM-TFCustomWeaponsX | `0a86bfbf` |
| `filenetwork.inc` | Batfoxkid/File-Network | `2fd422d3` |
| `goomba.inc` | Flyflo/SM-Goomba-Stomp | `4fc00331` |
| `morecolors.inc` | DoctorMcKay/sourcemod-plugins | `5fd5e7ae` |
| `tf2items.inc` | asherkin/TF2Items | `6c9c0452` |
| `tf2utils.inc` | nosoop/SM-TFUtils | `7d79f26d` |
| `tf_custom_attributes.inc` | nosoop/SM-TFCustAttr | `afd8ab27` |
| `tf_econ_dynamic.inc` | nosoop/SMExt-TFEconDynamic | `9ce3f9bc` |
| `tf_ontakedamage.inc` | nosoop/SM-TFOnTakeDamage | `46ecaa0c` |
| `vscript.inc` | Mikusch/vscript-ext | `56ac1010` |

## On the server

`setup-ff2.sh` puts it into `plugins/disabled/freakfortress/`, where `map-cfg/freakfortress/vsh_.cfg` loads it. The plugin
releases (`plugin-release.sh`, `plugin_github.py`) replace the copy that is there; it loads with the next Freak Fortress map. A
server takes it from the releases once `plugin-pull-install.sh` has run with this change.

`sm plugins list` names the build: `"Freak Fortress 2: Rewrite" (1.3.319-titan-<8 characters>)`. Upstream's own build is `1.3.319`,
and `ff2_version` says so in both.
