# Randomizer

Randomizer 1.11.3.282 by 42 ([FortyTwoFortyTwo/Randomizer](https://github.com/FortyTwoFortyTwo/Randomizer), GPL-3.0): the mode
that gives everybody a random class and random weapons. Servers with `TITAN_MODE=x1000` and `TITAN_GAMEMODES=1` run our build of
it (titantf/titan#2904).

| File | What it is |
|---|---|
| `pin.env` | Upstream's repository, commit and build number |
| `holds.patch` | The changes: a class that has no pose for the weapon picked for everybody gets another one of the same slot, and events of a player who is gone are left alone (titantf/titan#6329) |
| `holds_pure.sp` | Which class has a pose for which weapon. `scripting/tests/test-randomizer-holds.sp` tests it |
| `include/` | `tf2attributes.inc` 1.7.5.1 (FlaminSarge) and `tf_econ_data.inc` 0.19.1.10 (nosoop), without spaces at line ends |

## Why

Each player's own game picks the pose of a player from the weapon, and a class model only has the poses of its own weapons. A
Spy with a Rocket Launcher or a Soldier with a Flare Gun stands with the arms out. A server cannot change that, so it does not
hand out such a pair:

- The Spy gets no two-handed weapon. The revolvers, grenade launchers and the Shortstop are left for the first slot.
- The Soldier and the Medic get no flare gun, drink, food, Jarate, Mad Milk, Flying Guillotine, Wrangler or one-handed sword.
- Huntsman, Force-A-Nature, Soda Popper, Gunslinger, Righteous Bison, Thermal Thruster and the sappers stay with their own class.

Everybody still shares one pick; only a class without a pose for it gets its own. When a slot has no weapon left for a class
(possible only with another `weapons.cfg`), that slot stays empty and the others are filled. The commands of admins are not limited.

## Change the plugin

- A new weapon in `weapons.cfg`: when its `anim_slot` in `items_game.txt` is not a plain `SECONDARY` or `MELEE`, add it to
  `holds_pure.sp`. A weapon that is not there goes to every class.
- `holds.patch` is a `git diff -U0` against upstream's source with LF line endings. It has no context lines, so make it again for
  another upstream commit.
- A newer upstream version: change `pin.env`, and the release in `game/server/setup-addons.sh` (`M_RND`, the configs and phrases).

`game/scripts/compile-randomizer.sh` builds it, in CI, in the plugin releases and in `setup-addons.sh`.

## On the server

`setup-addons.sh` puts it into `plugins/disabled/randomizer/`, where `map-cfg/randomizer/koth_.cfg` loads it. The plugin releases
(`plugin-release.sh`, `plugin_github.py`) replace the copy that is there; it loads with the next Randomizer map. A server takes it
from the releases once `plugin-pull-install.sh` has run with this change.

`sm plugins list` names the build: `"Randomizer" (1.11.3.282-titan-<8 characters>) by 42`. Upstream's own build is `1.11.3.282`.
