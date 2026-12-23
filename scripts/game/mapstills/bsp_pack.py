# Packed maps: Workshop maps are often packed with Valve's bspzip -repack
# (LZMA). is_packed tells, and unpack_bsp writes the map out again the way the
# map compiler first wrote it, for srctools to read (convert.py).

import struct

from .bsp import _lumps, _unlzma

LUMP_GAME = 35
HEADER_SIZE = 8 + 64 * 16 + 4
GAME_LUMP_COMPRESSED = 1


def is_packed(path: str) -> bool:
    with open(path, "rb") as handle:
        head = handle.read(HEADER_SIZE)
    if head[:4] != b"VBSP":
        return False
    for index in range(64):
        _offset, length, _version, unpacked = struct.unpack_from("<iiii", head, 8 + index * 16)
        if unpacked and length:
            return True
    # The game lump packs its parts one by one and keeps its own size field 0.
    offset, length, _v, _u = struct.unpack_from("<iiii", head, 8 + LUMP_GAME * 16)
    with open(path, "rb") as handle:
        handle.seek(offset)
        game = handle.read(min(length, 4 + 16 * 64))
    if len(game) < 4:
        return False
    (count,) = struct.unpack_from("<i", game, 0)
    for entry in range(min(count, (len(game) - 4) // 16)):
        _id, flags, _ver, _ofs, _len = struct.unpack_from("<4sHHii", game, 4 + entry * 16)
        if flags & GAME_LUMP_COMPRESSED:
            return True
    return False


def unpack_bsp(path: str) -> bytes:
    """The map with every packed lump and game lump unpacked, the way the
    map compiler first wrote it. srctools cuts the last byte off each packed
    game lump but the final one, which loses the end of the static props,
    so packed Workshop maps are read from this copy instead."""
    with open(path, "rb") as handle:
        data = handle.read()
    _version, lumps = _lumps(data)

    # The game lump's directory holds offsets into the whole file.
    offset, length, _v, _u = struct.unpack_from("<iiii", data, 8 + LUMP_GAME * 16)
    game = data[offset : offset + length]
    (count,) = struct.unpack_from("<i", game, 0)
    parts = []
    for entry in range(count):
        part_id, flags, version, part_ofs, part_len = struct.unpack_from("<4sHHii", game, 4 + entry * 16)
        if part_id == b"\0\0\0\0":
            continue  # the end marker packed maps carry
        raw = data[part_ofs : part_ofs + part_len] if part_len else b""
        if flags & GAME_LUMP_COMPRESSED:
            # The packed size comes from the part's own header, not from the
            # gap to the next part.
            (_ident, actual, packed) = struct.unpack_from("<4sII", data, part_ofs)
            raw = _unlzma(data[part_ofs : part_ofs + 17 + packed], actual)
            flags &= ~GAME_LUMP_COMPRESSED
        parts.append((part_id, flags, version, raw))

    out = bytearray(data[:HEADER_SIZE])
    for index in range(64):
        while len(out) % 4:
            out.append(0)
        start = len(out)
        if index == LUMP_GAME:
            directory = 4 + 16 * len(parts)
            body = bytearray(struct.pack("<i", len(parts)))
            cursor = start + directory
            for part_id, flags, version, raw in parts:
                body += struct.pack("<4sHHii", part_id, flags, version, cursor, len(raw))
                cursor += len(raw)
            for _id, _f, _ver, raw in parts:
                body += raw
            blob = bytes(body)
        else:
            blob = lumps[index]
        out += blob
        _o, _l, lump_version, _u = struct.unpack_from("<iiii", data, 8 + index * 16)
        struct.pack_into("<iiii", out, 8 + index * 16, start if blob else 0, len(blob), lump_version, 0)
    return bytes(out)
