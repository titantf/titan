# Reads the parts of a TF2 map file (.bsp, version 20) that the lobby's 3D
# backdrop draws: the world's faces with their texture and lightmap
# coordinates, displacement terrain, and the baked lighting. Entities, static
# props and the map's packed files come from srctools (convert.py). Light on
# models from what is read here is in bsp_light.py; unpacking a packed map
# for srctools is in bsp_pack.py.
#
# Format: https://developer.valvesoftware.com/wiki/BSP_(Source)

import lzma
import struct
from dataclasses import dataclass, field

import numpy as np

LUMP_ENTITIES = 0
LUMP_PLANES = 1
LUMP_TEXDATA = 2
LUMP_VERTEXES = 3
LUMP_NODES = 5
LUMP_TEXINFO = 6
LUMP_FACES = 7
LUMP_LIGHTING = 8
LUMP_LEAFS = 10
LUMP_LEAFFACES = 16
LUMP_EDGES = 12
LUMP_SURFEDGES = 13
LUMP_MODELS = 14
LUMP_DISPINFO = 26
LUMP_DISP_VERTS = 33
LUMP_TEXDATA_STRING_DATA = 43
LUMP_TEXDATA_STRING_TABLE = 44
# The light the game shows: maps are lit twice, and players see the HDR
# pass. The older LDR lumps are read only when a map has no HDR pass.
LUMP_WORLDLIGHTS = 15
LUMP_LEAF_AMBIENT_INDEX_HDR = 51
LUMP_LEAF_AMBIENT_INDEX = 52
LUMP_LIGHTING_HDR = 53
LUMP_WORLDLIGHTS_HDR = 54
LUMP_LEAF_AMBIENT_LIGHTING_HDR = 55
LUMP_LEAF_AMBIENT_LIGHTING = 56
LUMP_FACES_HDR = 58

# Texinfo flags of faces that are never drawn.
SURF_SKY2D = 0x2
SURF_SKY = 0x4
SURF_NODRAW = 0x80
SURF_HINT = 0x100
SURF_SKIP = 0x200
SURF_TRIGGER = 0x40000
HIDDEN = SURF_SKY2D | SURF_SKY | SURF_NODRAW | SURF_HINT | SURF_SKIP | SURF_TRIGGER


@dataclass
class Face:
    texinfo: int
    dispinfo: int
    lightofs: int
    styles: tuple
    lm_mins: tuple
    lm_size: tuple
    points: np.ndarray  # (n, 3) in map units, in winding order


@dataclass
class TexInfo:
    tex_s: np.ndarray  # (4,) xyz + offset
    tex_t: np.ndarray
    lm_s: np.ndarray
    lm_t: np.ndarray
    flags: int
    texdata: int


@dataclass
class DispInfo:
    start: np.ndarray
    vert_start: int
    power: int
    map_face: int


@dataclass
class Model:
    origin: np.ndarray
    first_face: int
    num_faces: int


@dataclass
class Bsp:
    faces: list = field(default_factory=list)
    texinfo: list = field(default_factory=list)
    texdata: list = field(default_factory=list)  # (material name, width, height)
    models: list = field(default_factory=list)
    dispinfo: list = field(default_factory=list)
    disp_verts: np.ndarray | None = None  # (n, 5): vec xyz, dist, alpha
    lighting: bytes = b""
    # The tree that says which room (area) a point is in: planes (n, 4) as
    # normal and distance, nodes (n, 3) as plane and two children (a child
    # below 0 is leaf -1 - child), each leaf's area, and each leaf's faces.
    planes: np.ndarray | None = None
    nodes: np.ndarray | None = None
    leaf_areas: np.ndarray | None = None
    leaf_faces: list = field(default_factory=list)
    # Light away from the walls, for models: whether each leaf is solid, its
    # box, its ambient samples (first, count) into ambient_cubes (n, 6, 3:
    # light from +x -x +y -y +z -z) at ambient_spots (n, 3: where in the
    # leaf's box, 0..1), and the map's lights (WorldLight).
    leaf_solid: np.ndarray | None = None
    leaf_boxes: np.ndarray | None = None  # (n, 2, 3) mins and maxs
    leaf_ambient: np.ndarray | None = None  # (n, 2) first, count
    ambient_cubes: np.ndarray | None = None
    ambient_spots: np.ndarray | None = None
    lights: list = field(default_factory=list)
    hdr: bool = False


