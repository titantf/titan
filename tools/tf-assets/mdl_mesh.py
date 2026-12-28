"""A Source model's geometry (MDL version 48 with its .vvd and .dx90.vtx,
TF2's), read straight from the files: bones with their bind matrices,
attachments, body groups and, for each body group choice, triangles per
material with every vertex's place, normal, texture spot and bone weights.
Used by mdl_glb.py, which writes it as the GLB the worn look viewer reads.

  model = read(mdl_bytes, vvd_bytes, vtx_bytes)

Values stay in the model's own space and units (inches), as the game stores
them. The layouts are the engine's (studio.h: studiohdr_t, mstudiobone_t,
mstudiobodyparts_t, mstudiomodel_t, mstudiomesh_t, mstudioattachment_t;
optimize.h for the .vtx; vertexFileHeader_t for the .vvd); nothing is guessed.
"""

import struct
from dataclasses import dataclass, field

from mdl import cstr
from mdl_anim import bones as read_bones
from mdl_eyes import iris_spots

# studiohdr_t
_BODYPARTS = 232
_ATTACHMENTS = 240
# mstudiobone_t: poseToBone, a 3x4 matrix, row by row
_BONE_SIZE = 216
_POSE_TO_BONE = 96
# mstudiomodel_t, mstudiomesh_t, mstudioattachment_t
_MODEL_SIZE = 148
_MESH_SIZE = 116
_ATTACHMENT_SIZE = 92
# .vvd: one vertex is 3 weights, 3 bone numbers, a bone count, place,
# normal and texture spot
_VVD_VERTEX = struct.Struct("<3f3BB3f3f2f")
# .vtx (optimize.h, packed): a mesh header is 9 bytes, a strip group 25, a
# strip 27, a vertex 9
_VTX_MESH = 9
_VTX_GROUP = 25
_VTX_STRIP = 27
_VTX_VERTEX = 9
_STRIP_TRILIST = 0x01


@dataclass
class Bone:
    name: str
    parent: int
    pos: tuple
    quat: tuple
    # The inverse of the bone's place at rest, 3x4 row by row (poseToBone).
    pose_to_bone: tuple


@dataclass
class Part:
    """The triangles of one material: vertices and three indices a triangle,
    wound as the game stores them (the class models on the Play page are
    too, and draw right)."""

    material: int
    positions: list = field(default_factory=list)
    normals: list = field(default_factory=list)
    uvs: list = field(default_factory=list)
    joints: list = field(default_factory=list)
    weights: list = field(default_factory=list)
    indices: list = field(default_factory=list)
    # Of an eye: where each vertex is on its iris texture.
    iris: list | None = None


@dataclass
class Choice:
    """One choice of a body group: a submodel, with no parts when empty."""

    name: str
    parts: list


@dataclass
class Model:
    bones: list
    attachments: list
    # [(body group name, [Choice])]
    bodygroups: list


def _i32(data, offset):
    return struct.unpack_from("<i", data, offset)[0]


def _bones(data):
    count, index = struct.unpack_from("<2i", data, 156)
    out = []
    for i, bone in enumerate(read_bones(data)):
        base = index + i * _BONE_SIZE
        out.append(
            Bone(
                name=bone.name,
                parent=bone.parent,
                pos=bone.pos,
                quat=bone.quat,
                pose_to_bone=struct.unpack_from("<12f", data, base + _POSE_TO_BONE),
            )
        )
    assert len(out) == count
    return out


def _attachments(data, bones):
    count, index = struct.unpack_from("<2i", data, _ATTACHMENTS)
    out = []
    for i in range(count):
        base = index + i * _ATTACHMENT_SIZE
        name = cstr(data, base + _i32(data, base))
        bone = _i32(data, base + 8)
        local = struct.unpack_from("<12f", data, base + 12)
        out.append({"name": name, "bone": bones[bone].name, "local": list(local)})
    return out


def _vvd_vertices(vvd):
    """The LOD 0 vertices in the order the model numbers them."""
    if vvd[:4] != b"IDSV":
        raise ValueError("not a .vvd")
    lod0 = _i32(vvd, 16)
    fixups, fixup_start, vertex_start = struct.unpack_from("<3i", vvd, 48)
    order = []
    if fixups:
        for f in range(fixups):
            lod, source, count = struct.unpack_from("<3i", vvd, fixup_start + f * 12)
            if lod >= 0:
                order.extend(range(source, source + count))
    else:
        order = range(lod0)
    size = _VVD_VERTEX.size
    return [_VVD_VERTEX.unpack_from(vvd, vertex_start + i * size) for i in order]


def _vtx_meshes(vtx, part, model):
    """Each LOD 0 mesh of one submodel as (mesh vertex numbers, triangles of
    three positions in that list)."""
    body_parts, body_offset = struct.unpack_from("<2i", vtx, 28)
    if part >= body_parts:
        return []
    bp = body_offset + part * 8
    models, model_offset = struct.unpack_from("<2i", vtx, bp)
    if model >= models:
        return []
    mh = bp + model_offset + model * 8
    lods, lod_offset = struct.unpack_from("<2i", vtx, mh)
    if lods == 0:
        return []
    lh = mh + lod_offset
    meshes, mesh_offset = struct.unpack_from("<2i", vtx, lh)
    out = []
    for k in range(meshes):
        sh = lh + mesh_offset + k * _VTX_MESH
        groups, group_offset = struct.unpack_from("<2i", vtx, sh)
        tris = []
        for g in range(groups):
            gh = sh + group_offset + g * _VTX_GROUP
            nv, v_off, ni, i_off, ns, s_off = struct.unpack_from("<6i", vtx, gh)
            ids = [
                struct.unpack_from("<H", vtx, gh + v_off + i * _VTX_VERTEX + 4)[0]
                for i in range(nv)
            ]
            indices = struct.unpack_from(f"<{ni}H", vtx, gh + i_off)
            for s in range(ns):
                st = gh + s_off + s * _VTX_STRIP
                count, first = struct.unpack_from("<2i", vtx, st)
                flags = vtx[st + 18]
                if not flags & _STRIP_TRILIST:
                    raise ValueError("a triangle strip (only lists are read)")
                tris.extend(ids[i] for i in indices[first : first + count])
        out.append(tris)
    return out


