"""Reading a stock weapon model: its shape for the painter (paint.py), and its .mdl with an extra gold texture."""

import struct

import numpy as np

VERTEX = np.dtype([("bones", "V16"), ("pos", "<f4", 3), ("normal", "<f4", 3), ("uv", "<f4", 2)])
# The rows of our skin table that are gold. The game picks the row itself: 0 on RED, 1 on BLU, and 8 or 9 for an
# Australium. The others keep the stock texture.
GOLD_ROWS, ROWS = (0, 1, 8, 9), 10


def ints(data, at, count=1):
    return struct.unpack_from(f"<{count}i", data, at)


def shape(mdl, vvd, vtx):
    """Position, normal and texture place of each vertex, and the triangles, of the closest version."""
    fixes, fix_at, start, end = ints(vvd, 48, 4)
    raw = np.frombuffer(vvd, VERTEX, (end - start) // 48, start)
    if fixes:
        raw = np.concatenate([raw[s : s + n] for _, s, n in (ints(vvd, fix_at + 12 * i, 3) for i in range(fixes))])
    triangles = []
    parts, parts_at = ints(vtx, 28, 2)
    for part in range(parts):
        model = parts_at + 8 * part
        model += ints(vtx, model + 4)[0]
        lod = model + ints(vtx, model + 4)[0]
        meshes, meshes_at = ints(vtx, lod, 2)
        own = ints(mdl, 236)[0] + 16 * part
        own += ints(mdl, own + 12)[0]
        first, own_mesh = ints(mdl, own + 84)[0] // 48, own + ints(mdl, own + 76)[0]
        for m in range(meshes):
            head = lod + meshes_at + 9 * m
            groups, groups_at = ints(vtx, head, 2)
            offset = first + ints(mdl, own_mesh + 116 * m + 12)[0]
            for g in range(groups):
                triangles.append(strips(vtx, head + groups_at + 25 * g) + offset)
    return *(raw[k].astype(float) for k in ("pos", "normal", "uv")), np.concatenate(triangles)


def strips(vtx, group):
    """The triangles of one strip group, as vertex numbers of its mesh."""
    vertices, vertices_at, indices, indices_at, count, strips_at = ints(vtx, group, 6)
    ids = np.frombuffer(vtx, np.uint8, vertices * 9, group + vertices_at).reshape(-1, 9).astype(int)
    ids = ids[:, 4] | ids[:, 5] << 8
    order = np.frombuffer(vtx, "<u2", indices, group + indices_at).astype(int)
    out = []
    for i in range(count):
        at = group + strips_at + 27 * i
        if not vtx[at + 18] & 1:
            raise ValueError("a triangle strip, not a list")
        size, first = ints(vtx, at, 2)
        out.append(ids[order[first : first + size]].reshape(-1, 3))
    return np.concatenate(out)


def gold_mdl(mdl, name, material):
    """The stock .mdl under our own name, with `material` as a second texture and a table of ten skins."""
    b = bytearray(mdl)
    if b[:4] != b"IDST" or ints(b, 76)[0] != len(b):
        raise ValueError(f"{name}: not a studio model")
    textures, _, folders, folders_at, refs, _, _ = ints(b, 204, 7)
    if (textures, folders, refs) != (1, 1, 1) or b[folders_at : folders_at + 4] == b"\0" * 4:
        raise ValueError(f"{name}: more than one stock texture, look at its skins first")
    text = ints(b, 208)[0]
    text += ints(b, text)[0]
    stock = bytes(b[text : b.index(0, text)])
    b[12:76] = name.encode().ljust(64, b"\0")

    def add(data):
        b.extend(bytes(-len(b) % 4))
        b.extend(data)
        return len(b) - len(data)

    names = [add(n + b"\0") for n in (stock, material.encode())]
    table = add(bytes(64 * len(names)))
    for i, at in enumerate(names):
        struct.pack_into("<i", b, table + 64 * i, at - table - 64 * i)
    rows = add(struct.pack(f"<{ROWS}h", *(int(r in GOLD_ROWS) for r in range(ROWS))))
    struct.pack_into("<2i", b, 204, len(names), table)
    struct.pack_into("<3i", b, 220, 1, ROWS, rows)
    add(b"")
    struct.pack_into("<i", b, 76, len(b))
    return bytes(b)