def leaf_at(bsp: Bsp, point) -> int:
    """The leaf a point (map units) falls in."""
    node = 0
    x, y, z = (float(v) for v in point)
    while node >= 0:
        plane, front, back = bsp.nodes[node]
        nx, ny, nz, dist = bsp.planes[plane]
        node = front if nx * x + ny * y + nz * z - dist >= 0 else back
    return -1 - node


def area_at(bsp: Bsp, point) -> int:
    """The area (room) a point is in; 0 is solid or outside the map."""
    return int(bsp.leaf_areas[leaf_at(bsp, point)])


def area_faces(bsp: Bsp, area: int) -> set:
    """Every face listed in the leaves of one area."""
    faces = set()
    for leaf, leaf_area in enumerate(bsp.leaf_areas):
        if leaf_area == area:
            faces.update(bsp.leaf_faces[leaf])
    return faces


def _unlzma(raw: bytes, size: int) -> bytes:
    """A lump packed by Valve's bspzip -repack: a 17-byte header ("LZMA",
    unpacked size, packed size, 5 bytes of LZMA properties) and a raw LZMA
    stream. Rebuilt as a classic .lzma file so Python's lzma can read it."""
    ident, actual, packed = struct.unpack_from("<4sII", raw, 0)
    if ident != b"LZMA":
        raise ValueError("compressed lump without an LZMA header")
    props = raw[12:17]
    stream = props + struct.pack("<Q", actual) + raw[17 : 17 + packed]
    out = lzma.decompress(stream, format=lzma.FORMAT_ALONE)
    if len(out) != (size or actual):
        raise ValueError("compressed lump unpacked to the wrong size")
    return out


def _lumps(data: bytes):
    ident, version = struct.unpack_from("<4si", data, 0)
    if ident != b"VBSP":
        raise ValueError("not a Source map")
    lumps = []
    for index in range(64):
        offset, length, _version, unpacked = struct.unpack_from("<iiii", data, 8 + index * 16)
        raw = data[offset : offset + length]
        # Workshop maps are often packed; the fourth field is then the
        # unpacked size. The game lump (35) packs each of its parts instead,
        # which srctools reads.
        if unpacked and length and raw[:4] == b"LZMA":
            raw = _unlzma(raw, unpacked)
        lumps.append(raw)
    return version, lumps


