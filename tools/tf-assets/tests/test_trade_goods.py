"""Tests of the trade goods extraction, on the small schema in fixtures/."""

import json
import os
import tempfile
import unittest

from trade_goods import Localizer, display_name, extract, icon_paths, main, resolve
from vdf import decode_text, parse_vdf

FIXTURES = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "fixtures")


def read_fixture(name):
    with open(os.path.join(FIXTURES, name), "rb") as handle:
        return parse_vdf(decode_text(handle.read()))


class ParseTest(unittest.TestCase):
    def test_reads_utf16_text_comments_escapes_and_conditions(self):
        tokens = read_fixture("tf_english.txt")["lang"]["Tokens"]
        self.assertEqual(tokens["TF_MvM_Ticket"], "Tour of Duty Ticket")
        self.assertEqual(tokens["TF_Quoted"], 'Say "hi"')
        items = read_fixture("items_game.txt")["items_game"]["items"]
        # The platform condition after the value is not part of it.
        self.assertEqual(items["5046"]["item_name"], "#TF_Paint_TeamSpirit")

    def test_merges_repeated_blocks(self):
        items = read_fixture("items_game.txt")["items_game"]["items"]
        self.assertIn("5000", items)
        self.assertIn("5001", items)

    def test_resolves_prefabs_in_order_then_own_keys(self):
        schema = read_fixture("items_game.txt")["items_game"]
        paint = resolve(schema["items"]["5046"], schema["prefabs"])
        self.assertEqual(paint["item_class"], "tool")
        self.assertEqual(paint["item_type_name"], "#TF_PaintCan")
        self.assertEqual(paint["tool"], {"type": "paint_can"})


class ExtractTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.goods = extract(read_fixture("items_game.txt"), read_fixture("tf_english.txt"))

    def test_keys_metal_crates_and_tools(self):
        good = self.goods
        self.assertEqual(
            good["5021"],
            {
                "craftClass": "tool",
                "icon": "backpack/player/items/crafting/key",
                "itemClass": "tool",
                "kind": "key",
                "name": "Mann Co. Supply Crate Key",
                "toolType": "decoder_ring",
                "tradable": True,
                "type": "Tool",
            },
        )
        self.assertEqual(
            [(good[key]["name"], good[key]["kind"], good[key]["craftClass"]) for key in ("5000", "5001", "5002")],
            [
                ("Scrap Metal", "metal", "craft_bar"),
                ("Reclaimed Metal", "metal", "craft_bar"),
                ("Refined Metal", "metal", "craft_bar"),
            ],
        )
        self.assertEqual(good["5020"]["name"], "Name Tag")
        self.assertEqual((good["5046"]["name"], good["5046"]["toolType"]), ("Team Spirit", "paint_can"))
        self.assertEqual((good["725"]["name"], good["725"]["kind"]), ("Tour of Duty Ticket", "tool"))

    def test_a_line_break_or_colour_code_in_a_name_becomes_one_space(self):
        texts = Localizer({"lang": {"Tokens": {"Two": "First line\n Second line", "Coloured": "\x03Gift\x01"}}})
        names = [display_name({"item_name": token}, texts, lambda _: "") for token in ("#Two", "#Coloured")]
        self.assertEqual(names, ["First line Second line", "Gift"])

    def test_crates_carry_their_series(self):
        crate = self.goods["5068"]
        self.assertEqual(crate["name"], "Salvaged Mann Co. Supply Crate Series #30")
        self.assertEqual((crate["kind"], crate["series"], crate["type"]), ("crate", 30, "Supply Crate"))

    def test_untradable_goods_are_marked(self):
        self.assertFalse(self.goods["5057"]["tradable"])
        self.assertTrue(self.goods["5021"]["tradable"])

    def test_tools_for_one_item_and_killstreak_tiers_are_named_as_in_game(self):
        self.assertEqual(self.goods["5661"]["name"], "Pomson 6000 Strangifier")
        self.assertEqual(self.goods["5726"]["name"], "Killstreak Rocket Launcher Kit")
        self.assertEqual(self.goods["6526"]["name"], "Professional Killstreak Kit")

    def test_leaves_out_equipment_unnamed_items_war_paints_and_collections(self):
        for key in ("18", "205", "588", "9999", "9536", "5813"):
            self.assertNotIn(key, self.goods)

    def test_defindexes_ascend(self):
        keys = [int(key) for key in self.goods]
        self.assertEqual(keys, sorted(keys))

    def test_icons_of_tradable_goods_once_each(self):
        icons = icon_paths(self.goods)
        self.assertEqual(icons, sorted(set(icons)))
        self.assertIn("backpack/player/items/crafting/key", icons)
        self.assertNotIn("backpack/player/items/crafting/key_winter", icons)


class MainTest(unittest.TestCase):
    def test_writes_the_goods_file_and_the_icon_list(self):
        with tempfile.TemporaryDirectory() as game, tempfile.TemporaryDirectory() as out:
            for name, folder in (("items_game.txt", "scripts/items"), ("tf_english.txt", "resource")):
                os.makedirs(os.path.join(game, folder), exist_ok=True)
                with open(os.path.join(FIXTURES, name), "rb") as source:
                    data = source.read()
                with open(os.path.join(game, folder, name), "wb") as target:
                    target.write(data)
            icons = os.path.join(out, "icons-goods.txt")
            main(["--game", game, "--out", out, "--icons", icons])
            with open(os.path.join(out, "trade-goods.json"), encoding="utf-8") as handle:
                written = json.load(handle)
            with open(icons, encoding="utf-8") as handle:
                listed = handle.read().splitlines()
        self.assertEqual(written["items"]["5021"]["name"], "Mann Co. Supply Crate Key")
        self.assertEqual(listed, icon_paths(written["items"]))


if __name__ == "__main__":
    unittest.main()
