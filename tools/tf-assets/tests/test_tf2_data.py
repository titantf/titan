"""Tests of the TF2 item data job (tf2_data.py and its readers), on made-up
files: no game, no network."""

import contextlib
import io
import struct
import unittest

import tf2_data
import wiki_pictures
from live_models import settle_models
from proto_defs import message, read_proto_defs
from skin_data import build_skins
from taunts_effects import build_taunts, build_unusuals


def varint(value):
    out = bytearray()
    while value > 0x7F:
        out.append(value & 0x7F | 0x80)
        value >>= 7
    out.append(value)
    return bytes(out)


def pb(*fields):
    """A protobuf message of (field number, whole number or bytes)."""
    out = b""
    for number, value in fields:
        if isinstance(value, int):
            out += varint(number << 3) + varint(value)
        else:
            out += varint(number << 3 | 2) + varint(len(value)) + value
    return out


def ref(index, kind):
    return pb((1, index), (2, kind))


def weapon(index, defindex, wears=5):
    return pb((1, pb((1, index))), (2, defindex), *[(4, b"")] * wears)


def item(index, allowed=None):
    return pb((1, ref(index, 8)), *([] if allowed is None else [(5, pb((2, allowed)))]))


def kit(index, *fields, prefab=None):
    header = pb((1, index), *([] if prefab is None else [(3, ref(prefab, 9))]))
    return pb((1, header), (2, f"9_{index}_field {{ field_number: 2 }}".encode()), *fields)


def vpd(kinds):
    out = b""
    for kind, found in kinds.items():
        out += struct.pack("<II", kind, len(found))
        for data in found:
            out += struct.pack("<I", len(data)) + data
    return out


DEFS = vpd(
    {
        8: [weapon(1, 200), weapon(2, 205), weapon(3, 15000), weapon(4, 15001)],
        9: [
            kit(7, (5, item(3)), (5, item(4))),
            kit(102, (6, item(1)), (14, item(2)), (15, item(1))),
            kit(103, (6, item(1)), (15, item(1, allowed=0)), prefab=102),
            kit(104, (6, item(1)), (15, item(1))),
        ],
    }
)
TOKENS = {
    "gun": "Test Gun",
    "launcher": "Test Launcher",
    "low": "Civilian",
    "high": "Elite",
    "dance": "Taunt: The Test Dance",
    "solo": "Taunt: Solo",
    "attrib_particle6": "Test Sparks",
    "attrib_particle7": "Particle 7",
    "attrib_particle3001": "Test Show",
    "attrib_particle3002": "Test Show",
    "attrib_particle701": "Test Hot",
    "attrib_particle4": "Not Unusual",
}
NAMES = {f"9_{index}_field {{ field_number: 2 }}": name for index, name in ((7, "Old"), (102, "New"), (103, "Next"), (104, "104: (Unused) No"))}
SCHEMA = {
    "rarities": {"common": {"loc_key": "low"}, "ancient": {"loc_key": "#high"}},
    "item_collections": {
        "one": {"items": {"common": {"Old Gun": "1", "paintkit 102": "1"}, "ancient": {"old launcher": "1"}}},
        "all": {"items": {"one dummy": "1"}},
    },
    "prefabs": {"kit": {"tool": {"type": "paintkit"}}, "taunt": {"item_slot": "taunt"}},
    "items": {
        "200": {"name": "gun", "item_name": "#Gun"},
        "205": {"name": "launcher", "item_name": "#Launcher"},
        "15000": {"name": "old gun", "item_name": "#gun", "static_attrs": {"paintkit_proto_def_index": "7"}},
        "15001": {"name": "old launcher", "item_name": "#launcher", "static_attrs": {"paintkit_proto_def_index": "7"}},
        "16102": {"name": "Paintkit 102", "prefab": "kit", "static_attrs": {"paintkit_proto_def_index": "102"}},
        "16103": {"name": "Paintkit 103", "prefab": "kit", "static_attrs": {"paintkit_proto_def_index": "103"}},
        "1100": {"prefab": "taunt", "item_name": "#dance", "image_inventory": "Backpack\\dance"},
        "1101": {"prefab": "taunt", "item_name": "#solo", "used_by_classes": {"spy": "1"}},
        "1102": {"prefab": "taunt", "item_name": "#nobody_named_it"},
    },
    "attribute_controlled_attached_particles": {
        "other_particles": {"4": {"system": "community"}},
        "cosmetic_unusual_effects": {
            "6": {"system": "sparks"},
            "7": {"system": "placeholder"},
            "8": {"system": "unnamed"},
        },
        "taunt_unusual_effects": {
            "3001": {"system": "show_teamcolor_red"},
            "3002": {"system": "show_teamcolor_blue"},
        },
        "weapon_unusual_effects": {"701": {"system": "weapon_hot"}},
    },
}


