"""Whole characters that have no animations of their own, rebuilt once per class (titantf/titan#1591).

The Civilian and the Yeti are a mesh with a skeleton and no animation library, and their bodies are
not a merc's: as a player's model they T-pose, merged onto a merc's bones they come apart. So each
class gets its own copy: the stock class .mdl (bones, animations, hitboxes, attachments, ragdoll)
with the character's mesh in place of the merc's. The mesh is fitted first: every bone of the
character is moved, turned and stretched onto the class's bone of the same name, and the vertices
follow with their own bone weights. Arms, legs and spine get the class's length, the head keeps its
shape, and the soles stay flat on the ground.

golden-models.py calls build(); the workflow golden-models.yml downloads the source meshes. The
result holds Valve's class data, so it never goes into git, only its hashes (golden-files.txt).
Needs numpy.
"""

import hashlib
import struct
import sys

import numpy as np

# Output path below models/, {} the class -> the source mesh (below models/, without extension).
CHARACTERS = {
    "player/civilian/civilian_{}": "player/civilian/civilian",
    "titan/yeti/yeti_{}": "player/items/taunts/yeti/yeti",
}
# In the game's own VPK; the others come from the FastDL.
STOCK_SOURCES = ("player/items/taunts/yeti/yeti",)
SOURCE_PARTS = (".mdl", ".vvd", ".dx90.vtx")

BONE, TEXTURE, BODYPART, MODEL, MESH, EYEBALL, FLEXDESC = 216, 64, 16, 148, 116, 172, 4
USED_BY_VERTEX_LOD0 = 0x400
FINGERS = ("bip_thumb", "bip_index", "bip_middle", "bip_ring", "bip_pinky")
SPINE = ("bip_spine_0", "bip_spine_1", "bip_spine_2", "bip_spine_3", "bip_neck")

# bone -> the bone it points at
NEXT = dict(zip(("bip_pelvis", *SPINE), (*SPINE, "bip_head")))
for _s in "lr":
    for _a, _b in zip(
        "collar upperarm lowerarm hip knee foot".split(), "upperarm lowerarm hand knee foot toe".split()
    ):
        NEXT[f"bip_{_a}_{_s}"] = f"bip_{_b}_{_s}"
    for _f in FINGERS:
        for _i in (0, 1):
            NEXT[f"{_f}_{_i}_{_s}"] = f"{_f}_{_i + 1}_{_s}"


def ints(b, at, n=1):
    v = struct.unpack_from(f"<{n}i", b, at)
    return v if n > 1 else v[0]


def text(b, at):
    return bytes(b[at : b.index(b"\0", at)]).decode("latin-1")


def skeleton(mdl):
    """[(name, parent, bind pose as a 4x4 model-space matrix)]"""
    n, at = ints(mdl, 156, 2)
    out = []
    for i in range(n):
        b = at + i * BONE
        name, parent = ints(mdl, b, 2)
        to_bone = np.eye(4)
        to_bone[:3] = np.array(struct.unpack_from("<12f", mdl, b + 96)).reshape(3, 4)
        out.append((text(mdl, b + name).lower(), parent, np.linalg.inv(to_bone)))
    return out


def unit(v):
    return v / np.linalg.norm(v)


def turn(a, b):
    """The smallest rotation from direction a to direction b."""
    a, b = unit(a), unit(b)
    v, c = np.cross(a, b), a @ b
    if c < -0.9999:
        sys.exit("fitted_models: a bone points the opposite way in the two skeletons")
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def frame(a, b):
    a = unit(a)
    b = unit(b - a * (a @ b))
    return np.stack([a, b, np.cross(a, b)], 1)


def stretch(direction, length, width):
    d = unit(direction)
    return width * np.eye(3) + (length - width) * np.outer(d, d)


