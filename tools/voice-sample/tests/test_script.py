import json
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))

from script import LINE_GAP, SCENE_GAP, Line, place, read_lines, spoken  # noqa: E402

EPISODE = json.loads((HERE / "episode1.json").read_text(encoding="utf-8"))
TIMING = (HERE.parents[1] / EPISODE["timing"]).read_text(encoding="utf-8")
SUBTITLES = """"translation"
{
	"GAME_TEXT"		"MOD"
	"t_2_89133"		"Soldier: Shut up! We must protect our base..."
	"t_m_I_89688"		"Medic: Everyone, let's go! Schnell!"
	"t_scd_b_96456"		"Spy: I know there is a secret door."
	"t_final_find_door_5452235"		"Objective: Find the secret door!"
	"t_hot_93613"		"Careful! The water is boiling hot!"
}
"""


def line(name, delay, shown=3.0):
    return Line(name, "Spy", "Oh.", delay, shown)


class Reading(unittest.TestCase):
    lines = read_lines(SUBTITLES, TIMING, list(EPISODE["voices"]))

    def test_only_what_a_class_says(self):
        self.assertEqual(sorted(self.lines), ["t_2", "t_m_I", "t_scd_b"])
        self.assertEqual(self.lines["t_m_I"].text, "Everyone, let's go! Schnell!")

    def test_times_come_from_the_talk_timing(self):
        self.assertEqual(self.lines["t_2"].delay, 5)
        self.assertAlmostEqual(self.lines["t_2"].shown, 4.76)
        # Nothing starts this one in the file, and that one keeps the map's own time.
        self.assertEqual(self.lines["t_m_I"].delay, 0)
        self.assertEqual(self.lines["t_scd_b"].shown, 5.5)


class Speaking(unittest.TestCase):
    def test_whole_words_only(self):
        say = {"BLU's": "blue's", "RUN": "[run](/ɹˈʌn/)"}
        self.assertEqual(
            spoken("BLU's RUNNER, RUN!", say), "blue's RUNNER, [run](/ɹˈʌn/)!"
        )

    def test_every_scene_line_has_one_place(self):
        names = [name for scene in EPISODE["scenes"] for name in scene]
        self.assertEqual(len(names), EPISODE["source"]["lines"])
        self.assertEqual(len(names), len(set(names)))

    def test_one_voice_per_class(self):
        voices = EPISODE["voices"].values()
        self.assertEqual(len(voices), 9)
        self.assertEqual(len(set(voices)), 9)


class Placing(unittest.TestCase):
    def test_a_line_waits_for_the_one_before(self):
        placed = place([[line("b", 2), line("a", 0)]], {"a": 2.5, "b": 1})
        self.assertEqual(placed["a"].start, 0)
        self.assertAlmostEqual(placed["b"].start, 2.5 + LINE_GAP)
        self.assertAlmostEqual(placed["b"].late, 0.5 + LINE_GAP)
        self.assertEqual(placed["b"].over, 0)

    def test_the_next_scene_starts_after_the_last_line(self):
        placed = place([[line("a", 1)], [line("b", 0)]], {"a": 4, "b": 1})
        self.assertAlmostEqual(placed["a"].over, 1)
        self.assertAlmostEqual(placed["b"].start, 5 + SCENE_GAP)


if __name__ == "__main__":
    unittest.main()
