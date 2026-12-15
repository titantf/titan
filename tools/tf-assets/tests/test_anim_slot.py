"""The stand pose a weapon is held in (items_game's anim_slot), in the catalog."""

import unittest

from item_catalog import anim_slot, build

TOKENS = {"tf_gl": "Grenade Launcher", "tf_sticky": "Stickybomb Launcher", "tf_watch": "Invis Watch",
          "tf_targe": "Chargin' Targe", "tf_katana": "Half-Zatoichi", "tf_shotgun": "Shotgun",
          "tf_bat": "Bat"}


def weapon(token, slot, classes, **more):
    return {"item_name": f"#{token}", "item_slot": slot, "used_by_classes": classes,
            "model_world": f"models/weapons/w_models/{token}.mdl", **more}


SCHEMA = {
    "prefabs": {
        "launcher": {"item_class": "tf_weapon_grenadelauncher", "anim_slot": "secondary"},
        "all_class_melee": {"item_slot": "melee", "anim_slot": "MELEE_ALLCLASS"},
    },
    "items": {
        "0": weapon("tf_bat", "melee", {"scout": "1"}, anim_slot="melee"),
        "19": weapon("tf_gl", "primary", {"demoman": "1"}, prefab="launcher"),
        "20": weapon("tf_sticky", "secondary", {"demoman": "1"}, anim_slot="primary"),
        "30": weapon("tf_watch", "pda2", {"spy": "1"}, anim_slot="FORCE_NOT_USED"),
        "131": weapon("tf_targe", "secondary", {"demoman": "1"}, item_class="tf_wearable_demoshield",
                      anim_slot="FORCE_NOT_USED"),
        "357": weapon("tf_katana", "melee", {"demoman": "1", "soldier": "1"}, prefab="all_class_melee",
                      anim_slot=""),
        "9": weapon("tf_shotgun", "secondary", {"engineer": "primary", "soldier": "1"}, anim_slot="Secondary"),
    },
}


class AnimSlotTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalog = build(SCHEMA, TOKENS)

    def entry(self, class_id, defindex):
        return self.catalog.classes[class_id][defindex]

    def test_a_held_weapon_names_the_pose_it_is_held_in_when_not_its_slot(self):
        # The Demoman's Grenade Launcher (from its prefab) and Stickybomb
        # Launcher take each other's stand poses, as in TF2.
        self.assertEqual(self.entry("demoman", "19")["a"], "secondary")
        self.assertEqual(self.entry("demoman", "20")["a"], "primary")
        self.assertNotIn("w", self.entry("demoman", "20"))

    def test_the_same_slot_or_no_anim_slot_writes_nothing(self):
        self.assertEqual(self.entry("scout", "0"), {"n": "Bat", "s": "melee", "m": "weapons/w_models/tf_bat"})
        # An empty anim_slot on the item wins over its prefab's, so the item slot stands.
        self.assertNotIn("a", self.entry("soldier", "357"))

    def test_the_anim_slot_is_per_class_against_the_slot_that_class_uses(self):
        self.assertNotIn("a", self.entry("soldier", "9"))
        self.assertEqual(self.entry("engineer", "9")["a"], "secondary")

    def test_a_weapon_tf2_never_holds_is_worn(self):
        self.assertEqual(self.entry("spy", "30")["w"], 1)
        self.assertNotIn("a", self.entry("spy", "30"))
        self.assertEqual(self.entry("demoman", "131")["w"], 1)

    def test_anim_slot_reads_lower_case_and_empty_as_none(self):
        self.assertEqual(anim_slot({"anim_slot": " ITEM1 "}), "item1")
        self.assertIsNone(anim_slot({"anim_slot": ""}))
        self.assertIsNone(anim_slot({}))


if __name__ == "__main__":
    unittest.main()
