"""The fire that TF2's Halloween footprints leave, as the site plays effects: fx/1.json for the coloured ones and
fx/2.json for Headless Horseshoes, in the game's own numbers (unusual_fx.py). The pictures of the loadout picker are
drawn from them (titan#7074, apps/web/scripts/picker-art); item-art.yml runs this with `spells`.

  python tools/tf-assets/spell_fx.py archives --game <tf>
  python tools/tf-assets/spell_fx.py make --game <tf> --like <fx/13.json of the site> --out <dir>

`archives` names the tf2_misc archives to download next, and nothing once all are there. `make` takes the sprite from
--like, an effect the site has with the same fire, so the game's textures need no download.

Two particle files have the coloured system. The game loads scary_ghost.pcf last, so its fire is the one seen.
"""

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import pcf
from unusual_fx import effect_systems, unsupported
from vpk import Vpk

PARTICLES = "particles/scary_ghost.pcf"
# The attribute's values 1 and 2 are the two that are no colour; 1, the team's, is the coloured fire too.
SYSTEMS = {1: "halloween_boss_foot_impact_customcolor", 2: "halloween_boss_foot_impact"}
IN_DIRECTORY = 0x7FFF
# The game hands the footprints their colour in control point 1; the site's player takes an effect's own colour in 9.
COLOUR_POINT, PLAYER_POINT = 1, 9


def for_player(part):
    """The system with its colour where the site's player looks for it."""
    takes = {"fn": "Remap Control Point to Vector", "input control point number": COLOUR_POINT}
    starts = [
        {**each, "input control point number": PLAYER_POINT} if takes.items() <= each.items() else each
        for each in part["initializers"]
    ]
    return {**part, "initializers": starts}


def missing_archives(index, there):
    """The archive that holds the particles, unless it is there: `there` answers for a number."""
    if PARTICLES not in index:
        raise ValueError(f"the game has no {PARTICLES}")
    archive = index[PARTICLES][2]
    return [] if archive == IN_DIRECTORY or there(archive) else [f"{archive:03d}"]


def footprints(systems, materials):
    """{number: effect} from the systems of the file and the materials the site has."""
    by_name = {name.lower(): {**system, "name": name} for name, system in systems.items()}
    made = {}
    for number, root in SYSTEMS.items():
        parts = [for_player(part) for part in effect_systems(by_name, root)]
        used = sorted({part["material"] for part in parts if part["material"]})
        lost = [name for name in used if name not in materials]
        if lost:
            raise ValueError(f"{root}: no sprite for {', '.join(lost)}")
        made[number] = {
            "attach": {},
            "id": number,
            "materials": {name: materials[name] for name in used},
            "name": root,
            "systems": parts,
            "unsupported": unsupported(parts),
        }
    return made


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("task", choices=("archives", "make"))
    parser.add_argument("--game", required=True)
    parser.add_argument("--like")
    parser.add_argument("--out")
    args = parser.parse_args(argv)
    vpk = Vpk([os.path.join(args.game, "tf2_misc_dir.vpk")])
    if args.task == "archives":
        def there(number):
            return os.path.exists(os.path.join(args.game, f"tf2_misc_{number:03d}.vpk"))

        print(" ".join(missing_archives(vpk.index, there)))
        return
    if not (args.like and args.out):
        parser.error("make needs --like and --out")
    with open(args.like, encoding="utf-8") as handle:
        materials = json.load(handle)["materials"]
    folder = os.path.join(args.out, "fx")
    os.makedirs(folder, exist_ok=True)
    for number, effect in footprints(pcf.read_pcf(vpk.read(PARTICLES)), materials).items():
        with open(os.path.join(folder, f"{number}.json"), "w", encoding="utf-8", newline="\n") as handle:
            json.dump(effect, handle, separators=(",", ":"))
        skipped = f", not played: {', '.join(effect['unsupported'])}" if effect["unsupported"] else ""
        print(f"fx/{number}.json {effect['name']}, {len(effect['systems'])} systems{skipped}")


if __name__ == "__main__":
    main()
