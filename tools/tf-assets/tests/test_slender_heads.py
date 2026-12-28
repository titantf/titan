import re
import unittest

import slender_heads


class SlenderHeadsTest(unittest.TestCase):
    def test_every_line_is_a_head_the_converter_can_cut(self):
        heads = slender_heads.heads()
        keys = [head["key"] for head in heads]
        self.assertEqual(len(keys), len({key.lower() for key in keys}))
        self.assertGreater(len(keys), 100)
        for head in heads:
            with self.subTest(head["key"]):
                self.assertRegex(head["model"], r"^models/.+\.mdl$")
                look = slender_heads.look_of(head)
                self.assertEqual(len(look.turn), 3)
                if look.box:
                    self.assertTrue(all(low < high for low, high in zip(look.box[:3], look.box[3:])))
                if look.outline:
                    colour, width = look.outline
                    self.assertTrue(re.fullmatch("#[0-9a-f]{6}", colour) and 0 < width < 1)


if __name__ == "__main__":
    unittest.main()
