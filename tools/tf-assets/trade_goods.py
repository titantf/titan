"""TF2's trade goods, from the game's own item schema: keys, metal, crates and
cases, and tools (Name Tag, paint, Strange Parts, Killstreak Kits and
Fabricators, Unusualifiers, Tour of Duty Tickets and the rest).

  python -I tools/tf-assets/trade_goods.py [--game <TF2 install>\\tf] [--out E:\\party-tf\\assets]

Reads scripts/items/items_game.txt (the loose file the game updates, or the
copy in tf2_misc_dir.vpk when there is no loose one) and resource/tf_english.txt
for the names. Writes <out>/trade-goods.json, which the trading catalog reads
next to the items-<class>.json files items.py writes, and icons-goods.txt in
the lists folder (toolkit.DEFAULT_LISTS), the backpack icons for pipeline.py
(--icons). Rerun it after a TF2 item update.
"""

import argparse
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
# python -I leaves the script's own folder off sys.path; the readers live next to it.
sys.path.insert(0, HERE)

from vdf import decode_text, parse_vdf  # noqa: E402
from toolkit import DEFAULT_ASSETS, DEFAULT_GAME, DEFAULT_LISTS  # noqa: E402
from vpk import Vpk  # noqa: E402

ITEMS_GAME = "scripts/items/items_game.txt"
ENGLISH = "resource/tf_english.txt"
OUT_FILE = "trade-goods.json"
ICON_LIST = os.path.join(DEFAULT_LISTS, "icons-goods.txt")

KINDS = ("key", "metal", "crate", "tool")
CRATE_SERIES = "set supply crate series"
CANNOT_TRADE = "cannot trade"
KILLSTREAK_TIER = "killstreak tier"
TOOL_TARGET = "tool target item"
# The game's own prefix of a killstreak tier's name ("Specialized Killstreak "), by tier - 1.
KILLSTREAK_TOKEN = "#ItemNameKillStreakv{}"
# War Paints take their name, grade and wear from each one's paint kit, not from
# the schema item, so the schema cannot name them; they are left out.
UNNAMED_TOOL_TYPES = ("paintkit",)
# A line break or colour code in a game text; the site refuses names with one.
CONTROL = re.compile(r"\s*[\x00-\x1f\x7f-\x9f]+\s*")


def _deep_merge(into, source):
    for key, value in source.items():
        if isinstance(value, dict):
            known = into.get(key)
            if not isinstance(known, dict):
                known = into[key] = {}
            _deep_merge(known, value)
        else:
            into[key] = value
    return into


def resolve(entry, prefabs, depth=0):
    """An item with its prefabs applied: prefabs in their listed order, then its own keys."""
    if depth > 16:
        raise ValueError("prefabs nest too deep (a loop?)")
    out = {}
    for name in entry.get("prefab", "").split():
        prefab = prefabs.get(name)
        if prefab is not None:
            _deep_merge(out, resolve(prefab, prefabs, depth + 1))
    return _deep_merge(out, {key: value for key, value in entry.items() if key != "prefab"})


def _attribute(item, name):
    """A schema attribute's value, from "attributes" ({name: {value}}) or "static_attrs" ({name: value})."""
    found = item.get("attributes", {}).get(name)
    if isinstance(found, dict):
        found = found.get("value")
    if found is None:
        found = item.get("static_attrs", {}).get(name)
    return found


def _tool_type(item):
    tool = item.get("tool")
    return (tool.get("type") or None) if isinstance(tool, dict) else None


def _number(value):
    """A schema number written as text ("30", "1.000000") as an int."""
    return int(float(value))


def kind_of(item):
    """key, metal, crate or tool for a trade good; None for anything else (weapons, cosmetics, tokens)."""
    item_class = item.get("item_class")
    if item_class == "supply_crate":
        return "crate"
    if item_class == "tool":
        tool_type = _tool_type(item)
        if tool_type in UNNAMED_TOOL_TYPES:
            return None
        return "key" if tool_type == "decoder_ring" else "tool"
    if item_class == "craft_item":
        if item.get("collection_reference"):
            # The backpack stand-in of an item collection, never an item anyone owns.
            return None
        # Scrap, Reclaimed and Refined are the craft bars; the other craft items
        # are usable goods such as Tour of Duty Tickets and campaign passes.
        return "metal" if item.get("craft_class") == "craft_bar" else "tool"
    return None


class Localizer:
    """Game text by token ("#TF_Tool_DecoderRing"), matched without regard to case as the game does."""

    def __init__(self, english):
        lang = next(iter(english.values()), {})
        self.tokens = {key.lower(): value for key, value in lang.get("Tokens", {}).items()}

    def text(self, value):
        if not value:
            return ""
        if value.startswith("#"):
            value = self.tokens.get(value[1:].lower(), "")
        return CONTROL.sub(" ", value)


