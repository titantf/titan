"""The TF2 item catalog the stage and the server read: every weapon and
cosmetic a class can equip, by its definition index (the number Steam and
the game use), with its name, slot, model, backpack icon, the body groups
it hides and, for a weapon, the stand pose it is held in. One file per class (items-<class>.json), so a loadout screen loads
one class; the format is CatalogEntry in packages/tf-stage/src/catalog.ts.

  build(schema, tokens) -> Catalog

`schema` is items_game.txt's "items_game" block and `tokens` tf_english.txt's
"lang" -> "tokens" block, both with their keys in lower case (vdf.lower_keys),
as the game matches them. Names and paths come from Valve's files; nothing
here is made up. items.py writes the files.
"""

import math
import re

from trade_goods import resolve

# Class ids as the site spells them, and as model file names spell them.
CLASSES = (
    ("scout", "scout"),
    ("soldier", "soldier"),
    ("pyro", "pyro"),
    ("demoman", "demo"),
    ("heavy", "heavy"),
    ("engineer", "engineer"),
    ("medic", "medic"),
    ("sniper", "sniper"),
    ("spy", "spy"),
)
WEAPON_SLOTS = frozenset(("primary", "secondary", "melee", "pda", "pda2", "building"))
COSMETIC_SLOTS = frozenset(("head", "misc"))
COSMETIC = "cosmetic"
# The anim_slot of a weapon TF2 never puts in the hands (shields, boots,
# cloak watches): the game gives it no stand pose, so it is worn.
FORCE_NOT_USED = "force_not_used"

# The weapons a class holds with nothing equipped (TF2's stock items), by slot.
STOCK = {
    "demoman": {"melee": 1, "primary": 19, "secondary": 20},
    "engineer": {"melee": 7, "primary": 9, "secondary": 22},
    "heavy": {"melee": 5, "primary": 15, "secondary": 11},
    "medic": {"melee": 8, "primary": 17, "secondary": 29},
    "pyro": {"melee": 2, "primary": 21, "secondary": 12},
    "scout": {"melee": 0, "primary": 13, "secondary": 23},
    "sniper": {"melee": 3, "primary": 14, "secondary": 16},
    "soldier": {"melee": 6, "primary": 18, "secondary": 10},
    "spy": {"melee": 4, "secondary": 24},
}
CATALOG_VERSION = 1

_ARRAY_INDEX = re.compile(r"(?:0|[1-9][0-9]*)\Z")
_DIGITS = re.compile(r"[0-9]+\Z")
_MODELS_PREFIX = re.compile(r"^/?models/")
_EFFECT_TOKEN = re.compile(r"attrib_particle([0-9]+)\Z")
_JS_DECIMAL = re.compile(r"[+-]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:[eE][+-]?[0-9]+)?\Z")
_JS_RADIX = {"0x": 16, "0o": 8, "0b": 2}
# Python's int() also takes "_" and spaces between digits; JavaScript does not.
_RADIX_DIGITS = re.compile(r"[0-9a-zA-Z]+\Z")
_JS_EXPONENT_FROM = 1e21


def ordered_keys(node):
    """Keys in the order JSON.stringify writes them, which is the order the
    stage and server see: whole-number keys rising, then the rest as they came."""
    numbers = sorted((key for key in node if _ARRAY_INDEX.match(key) and int(key) < 2**32 - 1), key=int)
    taken = set(numbers)
    return numbers + [key for key in node if key not in taken]


def child(node, key):
    value = node.get(key) if isinstance(node, dict) else None
    return value if isinstance(value, dict) else None


def text(node, key):
    value = node.get(key) if isinstance(node, dict) else None
    return value if isinstance(value, str) else None


