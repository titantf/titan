# Freak Fortress 2

Freak Fortress 2 Rewrite 1.3.319 by Batfoxkid
([Batfoxkid/Freak-Fortress-2-Rewrite](https://github.com/Batfoxkid/Freak-Fortress-2-Rewrite), GPL-3.0): the mode in which one
player is a boss and the others fight him. Servers with `TITAN_MODE=x1000` and `TITAN_GAMEMODES=1` run our build of its main
plugin, `freak_fortress_2.smx` (titantf/titan#5209). Its abilities, bosses and configs are the release's.

| File | What it is |
|---|---|
| `pin.env` | Upstream's repository, commit and build number |
| `respawn.patch` | The change: a round start respawns nobody twice |
| `include/` | What upstream builds against, as it was on the day of the release (below), without spaces at line ends |

`tf2attributes.inc` and `tf_econ_data.inc` are the same files as Randomizer's: the build takes them from `../randomizer/include`.

## Why

When a round starts, the game respawns every player. FF2 runs just before that in the same step and puts everybody but the boss
on one team. It also respawned each of them there, whether they changed team or not, so with 32 players the server did 63
respawns in one frame, with everything our plugins do for a respawn. That frame stopped the game for a moment.

Now it leaves those alone who are on the right team already, and the game's own respawn is the only one they get. A player who
does change team, such as the boss of the round before, is moved and respawned as before.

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