class ProtoDefsTest(unittest.TestCase):
    def test_reads_numbers_text_and_repeated_fields(self):
        self.assertEqual(message(pb((1, 300), (2, b"a"), (2, b"b"))), {1: [300], 2: [b"a", b"b"]})
        self.assertEqual({kind: len(found) for kind, found in read_proto_defs(DEFS).items()}, {8: 4, 9: 4})

    def test_a_cut_off_file_is_an_error(self):
        for size in (len(DEFS) - 1, 10):
            with self.assertRaises(ValueError):
                read_proto_defs(DEFS[:size])


class SkinsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.file, cls.report = build_skins(SCHEMA, TOKENS, read_proto_defs(DEFS), NAMES)

    def test_a_war_paint(self):
        self.assertEqual(
            self.file["skins"]["102"],
            {
                "grade": "civilian",
                "name": "New",
                "picture": None,
                "warPaint": 16102,
                "weapons": [200, 205],
                "wears": [1, 2, 3, 4, 5],
            },
        )

    def test_a_kit_takes_over_weapons_and_can_refuse_one(self):
        self.assertEqual(self.file["skins"]["103"]["weapons"], [205])
        self.assertIsNone(self.file["skins"]["103"]["grade"])

    def test_older_skins_become_their_normal_weapon(self):
        self.assertEqual(self.file["legacy"], {"15000": {"skin": 7, "weapon": 200}, "15001": {"skin": 7, "weapon": 205}})
        old = self.file["skins"]["7"]
        self.assertEqual((old["weapons"], "warPaint" in old), ([200, 205], False))
        # Civilian on one weapon and Elite on the other.
        self.assertIsNone(old["grade"])

    def test_a_kit_no_item_uses_is_left_out(self):
        self.assertEqual(list(self.file["skins"]), ["7", "102", "103"])
        self.assertEqual(self.report["left out"], [104])


class TauntsAndEffectsTest(unittest.TestCase):
    def test_taunts_with_their_classes(self):
        taunts, total = build_taunts(SCHEMA, TOKENS)
        self.assertEqual((total, list(taunts["items"])), (3, ["1100", "1101"]))
        dance = taunts["items"]["1100"]
        self.assertEqual((len(dance["classes"]), dance["picture"]), (9, "backpack/dance"))
        self.assertEqual(taunts["items"]["1101"], {"classes": ["spy"], "name": "Taunt: Solo", "picture": None})

    def test_the_classes_with_a_prop(self):
        prop = "models/player/items/taunts/banjo.mdl"
        item = {"item_name": "#solo", "item_slot": "taunt", "used_by_classes": {"demoman": "1", "spy": "1", "scout": "1"}}

        def props(per_class):
            taunt = {"custom_taunt_prop_per_class": per_class}
            taunts, _ = build_taunts({"items": {"1": {**item, "taunt": taunt}}}, TOKENS)
            return taunts["items"]["1"].get("props")

        self.assertEqual(props({"scout": prop, "demo": prop, "heavy": prop}), ["scout", "demoman"])
        self.assertIsNone(props({}))

    def test_only_named_effects_once_per_team_pair(self):
        unusuals, report = build_unusuals(SCHEMA, TOKENS)
        self.assertEqual(
            unusuals, {"hat": {"6": "Test Sparks"}, "taunt": {"3001": "Test Show"}, "weapon": {"701": "Test Hot"}, "v": 1}
        )
        self.assertEqual(report["hat"]["in the game files"], 3)

    def test_floors(self):
        counts = {"skins": 100, "taunts": 100, "hat": 299, "taunt": 180, "weapon": 4}
        self.assertEqual(tf2_data.too_few(counts), ["hat: 299, at least 300 expected"])


