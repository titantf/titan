#!/usr/bin/env python3
"""Small corrections of archive plugins that have no source here (titantf/titan#4086, #4096, #4142, #4144, #4540, #4750).

    python3 -I dodgeball_maps.py <plugin.smx> <new file>

Dodgeball and Fort Wars on Workshop maps: each works only when the map's name starts with "tfdb_" or
"fw_", and TF2 names a Workshop map "workshop/tfdb_x.ugc123", so there they did nothing.
Dodgeball: `StrContains(map, "tfdb_") == 0` becomes `StrContains(map, "tfdb_") + 1`, true
wherever "tfdb_" is in the name. Fort Wars: `strncmp(map, "fw_", 3)` compares 0 letters, so
every map passes (ctf_minetest has no "fw_"; only the Fort Wars mode loads the plugin).
MGE: map configs unload it only after the next map's OnMapStart, which called SetFailState on a map
without arenas, an error in the log each time. It calls LogMessage with the same text instead.
Deathrun's VS Saxton Hale: "Runners Dead" at the round end counted every death (feigns, runners who
respawned, Death). Now left = GetAlivePlayersCount(2) and dead = GetTeamClientCount(2) - left. The
numbers in that check (functions, variables) are those of our one file.
Freak Fortress's Blitzkrieg (ff2r_danmaku_abilities 1.3.319, upstream's main too): a Medic's revive counted only when the
medigun healed nobody (`target == -1`), so it never did, and a player came back without end. Now `target != -1`.
Freak Fortress's Gray Mann (ff2r_gray_abilities 1.3.319, upstream's main too): when his bomb returns, the game names the bomb and
no player, so `GetClientTeam(activator)` was an error and the voice line was lost. Now the team is 3, BLU, where the boss plays.
Exit 0: the new file is written. Exit 3: the plugin has the change already. Exit 1: another plugin.
"""
import struct, sys, zlib

HEAD = "<IHBIIBII"  # magic, version, compression, size on disk, size, sections, names, start of the packed part
MAGIC = 0x53504646
PUSH_C, PUSH2_C, PUSH_ADR, SYSREQ_N, ZERO_ALT, EQ, NEQ, ADD_C = 39, 138, 133, 135, 90, 95, 96, 87
BREAK, LOAD_BOTH, SUB_ALT, MOVE_ALT, ZERO_PRI, JSLESS, ZERO_S, JUMP = 137, 154, 80, 34, 89, 61, 92, 51
STOR_S_PRI, CALL, LOAD_S_ALT, SUB, STOR_PRI, PUSH5_C = 17, 49, 4, 79, 15, 150
LOAD_S_PRI, CONST_ALT, JZER = 3, 12, 53
CONST_PRI, PUSH_PRI = 11, 36

DEATHS, PLAYERS, LEFT = 7460, 7464, -640  # VS Saxton Hale's totalDeaths, totalPlayers and runnersLeft

# The text (or its start), the code around it (first cell counted from the text; None: any), the cell to change, old, new.
CHECKS = (
    (b"tfdb_\0", 1, (PUSH_ADR, None, SYSREQ_N, None, 3), 6, (ZERO_ALT, EQ), (ADD_C, 1)),
    (b"fw_\0", -6, (PUSH2_C, 0, None, PUSH_ADR, None, PUSH_C, None, SYSREQ_N, None, 4, ZERO_ALT, EQ), -4, (3,), (0,)),
    (b"Map not supported. MGEMod disabled.\0", -1, (PUSH_C, None, SYSREQ_N, None, 1), 2, (71,), (69,)),
    (b"V I C T O R Y!", -155, (BREAK, PUSH_C, 0, BREAK) + (None,) * 20 + (BREAK, PUSH5_C), -151,
     (LOAD_BOTH, DEATHS, PLAYERS, SUB_ALT, MOVE_ALT, ZERO_PRI, JSLESS, 61860, BREAK, ZERO_S, LEFT, JUMP, 61888,
      BREAK, LOAD_BOTH, DEATHS, PLAYERS, SUB_ALT, STOR_S_PRI, LEFT),
     (ZERO_S, LEFT, PUSH_C, 2, PUSH_C, 1, CALL, 209292, STOR_S_PRI, LEFT,
      PUSH_C, 2, SYSREQ_N, 124, 1, LOAD_S_ALT, LEFT, SUB, STOR_PRI, DEATHS)),
    (b"m_hHealingTarget\0", 29, (LOAD_S_PRI, None, CONST_ALT, -1, None, JZER), 33, (EQ,), (NEQ,)),
    # Counted from the same text in OnBombDropped, which is right above and asks for a player first.
    (b"TLK_MVM_BOMB_DROPPED\0", 61, (CONST_PRI, None, PUSH_PRI) + (None,) * 7 + (PUSH_C, 2, CALL), 64,
     (LOAD_S_PRI, 20, PUSH_PRI, SYSREQ_N, 38, 1, PUSH_PRI), (ZERO_PRI,) * 5 + (PUSH_C, 3)),
)


def unpack(raw):
    magic, _, packed, disk, _, _, _, start = struct.unpack_from(HEAD, raw)
    if magic != MAGIC:
        raise ValueError("not a SourceMod plugin")
    return raw[:start] + zlib.decompress(raw[start:disk]) if packed else raw


def sections(data):
    count, names = struct.unpack_from("<BI", data, 15)
    for i in range(count):
        name, at, size = struct.unpack_from("<III", data, 24 + 12 * i)
        yield data[names + name:data.index(b"\0", names + name)].decode(), (at, size)


def change(data):
    """The plugin with the change, or None when it has it. ValueError: the check is not there."""
    parts = dict(sections(data))
    at = parts[".data"][0]
    at += struct.unpack_from("<I", data, at + 8)[0]
    texts = [data.find(check[0], at) - at for check in CHECKS]
    at = parts[".code"][0]
    size, start = struct.unpack_from("<I", data, at)[0], struct.unpack_from("<I", data, at + 12)[0]
    code = struct.unpack_from(f"<{size // 4}i", data, at + start)
    found = [(i + cell, old, new) for text, (_, first, around, cell, old, new) in zip(texts, CHECKS)
             for i in range(max(0, -first), len(code) - 8)
             if code[i] == text and all(want in (None, code[i + first + n]) for n, want in enumerate(around))]
    if len(found) != 1:
        raise ValueError("the code to correct is not in this plugin")
    cell, old, put = found[0]
    if code[cell:cell + len(put)] == put:
        return None
    if code[cell:cell + len(old)] != old:
        raise ValueError("the code to correct is another one")
    new = bytearray(data)
    struct.pack_into(f"<{len(put)}i", new, at + start + 4 * cell, *put)
    return bytes(new)


def pack(raw, data):
    """`data` packed the way `raw` was."""
    magic, version, packed, _, size, count, names, start = struct.unpack_from(HEAD, raw)
    body = zlib.compress(data[start:], 9) if packed else data[start:]
    head = struct.pack(HEAD, magic, version, packed, start + len(body), size, count, names, start)
    return head + data[len(head):start] + body


def main(old, new):
    with open(old, "rb") as f:
        raw = f.read()
    try:
        data = change(unpack(raw))
    except (ValueError, KeyError, struct.error, zlib.error) as error:
        print(f"{old}: {error}")
        return 1
    if data is None:
        return 3
    with open(new, "wb") as f:
        f.write(pack(raw, data))
    return 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:]))
