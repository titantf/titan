"""The clip list (lists/anims.txt, its format is described at its top) and
how one line becomes clips for one class, against the sequences the class's
models have (mdl.sequences, keyed by lower-case name).
"""

import fnmatch
import re

import mdl

# The stage's class names, and TF2's model name for each.
CLASS_MODELS = {
    "scout": "scout",
    "soldier": "soldier",
    "pyro": "pyro",
    "demoman": "demo",
    "heavy": "heavy",
    "engineer": "engineer",
    "medic": "medic",
    "sniper": "sniper",
    "spy": "spy",
}

# The weapon slots TF2 names its per-slot sequences by.
SLOTS = ("PRIMARY", "SECONDARY", "SECONDARY2", "MELEE", "MELEE_ALLCLASS", "ITEM1", "ITEM2", "PDA", "BUILDING")

LOOPS = {"loop": True, "once": False}
CATEGORIES = {"stance", "move", "gesture", "taunt", "partner", "pose"}
_DIGITS = re.compile(r"(?<=[a-z])(?=\d)")


class ListError(ValueError):
    pass


def read_clip_list(path):
    """Every line of the list as {cls, clip, category, loop, sequences, over, title}."""
    entries = []
    with open(path, encoding="utf-8") as handle:
        for number, raw in enumerate(handle, 1):
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            entries.append(_parse_line(line, f"{path}:{number}"))
    return entries


def _parse_line(line, where):
    body, _, title = line.partition("|")
    words = body.split()
    cls = None
    if words and words[0].endswith(":"):
        cls = words.pop(0)[:-1]
        if cls not in CLASS_MODELS:
            raise ListError(f"{where}: unknown class {cls}")
    if len(words) not in (4, 6) or (len(words) == 6 and words[4] != "over"):
        raise ListError(f"{where}: want <clip> <category> <loop> <sequences> [over <sequence>]")
    clip, category, loop, sequences = words[:4]
    if category not in CATEGORIES:
        raise ListError(f"{where}: unknown category {category}")
    if loop not in (*LOOPS, "game"):
        raise ListError(f"{where}: loop is loop, once or game, not {loop}")
    return {
        "category": category,
        "clip": clip,
        "cls": cls,
        "loop": loop,
        "over": words[5] if len(words) == 6 else None,
        "sequences": sequences.split(","),
        "title": title.strip() or None,
    }


def default_title(clip):
    """kazotsky_kick -> "Kazotsky kick", taunt01_alt -> "Taunt 01 alt"."""
    text = _DIGITS.sub(" ", clip.replace("_", " "))
    return text[:1].upper() + text[1:]


def _fill(text, model, slot):
    text = text.replace("{class}", model)
    if slot is not None:
        text = text.replace("{SLOT}", slot).replace("{slot}", slot.lower())
    return text


def _clip(entry, name, sequence, base, slot):
    title = _fill(entry["title"], "", slot) if entry["title"] else default_title(name)
    loop = sequence["loop"] if entry["loop"] == "game" else LOOPS[entry["loop"]]
    return {
        "anim": sequence["anim"],
        "base": {"anim": base["anim"], "source": base["source"]} if base else None,
        "category": entry["category"],
        "clip": name,
        "loop": loop,
        "post": sequence["post"],
        "seconds": sequence["seconds"],
        "sequence": sequence["name"],
        "source": sequence["source"],
        "title": title,
    }


def _one(entry, model, slot, sequences):
    """The entry for one slot (or none): a clip, or None if the class lacks it."""
    for wanted in entry["sequences"]:
        sequence = sequences.get(_fill(wanted, model, slot).lower())
        if sequence is None or sequence["anim"] is None:
            continue
        base = None
        if sequence["delta"]:
            # A layer: it needs the pose it is laid over.
            base = sequences.get(_fill(entry["over"], model, slot).lower()) if entry["over"] else None
            if base is None:
                return None
        return _clip(entry, _fill(entry["clip"], model, slot), sequence, base, slot)
    return None


def _matching(entry, model, sequences):
    """Every sequence a pattern entry matches, each as its own clip."""
    found = []
    for wanted in entry["sequences"]:
        pattern = _fill(wanted, model, None).lower()
        for key in sorted(sequences):
            sequence = sequences[key]
            if fnmatch.fnmatchcase(key, pattern) and sequence["anim"] and not sequence["delta"]:
                found.append(_clip(entry, entry["clip"].replace("{seq}", key), sequence, None, None))
    return found


def class_sequences(game, model, root):
    """Every sequence the class model plays, by lower-case name, each with
    the model its animation lives in. The class model's own entries for a
    sequence an included model animates carry no animation, so the included
    models' come first. Writes the files under `root` for Blender."""
    data, problem = game.extract_model(f"player/{model}", root)
    if problem:
        raise RuntimeError(f"player/{model}: {problem}")
    sources = []
    for include in mdl.includes(data):
        include_data = game.extract(include, root)
        if include_data is not None:
            sources.append((include, include_data))
    sources.append((f"models/player/{model}.mdl", data))
    found = {}
    for source, source_data in sources:
        for sequence in mdl.sequences(source_data):
            if sequence["anim"]:
                found.setdefault(sequence["name"].lower(), {**sequence, "source": source})
    return found


def expand(entries, cls, sequences):
    """The clips the list gives this class, and the list's clips the class
    does not have. A clip name already taken keeps its first sequence."""
    model = CLASS_MODELS[cls]
    clips, missing, taken = [], [], set()
    for entry in entries:
        if entry["cls"] not in (None, cls):
            continue
        if any("*" in s or "?" in s for s in entry["sequences"]):
            made = _matching(entry, model, sequences)
        elif "{SLOT}" in " ".join(entry["sequences"]):
            made = [_one(entry, model, slot, sequences) for slot in SLOTS]
            made = [clip for clip in made if clip]
        else:
            made = [clip for clip in [_one(entry, model, None, sequences)] if clip]
        if not made:
            missing.append(entry["clip"])
        for clip in made:
            if clip["clip"] not in taken:
                taken.add(clip["clip"])
                clips.append(clip)
    return clips, missing
