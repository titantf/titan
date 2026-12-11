import os
import tempfile
import unittest

from clip_list import ListError, default_title, expand, read_clip_list

HERE = os.path.dirname(os.path.abspath(__file__))
LIST = os.path.join(HERE, "..", "lists", "anims.txt")


def sequence(name, anim=True, delta=False, loop=False, post=False, seconds=1.0):
    return {
        "anim": name if anim else None,
        "delta": delta,
        "loop": loop,
        "name": name,
        "post": post,
        "seconds": seconds,
        "source": "models/player/soldier_animations.mdl",
    }


SOLDIER = {
    key.lower(): sequence(key, **extra)
    for key, extra in {
        "stand_PRIMARY": {"loop": True},
        "stand_MELEE": {"loop": True},
        "gesture_PRIMARY_cheer": {"delta": True, "post": True},
        "taunt_soldier": {},
        "taunt_kazotsky": {"loop": True},
        "taunt_conga": {"anim": False},
    }.items()
}


def parse(text):
    with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as handle:
        handle.write(text)
    try:
        return read_clip_list(handle.name)
    finally:
        os.unlink(handle.name)


class ClipListTest(unittest.TestCase):
    def test_the_real_list_reads(self):
        entries = read_clip_list(LIST)
        self.assertGreater(len(entries), 20)
        self.assertTrue(any(entry["category"] == "taunt" for entry in entries))

    def test_lines_and_their_mistakes(self):
        [entry] = parse("# note\n\nsoldier: salute taunt once taunt_soldier,taunt01 | Salute\n")
        self.assertEqual(entry["cls"], "soldier")
        self.assertEqual(entry["sequences"], ["taunt_soldier", "taunt01"])
        self.assertEqual(entry["title"], "Salute")
        for bad in (
            "medik: a taunt once x",
            "a taunt once",
            "a dance once x",
            "a taunt twice x",
            "a gesture once x under y",
        ):
            with self.subTest(bad=bad), self.assertRaises(ListError):
                parse(bad + "\n")

    def test_default_title(self):
        self.assertEqual(default_title("kazotsky_kick"), "Kazotsky kick")
        self.assertEqual(default_title("taunt01_alt"), "Taunt 01 alt")

    def test_expand_slots_layers_patterns_and_missing(self):
        entries = parse(
            "stand_{slot} stance loop stand_{SLOT} | Stand, {slot}\n"
            "cheer_{slot} gesture once gesture_{SLOT}_cheer over stand_{SLOT}\n"
            "kazotsky_kick taunt game taunt_kazotsky\n"
            "{seq} taunt once taunt_*\n"
            "heavy: only_heavy taunt once taunt_heavy\n"
            "rps taunt once taunt_rps\n"
        )
        clips, missing = expand(entries, "soldier", SOLDIER)
        names = [clip["clip"] for clip in clips]
        self.assertEqual(
            names,
            ["stand_primary", "stand_melee", "cheer_primary", "kazotsky_kick", "taunt_kazotsky", "taunt_soldier"],
        )
        by_name = {clip["clip"]: clip for clip in clips}
        self.assertEqual(by_name["stand_melee"]["title"], "Stand, melee")
        self.assertEqual(by_name["cheer_primary"]["base"]["anim"], "stand_PRIMARY")
        self.assertTrue(by_name["kazotsky_kick"]["loop"])
        self.assertFalse(by_name["taunt_soldier"]["loop"])
        self.assertEqual(missing, ["rps"])


if __name__ == "__main__":
    unittest.main()
