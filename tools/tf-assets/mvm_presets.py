"""Valve's MvM missions for the Mission Maker's presets (titantf/titan#1436):
every .pop file of the game, each wrapped in a .json that the asset host can
serve, and missions.json with the name and difficulty the game's mission list
gives them. They stay out of git, like every file of the game.

  python -I tools/tf-assets/mvm_presets.py --game <tf> --out <tf2 asset folder>
  bun tools/tf-assets/mvm-index.ts <tf2 asset folder>

The first writes <out>/mvm/, served at /assets/tf2/mvm/; the second writes the
list the site ships (apps/web/src/lib/mvm/presets/missions.json). Rerun both
after a TF2 update that touches the missions.
"""

import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
# python -I leaves the script's own folder off sys.path; the readers live next to it.
sys.path.insert(0, HERE)

from toolkit import DEFAULT_GAME  # noqa: E402
from trade_goods import ENGLISH, ITEMS_GAME, read_game_file, write_json  # noqa: E402
from vdf import decode_text, parse_vdf  # noqa: E402
from vpk import Vpk  # noqa: E402

POPULATION = "scripts/population/"
MISSION_PREFIX = "mvm_"


def population_files(paths):
    """The .pop files the game plays, by name without .pop. Its example/ folder
    is a sample for mission makers that the game itself cannot read."""
    names = (path[len(POPULATION) : -len(".pop")] for path in paths if path.startswith(POPULATION) and path.endswith(".pop"))
    return sorted(name for name in names if "/" not in name)


def mission_list(items_game, english, names):
    """Every mission file with its map, name and difficulty, in the order of the
    game's own list. A file the list leaves out comes last and has neither."""
    tokens = {key.lower(): value for key, value in english["lang"]["Tokens"].items()}
    maps = items_game["items_game"]["mvm_maps"]
    missions = []
    for map_name, entry in maps.items():
        for file, mission in entry["missions"].items():
            missions.append(
                {
                    "difficulty": mission["difficulty"],
                    "file": file,
                    "map": map_name,
                    "title": tokens[mission["display_name"].lstrip("#").lower()],
                }
            )
    listed = {mission["file"] for mission in missions}
    absent = listed - set(names)
    if absent:
        raise FileNotFoundError(f"the game lists missions it has no file for: {sorted(absent)}")
    for name in names:
        if name.startswith(MISSION_PREFIX) and name not in listed:
            map_name = next(known for known in maps if name.startswith(known))
            missions.append({"difficulty": None, "file": name, "map": map_name, "title": None})
    return missions


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--game", default=DEFAULT_GAME)
    parser.add_argument("--out", required=True, help="the folder served at /assets/tf2")
    args = parser.parse_args(argv)

    archive = Vpk([os.path.join(args.game, "tf2_misc_dir.vpk")])
    opened = {"misc": archive}
    names = population_files(archive.paths())
    items_game = parse_vdf(decode_text(read_game_file(args.game, ITEMS_GAME, opened)))
    english = parse_vdf(decode_text(read_game_file(args.game, ENGLISH, opened)))
    missions = mission_list(items_game, english, names)

    folder = os.path.join(args.out, "mvm")
    os.makedirs(folder, exist_ok=True)
    for name in names:
        # From the archive only: a loose .pop in the game folder is someone's own.
        pop = archive.read(f"{POPULATION}{name}.pop").decode("utf-8")
        with open(os.path.join(folder, f"{name}.json"), "w", encoding="utf-8", newline="\n") as handle:
            json.dump({"pop": pop}, handle, ensure_ascii=False)
    write_json(os.path.join(folder, "missions.json"), missions)
    print(f"{len(missions)} missions and {len(names) - len(missions)} robot files -> {folder}")


if __name__ == "__main__":
    main()