def schema_number(value):
    """A schema value read as a number the way JavaScript's Number() reads it
    ("" is 0); None when it is no finite number."""
    clean = value.strip()
    if not clean:
        return 0
    radix = _JS_RADIX.get(clean[:2].lower())
    digits = clean[2:]
    try:
        if radix:
            number = int(digits, radix) if _RADIX_DIGITS.match(digits) else None
        else:
            number = float(clean) if _JS_DECIMAL.match(clean) else None
        if number is None or not math.isfinite(number):
            return None
    except (ValueError, OverflowError):
        # OverflowError: a whole number too long for a float is Infinity to JavaScript.
        return None
    # Whole numbers print without ".0", as JSON.stringify prints them; from
    # 1e21 on it prints an exponent, as Python prints a float.
    if abs(number) >= _JS_EXPONENT_FROM:
        return float(number)
    return int(number) if number == int(number) else number


def model_key(path):
    """A model path as the lists and the stage name it: under models/, no .mdl."""
    if not path:
        return None
    clean = path.replace("\\", "/").lower().strip()
    if not clean.endswith(".mdl"):
        return None
    return _MODELS_PREFIX.sub("", clean)[: -len(".mdl")]


def first_given(*values):
    return next((value for value in values if value is not None), None)


def model_for(node, model_name, class_id):
    """The model a class wears for an item, or for one of its styles."""
    per_class = child(node, "model_player_per_class")
    if per_class is not None:
        basename = text(per_class, "basename")
        own = first_given(
            text(per_class, class_id),
            text(per_class, model_name),
            basename.replace("%s", model_name) if basename is not None else None,
        )
        key = model_key(own)
        if key:
            return key
    return model_key(text(node, "model_player"))


def bodygroups(visuals):
    """The body groups an item sets on the class model: {"hat": 1}."""
    groups = child(visuals, "player_bodygroups")
    if groups is None:
        return None
    out = {}
    for name in ordered_keys(groups):
        value = groups[name]
        choice = schema_number(value) if isinstance(value, str) else None
        if choice is not None:
            out[name.lower()] = choice
    return out or None


def localize(tokens, token):
    if not token:
        return None
    value = tokens.get(re.sub(r"^#", "", token).lower())
    return value if isinstance(value, str) else None


def effect_names(tokens):
    """Unusual effects: the id Steam gives, and TF2's name for it."""
    found = {}
    for token, value in tokens.items():
        match = _EFFECT_TOKEN.match(token)
        if match and isinstance(value, str):
            found[match.group(1)] = value
    return {key: found[key] for key in ordered_keys(found)}


def numbered_items(schema):
    """(defindex, raw item) in the schema's order, items only."""
    items = child(schema, "items") or {}
    return [(key, items[key]) for key in ordered_keys(items) if isinstance(items[key], dict) and _DIGITS.match(key)]


class Catalog:
    """What build() finds: per class {defindex: entry}, every model and icon
    any class uses, and item names (lower case) to [(defindex, classes)]."""

    def __init__(self):
        self.classes = {class_id: {} for class_id, _ in CLASSES}
        self.models = set()
        self.icons = set()
        self.by_name = {}

    def class_file(self, class_id):
        """items-<class>.json."""
        return {"class": class_id, "items": self.classes[class_id], "stock": STOCK.get(class_id, {}), "v": CATALOG_VERSION}


def _styles(styles, model, model_name, class_id, models):
    out = {}
    for index in ordered_keys(styles):
        style = styles[index]
        if not isinstance(style, dict):
            continue
        style_model = model_for(style, model_name, class_id)
        hides = child(style, "additional_hidden_bodygroups")
        change = {}
        if style_model and style_model != model:
            change["m"] = style_model
            models.add(style_model)
        if hides is not None:
            change["b"] = {group.lower(): 1 for group in ordered_keys(hides)}
        if change:
            out[index] = change
    return out


def _held_model(item, model):
    """An old-style weapon's model_player is the first-person model with arms;
    the one a class holds is model_world. A first-person model is no model."""
    world = model_key(text(item, "model_world"))
    model = world if world is not None else model
    return None if model and "/v_models/" in model else model


