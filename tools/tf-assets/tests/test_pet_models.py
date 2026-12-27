"""pet_models.py on the real pets.cfg, without the game's files."""

import unittest

import pet_models
from stances import ROOT_TURN, quat_mul


def turned(quat, vector):
    x, y, z, w = quat
    out = quat_mul(quat_mul(quat, (*vector, 0)), (-x, -y, -z, w))
    return [round(value, 6) + 0 for value in out[:3]]


class PetModelsTest(unittest.TestCase):
    def test_the_front_of_a_model_comes_to_the_viewer(self):
        for turn, front in ((0, (1, 0, 0)), (90, (0, 1, 0)), (-90, (0, -1, 0))):
            self.assertEqual(turned(pet_models.facing(turn), front), [0, 0, 1])
            self.assertEqual(turned(pet_models.facing(turn), (0, 0, 1)), [0, 1, 0])
        self.assertEqual(pet_models.facing(0), ROOT_TURN)

    def test_a_look_is_what_the_config_says(self):
        look = pet_models.look_of(
            {
                "anim_idle": "idle",
                "body": "2",
                "modelscale": "0.6",
                "part_1": "models/Track.mdl forward rate:30",
                "skins": "3",
            }
        )
        self.assertEqual((look.sequence, look.body, look.scale, look.skins), ("idle", 2, 0.6, (0, 1, 2)))
        self.assertEqual(look.parts, (("models/track.mdl", "forward"),))
        self.assertTrue(look.masks and look.light)
        self.assertEqual(look.without, pet_models.BEAMS)

    def test_a_skin_has_its_number_in_the_model(self):
        pets = pet_models.read_pets(pet_models.PETS_CFG)
        self.assertEqual(pet_models.look_of(pets["54"]).skins, (0, 1, 2, 3, 22, 23, 24, 25))
        self.assertEqual(pet_models.look_of(pets["91"]).skins, (0,))

    def test_a_rank_of_the_badge_has_its_bodygroups(self):
        look = pet_models.look_of(pet_models.read_pets(pet_models.PETS_CFG)["120"])
        self.assertIsNone(look.body)
        groups = dict(look.skin_groups)
        self.assertEqual([groups.get(skin) for skin in range(3)], [None, ("laurels",), ("laurels", "star")])
        self.assertEqual(groups[12], ("laurels", "star", "sparkle"))

    def test_every_pet_has_a_look(self):
        pets = pet_models.read_pets(pet_models.PETS_CFG)
        self.assertGreater(len(pets), 160)
        for number, pet in pets.items():
            with self.subTest(number):
                self.assertTrue(pet["model"].endswith(".mdl"))
                self.assertGreater(pet_models.look_of(pet).scale, 0)


if __name__ == "__main__":
    unittest.main()
