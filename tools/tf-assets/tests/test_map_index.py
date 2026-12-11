import json
import os
import struct
import tempfile
import unittest

from map_index import INDEX_FIELDS, build_index, glb_stats, read_manifest, write_json, written_for


def write_glb(path, gltf):
    text = json.dumps(gltf).encode("utf-8")
    text += b" " * (-len(text) % 4)
    with open(path, "wb") as handle:
        handle.write(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(text)))
        handle.write(struct.pack("<I4s", len(text), b"JSON"))
        handle.write(text)


def record(ident, **extra):
    base = {key: None for key in INDEX_FIELDS}
    base.update(id=ident, name=ident.title(), file=f"{ident}.glb", inputs="abc", bytes=1, spots=[])
    base.update(extra)
    return base


class GlbStatsTest(unittest.TestCase):
    def test_triangles_with_instances_and_children(self):
        gltf = {
            "accessors": [{"count": 36}, {"count": 9}, {"count": 4}, {"count": 6}],
            "meshes": [
                {"primitives": [{"indices": 0, "attributes": {"POSITION": 1}}]},
                {"primitives": [{"attributes": {"POSITION": 1}}, {"mode": 1, "attributes": {"POSITION": 3}}]},
            ],
            "nodes": [
                {"children": [1]},
                {"mesh": 0, "extensions": {"EXT_mesh_gpu_instancing": {"attributes": {"TRANSLATION": 2}}}},
                {"mesh": 1},
                {"mesh": 1},
            ],
            "scenes": [{"nodes": [0, 2]}],
            "textures": [{}, {}],
        }
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "m.glb")
            write_glb(path, gltf)
            # 12 triangles drawn 4 times, plus 3 once (node 3 is in no scene).
            self.assertEqual(glb_stats(path), {"textures": 2, "triangles": 51})

    def test_not_a_glb(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "m.glb")
            with open(path, "wb") as handle:
                handle.write(b"nope" + bytes(16))
            with self.assertRaises(ValueError):
                glb_stats(path)


class IndexTest(unittest.TestCase):
    def test_list_order_missing_files_left_out_and_only_contract_fields(self):
        with tempfile.TemporaryDirectory() as folder:
            for ident in ("cp_well", "ctf_2fort", "old_map"):
                open(os.path.join(folder, f"{ident}.glb"), "wb").close()
            records = {
                "old_map": record("old_map"),
                "cp_well": record("cp_well"),
                "ctf_2fort": record("ctf_2fort", seconds=12.5),
                "gone": record("gone"),
            }
            index = build_index(records, ["ctf_2fort", "cp_well"], folder)
            self.assertEqual(index["version"], 1)
            self.assertEqual([m["id"] for m in index["maps"]], ["ctf_2fort", "cp_well", "old_map"])
            self.assertEqual(list(index["maps"][0]), list(INDEX_FIELDS))

    def test_written_for_the_same_inputs(self):
        with tempfile.TemporaryDirectory() as folder:
            entry = record("ctf_2fort")
            self.assertFalse(written_for(entry, "abc", folder))
            open(os.path.join(folder, "ctf_2fort.glb"), "wb").close()
            self.assertTrue(written_for(entry, "abc", folder))
            self.assertFalse(written_for(entry, "other", folder))
            self.assertFalse(written_for(None, "abc", folder))

    def test_manifest_round_trip_and_bad_files(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "manifest.json")
            self.assertEqual(read_manifest(path), {"failed": {}, "maps": {}})
            write_json(path, {"failed": {"a": "why"}, "maps": {"b": record("b")}})
            self.assertEqual(read_manifest(path)["failed"], {"a": "why"})
            self.assertFalse(os.path.exists(path + ".tmp"))
            with open(path, "w", encoding="utf-8") as handle:
                handle.write("[1, 2")
            self.assertEqual(read_manifest(path), {"failed": {}, "maps": {}})


if __name__ == "__main__":
    unittest.main()
