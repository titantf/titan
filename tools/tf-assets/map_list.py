"""Reads lists/maps.txt, the maps to convert and their hand-picked spots.
Its format is documented at the top of that file. Used by maps.py.

  read_map_list(path) -> [{"id": "ctf_2fort", "name": "2Fort",
                           "spots": [{"id": "bridge", "name": "Bridge",
                                      "origin": [0, -300, 130], "yaw": None}]}]
"""

import re

ID = re.compile(r"^[a-z0-9_-]+$")
# At most this many hand-picked spots per map.
HAND_SPOTS = 2


class MapListError(ValueError):
    pass


def _fields(line, count, number):
    parts = [part.strip() for part in line.split("|")]
    if len(parts) != count:
        raise MapListError(f"line {number}: want {count} fields split by |, got {len(parts)}")
    return parts


def _ident(text, number):
    if not ID.match(text):
        raise MapListError(f"line {number}: {text!r} is not an id ([a-z0-9_-])")
    return text


def _origin(text, number):
    try:
        values = [float(word) for word in text.split()]
    except ValueError:
        values = []
    if len(values) != 3:
        raise MapListError(f"line {number}: want x y z, got {text!r}")
    return values


def _yaw(text, number):
    if text == "-":
        return None
    try:
        return float(text)
    except ValueError as error:
        raise MapListError(f"line {number}: want a yaw in degrees or -, got {text!r}") from error


def parse_map_list(text):
    maps, by_id = [], {}
    for number, raw in enumerate(text.splitlines(), 1):
        line = raw.split("#", 1)[0].strip()
        if not line:
            continue
        kind = line.split("|", 1)[0].strip()
        if kind == "map":
            _, ident, name = _fields(line, 3, number)
            entry = {"id": _ident(ident, number), "name": name, "spots": []}
            if not name or ident in by_id:
                raise MapListError(f"line {number}: map {ident} has no name or is listed twice")
            by_id[ident] = entry
            maps.append(entry)
        elif kind == "spot":
            _, map_id, ident, name, where, yaw = _fields(line, 6, number)
            entry = by_id.get(map_id)
            if entry is None:
                raise MapListError(f"line {number}: spot for {map_id}, which no map line above names")
            if len(entry["spots"]) >= HAND_SPOTS:
                raise MapListError(f"line {number}: {map_id} has more than {HAND_SPOTS} hand-picked spots")
            entry["spots"].append(
                {"id": _ident(ident, number), "name": name, "origin": _origin(where, number), "yaw": _yaw(yaw, number)}
            )
        else:
            raise MapListError(f"line {number}: starts with {kind!r}, want map or spot")
    return maps


def read_map_list(path):
    with open(path, encoding="utf-8") as handle:
        return parse_map_list(handle.read())
