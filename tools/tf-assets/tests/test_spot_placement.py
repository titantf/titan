import math
import unittest

from source_space import UNIT, facing, gltf_direction, gltf_point
from spot_placement import CLEAR, Placer, place_spots


class Room:
    """A floor at z = 0 inside walls at x, y = +-half, maybe a box (a crate)
    and a pit ((x0, y0), (x1, y1)) whose floor is 200 lower."""

    def __init__(self, half=400.0, crate=None, pit=None):
        self.half, self.crate, self.pit = half, crate, pit

    def _boxes(self):
        h = self.half
        out = [((-h - 10, -h - 10, -10), (h + 10, h + 10, 0))]  # floor
        out += [((-h - 10, -h - 10, 0), (-h, h + 10, 400)), ((h, -h - 10, 0), (h + 10, h + 10, 400))]
        out += [((-h - 10, -h - 10, 0), (h + 10, -h, 400)), ((-h - 10, h, 0), (h + 10, h + 10, 400))]
        if self.crate:
            out.append(self.crate)
        return out

    def cast(self, origin, direction, distance):
        best = None
        for low, high in self._boxes():
            hit = _slab(origin, direction, low, high)
            if hit is not None and hit <= distance and (best is None or hit < best):
                best = hit
        if self.pit and direction[2] < 0:
            (x0, y0), (x1, y1) = self.pit
            if x0 <= origin[0] <= x1 and y0 <= origin[1] <= y1:
                drop = origin[2] + 200
                return drop if drop <= distance else None
        return best


def _slab(origin, direction, low, high):
    near, far = -math.inf, math.inf
    for k in range(3):
        if abs(direction[k]) < 1e-12:
            if not low[k] <= origin[k] <= high[k]:
                return None
            continue
        a = (low[k] - origin[k]) / direction[k]
        b = (high[k] - origin[k]) / direction[k]
        near, far = max(near, min(a, b)), min(far, max(a, b))
    if near > far or far < 0:
        return None
    return max(near, 0.0)


class SnapTest(unittest.TestCase):
    def test_snaps_to_the_floor_in_the_open(self):
        placer = Placer(Room().cast)
        self.assertEqual(placer.place((0, 0, 30), 40), (0, 0, 0.0))

    def test_moves_off_a_wall_to_open_floor(self):
        placer = Placer(Room().cast)
        point = placer.place((390, 0, 0), 40)
        self.assertIsNotNone(point)
        self.assertLessEqual(point[0], 400 - CLEAR)
        self.assertTrue(placer.is_open(point))

    def test_moves_off_a_crate_it_landed_on(self):
        crate = ((-40, -40, 0), (40, 40, 48))
        placer = Placer(Room(crate=crate).cast)
        point = placer.place((0, 0, 0), 40)
        self.assertIsNotNone(point)
        self.assertEqual(point[2], 0.0)
        self.assertGreaterEqual(max(abs(point[0]), abs(point[1])), 40 + CLEAR - 1)

    def test_a_drop_next_to_it_is_not_open(self):
        placer = Placer(Room(pit=((20, -500), (500, 500))).cast)
        self.assertFalse(placer.is_open((0, 0, 0)))
        self.assertTrue(placer.is_open((-200, 0, 0)))

    def test_nothing_under_it(self):
        placer = Placer(lambda origin, direction, distance: None)
        self.assertIsNone(placer.place((0, 0, 0), 40))

    def test_too_small_a_room_drops_the_spot(self):
        placed, dropped = place_spots(
            Placer(Room(half=CLEAR * 0.8).cast),
            [{"id": "closet", "lift": 40, "name": "Closet", "origin": [0, 0, 0], "yaw": None}],
            8,
        )
        self.assertEqual(placed, [])
        self.assertIn("closet", dropped)


class FacingTest(unittest.TestCase):
    def test_keeps_a_yaw_that_looks_into_the_open(self):
        placer = Placer(Room(half=2000).cast)
        self.assertEqual(placer.facing((0, 0, 0), 90), 90)

    def test_turns_away_from_a_wall(self):
        placer = Placer(Room().cast)
        yaw = placer.facing((300, 0, 0), 0)
        self.assertLess(math.cos(math.radians(yaw)), 0.0)
        self.assertGreater(placer.view((300, 0, 0), yaw), placer.view((300, 0, 0), 0))

    def test_cap_keeps_the_first(self):
        candidates = [
            {"id": f"s{n}", "lift": 40, "name": f"S{n}", "origin": [n * 10.0, 0, 0], "yaw": None} for n in range(5)
        ]
        placed, _ = place_spots(Placer(Room().cast), candidates, 3)
        self.assertEqual([p["id"] for p in placed], ["s0", "s1", "s2"])


class SpaceTest(unittest.TestCase):
    def test_point_axis_swap_and_unit(self):
        self.assertEqual(gltf_point((100, 200, 300)), [round(100 * UNIT, 3), round(300 * UNIT, 3), round(-200 * UNIT, 3)])

    def test_facing_zero_is_plus_z(self):
        # Source -y is GLB +z: a merc with facing 0 looks along it.
        self.assertAlmostEqual(facing(270), 0.0, places=4)
        self.assertAlmostEqual(facing(0), round(math.pi / 2, 4), places=4)
        self.assertAlmostEqual(abs(facing(90)), round(math.pi, 4), places=4)

    def test_direction_is_unit_length(self):
        x, y, z = gltf_direction((3, 0, 4))
        self.assertAlmostEqual(x * x + y * y + z * z, 1.0, places=3)
        self.assertEqual(y, 0.8)


if __name__ == "__main__":
    unittest.main()
