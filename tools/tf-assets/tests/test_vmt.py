import unittest

import vmt

FILES = {
    "materials/models/player/items/scout/cap_blue.vmt": """
// BLU cap: the RED one with another tint
"VertexLitGeneric"
{
    "include" "materials/models/player/items/scout/cap_red.vmt"
    "$colortint_base" "{88 133 162}"
}
""",
    "materials/models/player/items/scout/cap_red.vmt": """
VertexLitGeneric
{
    $basetexture "Models\\Player\\Items\\Scout\\Cap_Red.vtf"
    "$colortint_base" "{184 56 59}" // RED
    "$phong" "1"
}
""",
    "materials/loop/a.vmt": '"include" "materials/loop/b.vmt"\n"$a" "1"',
    "materials/loop/b.vmt": '"include" "materials/loop/a.vmt"\n"$b" "2"',
}


def read(path):
    return FILES.get(path)


class VmtTest(unittest.TestCase):
    def test_include_lies_under_the_material(self):
        blu = vmt.params(read, "materials/models/player/items/scout/cap_blue.vmt")
        self.assertEqual(blu["$basetexture"], "Models\\Player\\Items\\Scout\\Cap_Red.vtf")
        self.assertEqual(blu["$colortint_base"], "{88 133 162}")
        self.assertEqual(blu["$phong"], "1")

    def test_missing_material_and_include_loop(self):
        self.assertIsNone(vmt.params(read, "materials/nothing.vmt"))
        looped = vmt.params(read, "materials/loop/a.vmt")
        self.assertEqual((looped["$a"], looped["$b"]), ("1", "2"))

    def test_lines_for_one_kind_of_machine(self):
        text = '''
SpriteCard
{
    "srgb?$overbrightfactor" "5"
    "!srgb?$overbrightfactor" "1.2"
    "360?$ENDFADESIZE" ".625"
    "$addself" ".5"
}
'''
        self.assertEqual(
            vmt.params({"fire": text}.get, "fire"),
            {"$addself": ".5", "$overbrightfactor": "5"},
        )

    def test_keys_behind_a_bracket_and_values_behind_their_key(self):
        text = 'VertexLitGeneric\n{ "$basetexture" "a/b"\n "$phong""1"\n $alphatest 1 }\n'
        self.assertEqual(
            vmt.params({"head": text}.get, "head"),
            {"$basetexture": "a/b", "$phong": "1", "$alphatest": "1"},
        )

    def test_texture_key(self):
        self.assertEqual(
            vmt.texture_key("Models\\Player\\Items\\Scout\\Cap_Red.vtf"),
            "models/player/items/scout/cap_red",
        )
        self.assertEqual(vmt.texture_key("materials/models/a/b"), "models/a/b")

    def test_colours_and_tint(self):
        self.assertEqual(vmt.colour("{184 56 59}"), "#b8383b")
        self.assertEqual(vmt.colour("[1 .5 0]"), "#ff8000")
        self.assertIsNone(vmt.colour("[1 1 1]"))
        self.assertIsNone(vmt.colour("{12 34}"))
        self.assertIsNone(vmt.colour(""))
        self.assertEqual(vmt.tint({"$color2": "[0.5 0.5 0.5]"}), "#808080")
        self.assertEqual(
            vmt.tint({"$color2": "[0 0 0]", "$colortint_base": "{88 133 162}"}),
            "#5885a2",
        )
        self.assertIsNone(vmt.tint({}))


if __name__ == "__main__":
    unittest.main()
