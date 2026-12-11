import struct
import unittest

import pcf

HEADER = b"<!-- dmx encoding binary 2 format pcf 1 -->\n\0"


class Dmx:
    """A tiny binary DMX writer, the layout pcf.read_dmx reads, so the
    fixtures are built here and no Valve file is needed."""

    def __init__(self):
        self.strings = []
        self.elements = []

    def string(self, text):
        if text not in self.strings:
            self.strings.append(text)
        return self.strings.index(text)

    def element(self, kind, name, attrs):
        """attrs: [(key, type, value)]; answers the element's index."""
        self.string(kind)
        for key, _, _ in attrs:
            self.string(key)
        self.elements.append((kind, name, attrs))
        return len(self.elements) - 1

    def value(self, kind, value):
        if kind == pcf.AT_ELEMENT:
            return struct.pack("<i", value)
        if kind == pcf.AT_INT:
            return struct.pack("<i", value)
        if kind == pcf.AT_FLOAT:
            return struct.pack("<f", value)
        if kind == pcf.AT_BOOL:
            return struct.pack("<B", 1 if value else 0)
        if kind == pcf.AT_STRING:
            return value.encode() + b"\0"
        if kind == pcf.AT_COLOR:
            return struct.pack("<4B", *value)
        return struct.pack(f"<{pcf.FLOATS[kind]}f", *value)

    def bytes(self):
        out = bytearray(HEADER)
        out += struct.pack("<h", len(self.strings))
        for text in self.strings:
            out += text.encode() + b"\0"
        out += struct.pack("<i", len(self.elements))
        for kind, name, _ in self.elements:
            out += struct.pack("<h", self.string(kind)) + name.encode() + b"\0" + bytes(16)
        for _, _, attrs in self.elements:
            out += struct.pack("<i", len(attrs))
            for key, kind, value in attrs:
                out += struct.pack("<hB", self.string(key), kind)
                if kind > pcf.ARRAY_OFFSET:
                    out += struct.pack("<i", len(value))
                    for item in value:
                        out += self.value(kind - pcf.ARRAY_OFFSET, item)
                else:
                    out += self.value(kind, value)
        return bytes(out)


ELEMENT_ARRAY = pcf.AT_ELEMENT + pcf.ARRAY_OFFSET
STRING_ARRAY = pcf.AT_STRING + pcf.ARRAY_OFFSET


def fixture():
    """A parent system with an emitter, an operator, a renderer and a child
    (half a second late), the child with a missing reference, and a system
    of its own that nothing links."""
    dmx = Dmx()
    # Elements are written in index order, so their indexes are known up front.
    root, parent, emitter, fade, sprite, link, child, lone = range(8)
    dmx.element("DmElement", "untitled", [("particleSystemDefinitions", ELEMENT_ARRAY, [parent, child, lone])])
    dmx.element(
        "DmeParticleSystemDefinition",
        "fx_parent",
        [
            ("max_particles", pcf.AT_INT, 32),
            ("color", pcf.AT_COLOR, [255, 128, 0, 255]),
            ("radius", pcf.AT_FLOAT, 4.5),
            ("material", pcf.AT_STRING, "effects/softglow.vmt"),
            ("bounding_box_min", pcf.AT_VECTOR3, [-10.0, -10.0, -10.0]),
            ("screen_space_effect", pcf.AT_BOOL, False),
            ("emitters", ELEMENT_ARRAY, [emitter]),
            ("operators", ELEMENT_ARRAY, [fade]),
            ("renderers", ELEMENT_ARRAY, [sprite]),
            ("children", ELEMENT_ARRAY, [link]),
        ],
    )
    dmx.element(
        "DmeParticleOperator",
        "emit_continuously",
        [("functionName", pcf.AT_STRING, "emit_continuously"), ("emission_rate", pcf.AT_FLOAT, 12.0)],
    )
    dmx.element(
        "DmeParticleOperator",
        "Alpha Fade Out Random",
        [
            ("functionName", pcf.AT_STRING, "Alpha Fade Out Random"),
            ("fade out time min", pcf.AT_FLOAT, 0.25),
            ("tags", STRING_ARRAY, ["a", "b"]),
        ],
    )
    dmx.element("DmeParticleOperator", "sprite", [("functionName", pcf.AT_STRING, "render_animated_sprites")])
    dmx.element("DmeParticleChild", "fx_child", [("child", pcf.AT_ELEMENT, child), ("delay", pcf.AT_FLOAT, 0.5)])
    dmx.element(
        "DmeParticleSystemDefinition",
        "fx_child",
        [("initializers", ELEMENT_ARRAY, [-1]), ("control point", pcf.AT_ELEMENT, -1)],
    )
    dmx.element("DmeParticleSystemDefinition", "fx_lone", [])
    return dmx.bytes()


class PcfTest(unittest.TestCase):
    def test_reads_systems_with_their_functions(self):
        systems = pcf.read_pcf(fixture())
        self.assertEqual(sorted(systems), ["fx_child", "fx_lone", "fx_parent"])
        parent = systems["fx_parent"]
        self.assertEqual(parent["params"]["max_particles"], 32)
        self.assertEqual(parent["params"]["color"], [255, 128, 0, 255])
        self.assertEqual(parent["params"]["radius"], 4.5)
        self.assertEqual(parent["params"]["material"], "effects/softglow.vmt")
        self.assertEqual(parent["params"]["bounding_box_min"], [-10.0, -10.0, -10.0])
        self.assertIs(parent["params"]["screen_space_effect"], False)
        self.assertEqual(parent["emitters"], [{"function": "emit_continuously", "params": {"emission_rate": 12.0}}])
        self.assertEqual(
            parent["operators"],
            [{"function": "Alpha Fade Out Random", "params": {"fade out time min": 0.25, "tags": ["a", "b"]}}],
        )
        self.assertEqual(parent["renderers"][0]["function"], "render_animated_sprites")
        self.assertEqual(parent["initializers"], [])
        self.assertEqual(parent["children"], [{"delay": 0.5, "system": "fx_child"}])

    def test_missing_references_are_dropped(self):
        child = pcf.read_pcf(fixture())["fx_child"]
        self.assertEqual(child["initializers"], [])
        self.assertIsNone(child["params"]["control point"])

    def test_tree_lists_a_system_and_its_descendants_once(self):
        systems = pcf.read_pcf(fixture())
        self.assertEqual(pcf.tree(systems, "fx_parent"), ["fx_parent", "fx_child"])
        self.assertEqual(pcf.tree(systems, "fx_lone"), ["fx_lone"])
        self.assertEqual(pcf.tree(systems, "fx_none"), [])
        looped = {"a": {"children": [{"system": "b"}]}, "b": {"children": [{"system": "a"}]}}
        self.assertEqual(pcf.tree(looped, "a"), ["a", "b"])

    def test_refuses_other_files(self):
        with self.assertRaises(ValueError):
            pcf.read_dmx(b"<!-- dmx encoding keyvalues2 1 format pcf 1 -->\n\0")
        with self.assertRaises(ValueError):
            pcf.read_dmx(b"<!-- dmx encoding binary 5 format pcf 1 -->\n\0")
        with self.assertRaises(ValueError):
            pcf.read_dmx(b"VTF\0")


if __name__ == "__main__":
    unittest.main()
