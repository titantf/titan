import lzma
import os
import struct
import unittest

from bsp import ENTITIES, LEAFS, NODES, PLANES, Bsp, parse_entities, read_bsp
from map_entities import sky_camera, spawn_spots

GAME_MAPS = r"E:\SteamLibrary\steamapps\common\Team Fortress 2\tf\maps"

ENTITY_TEXT = """{
"classname" "worldspawn"
"skyname" "sky_tf2_04"
}
{
"origin" "1 2 3"
"classname" "info_player_teamspawn"
"OnUser1" "first"
"onuser1" "second"
}
"""


def _lzma_lump(data):
    """A lump packed the way Valve does: "LZMA", sizes, 5 property bytes."""
    lc, lp, pb, dict_size = 3, 0, 2, 1 << 16
    packer = lzma.LZMACompressor(
        format=lzma.FORMAT_RAW,
        filters=[{"id": lzma.FILTER_LZMA1, "dict_size": dict_size, "lc": lc, "lp": lp, "pb": pb}],
    )
    packed = packer.compress(data) + packer.flush()
    props = bytes([(pb * 5 + lp) * 9 + lc]) + struct.pack("<I", dict_size)
    return b"LZMA" + struct.pack("<II", len(data), len(packed)) + props + packed


def _leaf(contents, area, mins, maxs):
    return struct.pack("<ihh6h4Hh", contents, 0, area, *mins, *maxs, 0, 0, 0, 0, 0) + b"\0\0"


def make_bsp(entity_lump):
    """A tiny map: one node splitting x at 0, two open leaves (areas 1 and
    2) and a solid leaf of area 1 nothing reaches."""
    planes = struct.pack("<4fi", 1.0, 0.0, 0.0, 0.0, 0)
    nodes = struct.pack("<3i6h2H2h", 0, -1, -2, -64, -64, -64, 64, 64, 64, 0, 0, 0, 0)
    leafs = (
        _leaf(0, 1, (0, -10, -10), (10, 10, 10))
        + _leaf(0, 2, (-10, -10, -10), (0, 10, 10))
        + _leaf(1, 1, (500, 500, 500), (600, 600, 600))
    )
    lumps = {ENTITIES: entity_lump, PLANES: planes, NODES: nodes, LEAFS: leafs}
    header_size = 8 + 64 * 16 + 4
    body, table, offset = b"", [], header_size
    for index in range(64):
        data = lumps.get(index, b"")
        version = 1 if index == LEAFS else 0
        table.append(struct.pack("<ii4s4s", offset, len(data), struct.pack("<i", version), b"\0\0\0\0"))
        body += data
        offset += len(data)
    return b"VBSP" + struct.pack("<i", 20) + b"".join(table) + struct.pack("<i", 1) + body


class EntityLumpTest(unittest.TestCase):
    def test_blocks_keys_lower_case_first_value_kept(self):
        entities = parse_entities(ENTITY_TEXT)
        self.assertEqual(len(entities), 2)
        self.assertEqual(entities[0]["skyname"], "sky_tf2_04")
        self.assertEqual(entities[1]["onuser1"], "first")

    def test_plain_and_lzma_lumps_read_alike(self):
        plain = Bsp(make_bsp(ENTITY_TEXT.encode() + b"\0"))
        packed = Bsp(make_bsp(_lzma_lump(ENTITY_TEXT.encode() + b"\0")))
        self.assertEqual(plain.entities(), packed.entities())
        self.assertEqual(plain.version, 20)

    def test_not_a_bsp(self):
        with self.assertRaises(ValueError):
            Bsp(b"IBSP" + bytes(1100))


class TreeTest(unittest.TestCase):
    def setUp(self):
        self.bsp = Bsp(make_bsp(b"\0"))

    def test_leaf_by_side_of_the_plane(self):
        self.assertEqual(self.bsp.leaf_at((5, 0, 0)).area, 1)
        self.assertEqual(self.bsp.leaf_at((-5, 0, 0)).area, 2)

    def test_area_bounds_leave_solid_leaves_out(self):
        self.assertEqual(self.bsp.area_bounds(1), ((0, -10, -10), (10, 10, 10)))
        self.assertIsNone(self.bsp.area_bounds(7))


@unittest.skipUnless(os.path.exists(os.path.join(GAME_MAPS, "ctf_2fort.bsp")), "no TF2 install")
class RealMapTest(unittest.TestCase):
    def test_2fort_skybox_area_is_apart_from_the_spawns(self):
        bsp = read_bsp(os.path.join(GAME_MAPS, "ctf_2fort.bsp"))
        entities = bsp.entities()
        camera = sky_camera(entities)
        low, high = bsp.area_bounds(bsp.leaf_at(camera).area)
        self.assertTrue(all(low[k] <= camera[k] <= high[k] for k in range(3)))
        for spawn in spawn_spots(entities):
            self.assertFalse(all(low[k] <= spawn["origin"][k] <= high[k] for k in range(3)))


if __name__ == "__main__":
    unittest.main()