def read_bsp(path: str) -> Bsp:
    with open(path, "rb") as handle:
        data = handle.read()
    _version, lumps = _lumps(data)
    bsp = Bsp()

    verts = np.frombuffer(lumps[LUMP_VERTEXES], dtype="<f4").reshape(-1, 3)
    edges = np.frombuffer(lumps[LUMP_EDGES], dtype="<u2").reshape(-1, 2)
    surfedges = np.frombuffer(lumps[LUMP_SURFEDGES], dtype="<i4")

    table = np.frombuffer(lumps[LUMP_TEXDATA_STRING_TABLE], dtype="<i4")
    names = lumps[LUMP_TEXDATA_STRING_DATA]

    def name_at(index: int) -> str:
        start = int(table[index])
        end = names.index(b"\0", start)
        return names[start:end].decode("latin-1").lower().replace("\\", "/")

    raw = lumps[LUMP_TEXDATA]
    for offset in range(0, len(raw), 32):
        _r, _g, _b, name_id, width, height, _vw, _vh = struct.unpack_from("<3f5i", raw, offset)
        bsp.texdata.append((name_at(name_id), width, height))

    raw = lumps[LUMP_TEXINFO]
    for offset in range(0, len(raw), 72):
        values = struct.unpack_from("<16f2i", raw, offset)
        bsp.texinfo.append(
            TexInfo(
                tex_s=np.array(values[0:4]),
                tex_t=np.array(values[4:8]),
                lm_s=np.array(values[8:12]),
                lm_t=np.array(values[12:16]),
                flags=values[16],
                texdata=values[17],
            )
        )

    # The HDR pass has its own copy of the faces, pointing into its own light.
    bsp.hdr = bool(lumps[LUMP_LIGHTING_HDR]) and len(lumps[LUMP_FACES_HDR]) == len(lumps[LUMP_FACES])
    raw = lumps[LUMP_FACES_HDR] if bsp.hdr else lumps[LUMP_FACES]
    for offset in range(0, len(raw), 56):
        (
            _plane, _side, _on_node, first_edge, num_edges, texinfo, dispinfo, _fog,
            s0, s1, s2, s3, lightofs, _area, min_s, min_t, size_s, size_t, _orig,
            _num_prims, _first_prim, _smoothing,
        ) = struct.unpack_from("<HBBihhhh4BifiiiiiHHI", raw, offset)
        ids = surfedges[first_edge : first_edge + num_edges]
        starts = np.where(ids >= 0, edges[np.abs(ids), 0], edges[np.abs(ids), 1])
        bsp.faces.append(
            Face(
                texinfo=texinfo,
                dispinfo=dispinfo,
                lightofs=lightofs,
                styles=(s0, s1, s2, s3),
                lm_mins=(min_s, min_t),
                lm_size=(size_s, size_t),
                points=verts[starts].astype(np.float64),
            )
        )

    raw = lumps[LUMP_MODELS]
    for offset in range(0, len(raw), 48):
        values = struct.unpack_from("<9f3i", raw, offset)
        bsp.models.append(Model(origin=np.array(values[6:9]), first_face=values[10], num_faces=values[11]))

    raw = lumps[LUMP_DISPINFO]
    for offset in range(0, len(raw), 176):
        sx, sy, sz, vert_start, _tri_start, power = struct.unpack_from("<3f3i", raw, offset)
        (map_face,) = struct.unpack_from("<H", raw, offset + 36)
        bsp.dispinfo.append(DispInfo(start=np.array([sx, sy, sz]), vert_start=vert_start, power=power, map_face=map_face))

    bsp.disp_verts = np.frombuffer(lumps[LUMP_DISP_VERTS], dtype="<f4").reshape(-1, 5)
    bsp.lighting = lumps[LUMP_LIGHTING_HDR] if bsp.hdr else lumps[LUMP_LIGHTING]

    # Planes (20 bytes: normal, distance, type), nodes (32 bytes: plane,
    # two children, ...), leaves (32 bytes in version 1, 56 in version 0
    # with the ambient cube; area is the low 9 bits of the short at 6) and
    # the leaf face list.
    planes = np.frombuffer(lumps[LUMP_PLANES], dtype=np.uint8).reshape(-1, 20)
    bsp.planes = planes[:, :16].copy().view("<f4").reshape(-1, 4).astype(np.float64)
    nodes = np.frombuffer(lumps[LUMP_NODES], dtype=np.uint8).reshape(-1, 32)
    bsp.nodes = nodes[:, :12].copy().view("<i4").reshape(-1, 3)
    (leaf_version,) = struct.unpack_from("<i", data, 8 + LUMP_LEAFS * 16 + 8)
    leaf_size = 56 if leaf_version == 0 else 32
    leaves = np.frombuffer(lumps[LUMP_LEAFS], dtype=np.uint8).reshape(-1, leaf_size)
    bsp.leaf_areas = (leaves[:, 6:8].copy().view("<u2").reshape(-1) & 0x1FF).astype(np.int64)
    first = leaves[:, 20:22].copy().view("<u2").reshape(-1).astype(np.int64)
    count = leaves[:, 22:24].copy().view("<u2").reshape(-1).astype(np.int64)
    leaf_face_list = np.frombuffer(lumps[LUMP_LEAFFACES], dtype="<u2").astype(np.int64)
    bsp.leaf_faces = [leaf_face_list[f : f + n] for f, n in zip(first, count)]
    bsp.leaf_solid = (leaves[:, 0:4].copy().view("<i4").reshape(-1) & 1).astype(bool)
    bsp.leaf_boxes = leaves[:, 8:20].copy().view("<i2").reshape(-1, 2, 3).astype(np.float64)
    _read_ambient(bsp, lumps, leaves, leaf_version)
    _read_lights(bsp, lumps)
    return bsp


