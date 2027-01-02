# Roll the Dice

RTD 2.5.5 by Phil25 ([Phil25/RTD](https://github.com/Phil25/RTD), GPL-3.0): `!rtd` and the Pocket RTD item. Servers with
`TITAN_MODE=x1000` or `TITAN_IDLE=1` run our build of it (titantf/titan#1813): upstream's source at the commit in `fork.env`, with these changes.

| File | What it changes |
|---|---|
| `sm112-*.patch` | Nothing in the game. SourceMod 1.12's compiler refuses upstream's macros ([issue 134](https://github.com/Phil25/RTD/issues/134)); these are the compiler edits of [pull request 139](https://github.com/Phil25/RTD/pull/139). |
| `pumpkintrail.patch` | Pumpkin Trail stops when its player is not in the game, and a pumpkin whose owner left does no damage. |
| `faults.patch` | Seven perks (titantf/titan#6531): the next player in the slot of a Medic who left no longer gets the longer charge of Full Ubercharge (#6634), PowerPlay ends for a player who has an outline already (#6636), Forced Taunt starts at once (#6637), and Hat Throw, Sunlight Spear, Explosive Arrows and Team Criticals make no script error when their player left (#6638). |
| `events.patch` | The chat lines of a roll (what somebody rolled, what it does, that it ended, that the player died or left) have a mark nobody sees after `[RTD]`, so titan-chattag shows them without a tag (titantf/titan#7011). Answers to `!rtd` keep the tag. |

`include/` has what RTD uses of three optional plugins (Updater, Friendly Mode, Friendly Simple). Upstream's own build has them
too; without them RTD builds, but loses `sm_rtd2_autoupdate`, `sm_rtd2_reloadupdate`, `sm_updatertd` and the check for
friendly players.

`game/scripts/fetch-rtd.sh` fetches exactly the pinned commit into `build/game/rtd` (not in git) and applies the patches.
`game/scripts/compile-rtd.sh` (CI, the plugin releases and `game/server/setup-addons.sh`) runs it and builds. Perks, phrases and
convars are upstream's; our convar values are in `game/custom/hub/cfg/plugin.rtd.cfg`.

## Change the plugin

- A fix: change `faults.patch` or add a patch file, and name it in `fetch-rtd.sh`. A patch is a `git diff` against the
  source with LF line endings. Add a line with the date to the top of the changed file (GPL-3.0, 5a).
- A newer upstream version: put its full commit id in `RTD_COMMIT` of `fork.env`. The patches must still apply; drop
  the `sm112-*.patch` files once upstream builds with SourceMod 1.12.
- A push of either makes a new plugin release. Going back is the same step with the older content.

## On the server

`setup-addons.sh` puts `rtd.smx` into `plugins/disabled/`, where `map-cfg/load_base.cfg` loads it on each map, and with
`TITAN_GAMEMODES=0` or `mvm` also into `plugins/`. The plugin releases (`plugin-release.sh`, `plugin_github.py`) replace the
copies that are there. A server takes `rtd` from the releases once `plugin-pull-install.sh` has run with this change.

An Idle server has only the perks that touch nobody but the player who rolled:
[IDLE-SERVER.md](../../IDLE-SERVER.md#rtd-glow-and-tips).
