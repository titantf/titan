"""What a Source MDL (version 48, TF2's) says about itself, read straight from
its header: the materials it needs, its skins (RED and BLU) and the
sequences (animations) it has. Shared by pipeline.py, skins.py and anims.py.
"""

import struct

from vpk import clean_path

# studiohdr_t offsets
_ANIMS = 180
_SEQUENCES = 188
_TEXTURES = 204
_SKINS = 220
_INCLUDES = 336
# mstudioseqdesc_t
_SEQ_SIZE = 212
_LOOPING = 0x0001
# Added on top of another pose (a layer), not a pose of its own.
_DELTA = 0x0004
# A delta laid after the pose under it (pose * delta), not before it.
_POST = 0x0010
# mstudioanimdesc_t
_ANIM_SIZE = 100


def cstr(data, offset):
    end = data.find(b"\0", offset)
    return data[offset:end].decode("utf-8", "replace")


def materials(data):
    """The material names and the folders TF2 looks for them in."""
    count, index, dir_count, dir_index = struct.unpack_from("<4i", data, _TEXTURES)
    names = []
    for i in range(count):
        base = index + i * 64
        names.append(cstr(data, base + struct.unpack_from("<i", data, base)[0]))
    folders = [cstr(data, struct.unpack_from("<i", data, dir_index + i * 4)[0]) for i in range(dir_count)]
    return names, folders


def material_path(name, folders, exists):
    """Where TF2 finds a material the model names: its path under materials/
    (no .vmt) in the first of the model's folders that has it, or None.
    `exists(game_path)` answers whether "materials/<path>.vmt" is there."""
    for folder in folders:
        path = clean_path(f"{folder}/{name}")
        if exists(f"materials/{path}.vmt"):
            return path
    return None


def skins(data):
    """The model's skin families: for each, the material name per slot.
    TF2's team models have RED as family 0 and BLU as family 1; a model with
    one look has one family."""
    names, _ = materials(data)
    refs, families, index = struct.unpack_from("<3i", data, _SKINS)
    out = []
    for family in range(max(families, 0)):
        slots = struct.unpack_from(f"<{max(refs, 0)}h", data, index + family * refs * 2)
        out.append([names[slot] if 0 <= slot < len(names) else None for slot in slots])
    return out


def includes(data):
    """The models whose sequences this one pulls in ($includemodel)."""
    count, index = struct.unpack_from("<2i", data, _INCLUDES)
    out = []
    for i in range(count):
        base = index + i * 8
        out.append(cstr(data, base + struct.unpack_from("<i", data, base + 4)[0]))
    return out


def _anim_length(data, anim_offset):
    """Seconds an animation lasts, and its frame count."""
    fps = struct.unpack_from("<f", data, anim_offset + 8)[0]
    frames = struct.unpack_from("<i", data, anim_offset + 16)[0]
    if fps <= 0 or frames <= 1:
        return 0.0, max(frames, 1)
    return (frames - 1) / fps, frames


def sequences(data):
    """Every sequence: name, activity, delta, post, looping, seconds,
    frames, `weight` (how often the engine picks it among the sequences of
    its activity) and `anim`, the name of the animation it plays (SourceIO
    names its Blender action after that).

    A sequence that blends several animations (an aim matrix) is told by its
    first one.
    """
    count, index = struct.unpack_from("<2i", data, _SEQUENCES)
    anim_count, anim_index = struct.unpack_from("<2i", data, _ANIMS)
    out = []
    for i in range(count):
        base = index + i * _SEQ_SIZE
        label = cstr(data, base + struct.unpack_from("<i", data, base + 4)[0])
        activity = cstr(data, base + struct.unpack_from("<i", data, base + 8)[0])
        flags, _activity_id, weight = struct.unpack_from("<3i", data, base + 12)
        blends = struct.unpack_from("<i", data, base + 56)[0]
        anim_list = struct.unpack_from("<i", data, base + 60)[0]
        seconds, frames, anim = 0.0, 1, None
        if blends > 0 and anim_count > 0:
            first = struct.unpack_from("<h", data, base + anim_list)[0]
            if 0 <= first < anim_count:
                anim_offset = anim_index + first * _ANIM_SIZE
                seconds, frames = _anim_length(data, anim_offset)
                anim = cstr(data, anim_offset + struct.unpack_from("<i", data, anim_offset + 4)[0])
        out.append(
            {
                "activity": activity,
                "anim": anim,
                "delta": bool(flags & _DELTA),
                "frames": frames,
                "loop": bool(flags & _LOOPING),
                "name": label,
                "post": bool(flags & _POST),
                "seconds": seconds,
                "weight": weight,
            }
        )
    return out
