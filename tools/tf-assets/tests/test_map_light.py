import base64
import json
import os
import struct
import tempfile
import unittest

from bsp_light import POINT, SPOT, SUN, Face, WorldLight, ambient_colour
from lightmap_atlas import PAD, build_atlas, shelf_pack
from map_probes import LAMP_CAP, build_probes, capped, encode_colour, lamp_light, probe_bytes, write_probes


def _rgbe(value):
    # A luxel is byte * 2^e / 255: 128 * 2 / 255 is about 1.0.
    return struct.pack("<BBBb", 128, 128, 128, 1) if value else struct.pack("<BBBb", 0, 0, 0, 0)


class FakeLight:
    """Two lit faces on the z = 0 plane, one luxel per 16 units."""

    def __init__(self):
        vecs = ((1 / 16, 0, 0, 0), (0, 1 / 16, 0, 0))
        self.faces = [
            Face(0, 0, 4, 0, -1, (0, 255, 255, 255), 0, (0, 0), (2, 1), vecs, 0),
            Face(1, 0, 4, 0, -1, (0, 255, 255, 255), 24, (4, 0), (1, 1), vecs, 0),
            Face(2, 0, 4, 0, -1, (255, 255, 255, 255), -1, (0, 0), (0, 0), vecs, 0),
        ]
        self.lighting = b"".join(_rgbe(1) for _ in range(6)) + b"".join(_rgbe(0) for _ in range(4))

    def lit(self, face):
        return face.lightofs >= 0

    @staticmethod
    def luxel_at(face, point):
        (u, v) = face.lightmap_vecs
        return point[0] * u[0] + u[3] - face.mins[0], point[1] * v[1] + v[3] - face.mins[1]


class ShelfPackTest(unittest.TestCase):
    def test_rows_wrap_and_nothing_overlaps(self):
        places, height = shelf_pack({"a": (6, 4), "b": (6, 3), "c": (6, 2)}, 13)
        self.assertEqual(places["a"], (0, 0))
        self.assertEqual(places["b"], (6, 0))
        self.assertEqual(places["c"], (0, 4))
        self.assertEqual(height, 6)

    def test_too_wide_a_block_fails(self):
        with self.assertRaises(ValueError):
            shelf_pack({"a": (20, 1)}, 16)


class AtlasTest(unittest.TestCase):
    def setUp(self):
        self.light = FakeLight()
        self.atlas = build_atlas(self.light, [0, 1, 2])

    def test_unlit_faces_use_the_fullbright_block(self):
        self.assertNotIn(2, self.atlas.places)
        self.assertEqual(self.atlas.uv(2, (0, 0, 0)), self.atlas.fullbright)

    def test_a_face_corner_lands_on_its_first_luxel_centre(self):
        x, y = self.atlas.places[0]
        u, v = self.atlas.uv(0, (0, 0, 0))
        self.assertAlmostEqual(u * self.atlas.width, x + PAD + 0.5)
        self.assertAlmostEqual(v * self.atlas.height, y + PAD + 0.5)
        u, _v = self.atlas.uv(0, (32, 0, 0))
        self.assertAlmostEqual(u * self.atlas.width, x + PAD + 2.5)

    def test_lit_and_dark_luxels_and_padding_are_painted(self):
        width = self.atlas.width

        def pixel(px, py):
            start = (py * width + px) * 3
            return tuple(self.atlas.pixels[start : start + 3])

        x, y = self.atlas.places[0]
        self.assertEqual(pixel(x + PAD, y + PAD), pixel(x, y))  # padding repeats the edge
        self.assertGreater(pixel(x + PAD, y + PAD)[0], 100)
        x, y = self.atlas.places[1]
        self.assertEqual(pixel(x + PAD, y + PAD), (0, 0, 0))

    def test_the_png_is_written(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "light.png")
            self.atlas.write_png(path)
            with open(path, "rb") as handle:
                self.assertEqual(handle.read(8), b"\x89PNG\r\n\x1a\n")


def lamp(kind=POINT, **keys):
    base = {
        "kind": kind,
        "origin": (0, 0, 100),
        "intensity": (10000, 10000, 10000),
        "normal": (0, 0, -1),
        "stopdot": 0.9,
        "stopdot2": 0.7,
        "exponent": 1.0,
        "radius": 0,
        "attenuation": (0, 0, 1),
    }
    return WorldLight(**(base | keys))