def anim_slot(item):
    """The slot whose stand pose TF2 holds a weapon in: items_game's
    anim_slot in lower case (stand_<SLOT> on the class model), or None when
    the item has none (or an empty one) and the game takes its own slot.

    The game takes the weapon script's WeaponType when there is no
    anim_slot; for every weapon in the schema of 8 Dec 2026 that has none,
    the WeaponType of its scripts/tf_weapon_*.ctx is its item slot, so the
    slot stands in for it. Designer's anim_slots.py (the Renown model sweep
    of 8 Dec 2026) first listed the 129 items whose anim_slot differs from
    their slot; this reads the same key through the same prefabs, with the
    schema reader the catalog already has."""
    value = (text(item, "anim_slot") or "").strip().lower()
    return value or None


def _held_role(entry, item, slot, worn):
    """Marks a weapon worn ("w") when it is a wearable, acts as one (items_game's
    act_as_wearable: the B.A.S.E. Jumper, whose only model is its pack) or TF2
    never holds it, or gives the anim slot ("a") a held one stands in when it
    is not its slot."""
    anim = anim_slot(item)
    if worn or text(item, "act_as_wearable") == "1" or anim == FORCE_NOT_USED:
        entry["w"] = 1
    elif anim and anim != slot:
        entry["a"] = anim


def _entry(item, catalog, slot, model_name, class_id, name):
    """One class's catalog entry for an item, or None for a cosmetic without a model."""
    item_class = (text(item, "item_class") or "").lower()
    worn = item_class.startswith("tf_wearable")
    cosmetic = slot in COSMETIC_SLOTS
    model = model_for(item, model_name, class_id)
    if not (cosmetic or worn or text(item, "attach_to_hands") == "1"):
        model = _held_model(item, model)
    if not model and cosmetic:
        return None
    entry = {"n": name, "s": COSMETIC if cosmetic else slot}
    if model:
        entry["m"] = model
        catalog.models.add(model)
    icon = text(item, "image_inventory")
    icon = icon.replace("\\", "/").lower() if icon is not None else None
    if icon:
        entry["i"] = icon
        catalog.icons.add(icon)
    visuals = child(item, "visuals")
    hides = bodygroups(visuals)
    if hides:
        entry["b"] = hides
    if not cosmetic:
        _held_role(entry, item, slot, worn)
    extra = model_key(text(item, "extra_wearable"))
    if extra:
        entry["x"] = extra
        catalog.models.add(extra)
    styles = child(visuals, "styles")
    if styles is not None:
        changes = _styles(styles, model, model_name, class_id, catalog.models)
        if changes:
            entry["st"] = changes
    return entry


def _slot(used, class_id, base_slot):
    """The slot a class puts an item in (used_by_classes may name one), or
    None when the class cannot use it. No class list means every class."""
    if used is None:
        return base_slot
    used_value = text(used, class_id)
    if used_value is None:
        return None
    return used_value.lower() if used_value and used_value != "1" else base_slot


def build(schema, tokens, resolved=None):
    """The catalog of every class. `resolved` ({defindex: item with prefabs
    applied}) is filled in for the caller's own use."""
    prefabs = child(schema, "prefabs") or {}
    resolved = {} if resolved is None else resolved
    catalog = Catalog()
    for defindex, raw in numbered_items(schema):
        item = resolved[defindex] = resolve(raw, prefabs)
        localized = localize(tokens, text(item, "item_name"))
        if not localized:
            continue
        name = f"The {localized}" if text(item, "propername") == "1" else localized
        base_slot = (text(item, "item_slot") or "").lower() or None
        used = child(item, "used_by_classes")
        classes = []
        for class_id, model_name in CLASSES:
            slot = _slot(used, class_id, base_slot)
            if not (slot in COSMETIC_SLOTS or slot in WEAPON_SLOTS):
                continue
            entry = _entry(item, catalog, slot, model_name, class_id, name)
            if entry is not None:
                catalog.classes[class_id][defindex] = entry
                classes.append(class_id)
        if classes:
            catalog.by_name.setdefault(name.lower(), []).append((defindex, classes))
    return catalog
