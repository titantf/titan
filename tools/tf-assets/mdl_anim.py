"""One frame of a Source MDL animation (version 48, TF2's), read straight
from the model's own tables: its bones' rest values and the compressed
animation data, inline or in the model's .ani blocks. Used by stances.py.

  bones(data)                      -> [Bone]
  animation_index(data)            -> {animation name: index}
  frame_pose(data, ani, index, 0)  -> {bone index: (quat or None, pos or None)}
  local_pose(bones, decoded)       -> [(quat, pos)] every bone, rest filled in

The layouts are the engine's (studio.h: mstudiobone_t, mstudioanimdesc_t,
mstudioanim_t, mstudioanimvalue_t); nothing is guessed.
"""

import math
import struct
from dataclasses import dataclass

from mdl import cstr

# studiohdr_t
_BONES = 156
_ANIMS = 180
_ANIM_BLOCKS = 352
# mstudiobone_t
_BONE_SIZE = 216
# mstudioanimdesc_t
_ANIM_SIZE = 100
# mstudioanim_t flags
_RAWPOS = 0x01
_RAWROT = 0x02
_ANIMPOS = 0x04
_ANIMROT = 0x08
_DELTA = 0x10
_RAWROT2 = 0x20
# The last entry of a bone list.
_END_BONE = 0xFF


@dataclass(frozen=True)
class Bone:
    name: str
    parent: int
    pos: tuple
    quat: tuple
    rot: tuple
    posscale: tuple
    rotscale: tuple


def bones(data):
    """The model's bones in its own order, with their rest values."""
    count, index = struct.unpack_from("<2i", data, _BONES)
    out = []
    for i in range(count):
        base = index + i * _BONE_SIZE
        out.append(
            Bone(
                name=cstr(data, base + struct.unpack_from("<i", data, base)[0]),
                parent=struct.unpack_from("<i", data, base + 4)[0],
                pos=struct.unpack_from("<3f", data, base + 32),
                quat=struct.unpack_from("<4f", data, base + 44),
                rot=struct.unpack_from("<3f", data, base + 60),
                posscale=struct.unpack_from("<3f", data, base + 72),
                rotscale=struct.unpack_from("<3f", data, base + 84),
            )
        )
    return out


def animation_index(data):
    """Each animation's index by its name, such as "@stand_PRIMARY"."""
    count, index = struct.unpack_from("<2i", data, _ANIMS)
    out = {}
    for i in range(count):
        base = index + i * _ANIM_SIZE
        out[cstr(data, base + struct.unpack_from("<i", data, base + 4)[0])] = i
    return out


def half(bits):
    """A 16-bit float (Vector48)."""
    return struct.unpack("<e", struct.pack("<H", bits))[0]


def quat48(data, offset):
    """Quaternion48: x and y in 16 bits, z in 15, the sign of w in the top bit."""
    x, y, zw = struct.unpack_from("<3H", data, offset)
    qx = (x - 32768) / 32768.0
    qy = (y - 32768) / 32768.0
    qz = ((zw & 0x7FFF) - 16384) / 16384.0
    qw = math.sqrt(max(0.0, 1.0 - qx * qx - qy * qy - qz * qz))
    return (qx, qy, qz, -qw if zw & 0x8000 else qw)


def quat64(data, offset):
    """Quaternion64: x, y and z in 21 bits each, the sign of w in the top bit."""
    bits = int.from_bytes(data[offset : offset + 8], "little")
    qx = ((bits & 0x1FFFFF) - 1048576) / 1048576.5
    qy = (((bits >> 21) & 0x1FFFFF) - 1048576) / 1048576.5
    qz = (((bits >> 42) & 0x1FFFFF) - 1048576) / 1048576.5
    qw = math.sqrt(max(0.0, 1.0 - qx * qx - qy * qy - qz * qz))
    return (qx, qy, qz, -qw if bits >> 63 else qw)