def fit(own, cls, sole):
    """{bone: 4x4} that takes the character's bind pose to the class's; Y is up, X is left."""
    a_at, c_at = {n: m[:3, 3] for n, _p, m in own}, {n: m[:3, 3] for n, _p, m in cls}
    out, hands, feet = {}, {}, {}

    def ratio(n, m):
        return np.linalg.norm(c_at[m] - c_at[n]) / np.linalg.norm(a_at[m] - a_at[n])

    # The body gets wider and deeper by the mean of the torso's and the legs' growth.
    g = (ratio("bip_pelvis", "bip_neck") * ratio("bip_hip_l", "bip_foot_l")) ** 0.5
    shoulders = c_at["bip_upperarm_l"][0] / a_at["bip_upperarm_l"][0]

    def put(n, linear, at=None):
        m = np.eye(4)
        m[:3, :3] = linear
        m[:3, 3] = (c_at[n] if at is None else at) - linear @ a_at[n]
        out[n] = m

    for n, parent, _bind in own:
        side = n[-1]
        if n == "bip_pelvis":
            across = a_at["bip_hip_l"] - a_at["bip_hip_r"]
            put(n, stretch(across, max(0.9 * g, ratio("bip_hip_l", "bip_hip_r")), g))
        elif n in SPINE:
            da, dc = a_at[NEXT[n]] - a_at[n], c_at[NEXT[n]] - c_at[n]
            wide = (g, g, (2 * g + shoulders) / 3, shoulders, min(g, 1.1 * shoulders))[SPINE.index(n)]
            put(n, np.array([[wide, 0, 0], [0, dc[1] / da[1], 0], [0, (dc[2] - g * da[2]) / da[1], g]]))
        elif n.startswith("bip_collar"):
            m, k = NEXT[n], np.diag([shoulders, g, g])
            put(n, k, c_at[m] - k @ (a_at[m] - a_at[n]))
        elif n == "bip_head":
            put(n, g * np.eye(3))
        elif n.startswith("bip_hand"):
            mid, index, pinky = (f"bip_{f}_0_{side}" for f in ("middle", "index", "pinky"))
            r = (
                frame(c_at[mid] - c_at[n], c_at[index] - c_at[pinky])
                @ frame(a_at[mid] - a_at[n], a_at[index] - a_at[pinky]).T
            )
            hands[side] = (r, ratio(n, mid))
            put(n, r * ratio(n, mid))
        elif n.startswith(FINGERS):
            r, h = hands[side]
            last = n[-3] == "2"  # a finger tip points where the bone before it points
            q = f"{n[:-3]}1_{side}" if last else n
            da, dc = a_at[NEXT[q]] - a_at[q], c_at[NEXT[q]] - c_at[q]
            put(n, turn(r @ da, dc) @ r @ stretch(da, h if last else ratio(q, NEXT[q]), h))
        elif n.startswith("bip_toe"):
            put(n, feet[side] * g)
        elif n.startswith("bip_foot"):
            # Turned about the up axis only, and as high as the class's ankle: the sole stays flat.
            flat = np.array([1.0, 0, 1])
            feet[side] = turn((a_at[NEXT[n]] - a_at[n]) * flat, (c_at[NEXT[n]] - c_at[n]) * flat)
            put(n, feet[side] @ stretch(np.array([0, 1.0, 0]), c_at[n][1] / (a_at[n][1] - sole), g))
        elif n in NEXT:
            da, dc = a_at[NEXT[n]] - a_at[n], c_at[NEXT[n]] - c_at[n]
            put(n, turn(da, dc) @ stretch(da, ratio(n, NEXT[n]), g))
        else:  # helper and weapon bones go with their parent
            out[n] = out[own[parent][0]]
    return np.array([out[n] for n, _p, _b in own]), g


VERTEX = np.dtype(
    [("weight", "<3f4"), ("bone", "u1", 3), ("bones", "u1"), ("pos", "<3f4"), ("normal", "<3f4"), ("uv", "<2f4")]
)