class LampTest(unittest.TestCase):
    def test_a_point_lamp_falls_off_with_the_square_of_distance(self):
        colour, toward, distance = lamp_light(lamp(), (0, 0, 0))
        self.assertAlmostEqual(colour[0], 1.0)
        self.assertEqual(toward, [0, 0, 1])
        self.assertAlmostEqual(distance, 100)

    def test_a_spot_lights_only_inside_its_cone(self):
        self.assertIsNotNone(lamp_light(lamp(SPOT), (0, 0, 0)))
        self.assertIsNone(lamp_light(lamp(SPOT), (200, 0, 90)))

    def test_a_lamp_past_its_radius_gives_nothing(self):
        self.assertIsNone(lamp_light(lamp(radius=50), (0, 0, 0)))


class FakeProbeLight:
    """One ambient sample at the origin under one very strong point lamp."""

    def world_lights(self):
        return [lamp(intensity=(400000, 200000, 0))]

    def ambient_samples(self):
        return [((0, 0, 0), ((0.25, 0.25, 0.25),) * 6)]


class AmbientTest(unittest.TestCase):
    def test_an_ambient_colour_is_not_divided_by_255(self):
        # 2Fort's first sample: (218, 167, 125) * 2^-10, a shaded yard.
        colour = ambient_colour(struct.pack("<BBBb", 218, 167, 125, -10))
        self.assertAlmostEqual(colour[0], 218 / 1024)
        self.assertAlmostEqual(colour[2], 125 / 1024)

    def test_capped_keeps_faint_light_and_eases_strong_light_under_the_cap(self):
        faint = capped((0.01, 0.005, 0.0))
        self.assertAlmostEqual(faint[0], 0.01, delta=0.0002)
        strong = capped((40.0, 20.0, 0.0))
        self.assertLessEqual(strong[0], LAMP_CAP)
        self.assertGreater(strong[0], LAMP_CAP * 0.99)
        self.assertAlmostEqual(strong[1], strong[0] / 2)
        self.assertEqual(capped((0.0, 0.0, 0.0)), (0.0, 0.0, 0.0))

    def test_a_lamp_adds_to_the_face_turned_to_it_and_never_blows_it_out(self):
        (_point, cube, sunlit), = build_probes(FakeProbeLight(), lambda *_ray: None)
        up, down = cube[4], cube[5]
        self.assertAlmostEqual(up[0], 0.25 + LAMP_CAP, delta=0.01)
        self.assertAlmostEqual(up[1], 0.25 + LAMP_CAP / 2, delta=0.01)
        self.assertEqual(down, (0.25, 0.25, 0.25))
        self.assertFalse(sunlit)

    def test_a_lamp_behind_a_wall_adds_nothing(self):
        (_point, cube, _sunlit), = build_probes(FakeProbeLight(), lambda *_ray: 10.0)
        self.assertEqual(cube[4], (0.25, 0.25, 0.25))


class ProbeFileTest(unittest.TestCase):
    def test_colours_round_trip_closely(self):
        for colour in ((1.0, 0.5, 0.25), (0.01, 0.002, 0.0), (7.5, 3.0, 1.0)):
            r, g, b, e = encode_colour(colour)
            e = e - 256 if e > 127 else e
            back = (r * 2.0**e, g * 2.0**e, b * 2.0**e)
            for want, got in zip(colour, back, strict=True):
                self.assertAlmostEqual(want, got, delta=max(colour) / 128)

    def test_the_file_has_the_header_and_forty_bytes_a_probe(self):
        cube = [(1.0, 1.0, 1.0)] * 6
        probes = [((0, 0, 0), cube, True), ((16, 0, 0), cube, False)]
        sun = ((2.0, 2.0, 2.0), (0, 0, -1))
        data = probe_bytes(probes, sun, 0.0254)
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "p.json")
            write_probes(path, probes, sun, 0.0254)
            with open(path, encoding="utf-8") as handle:
                saved = json.load(handle)
        self.assertEqual(saved["format"], "tf-probes")
        self.assertEqual(base64.b64decode(saved["data"]), data)
        self.assertEqual(data[:4], b"TFLP")
        self.assertEqual(struct.unpack_from("<II", data, 4), (1, 2))
        self.assertEqual(len(data), 36 + 2 * 40)
        self.assertEqual(data[36 + 36], 255)
        self.assertEqual(data[36 + 40 + 36], 0)
        self.assertEqual(list(struct.unpack_from("<3f", data, 24)), [0.0, -1.0, 0.0])
        self.assertEqual(SUN, 3)


if __name__ == "__main__":
    unittest.main()
