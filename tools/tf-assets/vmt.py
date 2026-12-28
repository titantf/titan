"""Reading a Source material (VMT): its parameters with includes laid under,
the textures it names and its tint. Plain Python, so it runs both outside
Blender (pipeline.py, skins.py read the VPKs) and inside it
(convert_items.py reads the extracted files).
"""

import re

from vpk import clean_path

_COMMENT = re.compile(r"//[^\n]*")
_INCLUDE = re.compile(r'^\s*"?include"?\s+"?([^"\n]+?)"?\s*$', re.I | re.M)
# "srgb?$key" is a line only for graphics cards that blend in linear light,
# which every one of today does. Lines for other machines ("360?", "!srgb?")
# are left out. The game also reads a key right behind the "{" of its block, and
# a quoted value right behind its quoted key.
_PARAM = re.compile(
    r'(?:^|\{)[^\S\n]*"?(?:srgb\?)?(\$\w+)(?:"?\s+|"(?="))(?:"([^"\n]*)"|([^\s{}"]+))', re.I | re.M
)
_NUMBER = re.compile(r"-?\d*\.?\d+")

# How deep an include may chain before it is taken for a loop.
_MAX_DEPTH = 4


def strip_comments(text):
    return _COMMENT.sub("", text)


def include_of(text):
    """The game path of the material this one includes, or None."""
    found = _INCLUDE.search(text)
    return clean_path(found.group(1)) if found else None


def pairs(text):
    """Every "$key value" line, keys in lower case, in file order."""
    return [(key.lower(), (quoted or bare).strip()) for key, quoted, bare in _PARAM.findall(text)]


def params(read, path, depth=0):
    """The parameters of the material at game path `path` ("materials/...vmt"),
    an included material's laid under its own. `read(path)` answers a game
    file's text or None. Answers None when the material is missing."""
    text = read(path)
    if text is None:
        return None
    text = strip_comments(text)
    out = {}
    include = include_of(text)
    if include and depth < _MAX_DEPTH:
        out.update(params(read, include, depth + 1) or {})
    out.update(pairs(text))
    return out


def texture_key(name):
    """A texture parameter as a path under materials/ without .vtf."""
    clean = clean_path(name)
    if clean.endswith(".vtf"):
        clean = clean[:-4]
    if clean.startswith("materials/"):
        clean = clean[len("materials/") :]
    return clean


def colour(value):
    """ "{255 128 0}" or "[1 .5 0]" as #rrggbb, None when it is white."""
    if not value:
        return None
    numbers = _NUMBER.findall(value)
    if len(numbers) < 3:
        return None
    parts = [float(n) for n in numbers[:3]]
    if "{" in value:
        parts = [p / 255 for p in parts]
    rgb = tuple(round(max(0.0, min(1.0, p)) * 255) for p in parts)
    if rgb == (255, 255, 255):
        return None
    return "#%02x%02x%02x" % rgb


def tint(material):
    """The colour TF2 tints a material with unpainted, or None for none."""
    return colour(material.get("$colortint_base")) or colour(material.get("$color2"))
