import os
import struct
import tempfile
import unittest
from io import BytesIO

try:
    import mdl_material
    import sheen
    import unusual_fx
    import vtf
    from PIL import Image
    from taunts_effects import EFFECT_BLOCKS
except ImportError:  # They need Pillow.
    sheen = None

ENVMAP = 0x4000
BGR888 = 3


def texture(size, pixels, minor=2, flags=0, frames=1, mips=1):
    """A VTF 7.<minor> with no small picture, in blue, green and red."""
    header = bytearray(80)
    header[:4] = b"VTF\0"
    struct.pack_into("<3I", header, 4, 7, minor, 80)
    struct.pack_into("<HHIH", header, 16, size, size, flags, frames)
    struct.pack_into("<i", header, 52, BGR888)
    header[56] = mips
    struct.pack_into("<i", header, 57, -1)
    struct.pack_into("<H", header, 63, 1)
    return bytes(header) + pixels


def filled(red, size):
    """A picture of one shade of red."""
    return bytes((0, 0, red)) * size * size


def reds(pictures):
    return [picture.getpixel((0, 0))[0] for picture in pictures]


@unittest.skipUnless(sheen, "needs Pillow")
class SheenPicturesTest(unittest.TestCase):
    def test_every_frame_is_read_from_the_largest_mip(self):
        data = texture(2, filled(1, 1) * 3 + filled(10, 2) + filled(20, 2) + filled(30, 2), frames=3, mips=2)
        self.assertEqual(reds(vtf.load_frames(data)), [10, 20, 30])
        self.assertEqual(reds([vtf.load(data)]), [10])

    def test_a_cube_gives_its_faces_without_the_sphere_map(self):
        faces = b"".join(filled(red, 2) for red in (1, 2, 3, 4, 5, 6))
        older = texture(2, faces + filled(99, 2), minor=4, flags=ENVMAP)
        newer = texture(2, faces, minor=5, flags=ENVMAP)
        self.assertEqual(reds(vtf.load_cube(older)), [1, 2, 3, 4, 5, 6])
        self.assertEqual(reds(vtf.load_cube(newer)), [1, 2, 3, 4, 5, 6])
        with self.assertRaises(vtf.VtfError):
            vtf.load_cube(texture(2, filled(1, 2)))

    def test_the_reflection_of_a_model_is_soft(self):
        size = mdl_material._CUBE_SIZE

        def soft(*faces):
            pixels = b"".join(filled(red, 2) for red in faces)
            return mdl_material.cube_strip(texture(2, pixels, minor=5, flags=ENVMAP))

        def middles(*faces):
            strip = soft(*faces)
            self.assertEqual(strip.size, (6 * size, size))
            return [strip.getpixel((number * size + size // 2, size // 2))[0] for number in range(6)]

        self.assertEqual(middles(*[90] * 6), [90] * 6)
        ahead, behind, *around = middles(200, 0, 0, 0, 0, 0)
        self.assertGreater(ahead, max(around))
        self.assertGreater(min(around), behind)
        # The light above a side is on its upper half: it does not end at the edge.
        strip = soft(0, 0, 0, 0, 200, 0)
        self.assertGreater(strip.getpixel((0, size // 2))[0], strip.getpixel((size - 1, size // 2))[0])

    def test_the_band_is_laid_out_in_rows_and_the_cube_in_one(self):
        game = {
            "materials/effects/animatedsheen/animatedsheen0.vtf": texture(
                2, b"".join(filled(i, 2) for i in range(60)), frames=60
            ),
            "materials/cubemaps/cubemap_sheen001.vtf": texture(
                4, b"".join(filled(i, 4) for i in range(7)), flags=ENVMAP
            ),
        }
        made = sheen.pictures(game.get)
        band = made["fx/tex/effects__animatedsheen__animatedsheen0.png"]
        self.assertEqual(band.size, (16, 16))
        self.assertEqual(band.getpixel((6, 6)), (27, 0, 0))
        shine = made["fx/tex/cubemaps__cubemap_sheen001.png"]
        self.assertEqual(shine.size, (24, 4))
        self.assertEqual(shine.getpixel((20, 0)), (5, 0, 0))


@unittest.skipUnless(sheen, "needs Pillow")
class SavedTextureTest(unittest.TestCase):
    def test_the_webp_next_to_the_png_has_the_same_pixels(self):
        # Colours under alpha 0 count too: the shaders read them.
        pixels = bytes(v for y in range(16) for x in range(16) for v in (x * 16, y * 16, 90, x * y % 3 * 100))
        picture = Image.frombytes("RGBA", (16, 16), pixels)
        with tempfile.TemporaryDirectory() as folder:
            png = os.path.join(folder, "fire_left _blank.png")
            webp = os.path.join(folder, "fire_left _blank.webp")
            self.assertEqual(vtf.unsaved(png), [png, webp])
            for path in vtf.unsaved(png):
                vtf.save(picture, path)
            for path, kind in ((png, "PNG"), (webp, "WEBP")):
                with Image.open(path) as saved:
                    self.assertEqual(saved.format, kind)
                    self.assertEqual(saved.convert("RGBA").tobytes(), pixels)
            self.assertEqual(vtf.unsaved(png), [])
            os.remove(webp)
            self.assertEqual(vtf.unsaved(png), [webp])

    def test_a_large_webp_is_smaller_and_looks_the_same(self):
        # A soft flame, as most sprites are, with see-through parts.
        size = 512
        rows, across = Image.linear_gradient("L").resize((size, size)), Image.radial_gradient("L").resize((size, size))
        noise = Image.effect_noise((size, size), 12)
        flame = Image.merge("RGBA", (across, Image.blend(rows, noise, 0.2), rows, across))
        whole = BytesIO()
        flame.save(whole, "WEBP", lossless=True, exact=True)
        small = vtf.webp(flame)
        self.assertLess(len(small), 0.8 * len(whole.getvalue()))
        with Image.open(BytesIO(small)) as seen:
            self.assertEqual(seen.getchannel("A").tobytes(), across.tobytes())
            for before, after in zip(flame.convert("RGB").split(), seen.convert("RGB").split()):
                apart = sorted(abs(a - b) for a, b in zip(before.tobytes(), after.tobytes()))
                self.assertLessEqual(apart[int(len(apart) * 0.95)], 6)


def entry(number, system):
    return f'"{number}" {{ "system" "{system}" }}\n'


@unittest.skipUnless(sheen, "needs Pillow")
class KillstreakersTest(unittest.TestCase):
    def test_only_the_full_strength_of_the_seven_is_taken(self):
        eyes = (
            entry(2002, "killstreak_t1_lvl1")
            + entry(22002, "killstreak_t1_lvl2")
            + entry(22008, "killstreak_t7_lvl2")
            + entry(22001, "killstreak_t0_lvl2")
            + entry(22000, "killstreak_teamcolor_lvl2")
        )
        others = "".join(f'"{name}" {{ {entry(13, "superrare_burning1")} }}\n' for name in EFFECT_BLOCKS.values())
        schema = (
            '"items_game" { "attribute_controlled_attached_particles" {\n'
            f'{others}"killstreak_eyeglows" {{ {eyes} }}\n}} }}'
        )
        found = [(number, system) for number, _, system in unusual_fx.schema_effects(schema) if number > 2000]
        self.assertEqual(found, [(22002, "killstreak_t1_lvl2"), (22008, "killstreak_t7_lvl2")])
