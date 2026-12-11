"""A Source BSP's baked light, read straight from its lumps without
Blender: every face's lightmap (where its luxels are and how a point of
the face maps onto them), a displacement's base face, and the leaf ambient
samples and world lights TF2 lights models with. Used by lightmap_atlas.py
and map_probes.py, inside Blender by blender_lightmap.py.

  light = read_light(bsp)
  light.faces[i]          # Face(..., lightofs, mins, size, lightmap_vecs, bumped)
  light.luxels(face)      # [(r, g, b), ...] linear, (size[0] + 1) * (size[1] + 1) of them
  light.corners(i)        # a face's corner points, Source units
  light.ambient_samples() # [(point, cube)], cube = six (r, g, b) for +x -x +y -y +z -z
  light.model_faces(n)    # range of face indices of brush model n (0 is the world)
  light.world_lights()    # [WorldLight], the sun, spots and point lights

Luxels are ColorRGBExp32 (r, g, b bytes and a signed power of two), the
same in the LDR and HDR lumps; the LDR ones are read when there are any.
All light here is linear with 1.0 a surface shown as its own texture: a
luxel is byte * 2^e / 255, an ambient sample byte * 2^e (vrad divides
those by 255 before it stores them), a world light's intensity as stored.
"""

import struct
from collections import namedtuple

TEXINFO = 6
VERTICES = 3
MODELS = 14
WORLD_LIGHTS = 15
WORLD_LIGHTS_HDR = 54
FACES = 7
LIGHTING = 8
EDGES = 12
SURFEDGES = 13
DISPINFO = 26
LEAF_AMBIENT_INDEX_HDR = 51
LEAF_AMBIENT_INDEX = 52
LIGHTING_HDR = 53
LEAF_AMBIENT_LIGHTING_HDR = 55
LEAF_AMBIENT_LIGHTING = 56

# dface_t: plane, side, onNode, firstedge, numedges, texinfo, dispinfo,
# fog volume, styles[4], lightofs, area, mins[2], size[2], origFace,
# numPrims, firstPrimID, smoothingGroups.
_FACE = struct.Struct("<HBBihhhh4Bif2i2iiHHI")
# texinfo_t: textureVecs[2][4], lightmapVecs[2][4], flags, texdata.
_TEXINFO = struct.Struct("<16fii")
_EDGE = struct.Struct("<2H")
_VERTEX = struct.Struct("<3f")
# ddispinfo_t starts with startPosition, dispVertStart, dispTriStart,
# power, minTess, smoothingAngle, contents, mapFace.
_DISP_HEAD = struct.Struct("<3fiiiifiH")
_DISP_SIZE = 176
_AMBIENT_INDEX = struct.Struct("<HH")
_AMBIENT = struct.Struct("<24B4B")
_LUXEL = struct.Struct("<BBBb")
# dmodel_t: mins, maxs, origin, headnode, firstface, numfaces.
_MODEL = struct.Struct("<9fiii")
# dworldlight_t: origin, intensity, normal, cluster, type, style, stopdot,
# stopdot2, exponent, radius, constant/linear/quadratic attenuation, flags,
# texinfo, owner.
_WORLD_LIGHT = struct.Struct("<9fiii4f3fiii")

SURF_NOLIGHT = 0x400
SURF_BUMPLIGHT = 0x800
NO_STYLE = 255
# dworldlight_t types the stage lights mercs and props with.
POINT, SPOT, SUN = 1, 2, 3

Face = namedtuple("Face", "index first_edge edge_count texinfo disp styles lightofs mins size lightmap_vecs flags")
# A light in Source units: intensity is linear, as luxels are; normal is the
# way a spot or the sun shines; attenuation is (constant, linear, quadratic).
WorldLight = namedtuple("WorldLight", "kind origin intensity normal stopdot stopdot2 exponent radius attenuation")


def _luxel(data, offset):
    r, g, b, exponent = _LUXEL.unpack_from(data, offset)
    scale = 2.0**exponent / 255.0
    return (r * scale, g * scale, b * scale)


def ambient_colour(data, offset=0):
    """One face of a leaf ambient cube: the luxel's four bytes, but already
    in light's units (the engine reads it with ColorRGBExp32ToVector, which
    has no divide by 255)."""
    r, g, b, exponent = _LUXEL.unpack_from(data, offset)
    scale = 2.0**exponent
    return (r * scale, g * scale, b * scale)


def _structs(data, layout, size=None):
    size = size or layout.size
    return [layout.unpack_from(data, i) for i in range(0, len(data) - size + 1, size)]


