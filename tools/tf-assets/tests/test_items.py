"""Tests of the item catalog and the lists (items.py), on the small TF2 install
in fixtures/game."""

import contextlib
import io
import json
import os
import tempfile
import unittest

import items
from item_catalog import build, effect_names, model_key, ordered_keys, schema_number
from item_lists import all_lists, common_lists, resolve_picks, starter_lines, starter_lists, weapon_lists
from vdf import parse_vdf

GAME = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "fixtures", "game")
SOLDIER_HATS = ("126", "143", "166", "378", "584", "1000", "30000")


def quiet(call, *args):
    """(what call answers, what it wrote to stderr); what it printed is dropped."""
    errors = io.StringIO()
    with contextlib.redirect_stderr(errors), contextlib.redirect_stdout(io.StringIO()):
        answer = call(*args)
    return answer, errors.getvalue()


class ReadingTest(unittest.TestCase):
    def test_items_game_keeps_backslashes_and_tokens_unescape(self):
        text = '"a" { "path" "models\\player\\hat.mdl" "say" "\\"hi\\"" }'
        self.assertEqual(parse_vdf(text, escapes=False)["a"]["path"], "models\\player\\hat.mdl")
        self.assertEqual(parse_vdf(text)["a"]["say"], '"hi"')

    def test_keys_come_in_the_order_the_stage_reads_them(self):
        self.assertEqual(ordered_keys({"b": 1, "10": 1, "2": 1, "007": 1, "a": 1}), ["2", "10", "b", "007", "a"])

    def test_schema_numbers_read_as_javascript_reads_them(self):
        cases = {
            "1": 1,
            " 2 ": 2,
            "": 0,
            "1.5": 1.5,
            "0x10": 16,
            "1e2": 100,
            "-0": 0,
            "abc": None,
            "Infinity": None,
            "0x1_0": None,
            "1_0": None,
            "0x": None,
            "0x" + "f" * 300: None,
        }
        self.assertEqual(json.dumps([schema_number("1e21"), schema_number("2"), schema_number(".5")]), "[1e+21, 2, 0.5]")
        for value, number in cases.items():
            with self.subTest(value=value):
                self.assertEqual(schema_number(value), number)

    def test_model_keys(self):
        self.assertEqual(model_key("Models\\Player\\Hat.MDL "), "player/hat")
        self.assertIsNone(model_key("materials/hat.vmt"))
        self.assertIsNone(model_key(""))


class CatalogTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.schema, cls.tokens = items.read_schema(GAME)
        cls.resolved = {}
        cls.catalog = build(cls.schema, cls.tokens, cls.resolved)
        cls.soldier = cls.catalog.classes["soldier"]

    def test_held_weapons_use_the_world_model_and_drop_first_person_ones(self):
        self.assertEqual(self.soldier["18"]["m"], "weapons/w_models/w_rocketlauncher")
        self.assertEqual(self.soldier["6"]["m"], "weapons/c_models/c_shovel/c_shovel")
        self.assertEqual(self.soldier["10"], {"n": "Shotgun", "s": "secondary", "i": "backpack/weapons/w_models/w_shotgun"})

    def test_worn_weapons_proper_names_and_classes(self):
        self.assertEqual(
            self.soldier["133"],
            {
                "n": "Gunboats",
                "s": "secondary",
                "m": "weapons/c_models/c_rocketboots_soldier",
                "i": "backpack/weapons/c_models/c_rocketboots_soldier",
                "b": {"shoes_socks": 1},
                "w": 1,
            },
        )
        train = self.catalog.classes["demoman"]["154"]
        self.assertEqual(train["n"], "The Pain Train")
        self.assertEqual(train["m"], "weapons/c_models/c_paintrain/c_paintrain")
        self.assertEqual(train["i"], "backpack/weapons/c_models/c_paintrain/c_paintrain")
        self.assertNotIn("154", self.catalog.classes["scout"])

    def test_cosmetics_per_class_models_and_styles(self):
        self.assertEqual(self.catalog.classes["scout"]["584"]["m"], "player/items/scout/gibus_scout")
        self.assertEqual(self.catalog.classes["demoman"]["584"]["m"], "player/items/all_class/ghostly_gibus_demo")
        self.assertEqual(
            self.soldier["378"],
            {
                "n": "Team Captain",
                "s": "cosmetic",
                "m": "player/items/soldier/soldier_captain",
                "i": "backpack/player/items/soldier/soldier_captain",
                "b": {"hat": 1},
                "st": {"1": {"m": "player/items/soldier/soldier_captain_s2", "b": {"grenades": 1}}},
            },
        )

    def test_what_is_left_out(self):
        # No model (7000), no name (9999), a slot no class equips (200).
        for defindex in ("7000", "9999", "200"):
            self.assertNotIn(defindex, self.soldier)
        self.assertEqual(list(self.soldier), ["6", "10", "18", "126", "133", "143", "154", "166", "378", "584", "1000", "30000"])

    def test_class_file_and_effects(self):
        heavy = self.catalog.class_file("heavy")
        self.assertEqual(list(heavy), ["class", "items", "stock", "v"])
        self.assertEqual(heavy["stock"], {"melee": 5, "primary": 15, "secondary": 11})
        self.assertEqual(list(heavy["items"]), ["126", "143", "166", "584"])
        self.assertEqual(effect_names(self.tokens), {"4": "Community Sparkle", "13": "Burning Flames", "701": "Hot"})

    def test_all_and_weapon_lists(self):
        models, icons = all_lists(self.catalog)
        self.assertEqual(len(models), len(set(models)))
        self.assertIn("player/items/soldier/soldier_captain_s2", models)
        self.assertEqual(models, sorted(models))
        self.assertEqual(icons, sorted(self.catalog.icons))
        weapons, weapon_icons = weapon_lists(self.catalog)
        self.assertEqual(
            weapons,
            [
                "weapons/c_models/c_paintrain/c_paintrain",
                "weapons/c_models/c_rocketboots_soldier",
                "weapons/c_models/c_shovel/c_shovel",
                "weapons/w_models/w_rocketlauncher",
            ],
        )
        self.assertIn("backpack/weapons/w_models/w_shotgun", weapon_icons)

    def test_common_cosmetics_rank_and_budget(self):
        models, icons = common_lists(self.schema, self.catalog, self.resolved, 100)
        # Badge, then crate items (Bill's Hat, the Gibus through a nested list),
        # then by age, workshop items, Halloween last; Valve's Earbuds left out.
        self.assertEqual(models[:2], ["player/items/mvm_loot/all_class/mvm_badge", "player/items/all_class/bills_hat"])
        self.assertEqual(len(models), 2 + 9 + 3)
        self.assertEqual(
            models[-3:],
            [
                "player/items/soldier/soldier_captain",
                "workshop/player/items/soldier/workshop_hat/workshop_hat",
                "player/items/soldier/spooky_hat",
            ],
        )
        self.assertNotIn("player/items/all_class/earbuds", models)
        self.assertEqual(icons[0], "backpack/player/items/mvm_loot/all_class/mvm_badge")
        # Whole items only: the Gibus's nine models do not fit in three.
        self.assertEqual(common_lists(self.schema, self.catalog, self.resolved, 3)[0], models[:2])

    def test_starter_picks(self):
        picks = list(starter_lines("# comment\nSoldier: Pain Train\ndemoman: the pain train # same item\nscout: Nope\n"))
        self.assertEqual(picks, [("soldier", "Pain Train"), ("demoman", "the pain train"), ("scout", "Nope")])
        named, errors = quiet(resolve_picks, self.catalog, picks)
        self.assertEqual(named, {"soldier": {"Pain Train": 154}, "demoman": {"the pain train": 154}})
        self.assertIn('no "Nope" for scout', errors)
        (models, icons), errors = quiet(starter_lists, self.catalog, named)
        self.assertEqual(
            models,
            [
                "weapons/c_models/c_paintrain/c_paintrain",
                "weapons/c_models/c_shovel/c_shovel",
                "weapons/w_models/w_rocketlauncher",
            ],
        )
        self.assertIn("backpack/weapons/w_models/w_shotgun", icons)
        # The fixture has only the soldier's stock weapons.
        self.assertIn("starter: scout has no item 0", errors)


class MainTest(unittest.TestCase):
    def test_writes_the_catalog_and_the_lists(self):
        with tempfile.TemporaryDirectory() as folder:
            starter = os.path.join(folder, "starter.txt")
            with open(starter, "w", encoding="utf-8") as handle:
                handle.write("soldier: Team Captain\n")
            out, lists = os.path.join(folder, "assets"), os.path.join(folder, "lists")
            _, errors = quiet(
                items.main, ["--game", GAME, "--out", out, "--lists", lists, "--starter", starter, "--common", "100"]
            )
            self.assertNotIn("soldier", errors)
            with open(os.path.join(out, "items-soldier.json"), encoding="utf-8") as handle:
                text = handle.read()
            self.assertTrue(text.startswith('{"class":"soldier","items":{"6":{"n":"Shovel","s":"melee",'))
            self.assertFalse(text.endswith("\n"))
            self.assertEqual(json.loads(text)["stock"], {"melee": 6, "primary": 18, "secondary": 10})
            with open(os.path.join(out, "effects.json"), encoding="utf-8") as handle:
                self.assertEqual(handle.read(), '{"4":"Community Sparkle","13":"Burning Flames","701":"Hot"}')
            for name in ("all", "weapons", "common", "starter"):
                for kind in ("models", "icons"):
                    self.assertTrue(os.path.exists(os.path.join(lists, f"{kind}-{name}.txt")))
            with open(os.path.join(lists, "models-starter.txt"), encoding="utf-8") as handle:
                self.assertIn("player/items/soldier/soldier_captain\n", handle.read())
            with open(os.path.join(lists, "starter-items.json"), encoding="utf-8") as handle:
                self.assertEqual(json.load(handle), {"soldier": {"Team Captain": 378}})


if __name__ == "__main__":
    unittest.main()