def vvd_views(vvd):
    lods, count, fixups, _fix_at, verts, tangents = ints(vvd, 12), ints(vvd, 16), *ints(vvd, 48, 4)
    if vvd[:4] != b"IDSV" or lods != 1 or fixups or tangents - verts != count * 48:
        sys.exit("fitted_models: the source .vvd must have one level of detail and no fixups")
    return (
        np.frombuffer(vvd, VERTEX, count, verts),
        np.frombuffer(vvd, "<4f4", count, tangents),
    )


def weights(v):
    w = np.array(v["weight"], float)
    for j in range(3):
        w[v["bones"] <= j, j] = 0
    return w / w.sum(1, keepdims=True)


def fitted_vvd(vvd, mats, bone_map):
    """The vertices moved by their bones' matrices, on the class's bone numbers."""
    b = bytearray(vvd)
    v, t = vvd_views(b)
    blend = np.einsum("ij,ijkl->ikl", weights(v), mats[v["bone"]])
    linear = blend[:, :3, :3]

    def norm(x):
        return x / np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1e-9)

    v["pos"] = np.round(np.einsum("ikl,il->ik", linear, v["pos"].astype(float)) + blend[:, :3, 3], 4)
    v["normal"] = np.round(norm(np.einsum("ilk,il->ik", np.linalg.inv(linear), v["normal"].astype(float))), 5)
    t[:, :3] = np.round(norm(np.einsum("ikl,il->ik", linear, t[:, :3].astype(float))), 5)
    v["bone"] = np.array(bone_map, np.uint8)[v["bone"]]
    return b


def fitted_vtx(vtx, bone_map):
    """Strips on the class's bone numbers. Face poses are dropped: the class's do not fit another face."""
    b = bytearray(vtx)
    if ints(b, 0) != 7 or ints(b, 20) != 1:
        sys.exit("fitted_models: the source .dx90.vtx must be version 7 with one level of detail")
    used = set()
    parts, part_at = ints(b, 28, 2)
    for p in range(part_at, part_at + 8 * parts, 8):
        models, model_at = ints(b, p, 2)
        for m in range(p + model_at, p + model_at + 8 * models, 8):
            lod = m + ints(b, m + 4)
            meshes, mesh_at = ints(b, lod, 2)
            for e in range(lod + mesh_at, lod + mesh_at + 9 * meshes, 9):
                groups, group_at = ints(b, e, 2)
                for g in range(e + group_at, e + group_at + 25 * groups, 25):
                    b[g + 24] &= 2  # hardware skinned, no flexes
                    strips, strip_at = ints(b, g + 16, 2)
                    for s in range(g + strip_at, g + strip_at + 27 * strips, 27):
                        changes, change_at = ints(b, s + 19, 2)
                        for c in range(s + change_at, s + change_at + 8 * changes, 8):
                            bone = bone_map[ints(b, c + 4)]
                            struct.pack_into("<i", b, c + 4, bone)
                            used.add(bone)
    return b, used


class Tail:
    """New tables at the end of the .mdl; every offset in the format counts from its own struct."""

    def __init__(self, mdl):
        self.b = bytearray(mdl)

    def align(self):
        self.b += bytes(-len(self.b) % 16)

    def add(self, data):
        self.align()
        at = len(self.b)
        self.b += data
        return at

    def string(self, s):
        at = len(self.b)
        self.b += s.encode("latin-1") + b"\0"
        return at

    def set(self, at, *values):
        struct.pack_into(f"<{len(values)}i", self.b, at, *values)


def drop_faces(b):
    """The merc's own face shapes are not used any more: zeros, so the download is smaller."""
    parts, part_at = ints(b, 232, 2)
    for p in range(part_at, part_at + BODYPART * parts, BODYPART):
        models, _base, model_at = ints(b, p + 4, 3)
        for m in range(p + model_at, p + model_at + MODEL * models, MODEL):
            meshes, mesh_at = ints(b, m + 72, 2)
            for e in range(m + mesh_at, m + mesh_at + MESH * meshes, MESH):
                flexes, flex_at = ints(b, e + 16, 2)
                for f in range(e + flex_at, e + flex_at + 60 * flexes, 60):
                    count, at = ints(b, f + 20, 2)
                    size = count * (18 if b[f + 32] == 1 else 16)
                    b[f + at : f + at + size] = bytes(size)