def display_name(item, localizer, target_name):
    """The name TF2 shows for a Unique one.

    A tool made for one item names it first ("Pomson 6000 Strangifier"), and a
    killstreak tool starts with its tier ("Professional Killstreak Rocket
    Launcher Kit"); otherwise "The" comes first when the schema marks the name
    a proper name. Crates end with their series.
    """
    name = localizer.text(item.get("item_name"))
    if not name:
        return ""
    target = _attribute(item, TOOL_TARGET)
    tier = _attribute(item, KILLSTREAK_TIER)
    target_text = target_name(str(_number(target))) if target is not None else ""
    if target_text:
        name = f"{target_text} {name}"
    if tier is not None:
        name = localizer.text(KILLSTREAK_TOKEN.format(_number(tier) - 1)) + name
    if not target_text and tier is None and item.get("propername") == "1":
        name = f"The {name}"
    series = _attribute(item, CRATE_SERIES)
    if series is not None:
        name = f"{name} Series #{_number(series)}"
    return name.strip()


def extract(items_game, english):
    """Trade goods by defindex (as text, ascending): name, kind, item and craft class, tool type, icon, tradability."""
    schema = items_game["items_game"]
    prefabs = schema.get("prefabs", {})
    items = schema.get("items", {})
    localizer = Localizer(english)

    def target_name(defindex):
        target = items.get(defindex)
        return localizer.text(resolve(target, prefabs).get("item_name")) if target else ""

    goods = {}
    for key, entry in items.items():
        if not key.isdigit():
            continue
        item = resolve(entry, prefabs)
        kind = kind_of(item)
        name = display_name(item, localizer, target_name) if kind else ""
        if not name:
            continue
        series = _attribute(item, CRATE_SERIES)
        good = {
            "craftClass": item.get("craft_class") or None,
            "icon": item.get("image_inventory") or None,
            "itemClass": item["item_class"],
            "kind": kind,
            "name": name,
            "toolType": _tool_type(item),
            "tradable": _number(_attribute(item, CANNOT_TRADE) or 0) == 0,
            "type": localizer.text(item.get("item_type_name")) or None,
        }
        if series is not None:
            good["series"] = _number(series)
        goods[key] = good
    return dict(sorted(goods.items(), key=lambda pair: int(pair[0])))


def icon_paths(goods):
    """The backpack icons of the tradable goods, each once, in a stable order."""
    return sorted({good["icon"] for good in goods.values() if good["tradable"] and good["icon"]})


def read_game_file(game, path, opened):
    """A file of the game: the loose copy when there is one, else from tf2_misc_dir.vpk.
    `opened` keeps the indexed archive between calls."""
    loose = os.path.join(game, *path.split("/"))
    if os.path.exists(loose):
        with open(loose, "rb") as handle:
            return handle.read()
    if "misc" not in opened:
        opened["misc"] = Vpk([os.path.join(game, "tf2_misc_dir.vpk")])
    data = opened["misc"].read(path)
    if data is None:
        raise FileNotFoundError(f"{path} is neither in {game} nor in tf2_misc_dir.vpk")
    return data


def write_json(path, value):
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        json.dump(value, handle, indent="\t", ensure_ascii=False)
        handle.write("\n")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--game", default=DEFAULT_GAME)
    parser.add_argument("--out", default=DEFAULT_ASSETS)
    parser.add_argument("--icons", default=ICON_LIST, help="where the icon list for pipeline.py goes")
    args = parser.parse_args(argv)

    opened = {}
    items_game = parse_vdf(decode_text(read_game_file(args.game, ITEMS_GAME, opened)))
    english = parse_vdf(decode_text(read_game_file(args.game, ENGLISH, opened)))
    goods = extract(items_game, english)

    os.makedirs(args.out, exist_ok=True)
    write_json(os.path.join(args.out, OUT_FILE), {"items": goods})
    icons = icon_paths(goods)
    os.makedirs(os.path.dirname(os.path.abspath(args.icons)), exist_ok=True)
    with open(args.icons, "w", encoding="utf-8", newline="\n") as handle:
        handle.write("".join(f"{icon}\n" for icon in icons))

    counts = {kind: sum(1 for good in goods.values() if good["kind"] == kind) for kind in KINDS}
    tradable = sum(1 for good in goods.values() if good["tradable"])
    print(f"{len(goods)} trade goods ({tradable} tradable): {counts}; {len(icons)} icons")


if __name__ == "__main__":
    main()
