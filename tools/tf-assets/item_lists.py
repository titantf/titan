"""The model and icon lists pipeline.py and skins.py read, made from the
catalog (item_catalog.py). One game path per line: models under models/
without .mdl, icons under materials/ without .vtf.

  all      every model and icon any class uses
  weapons  every weapon of every class: each distinct model once (reskins,
           festives and war paints share theirs), with the extra and style
           models, and every icon
  common   the common cosmetics, up to a model budget (see common_lists)
  starter  each class's stock weapons and the items lists/starter-items.txt
           names, so a preview needs only a small conversion

Each answers (models, icons); write_list writes one list.
"""

import re
import sys

from item_catalog import COSMETIC, STOCK, child, numbered_items, ordered_keys, text

_TOUR_OF_DUTY = re.compile(r"Tour of Duty Badge", re.IGNORECASE)
_MEDAL_TYPE = re.compile(r"medal", re.IGNORECASE)
_MEDAL_PREFAB = re.compile(r"medal|\svalve\s")
_HOLIDAY_PREFAB = re.compile(r"halloween|zombie")
# Crates and cases are the client loot lists whose name starts so.
CRATE_LISTS = "supply_crate"
# How deep loot lists may name other loot lists.
MAX_LOOT_DEPTH = 8
# Workshop items have defindexes from here on; older items have been around longer.
WORKSHOP_DEFINDEX = 30_000


def all_lists(catalog):
    return sorted(catalog.models), sorted(catalog.icons)


def weapon_lists(catalog):
    models, icons = set(), set()
    for entries in catalog.classes.values():
        for entry in entries.values():
            if entry["s"] == COSMETIC:
                continue
            styles = [style.get("m") for style in entry.get("st", {}).values()]
            models.update(key for key in (entry.get("m"), entry.get("x"), *styles) if key)
            if entry.get("i"):
                icons.add(entry["i"])
    return sorted(models), sorted(icons)


def _crate_items(schema):
    """The defindexes a crate or case can hold, its loot lists followed down."""
    by_name = {}
    items = child(schema, "items") or {}
    for key in ordered_keys(items):
        name = text(items[key], "name")
        if name:
            by_name[name.lower()] = key
    loot = child(schema, "client_loot_lists") or {}
    found = set()

    def walk(entries, depth):
        for key, value in entries.items():
            sub = child(loot, key)
            if sub is not None and depth < MAX_LOOT_DEPTH:
                walk(sub, depth + 1)
            elif isinstance(value, str) and key in by_name:
                found.add(by_name[key])

    for name, entries in loot.items():
        if isinstance(entries, dict) and name.startswith(CRATE_LISTS):
            walk(entries, 0)
    return found


def _common_rank(defindex, raw, item, in_crate):
    """Where an item stands among the common cosmetics, lower first, or None
    when it is left out (see common_lists)."""
    prefabs = f" {text(raw, 'prefab') or ''} "
    if _TOUR_OF_DUTY.match(text(item, "name") or ""):
        return 0
    if (
        _MEDAL_TYPE.search(text(item, "item_type_name") or "")
        or _MEDAL_PREFAB.search(prefabs)
        or text(item, "craft_class") != "hat"
    ):
        return None
    if _HOLIDAY_PREFAB.search(prefabs) or text(item, "holiday_restriction"):
        return 4
    if defindex in in_crate:
        return 1
    return 2 if int(defindex) < WORKSHOP_DEFINDEX else 3


def common_lists(schema, catalog, resolved, budget):
    """The common cosmetics. There is no public count of who owns what, so
    items_game.txt ranks them: first the Mann vs. Machine Tour of Duty badges;
    then the hats and miscs anyone can craft or find (craft_class "hat"),
    those in the old supply crates first, then by age (a lower defindex has
    been around longer); Halloween items last. Tournament and community
    medals, Valve-only items, promos and other limited items (no craft_class)
    are left out. Whole items are taken, all their class models, until the
    model budget is spent. Models keep their rank order."""
    in_crate = _crate_items(schema)
    ranked = []
    for defindex, raw in numbered_items(schema):
        rank = _common_rank(defindex, raw, resolved[defindex], in_crate)
        if rank is not None:
            ranked.append((rank, int(defindex), defindex))
    ranked.sort()
    models, seen, icons = [], set(), {}
    for _, _, defindex in ranked:
        own, icon = {}, None
        for entries in catalog.classes.values():
            entry = entries.get(defindex)
            if entry is None or entry["s"] != COSMETIC:
                continue
            icon = icon if icon is not None else entry.get("i")
            own.update((key, True) for key in (entry.get("m"), entry.get("x")) if key and key not in seen)
        if not own and not icon:
            continue
        if len(models) + len(own) > budget:
            break
        seen.update(own)
        models.extend(own)
        if icon:
            icons[icon] = True
    return models, list(icons)


def starter_lines(text_of_file):
    """("class", "Item name") per line of a starter file; # starts a comment."""
    for line in re.split(r"\r?\n", text_of_file):
        clean = re.sub(r"#.*", "", line).strip()
        class_id, colon, wanted = clean.partition(":")
        if clean and colon:
            yield class_id.strip().lower(), wanted.strip()


def resolve_picks(catalog, picks):
    """The picked (class, name) items as {class: {name: defindex}}. TF2 puts
    "The" before some names; a pick may leave it out. A name no item of that
    class has is reported and left out."""
    found = {}
    for class_id, wanted in picks:
        named = catalog.by_name.get(wanted.lower(), []) + catalog.by_name.get(f"the {wanted.lower()}", [])
        defindex = next((defindex for defindex, classes in named if class_id in classes), None)
        if defindex is None:
            print(f'starter: no "{wanted}" for {class_id}', file=sys.stderr)
            continue
        found.setdefault(class_id, {})[wanted] = int(defindex)
    return found


def starter_lists(catalog, picks):
    """The stock weapons of every class and the picks of resolve_picks."""
    models, icons = set(), set()

    def add(class_id, defindex):
        entry = catalog.classes.get(class_id, {}).get(str(defindex))
        if entry is None:
            print(f"starter: {class_id} has no item {defindex}", file=sys.stderr)
            return
        models.update(key for key in (entry.get("m"), entry.get("x")) if key)
        if entry.get("i"):
            icons.add(entry["i"])

    for class_id in catalog.classes:
        for defindex in STOCK.get(class_id, {}).values():
            add(class_id, defindex)
    for class_id, named in picks.items():
        for defindex in named.values():
            add(class_id, defindex)
    return sorted(models), sorted(icons)


def write_list(path, entries):
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        handle.write("\n".join(entries) + "\n")