def fitted_mdl(cls_mdl, own_mdl, mats, girth, bone_map, used, name):
    t = Tail(cls_mdl)
    b, own = t.b, own_mdl
    if b[:4] != b"IDST" or ints(b, 4) != 48 or ints(own, 4) != 48:
        sys.exit(f"{name}: not a version 48 studio model")
    drop_faces(b)
    b[12:76] = name.encode().ljust(64, b"\0")

    # Bones that move vertices, and their parents.
    bones_at = ints(b, 160)
    for i in used:
        while i >= 0:
            flags = bones_at + BONE * i + 160
            t.set(flags, ints(b, flags) | USED_BY_VERTEX_LOD0)
            i = ints(b, bones_at + BONE * i + 4)

    # Materials: the character's names, folders and team skins.
    n, at = ints(own, 204, 2)
    new = t.add(own[at : at + TEXTURE * n])
    for i in range(n):
        t.set(new + TEXTURE * i, t.string(text(own, at + TEXTURE * i + ints(own, at + TEXTURE * i))) - new - TEXTURE * i)
    t.set(204, n, new)
    n, at = ints(own, 212, 2)
    new = t.add(bytes(4 * n))
    for i in range(n):
        t.set(new + 4 * i, t.string(text(own, ints(own, at + 4 * i))))
    t.set(212, n, new)
    refs, families, at = ints(own, 220, 3)
    t.set(220, refs, families, t.add(own[at : at + 2 * refs * families]))

    # Eyelids follow face poses by number: the character's go behind the class's and stay at rest.
    face, face_at = ints(b, 260, 2)
    own_face, own_face_at = ints(own, 260, 2)
    if ints(own, 232) and has_eyes(own):
        new = t.add(bytes(FLEXDESC * (face + own_face)))
        for i in range(face + own_face):
            src, k = (b, face_at + FLEXDESC * i) if i < face else (own, own_face_at + FLEXDESC * (i - face))
            t.set(new + FLEXDESC * i, t.string(text(src, k + ints(src, k))) - new - FLEXDESC * i)
        t.set(260, face + own_face, new)

    # Body parts, models, meshes and eyes.
    parts, part_at = ints(own, 232, 2)
    new_parts = t.add(own[part_at : part_at + BODYPART * parts])
    for p in range(parts):
        src, dst = part_at + BODYPART * p, new_parts + BODYPART * p
        t.set(dst, t.string(text(own, src + ints(own, src))) - dst)
        models, model_at = ints(own, src + 4), src + ints(own, src + 12)
        new_models = t.add(own[model_at : model_at + MODEL * models])
        t.set(dst + 12, new_models - dst)
        for m in range(models):
            s, d = model_at + MODEL * m, new_models + MODEL * m
            meshes, mesh_at = ints(own, s + 72, 2)
            new_meshes = t.add(own[s + mesh_at : s + mesh_at + MESH * meshes])
            t.set(d + 76, new_meshes - d)
            t.set(d + 92, 0, 0)
            for e in range(new_meshes, new_meshes + MESH * meshes, MESH):
                t.set(e + 4, d - e)
                t.set(e + 16, 0, 0)
            eyes, eye_at = ints(own, s + 100, 2)
            new_eyes = t.add(own[s + eye_at : s + eye_at + EYEBALL * eyes])
            t.set(d + 104, new_eyes - d)
            for i in range(eyes):
                fitted_eye(t, own, s + eye_at + EYEBALL * i, new_eyes + EYEBALL * i, mats, girth, bone_map, face)
    t.set(232, parts, new_parts)
    t.align()
    t.set(76, len(b))
    return b


