"""spell_colors.py on a small piece of source in the game's own shape."""

import unittest

from spell_colors import SAMPLES, spell_colors

NAMES = [f"k_unSpell{i}" for i in range(6)]


def table(name, colors):
    return f"\tstatic uint32 {name}[] = {{\n\t\t{', '.join(map(str, colors))}, \n\t}};\n"


def team(number, names):
    places = "".join(f"\t\t&{name}[0],\n" for name in names)
    return f"\tstatic uint32 *k_pPointSampleContent_Team{number}[] =\n\t{{\n{places}\t}};\n"


def source(first=SAMPLES):
    tables = [table(name, [i] * (first if i == 0 else SAMPLES)) for i, name in enumerate(NAMES)]
    return "".join(
        [*tables, table("k_unBlue", [255] * SAMPLES), team(0, NAMES), team(1, [*NAMES[:3], "k_unBlue", *NAMES[4:]])]
    )


class SpellColorsTest(unittest.TestCase):
    def test_each_spell_by_its_number_and_blu_only_where_it_differs(self):
        colors = spell_colors(source())
        self.assertEqual(list(colors["red"]), ["0", "1", "2", "3", "4"])
        self.assertEqual(colors["red"]["2"], "000002" * SAMPLES)
        self.assertEqual(colors["blu"], {"3": "0000ff" * SAMPLES})

    def test_a_changed_source_stops_it(self):
        with self.assertRaises(ValueError):
            spell_colors(source(first=SAMPLES - 1))
        with self.assertRaises(ValueError):
            spell_colors("")


if __name__ == "__main__":
    unittest.main()
