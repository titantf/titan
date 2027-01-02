import unittest

try:
    import festive
    import lights_draw
    import numpy as np
    from PIL import Image
except ImportError:  # They need numpy and Pillow.
    festive = None

# Looks straight at the weapon: a length of 1 is half the picture.
CAMERA = {"depth": 0, "mid": [0, 0, 0], "radius": 1, "turn": [1, 0, 0, 0, 1, 0, 0, 0, 1], "x": 0.5, "y": 0.5, "zoom": 0.5}
RED = (1, 0, 0, 1)


def square(left, top, right, bottom, far, colour=RED, bulb=True):
    """A flat square that faces the viewer, as a part of a model."""
    return {
        "at": np.array([[left, top, far], [right, top, far], [right, bottom, far], [left, bottom, far]], np.float32),
        "bone": np.zeros(4, int),
        "bulb": bulb,
        "faces": np.array([[0, 1, 2], [0, 2, 3]]),
        "normal": np.array([[0, 0, -1]] * 4, np.float32),
        "texture": np.array([[colour]], np.float32),
        "uv": np.zeros((4, 2), np.float32),
    }


@unittest.skipIf(festive is None, "needs numpy and Pillow")
class Festive(unittest.TestCase):
    def test_every_picture_has_a_name_of_its_own(self):
        weapons = {
            200: {"i": "a/w_gun", "l": "gun_lights", "m": "weapons/c_models/c_scattergun"},
            5: {"i": "a/w_fist", "l": "fist_lights", "m": "fist"},
        }
        skins = {
            "skins": {
                "7": {"pictures": {"200": "https://media.titan.tf/tf2/skins/7/200.webp", "9": "https://x/skins/7/9.webp"}}
            }
        }
        names = [(name, camera) for name, camera, *_ in festive.jobs(weapons, skins)]
        gold = "w_scattergun_gold"
        self.assertEqual(
            names, [("skin-7-200", "skin-200"), ("w_fist", "w_fist"), ("w_gun", "w_gun"), (gold, gold)]
        )
        with self.assertRaises(ValueError):
            festive.jobs({**weapons, 6: {"i": "b/w_fist", "l": "x", "m": "y"}}, skins)

    def test_a_weapon_hides_the_lights_behind_it(self):
        weapon = {"parts": [square(-1, -1, 0, 1, 0, bulb=False)]}
        lights = [square(-0.5, -0.5, 0.5, 0.5, 0.5)]
        drawn = np.asarray(lights_draw.draw(weapon, lights, CAMERA, 40))
        self.assertEqual(drawn[20, 15, 3], 0)
        self.assertEqual(drawn[20, 25, 3], 255)
        self.assertEqual(drawn[20, 35, 3], 0)
        self.assertGreater(drawn[20, 25, 0], 250)

    def test_the_lights_hang_on_the_bone_of_the_same_name(self):
        moved = np.eye(4)
        moved[0, 3] = -2
        weapon = {"bones": [("root", np.eye(4)), ("drum", moved)], "parts": []}
        lights = {"bones": [("drum", np.eye(4))], "parts": [square(0, 0, 1, 1, 0)]}
        at = lights_draw.hang(lights, weapon)[0]["at"]
        self.assertEqual(at[:, 0].tolist(), [2, 3, 3, 2])

    def test_a_picture_gets_smaller_for_lights_that_would_leave_it(self):
        picture = Image.new("RGBA", (100, 100), (0, 0, 255, 255))
        camera, same = festive.fitted(CAMERA, [square(-0.5, -0.5, 0.5, 0.5, 0)], picture)
        self.assertEqual((camera, same), (CAMERA, picture))
        out = [square(-1.5, -0.5, 0.5, 0.5, 0)]
        camera, smaller = festive.fitted(CAMERA, out, picture)
        across, _, _ = lights_draw.place(camera, out[0]["at"])
        self.assertAlmostEqual(across.min(), festive.MARGIN, places=5)
        left, _, right, _ = smaller.getchannel("A").point(lambda alpha: 255 * (alpha > 127)).getbbox()
        self.assertAlmostEqual(right - left, 100 * camera["zoom"] / CAMERA["zoom"], delta=1.5)


if __name__ == "__main__":
    unittest.main()