class BspLight:
    """One map's baked light."""

    def __init__(self, bsp):
        self._bsp = bsp
        self.lighting = bsp.lump(LIGHTING) or bsp.lump(LIGHTING_HDR)
        texinfo = _structs(bsp.lump(TEXINFO), _TEXINFO)
        self.faces = []
        for n, f in enumerate(_structs(bsp.lump(FACES), _FACE)):
            info = texinfo[f[5]] if f[5] >= 0 else None
            vecs = (tuple(info[8:12]), tuple(info[12:16])) if info else None
            self.faces.append(
                Face(n, f[3], f[4], f[5], f[6], tuple(f[8:12]), f[12], (f[14], f[15]), (f[16], f[17]), vecs, info[16] if info else 0)
            )
        self._edges = self._surfedges = self._vertices = None

    def lit(self, face):
        """True when the face has a lightmap of its own."""
        return (
            face.lightofs >= 0
            and face.lightmap_vecs is not None
            and face.styles[0] != NO_STYLE
            and not face.flags & SURF_NOLIGHT
            and face.lightofs + self.luxel_count(face) * 4 <= len(self.lighting)
        )

    @staticmethod
    def luxel_count(face):
        return (face.size[0] + 1) * (face.size[1] + 1)

    def luxels(self, face):
        """The face's first lightmap (style 0, the flat one of a bumped
        face), row by row: (size[1] + 1) rows of size[0] + 1 linear colours."""
        return [_luxel(self.lighting, face.lightofs + 4 * i) for i in range(self.luxel_count(face))]

    @staticmethod
    def luxel_at(face, point):
        """Where a point of the face falls on its lightmap, in luxels from
        its first one: (s, t), each 0 to size."""
        (u, v) = face.lightmap_vecs
        s = point[0] * u[0] + point[1] * u[1] + point[2] * u[2] + u[3] - face.mins[0]
        t = point[0] * v[0] + point[1] * v[1] + point[2] * v[2] + v[3] - face.mins[1]
        return s, t

    def _geometry(self):
        if self._vertices is None:
            self._vertices = _structs(self._bsp.lump(VERTICES), _VERTEX)
            self._edges = _structs(self._bsp.lump(EDGES), _EDGE)
            data = self._bsp.lump(SURFEDGES)
            self._surfedges = struct.unpack(f"<{len(data) // 4}i", data)
        return self._vertices, self._edges, self._surfedges

    def corners(self, index):
        """A face's corners in winding order, Source units."""
        vertices, edges, surfedges = self._geometry()
        face = self.faces[index]
        out = []
        for edge in surfedges[face.first_edge : face.first_edge + face.edge_count]:
            pair = edges[abs(edge)]
            out.append(vertices[pair[0] if edge >= 0 else pair[1]])
        return out

    def displacements(self):
        """{face index: (start position, power)} of every displacement."""
        data = self._bsp.lump(DISPINFO)
        out = {}
        for offset in range(0, len(data) - _DISP_SIZE + 1, _DISP_SIZE):
            head = _DISP_HEAD.unpack_from(data, offset)
            out[head[9]] = (head[0:3], head[5])
        return out

    def model_faces(self, model):
        """The face indices of brush model `model` (0 is the world)."""
        data = self._bsp.lump(MODELS)
        head = _MODEL.unpack_from(data, model * _MODEL.size)
        return range(head[10], head[10] + head[11])

    def world_lights(self):
        """The map's sun, spot and point lights (surface and sky-ambient
        lights are left out: vrad put them into the ambient samples)."""
        data = self._bsp.lump(WORLD_LIGHTS) or self._bsp.lump(WORLD_LIGHTS_HDR)
        out = []
        for raw in _structs(data, _WORLD_LIGHT):
            if raw[10] in (POINT, SPOT, SUN):
                out.append(WorldLight(raw[10], raw[0:3], raw[3:6], raw[6:9], raw[12], raw[13], raw[14], raw[15], raw[16:19]))
        return out

    def ambient_samples(self):
        """Every leaf ambient sample: (point in Source units, cube), the cube
        six linear colours for +x, -x, +y, -y, +z, -z."""
        index = self._bsp.lump(LEAF_AMBIENT_INDEX) or self._bsp.lump(LEAF_AMBIENT_INDEX_HDR)
        lighting = self._bsp.lump(LEAF_AMBIENT_LIGHTING) or self._bsp.lump(LEAF_AMBIENT_LIGHTING_HDR)
        if not index or not lighting:
            return []
        leafs = self._bsp.leafs()
        samples = _structs(lighting, _AMBIENT)
        out = []
        for leaf, (count, first) in zip(leafs, _structs(index, _AMBIENT_INDEX), strict=False):
            for raw in samples[first : first + count]:
                cube = tuple(ambient_colour(bytes(raw[k * 4 : k * 4 + 4])) for k in range(6))
                point = tuple(leaf.mins[k] + (leaf.maxs[k] - leaf.mins[k]) * raw[24 + k] / 255.0 for k in range(3))
                out.append((point, cube))
        return out


def read_light(bsp):
    return BspLight(bsp)