def has_eyes(mdl):
    parts, part_at = ints(mdl, 232, 2)
    for p in range(part_at, part_at + BODYPART * parts, BODYPART):
        models, _base, model_at = ints(mdl, p + 4, 3)
        if any(ints(mdl, p + model_at + MODEL * m + 100) for m in range(models)):
            return True
    return False


def fitted_eye(t, own, src, dst, mats, girth, bone_map, face):
    bone = ints(own, src + 4)
    cls_bones, own_bones = ints(t.b, 160), ints(own, 160)

    def to_bone(b, at):
        m = np.eye(4)
        m[:3] = np.array(struct.unpack_from("<12f", b, at + 96)).reshape(3, 4)
        return m

    # bone space of the character -> its bind pose -> the fitted pose -> bone space of the class
    m = to_bone(t.b, cls_bones + BONE * bone_map[bone]) @ mats[bone] @ np.linalg.inv(to_bone(own, own_bones + BONE * bone))
    t.set(dst, t.string("eye") - dst, bone_map[bone])

    def floats(at, n):
        return np.array(struct.unpack_from(f"<{n}f", own, src + at))

    def put(at, values):
        struct.pack_into(f"<{len(values)}f", t.b, dst + at, *np.round(values, 5))

    put(8, (m @ np.append(floats(8, 3), 1))[:3])
    put(24, floats(24, 1) * girth)
    put(28, unit(m[:3, :3] @ floats(28, 3)))
    put(40, unit(m[:3, :3] @ floats(40, 3)))
    put(60, floats(60, 1) / girth)
    put(92, floats(92, 6) * girth)
    for at in (*range(68, 92, 4), 116, 120):
        t.set(dst + at, ints(own, src + at) + face)


def fitted(own, cls, name):
    """{extension: bytes} of the character `own` for the class `cls` (both {extension: bytes})."""
    own_bones, cls_bones = skeleton(own[".mdl"]), skeleton(cls[".mdl"])
    index = {n: i for i, (n, _p, _b) in enumerate(cls_bones)}
    bone_map = []
    for n, parent, _b in own_bones:  # a bone the class does not have: its parent
        bone_map.append(index[n] if n in index else bone_map[parent])
    v, _t = vvd_views(own[".vvd"])
    mats, girth = fit(own_bones, cls_bones, float(v["pos"][:, 1].min()))
    out = {".vvd": fitted_vvd(own[".vvd"], mats, bone_map)}
    out[".dx90.vtx"], used = fitted_vtx(own[".dx90.vtx"], bone_map)
    out[".mdl"] = fitted_mdl(cls[".mdl"], own[".mdl"], mats, girth, bone_map, used, name + ".mdl")
    out[".phy"] = bytearray(cls[".phy"])
    # The four files must carry one checksum, and a new one: a client keeps what it has loaded.
    digest = hashlib.sha1(b"".join(bytes(out[k]) for k in sorted(out))).digest()
    for ext, at in ((".mdl", 8), (".vvd", 8), (".dx90.vtx", 16), (".phy", 12)):
        out[ext][at : at + 4] = digest[:4]
    return {k: bytes(b) for k, b in out.items()}, girth


def build(classes, read_class, read_source, write):
    """Writes every character for every class. read_*(path below tf/) -> bytes."""
    for target, source in CHARACTERS.items():
        own = {e: read_source(f"models/{source}{e}") for e in SOURCE_PARTS}
        for cls in classes:
            stock = {e: read_class(f"models/player/{cls}{e}") for e in (".mdl", ".phy")}
            name = target.format(cls)
            files, girth = fitted(own, stock, name)
            for ext, data in files.items():
                write(f"models/{name}{ext}", data)
            print(f"{name}: {sum(map(len, files.values()))} bytes, {girth:.2f} times as wide")