class LiveModelsTest(unittest.TestCase):
    def test_new_and_known_items_without_their_model(self):
        classes = {
            "spy": {
                "1": {"n": "Known", "s": "cosmetic", "m": "renamed"},
                "2": {"n": "New", "s": "cosmetic", "m": "new"},
                "3": {"n": "Still new", "s": "cosmetic", "m": "newer"},
                "4": {"n": "Converted", "s": "cosmetic", "m": "ready"},
            }
        }
        live = {"spy": {"1": {"n": "Known", "s": "cosmetic", "m": "old"}, "3": {"n": "Still new", "s": "cosmetic", "nm": 1}}}
        answer = settle_models(classes, live, lambda models: [model for model in models if model == "ready"])
        self.assertEqual(answer, (4, 3, ["2", "3"]))
        spy = classes["spy"]
        self.assertEqual(spy["1"]["m"], "old")
        self.assertEqual(spy["2"], {"n": "New", "s": "cosmetic", "nm": 1})
        self.assertEqual(spy["4"]["m"], "ready")

    def test_a_weapon_that_only_misses_its_lights_is_not_marked(self):
        classes = {
            "spy": {
                "1": {"n": "Known", "s": "melee", "m": "knife", "l": "lights"},
                "2": {"n": "New", "s": "melee", "m": "ready", "l": "lights"},
                "3": {"n": "Newer", "s": "melee", "m": "new", "l": "lights"},
            }
        }
        live = {"spy": {"1": {"n": "Known", "s": "melee", "m": "knife"}}}
        answer = settle_models(classes, live, lambda models: [model for model in models if model == "ready"])
        self.assertEqual(answer, (3, 2, ["3"]))
        self.assertEqual(
            classes["spy"],
            {
                "1": {"n": "Known", "s": "melee", "m": "knife"},
                "2": {"n": "New", "s": "melee", "m": "ready"},
                "3": {"n": "Newer", "s": "melee", "nm": 1},
            },
        )


class PicturesTest(unittest.TestCase):
    def test_the_address_of_a_wiki_file(self):
        self.assertEqual(
            wiki_pictures.file_url("Backpack Night Owl Mk.II War Paint Field-Tested.png"),
            "https://wiki.teamfortress.com/w/images/d/d5/Backpack_Night_Owl_Mk.II_War_Paint_Field-Tested.png",
        )

    def test_finds_stores_and_does_not_ask_twice(self):
        skins = {
            "7": {"name": "Old", "picture": None, "weapons": [200, 205]},
            "102": {"name": "New", "picture": None, "warPaint": 16102, "weapons": [200]},
        }
        wanted = wiki_pictures.wanted_skins(skins, {"200": "The Test Gun", "205": "Test Launcher"})
        self.assertEqual(list(wanted), ["skins/7/200", "skins/7/205", "skins/102/war-paint"])
        asked, waits = [], []

        def fetch(url):
            asked.append(url)
            return wiki_pictures.PNG if "Old_Test_Gun_Factory_New" in url else None

        have = {"skins/102/war-paint": "kept"}
        urls = wiki_pictures.collect(wanted, have, fetch, lambda path, _data: f"at/{path}", waits.append)
        self.assertEqual(urls, {"skins/102/war-paint": "kept", "skins/7/200": "at/skins/7/200"})
        self.assertEqual((len(asked), len(waits)), (2 + 5, 2 + 5))
        wiki_pictures.set_skin_pictures(skins, urls)
        self.assertEqual(skins["7"]["pictures"], {"200": "at/skins/7/200"})
        self.assertEqual((skins["7"]["picture"], skins["102"]["picture"]), ("at/skins/7/200", "kept"))

    def test_icon_names(self):
        self.assertEqual(wiki_pictures.icon_files("Taunt: The Dance")[0], "Item icon The Dance.png")
        self.assertIn("Item icon Dance.png", wiki_pictures.icon_files("Taunt: The Dance"))
        self.assertIn("Item icon Meet the Medic (taunt).png", wiki_pictures.icon_files("Taunt: The Meet the Medic"))
        self.assertNotIn("Item icon Hat (taunt).png", wiki_pictures.icon_files("The Hat"))


class CommandTest(unittest.TestCase):
    def test_the_download_list(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            tf2_data.main(["files"])
        self.assertIn("tf/scripts/protodefs/proto_defs.vpd\n", out.getvalue())
        self.assertEqual(len(tf2_data.DATA_FILES), 14)


if __name__ == "__main__":
    unittest.main()
