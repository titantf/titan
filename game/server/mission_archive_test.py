#!/usr/bin/env python3
"""mission_archive.py on a small archive (titantf/titan#805): python3 game/server/mission_archive_test.py"""
import os
import tempfile
import unittest

import mission_archive

HERE = os.path.dirname(os.path.abspath(__file__))
TABLE = os.path.join(HERE, "..", "custom", "mvm", "mission-fixes.txt")
ITEMS = os.path.join(HERE, "..", "custom", "mvm", "item-names.txt")


class ArchiveTest(unittest.TestCase):
    def test_sets_copies_aside_and_fixes_the_rest(self):
        with tempfile.TemporaryDirectory() as top:
            repo, archive = os.path.join(top, "repo"), os.path.join(top, "population")
            os.makedirs(repo)
            os.makedirs(archive)
            table = os.path.join(top, "fixes.txt")

            def put(folder, name, text):
                with open(os.path.join(folder, name), "w", encoding="latin-1", newline="") as f:
                    f.write(text)

            put(repo, "mvm_a_int_one.pop", "new")
            put(archive, "mvm_a_Int_One.pop", "old")
            put(archive, "mvm_a_adv_two.pop", 'ClassIcon  Old_Icon\r\nX "a/lost.wav" // old_icon\r\nold_icon_giant\r\nM models\\a\\b.mdl // c\\d.mdl\r\n')
            put(top, "fixes.txt", "// note\nmvm_a_adv_two\tclassicon old_icon\tClassIcon new_icon\n*\ta/lost.wav\t-\n")
            put(top, "item-names.txt", "milkman\tThe Milkman\n")
            for _ in range(2):  # a second run changes nothing
                mission_archive.main(archive, table, repo)
                self.assertEqual(os.listdir(archive), ["mvm_a_adv_two.pop"])
                self.assertEqual(os.listdir(archive + ".replaced"), ["mvm_a_Int_One.pop"])
                with open(os.path.join(archive, "mvm_a_adv_two.pop"), encoding="latin-1", newline="") as f:
                    lines = f.read().split("\r\n")
                self.assertEqual(lines[0], "ClassIcon new_icon")
                self.assertTrue(lines[1].startswith("//") and "a/lost.wav" in lines[1])
                self.assertEqual(lines[2], "old_icon_giant")
                self.assertEqual(lines[3], "M models/a/b.mdl // c\\d.mdl")

    def test_a_row_for_one_line(self):
        with tempfile.TemporaryDirectory() as top:
            table = os.path.join(top, "fixes.txt")
            with open(table, "w", encoding="utf-8") as f:
                f.write("mvm_a:2\tWaitForAllDead w2\t-\n")
            fixes = mission_archive.load(table)["mvm_a"]
        wait = "\tWaitForAllDead\tw2\r"
        fixed = mission_archive.fix("\n".join([wait] * 3), fixes).split("\n")
        self.assertEqual([fixed[0], fixed[2]], [wait, wait])
        self.assertTrue(fixed[1].startswith("//") and fixed[1].endswith("\r"))
        self.assertEqual(mission_archive.fix("\n".join(fixed), fixes), "\n".join(fixed))

    def test_item_names(self):
        items = {"milkman": "The Milkman", "minigun": "TF_WEAPON_MINIGUN"}
        text = '\tItem "MilkMan" // Item "Milkman"\r\n\t"ItemName"\tMinigun\r\nName "Milkman"\r\nItem "The Milkman"\r\n'
        fixed = '\tItem "The Milkman" // Item "Milkman"\r\n\t"ItemName"\t"TF_WEAPON_MINIGUN"\r\nName "Milkman"\r\nItem "The Milkman"\r\n'
        self.assertEqual(mission_archive.fix(text, [], items), fixed)
        self.assertEqual(mission_archive.fix(fixed, [], items), fixed)
        own = 'CustomWeapon\n{\n\t"Minigun"\n}\nItem Minigun\n'
        self.assertEqual(mission_archive.fix(own, [], items), own)

    def test_the_shipped_tables_read(self):
        self.assertGreater(len(mission_archive.load(TABLE)), 10)
        items = mission_archive.load_items(ITEMS)
        self.assertGreater(len(items), 200)
        self.assertEqual([name for name in items.values() if name.lower() in items], [])


if __name__ == "__main__":
    unittest.main()
