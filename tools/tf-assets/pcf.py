"""TF2's particle files (.pcf): binary DMX, read the way the game's
dmserializerbinary reads encoding "binary" version 2, the only one TF2 ships.

  systems = read_pcf(data)  # {"superrare_burning1": {...}, ...}

A system is its own attributes as the file states them (defaults are the
runtime's business), its functions by kind (emitters, initializers,
operators, renderers, forces, constraints), each as {"function": name,
"params": {...}}, and its children as [{"system": name, "delay": s}].
"""

import struct

HEADER_PREFIX = b"<!-- dmx encoding binary "
FUNCTION_KINDS = ("emitters", "initializers", "operators", "renderers", "forces", "constraints")

# DmAttributeType_t; an array type is its element type plus ARRAY_OFFSET.
AT_ELEMENT, AT_INT, AT_FLOAT, AT_BOOL, AT_STRING, AT_VOID, AT_OBJECTID = 1, 2, 3, 4, 5, 6, 7
AT_COLOR, AT_VECTOR2, AT_VECTOR3, AT_VECTOR4, AT_QANGLE, AT_QUATERNION, AT_VMATRIX = 8, 9, 10, 11, 12, 13, 14
ARRAY_OFFSET = 14
FLOATS = {AT_VECTOR2: 2, AT_VECTOR3: 3, AT_VECTOR4: 4, AT_QANGLE: 3, AT_QUATERNION: 4, AT_VMATRIX: 16}
ELEMENT_NULL = -1
ELEMENT_EXTERNAL = -2


class Reader:
    def __init__(self, data, pos=0):
        self.data = data
        self.pos = pos

    def take(self, fmt):
        values = struct.unpack_from(fmt, self.data, self.pos)
        self.pos += struct.calcsize(fmt)
        return values

    def one(self, fmt):
        return self.take(fmt)[0]

    def cstr(self):
        end = self.data.index(b"\0", self.pos)
        text = self.data[self.pos : end].decode("utf-8", "replace")
        self.pos = end + 1
        return text


def _value(reader, kind):
    """One attribute value of a scalar type."""
    if kind == AT_ELEMENT:
        index = reader.one("<i")
        if index == ELEMENT_EXTERNAL:
            reader.cstr()
            return None
        return None if index == ELEMENT_NULL else ("element", index)
    if kind == AT_INT:
        return reader.one("<i")
    if kind == AT_FLOAT:
        return round(reader.one("<f"), 6)
    if kind == AT_BOOL:
        return reader.one("<B") != 0
    if kind == AT_STRING:
        return reader.cstr()
    if kind == AT_VOID:
        size = reader.one("<i")
        reader.pos += size
        return None
    if kind == AT_OBJECTID:
        reader.pos += 16
        return None
    if kind == AT_COLOR:
        return list(reader.take("<4B"))
    if kind in FLOATS:
        return [round(v, 6) for v in reader.take(f"<{FLOATS[kind]}f")]
    raise ValueError(f"unknown DMX attribute type {kind} at {reader.pos}")


def _attribute(reader, kind):
    if kind > ARRAY_OFFSET:
        return [_value(reader, kind - ARRAY_OFFSET) for _ in range(reader.one("<i"))]
    return _value(reader, kind)


def read_dmx(data):
    """The elements of a binary DMX file: [{"type", "name", "attrs"}], element
    references as ("element", index), missing or external ones as None."""
    end = data.index(b"\0")
    header = data[:end]
    if not header.startswith(HEADER_PREFIX):
        raise ValueError("not a binary DMX file")
    version = int(header[len(HEADER_PREFIX) :].split(b" ")[0])
    if version != 2:
        raise ValueError(f"DMX binary version {version} is not read here")
    reader = Reader(data, end + 1)
    strings = [reader.cstr() for _ in range(reader.one("<h"))]
    elements = []
    for _ in range(reader.one("<i")):
        kind = strings[reader.one("<h")]
        name = reader.cstr()
        reader.pos += 16
        elements.append({"attrs": {}, "name": name, "type": kind})
    for element in elements:
        for _ in range(reader.one("<i")):
            key = strings[reader.one("<h")]
            element["attrs"][key] = _attribute(reader, reader.one("<B"))
    return elements


def _deref(elements, ref):
    return elements[ref[1]] if isinstance(ref, tuple) else None


def _plain(value):
    """An attribute value with no element references left in it."""
    if isinstance(value, tuple):
        return None
    if isinstance(value, list):
        return [v for v in (_plain(v) for v in value) if v is not None] if any(isinstance(v, tuple) for v in value) else value
    return value


def _function(element):
    params = {k: _plain(v) for k, v in element["attrs"].items() if k != "functionName"}
    return {"function": element["attrs"].get("functionName", element["name"]), "params": params}


def _system(elements, element):
    attrs = element["attrs"]
    system = {"params": {}}
    for kind in FUNCTION_KINDS:
        system[kind] = [_function(e) for e in (_deref(elements, r) for r in attrs.get(kind) or []) if e]
    children = []
    for ref in attrs.get("children") or []:
        link = _deref(elements, ref)
        child = link and _deref(elements, link["attrs"].get("child"))
        if child:
            children.append({"delay": link["attrs"].get("delay", 0.0), "system": child["name"]})
    system["children"] = children
    for key, value in attrs.items():
        if key not in FUNCTION_KINDS and key != "children":
            system["params"][key] = _plain(value)
    return system


def read_pcf(data):
    """Every particle system of a .pcf file, by name."""
    elements = read_dmx(data)
    return {e["name"]: _system(elements, e) for e in elements if e["type"] == "DmeParticleSystemDefinition"}


def tree(systems, name, seen=None):
    """The names of a system and all its descendants, the system first; a
    child missing from `systems` is skipped."""
    seen = [] if seen is None else seen
    if name in seen or name not in systems:
        return seen
    seen.append(name)
    for child in systems[name]["children"]:
        tree(systems, child["system"], seen)
    return seen
