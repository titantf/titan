"""Reading a Source BSP (TF2's maps, version 20) straight from its lumps,
without Blender: the entity lump, and which leaf and area of the BSP tree a
point is in. Used by maps.py (spots, light, sky) and, inside Blender, by
convert_map.py (where the 3D skybox is).

  bsp = read_bsp("ctf_2fort.bsp")
  bsp.entities()            # [{"classname": "worldspawn", ...}, ...]
  bsp.leaf_at((0, 0, 64))   # Leaf(contents, cluster, area, mins, maxs)
  bsp.area_bounds(3)        # ((x, y, z), (x, y, z)) around every open leaf of area 3
"""

import lzma
import struct
from collections import namedtuple

_HEADER = struct.Struct("<4si")
_LUMP = struct.Struct("<ii4s4s")
_LUMP_COUNT = 64

ENTITIES = 0
PLANES = 1
NODES = 5
LEAFS = 10

_PLANE = struct.Struct("<4fi")
_NODE = struct.Struct("<3i6h2H2h")
# dleaf_t of lump version 1; version 0 has a 24-byte light cube before the pad.
_LEAF = struct.Struct("<ihh6h4Hh")
_LEAF_SIZES = {0: 56, 1: 32}

CONTENTS_SOLID = 0x1

Leaf = namedtuple("Leaf", "contents cluster area mins maxs")


def _unlzma(data):
    """A lump Valve stored LZMA-compressed ("LZMA", sizes, 5 property bytes)."""
    actual, _packed = struct.unpack_from("<II", data, 4)
    props = data[12:17]
    bits = props[0]
    filters = [
        {
            "id": lzma.FILTER_LZMA1,
            "lc": bits % 9,
            "lp": (bits // 9) % 5,
            "pb": bits // 45,
            "dict_size": struct.unpack_from("<I", props, 1)[0],
        }
    ]
    return lzma.LZMADecompressor(format=lzma.FORMAT_RAW, filters=filters).decompress(data[17:])[:actual]


def parse_entities(text):
    """The entity lump's blocks as dicts of lower-case keys. A key given more
    than once (an output) keeps its first value."""
    out, current, tokens = [], None, _tokens(text)
    for token in tokens:
        if token == "{":
            current = {}
        elif token == "}":
            if current is not None:
                out.append(current)
            current = None
        elif current is not None:
            value = next(tokens, "")
            current.setdefault(token.lower(), value)
    return out


def _tokens(text):
    """Quoted strings and braces, in order."""
    i, size = 0, len(text)
    while i < size:
        c = text[i]
        if c in "{}":
            yield c
            i += 1
        elif c == '"':
            end = text.find('"', i + 1)
            end = size if end < 0 else end
            yield text[i + 1 : end]
            i = end + 1
        else:
            i += 1


class Bsp:
    """One map's lumps."""

    def __init__(self, data):
        ident, self.version = _HEADER.unpack_from(data, 0)
        if ident != b"VBSP":
            raise ValueError("not a Source BSP")
        self._data = data
        self._lumps = [_LUMP.unpack_from(data, _HEADER.size + i * _LUMP.size) for i in range(_LUMP_COUNT)]
        self._planes = self._nodes = self._leafs = None

    def lump(self, index):
        offset, length, _version, _code = self._lumps[index]
        raw = self._data[offset : offset + length]
        return _unlzma(raw) if raw[:4] == b"LZMA" else raw

    def lump_version(self, index):
        return self._lumps[index][2]

    def entities(self):
        return parse_entities(self.lump(ENTITIES).decode("utf-8", "replace").rstrip("\0"))

    def _tree(self):
        if self._leafs is None:
            planes = self.lump(PLANES)
            self._planes = [_PLANE.unpack_from(planes, i) for i in range(0, len(planes) - _PLANE.size + 1, _PLANE.size)]
            nodes = self.lump(NODES)
            self._nodes = [_NODE.unpack_from(nodes, i) for i in range(0, len(nodes) - _NODE.size + 1, _NODE.size)]
            size = _LEAF_SIZES.get(self.lump_version(LEAFS), 32)
            leafs = self.lump(LEAFS)
            self._leafs = [_leaf(leafs, i) for i in range(0, len(leafs) - size + 1, size)]
        return self._planes, self._nodes, self._leafs

    def leafs(self):
        """Every leaf of the BSP tree, in the leaf lump's order."""
        return self._tree()[2]

    def leaf_at(self, point):
        """The leaf the point is in, walking the BSP tree from the world's
        head node."""
        planes, nodes, leafs = self._tree()
        index = 0
        while index >= 0:
            plane, front, back = nodes[index][0], nodes[index][1], nodes[index][2]
            nx, ny, nz, dist, _kind = planes[plane]
            index = front if nx * point[0] + ny * point[1] + nz * point[2] - dist >= 0 else back
        return leafs[-1 - index]

    def area_bounds(self, area):
        """The box around every open (not solid) leaf of an area, or None."""
        boxes = [leaf for leaf in self._tree()[2] if leaf.area == area and not leaf.contents & CONTENTS_SOLID]
        if not boxes:
            return None
        lows = tuple(min(leaf.mins[k] for leaf in boxes) for k in range(3))
        highs = tuple(max(leaf.maxs[k] for leaf in boxes) for k in range(3))
        return lows, highs


def _leaf(data, offset):
    values = _LEAF.unpack_from(data, offset)
    contents, cluster, area_flags = values[0], values[1], values[2]
    return Leaf(contents, cluster, area_flags & 0x1FF, tuple(values[3:6]), tuple(values[6:9]))


def read_bsp(path):
    with open(path, "rb") as handle:
        return Bsp(handle.read())