def anim_value(data, offset, frame, scale):
    """One channel's value at a frame from its run-length list
    (mstudioanimvalue_t: runs of `valid` stored values over `total` frames)."""
    k = frame
    while True:
        valid, total = data[offset], data[offset + 1]
        if total == 0:
            return 0.0
        if total > k:
            break
        k -= total
        offset += (valid + 1) * 2
    slot = k + 1 if valid > k else valid
    return struct.unpack_from("<h", data, offset + slot * 2)[0] * scale


def euler_quat(angles):
    """RadianEuler (x, y, z) to a quaternion, as the engine's AngleQuaternion."""
    sr, cr = math.sin(angles[0] * 0.5), math.cos(angles[0] * 0.5)
    sp, cp = math.sin(angles[1] * 0.5), math.cos(angles[1] * 0.5)
    sy, cy = math.sin(angles[2] * 0.5), math.cos(angles[2] * 0.5)
    return (
        sr * cp * cy - cr * sp * sy,
        cr * sp * cy + sr * cp * sy,
        cr * cp * sy - sr * sp * cy,
        cr * cp * cy + sr * sp * sy,
    )


def _channels(data, offset, frame, scale, rest, delta):
    """Three animated channels (a mstudioanim_valueptr_t) at a frame, added
    to the rest values unless the animation is a delta."""
    out = []
    for axis in range(3):
        pointer = struct.unpack_from("<h", data, offset + axis * 2)[0]
        value = anim_value(data, offset + pointer, frame, scale[axis]) if pointer else 0.0
        out.append(value if delta else value + rest[axis])
    return tuple(out)


def _bone_entry(data, at, frame, bone):
    """(quat or None, pos or None) of one mstudioanim_t entry at a frame."""
    flags = data[at + 1]
    body = at + 4
    delta = bool(flags & _DELTA)
    quat = pos = None
    if flags & _RAWROT:
        quat = quat48(data, body)
    elif flags & _RAWROT2:
        quat = quat64(data, body)
    elif flags & _ANIMROT:
        quat = euler_quat(_channels(data, body, frame, bone.rotscale, bone.rot, delta))
    if flags & _RAWPOS:
        raw = body + (6 if flags & _RAWROT else 0) + (8 if flags & _RAWROT2 else 0)
        pos = tuple(half(bits) for bits in struct.unpack_from("<3H", data, raw))
    elif flags & _ANIMPOS:
        pos = _channels(data, body + (6 if flags & _ANIMROT else 0), frame, bone.posscale, bone.pos, delta)
    return quat, pos


def _anim_data(data, ani, index):
    """(buffer, offset) of an animation's first section, inline or in the
    model's .ani file (its animation blocks)."""
    base = struct.unpack_from("<i", data, _ANIMS + 4)[0] + index * _ANIM_SIZE
    block, offset = struct.unpack_from("<2i", data, base + 52)
    section_index, section_frames = struct.unpack_from("<2i", data, base + 80)
    if section_frames:
        block, offset = struct.unpack_from("<2i", data, base + section_index)
    if block == 0:
        return data, base + offset
    if ani is None:
        raise ValueError("the animation is in the model's .ani file, which is missing")
    _count, block_index = struct.unpack_from("<2i", data, _ANIM_BLOCKS)
    start = struct.unpack_from("<i", data, block_index + block * 8)[0]
    return ani, start + offset


def frame_pose(data, ani, index, frame=0):
    """What one animation sets at a frame, by bone index. A bone it leaves
    out keeps its rest pose."""
    model_bones = bones(data)
    buffer, at = _anim_data(data, ani, index)
    out = {}
    while True:
        bone, _flags, step = struct.unpack_from("<BBh", buffer, at)
        if bone == _END_BONE or bone >= len(model_bones):
            break
        out[bone] = _bone_entry(buffer, at, frame, model_bones[bone])
        if step == 0:
            break
        at += step
    return out


def local_pose(model_bones, decoded):
    """Every bone's local (quat, pos): the animation's, else the rest's."""
    out = []
    for index, bone in enumerate(model_bones):
        quat, pos = decoded.get(index, (None, None))
        out.append((quat if quat is not None else bone.quat, pos if pos is not None else bone.pos))
    return out
