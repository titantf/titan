"""spell_voice.py without the Wiki."""

import unittest

import spell_voice

SOUND = b"RIFF\x04\x00\x00\x00WAVEfmt "


class SpellVoiceTest(unittest.TestCase):
    def test_each_class_has_the_line_it_calls_a_medic_with(self):
        asked = []

        def fetch(url):
            asked.append(url.rsplit("/", 1)[1])
            return SOUND

        for tf_class in spell_voice.CLASSES:
            self.assertEqual(spell_voice.read_line(tf_class, fetch), SOUND)
        self.assertEqual(len(set(asked)), 9)
        self.assertIn("Heavy_medic01.wav", asked)

    def test_a_line_that_is_not_there_stops_it(self):
        for answer in (None, b"<!DOCTYPE html>"):
            with self.assertRaises(ValueError):
                spell_voice.read_line("spy", lambda _, answer=answer: answer)


if __name__ == "__main__":
    unittest.main()
