"""spell_fx.py on a small particle file's systems, without the game's files."""

import unittest

import pcf
import spell_fx

FIRE = "particle/fire"


def system(*children, material="particle\\fire.vmt"):
    return {
        **{kind: [] for kind in pcf.FUNCTION_KINDS},
        "children": [{"delay": 0.0, "system": name} for name in children],
        "params": {"material": material},
    }


SYSTEMS = {
    "Halloween_boss_foot_fire": system(),
    "Halloween_boss_foot_impact": system("halloween_boss_foot_fire"),
    "halloween_boss_foot_impact_customcolor": system(),
}


def index(archive):
    return {spell_fx.PARTICLES: ("dir", "base", archive, 0, 1, b"", 0)}


class SpellFxTest(unittest.TestCase):
    def test_each_kind_of_footprint_with_its_sprite(self):
        made = spell_fx.footprints(SYSTEMS, {FIRE: {"png": "fx/tex/fire.png"}, "other": {}})
        self.assertEqual({number: len(effect["systems"]) for number, effect in made.items()}, {1: 1, 2: 2})
        self.assertEqual(made[2]["materials"], {FIRE: {"png": "fx/tex/fire.png"}})
        self.assertEqual(made[2]["systems"][0]["children"], [{"delay": 0, "i": 1}])

    def test_a_sprite_the_site_lacks_stops_it(self):
        with self.assertRaises(ValueError):
            spell_fx.footprints(SYSTEMS, {"other": {}})

    def test_the_colour_is_where_the_player_takes_it(self):
        def point(number):
            return {"fn": "Remap Control Point to Vector", "input control point number": number}

        part = {"initializers": [{"fn": "Alpha Random"}, point(1), point(3)], "name": "fire"}
        self.assertEqual(
            spell_fx.for_player(part),
            {"initializers": [{"fn": "Alpha Random"}, point(9), point(3)], "name": "fire"},
        )

    def test_only_an_archive_that_is_not_there_is_asked_for(self):
        self.assertEqual(spell_fx.missing_archives(index(7), lambda _: False), ["007"])
        self.assertEqual(spell_fx.missing_archives(index(7), lambda number: number == 7), [])
        self.assertEqual(spell_fx.missing_archives(index(spell_fx.IN_DIRECTORY), lambda _: False), [])
        with self.assertRaises(ValueError):
            spell_fx.missing_archives({}, lambda _: True)


if __name__ == "__main__":
    unittest.main()