def _rgbe(raw: np.ndarray) -> np.ndarray:
    """Source's packed light (r, g, b, exponent) as linear floats."""
    exponent = raw[..., 3].view(np.int8).astype(np.float32)
    return raw[..., :3].astype(np.float32) * np.power(2.0, exponent)[..., None] / 255.0


def _read_ambient(bsp: Bsp, lumps, leaves: np.ndarray, leaf_version: int):
    """The ambient light of each leaf: a few samples, each a cube of light
    from six sides. Old maps (leaf version 0) keep one cube in the leaf.
    These are packed like the baked light but without its division by 255."""
    count = len(leaves)
    if leaf_version == 0:
        cubes = np.ascontiguousarray(leaves[:, 30:54]).reshape(count, 6, 4)
        bsp.ambient_cubes = _rgbe(cubes) * 255.0
        bsp.ambient_spots = np.full((count, 3), 0.5)
        bsp.leaf_ambient = np.stack([np.arange(count), np.ones(count, dtype=np.int64)], axis=1)
        return
    hdr = bsp.hdr and lumps[LUMP_LEAF_AMBIENT_LIGHTING_HDR]
    index = lumps[LUMP_LEAF_AMBIENT_INDEX_HDR] if hdr else lumps[LUMP_LEAF_AMBIENT_INDEX]
    samples = lumps[LUMP_LEAF_AMBIENT_LIGHTING_HDR] if hdr else lumps[LUMP_LEAF_AMBIENT_LIGHTING]
    if len(index) < count * 4 or not samples:
        return
    pairs = np.frombuffer(index, dtype="<u2", count=count * 2).reshape(-1, 2).astype(np.int64)
    bsp.leaf_ambient = pairs[:, ::-1]  # stored as count, first
    rows = np.frombuffer(samples, dtype=np.uint8).reshape(-1, 28)
    bsp.ambient_cubes = _rgbe(np.ascontiguousarray(rows[:, :24]).reshape(-1, 6, 4)) * 255.0
    bsp.ambient_spots = rows[:, 24:27].astype(np.float64) / 255.0


# Kinds of light in the map's light list.
LIGHT_POINT, LIGHT_SPOT, LIGHT_SUN = 1, 2, 3


@dataclass
class WorldLight:
    origin: np.ndarray
    color: np.ndarray  # linear, in the units of the baked light
    normal: np.ndarray  # the way the light travels (sun, spot)
    kind: int
    stopdot: float
    stopdot2: float
    exponent: float
    radius: float
    falloff: tuple  # constant, linear, quadratic


def _read_lights(bsp: Bsp, lumps):
    raw = lumps[LUMP_WORLDLIGHTS_HDR] if bsp.hdr and lumps[LUMP_WORLDLIGHTS_HDR] else lumps[LUMP_WORLDLIGHTS]
    if len(raw) % 88:
        return
    for offset in range(0, len(raw), 88):
        values = struct.unpack_from("<9f3i7f3i", raw, offset)
        kind = values[10]
        if kind not in (LIGHT_POINT, LIGHT_SPOT, LIGHT_SUN):
            continue
        bsp.lights.append(
            WorldLight(
                origin=np.array(values[0:3]),
                color=np.array(values[3:6]),
                normal=np.array(values[6:9]),
                kind=kind,
                stopdot=values[12],
                stopdot2=values[13],
                exponent=values[14],
                radius=values[15],
                falloff=(values[16], values[17], values[18]),
            )
        )


def face_lightmap(bsp: Bsp, face: Face) -> np.ndarray | None:
    """The face's first light style as linear RGB floats, (h, w, 3), or None."""
    if face.lightofs < 0 or face.styles[0] == 255:
        return None
    width, height = face.lm_size[0] + 1, face.lm_size[1] + 1
    count = width * height
    raw = np.frombuffer(bsp.lighting, dtype=np.uint8, count=count * 4, offset=face.lightofs)
    return _rgbe(raw.reshape(height, width, 4))
