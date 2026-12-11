"""TF2's item catalog and the model and icon lists, from the game's own item
schema (a port of Renown's tools/tf-items.ts, same output byte for byte).

  python -I tools/tf-assets/items.py [--game <TF2 install>\\tf] [--out E:\\party-tf\\assets]
      [--lists E:\\party-tf\\lists] [--starter tools/tf-assets/lists/starter-items.txt] [--common 800]

Reads scripts/items/items_game.txt (the loose file the game updates, or the
copy in tf2_misc_dir.vpk when there is no loose one) and resource/tf_english.txt
for the names. Writes

  <out>/items-<class>.json         the catalog of one class (item_catalog.py),
                                   without the models the converter's report
                                   (<out>/manifest.json) lists as failed
                                   (catalog_models.py)
  <out>/effects.json               unusual effect names by id
  <lists>/models-<set>.txt         the models pipeline.py and skins.py convert,
  <lists>/icons-<set>.txt          and the icons, per set: all, weapons,
                                   common, starter (item_lists.py)
  <lists>/starter-items.json       the starter names, as definition indexes

<out> is the folder the stage reads; <lists> stays outside git, as the lists
are Valve's data and change with every TF2 item update. It is light (seconds,
no Blender); rerun it after a TF2 item update, then pipeline.py.
"""

import argparse
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
# python -I leaves the script's own folder off sys.path; the readers live next to it.
sys.path.insert(0, HERE)

import item_lists  # noqa: E402
from catalog_models import drop_models, failed_models, report_dropped, write_compact_json  # noqa: E402
from item_catalog import CLASSES, build, child, effect_names  # noqa: E402
from toolkit import DEFAULT_ASSETS, DEFAULT_GAME, DEFAULT_LISTS  # noqa: E402
from trade_goods import ENGLISH, ITEMS_GAME, read_game_file, write_json  # noqa: E402
from vdf import decode_text, lower_keys, parse_vdf  # noqa: E402

STARTER = os.path.join(HERE, "lists", "starter-items.txt")
STARTER_OUT = "starter-items.json"
EFFECTS_OUT = "effects.json"
# How many models the common cosmetics may take (whole items, see item_lists.common_lists).
COMMON_BUDGET = 800


def read_schema(game):
    """(items_game block, localization tokens) of a TF2 install, keys in lower case."""
    opened = {}
    items_game = parse_vdf(decode_text(read_game_file(game, ITEMS_GAME, opened)), escapes=False)
    schema = child(lower_keys(items_game), "items_game")
    if schema is None:
        raise ValueError(f"{ITEMS_GAME} has no items_game block")
    english = lower_keys(parse_vdf(decode_text(read_game_file(game, ENGLISH, opened))))
    return schema, child(child(english, "lang"), "tokens") or {}


def write_catalog(out, catalog, tokens):
    """The catalogs and effects.json. Models the converter could not write
    are left out first, so the stage never asks for them."""
    os.makedirs(out, exist_ok=True)
    missing = failed_models(out)
    report_dropped(
        {
            f"items-{class_id}.json": done
            for class_id, _ in CLASSES
            if any(done := drop_models(catalog.classes[class_id], missing))
        }
    )
    for class_id, _ in CLASSES:
        write_compact_json(os.path.join(out, f"items-{class_id}.json"), catalog.class_file(class_id))
        print(f"{class_id}: {len(catalog.classes[class_id])} items")
    effects = effect_names(tokens)
    write_compact_json(os.path.join(out, EFFECTS_OUT), effects)
    return effects


def write_lists(folder, sets):
    """models-<set>.txt and icons-<set>.txt for each (models, icons) set."""
    os.makedirs(folder, exist_ok=True)
    for name, (models, icons) in sets.items():
        item_lists.write_list(os.path.join(folder, f"models-{name}.txt"), models)
        item_lists.write_list(os.path.join(folder, f"icons-{name}.txt"), icons)
        print(f"{name}: {len(models)} models, {len(icons)} icons")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--game", default=DEFAULT_GAME)
    parser.add_argument("--out", default=DEFAULT_ASSETS, help="where the catalog goes (the stage's asset folder)")
    parser.add_argument("--lists", default=DEFAULT_LISTS, help="where the model and icon lists go")
    parser.add_argument("--starter", default=STARTER, help='the starter picks, "class: Item name" per line')
    parser.add_argument("--common", type=int, default=COMMON_BUDGET, help="model budget of the common cosmetics")
    args = parser.parse_args(argv)

    schema, tokens = read_schema(args.game)
    resolved = {}
    catalog = build(schema, tokens, resolved)

    # The lists first, from the whole catalog: a model that failed is tried again.
    with open(args.starter, encoding="utf-8") as handle:
        starter = item_lists.resolve_picks(catalog, item_lists.starter_lines(handle.read()))
    write_lists(
        args.lists,
        {
            "all": item_lists.all_lists(catalog),
            "weapons": item_lists.weapon_lists(catalog),
            "common": item_lists.common_lists(schema, catalog, resolved, args.common),
            "starter": item_lists.starter_lists(catalog, starter),
        },
    )
    write_json(os.path.join(args.lists, STARTER_OUT), starter)
    effects = write_catalog(args.out, catalog, tokens)
    kept = sum(len(found) for found in catalog.by_name.values())
    print(f"{kept} items, {len(catalog.models)} models, {len(catalog.icons)} icons, {len(effects)} unusual effects")


if __name__ == "__main__":
    main()
