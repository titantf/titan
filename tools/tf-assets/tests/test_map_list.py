import os
import unittest

from map_list import MapListError, parse_map_list, read_map_list

HERE = os.path.dirname(os.path.abspath(__file__))


class MapListTest(unittest.TestCase):
    def test_maps_and_spots(self):
        maps = parse_map_list(
            "# comment\n"
            "map  | ctf_2fort | 2Fort\n"
            "spot | ctf_2fort | bridge | Bridge | 0 -300 130 | -   # a note\n"
            "spot | ctf_2fort | yard   | Yard   | 1 2 3      | 90\n"
            "map  | cp_well   | Well\n"
        )
        self.assertEqual([m["id"] for m in maps], ["ctf_2fort", "cp_well"])
        self.assertEqual(maps[0]["name"], "2Fort")
        bridge, yard = maps[0]["spots"]
        self.assertEqual(bridge, {"id": "bridge", "name": "Bridge", "origin": [0.0, -300.0, 130.0], "yaw": None})
        self.assertEqual(yard["yaw"], 90.0)
        self.assertEqual(maps[1]["spots"], [])

    def test_mistakes_name_their_line(self):
        cases = {
            "map | Bad Id | x": "line 1",
            "map | a | A\nmap | a | A": "line 2",
            "spot | a | s | S | 0 0 0 | -": "line 1",
            "map | a | A\nspot | a | s | S | 0 0 | -": "line 2",
            "map | a | A\nspot | a | s | S | 0 0 0 | east": "line 2",
            "thing | a": "line 1",
            "map | a | A\n" + "spot | a | s | S | 0 0 0 | -\n" * 3: "line 4",
        }
        for text, where in cases.items():
            with self.subTest(text=text), self.assertRaises(MapListError) as caught:
                parse_map_list(text)
            self.assertIn(where, str(caught.exception))

    def test_the_shipped_list(self):
        maps = read_map_list(os.path.join(HERE, "..", "lists", "maps.txt"))
        self.assertEqual(
            [m["id"] for m in maps],
            [
                "ctf_2fort",
                "pl_badwater",
                "cp_dustbowl",
                "koth_harvest_final",
                "pl_upward",
                "koth_viaduct",
                "cp_well",
                "ctf_turbine",
                "koth_harvest_event",
                "ctf_doublecross",
            ],
        )
        self.assertEqual(maps[0]["name"], "2Fort")


if __name__ == "__main__":
    unittest.main()