def _part(material, tri_ids, vertex_base, vertices):
    """One mesh's triangles as a Part with only the vertices they use."""
    part = Part(material=material)
    local = {}
    for mesh_id in tri_ids:
        at = vertex_base + mesh_id
        if at not in local:
            local[at] = len(part.positions)
            w0, w1, w2, b0, b1, b2, n, px, py, pz, nx, ny, nz, u, v = vertices[at]
            weights = [w0, w1, w2][:n] + [0.0] * (4 - n)
            joints = [b0, b1, b2][:n] + [0] * (4 - n)
            total = sum(weights) or 1.0
            part.positions.append((px, py, pz))
            part.normals.append((nx, ny, nz))
            part.uvs.append((u, v))
            part.joints.append(tuple(joints))
            part.weights.append(tuple(w / total for w in weights))
        part.indices.append(local[at])
    return part


def keep_bone(model, name):
    """Leaves only what hangs on a bone and the ones under it, such as a head:
    where more than half of the weight is theirs."""
    on = set()
    for number, bone in enumerate(model.bones):
        if bone.name.lower() == name.lower() or bone.parent in on:
            on.add(number)
    if not on:
        raise ValueError(f"the model has no bone {name}")
    for _, choices in model.bodygroups:
        for choice in choices:
            choice.parts = [part for part in (_on_bones(part, on) for part in choice.parts) if part.indices]


def keep_box(model, box):
    """Leaves only what is inside a box (x, y and z of its low corner, then of its
    high one, in the model's inches): the head of a model without a head bone."""
    for _, choices in model.bodygroups:
        for choice in choices:
            for low, high, axis in zip(box[:3], box[3:], range(3)):
                for side, sign in ((low, 1), (high, -1)):
                    choice.parts = [_cut(part, _beside(part, axis, side, sign)) for part in choice.parts]
            choice.parts = [part for part in choice.parts if part.indices]


def _beside(part, axis, side, sign):
    """How far each vertex is on the kept side of one side of a box; 0.5 is on it."""
    return [0.5 + sign * (position[axis] - side) for position in part.positions]


def _on_bones(part, on):
    """The triangles of a part that hang on these bones, with only their vertices."""
    held = [
        sum(weight for joint, weight in zip(joints, weights) if joint in on)
        for joints, weights in zip(part.joints, part.weights)
    ]
    return _cut(part, held)


def _cut(part, held):
    """The triangles whose corners are held more than half, with only their vertices.
    One that is held in part is cut where it is half: with only whole triangles, the
    edge of a neck has teeth."""
    out = Part(material=part.material, iris=[] if part.iris else None)
    place = {}

    def corner(at, to, share):
        """The number of the spot at this share of the way between two vertices."""
        key = (at, to) if share else at
        if key not in place:
            place[key] = len(out.positions)
            for name in ("positions", "normals", "uvs"):
                values = getattr(part, name)
                getattr(out, name).append(tuple(a + (b - a) * share for a, b in zip(values[at], values[to])))
            for name in ("joints", "weights") + (("iris",) if part.iris else ()):
                getattr(out, name).append(getattr(part, name)[at])
        return place[key]

    for triangle in zip(*[iter(part.indices)] * 3):
        spots = []
        for at, to in zip(triangle, triangle[1:] + triangle[:1]):
            if held[at] > 0.5:
                spots.append(corner(at, at, 0))
            if (held[at] > 0.5) != (held[to] > 0.5):
                kept, lost = (at, to) if held[at] > 0.5 else (to, at)
                spots.append(corner(kept, lost, (held[kept] - 0.5) / (held[kept] - held[lost])))
        for second, third in zip(spots[1:], spots[2:]):
            out.indices += [spots[0], second, third]
    return out


def read(mdl, vvd, vtx):
    """The model's bones, attachments and body groups with their geometry."""
    if mdl[:4] != b"IDST":
        raise ValueError("not an .mdl")
    bones = _bones(mdl)
    vertices = _vvd_vertices(vvd)
    groups = []
    count, index = struct.unpack_from("<2i", mdl, _BODYPARTS)
    for p in range(count):
        pb = index + p * 16
        name = cstr(mdl, pb + _i32(mdl, pb))
        models, _base, model_index = struct.unpack_from("<3i", mdl, pb + 4)
        choices = []
        for m in range(models):
            mb = pb + model_index + m * _MODEL_SIZE
            meshes, mesh_index, _nverts, vertex_index = struct.unpack_from("<4i", mdl, mb + 72)
            strips = _vtx_meshes(vtx, p, m)
            parts = []
            for k in range(meshes):
                sb = mb + mesh_index + k * _MESH_SIZE
                material, _model, _count, offset = struct.unpack_from("<4i", mdl, sb)
                tris = strips[k] if k < len(strips) else []
                if tris:
                    part = _part(material, tris, vertex_index // 48 + offset, vertices)
                    part.iris = iris_spots(mdl, mb, sb, bones, part.positions)
                    parts.append(part)
            choices.append(Choice(name=cstr(mdl, mb), parts=parts))
        groups.append((name, choices))
    return Model(bones=bones, attachments=_attachments(mdl, bones), bodygroups=groups)
