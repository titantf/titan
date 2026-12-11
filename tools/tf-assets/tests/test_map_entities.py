import unittest

from map_entities import (
    DEFAULT_AMBIENT,
    cart_spots,
    flag_props,
    flag_spots,
    light,
    point_spots,
    sky_name,
    spawn_spots,
    spot_candidates,
)


def ent(classname, origin="0 0 0", **keys):
    return {"classname": classname, "origin": origin, **keys}


def names(spots):
    return [s["name"] for s in spots]


class SpawnTest(unittest.TestCase):
    def test_the_crowded_enabled_room_wins(self):
        entities = [
            ent("info_player_teamspawn", "0 0 0", teamnum="2", angles="0 90 0"),
            ent("info_player_teamspawn", "64 0 0", teamnum="2"),
            ent("info_player_teamspawn", "0 64 0", teamnum="2"),
            ent("info_player_teamspawn", "5000 0 0", teamnum="2"),
            ent("info_player_teamspawn", "9000 0 0", teamnum="2", startdisabled="1"),
            ent("info_player_teamspawn", "9064 0 0", teamnum="2", startdisabled="1"),
            ent("info_player_teamspawn", "9000 64 0", teamnum="2", startdisabled="1"),
            ent("info_player_teamspawn", "9064 64 0", teamnum="2", startdisabled="1"),
            ent("info_player_teamspawn", "-800 0 0", teamnum="3", angles="0 180 0"),
            ent("info_player_teamspawn", "1 1 1", teamnum="0"),
        ]
        spots = spawn_spots(entities)
        self.assertEqual(names(spots), ["RED spawn", "BLU spawn"])
        self.assertEqual(spots[0]["origin"], [0.0, 0.0, 0.0])
        self.assertEqual(spots[0]["yaw"], 90.0)
        self.assertEqual(spots[0]["id"], "red-spawn")
        self.assertEqual(spots[1]["yaw"], 180.0)


class FlagTest(unittest.TestCase):
    def test_intel_spots_and_briefcases(self):
        entities = [
            ent("item_teamflag", "1 2 3", teamnum="2", angles="0 120 0"),
            ent("item_teamflag", "4 5 6", teamnum="3"),
            ent("item_teamflag", "7 8 9", flag_model="models/flag/other.mdl"),
        ]
        self.assertEqual(names(flag_spots(entities)), ["RED intel", "BLU intel", "Intel"])
        props = flag_props(entities)
        self.assertEqual([p["skin"] for p in props], [0, 1, 2])
        self.assertEqual(props[0]["model"], "models/flag/briefcase.mdl")
        self.assertEqual(props[2]["model"], "models/flag/other.mdl")
        self.assertEqual(props[0]["angles"], [0.0, 120.0, 0.0])


class PointTest(unittest.TestCase):
    def test_king_of_the_hill(self):
        entities = [ent("team_control_point", "0 0 32", point_default_owner="0")]
        self.assertEqual(names(point_spots(entities)), ["Control point"])

    def test_symmetric_points_by_distance_from_the_middle(self):
        entities = [
            ent("team_control_point", "0 -5000 0", point_default_owner="2"),
            ent("team_control_point", "0 -3000 0", point_default_owner="2"),
            ent("team_control_point", "0 0 0", point_default_owner="0"),
            ent("team_control_point", "0 3000 0", point_default_owner="3"),
            ent("team_control_point", "0 5000 0", point_default_owner="3"),
        ]
        self.assertEqual(
            names(point_spots(entities)), ["Middle point", "RED second", "BLU second", "RED last", "BLU last"]
        )

    def test_attack_defend_letters_by_index(self):
        entities = [
            ent("team_control_point", "2 0 0", targetname="b", point_index="2", point_default_owner="2"),
            ent("team_control_point", "1 0 0", targetname="a", point_index="1", point_default_owner="2"),
            ent("team_control_point_round", cpr_cp_names="a b", cpr_priority="1"),
        ]
        spots = point_spots(entities)
        self.assertEqual(names(spots), ["Point A", "Point B"])
        self.assertEqual(spots[0]["origin"], [1.0, 0.0, 0.0])

    def test_stages_in_play_order(self):
        entities = [
            ent("team_control_point", "1 0 0", targetname="s2a", point_index="3", point_default_owner="2"),
            ent("team_control_point", "2 0 0", targetname="s1a", point_index="1", point_default_owner="2"),
            ent("team_control_point", "3 0 0", targetname="s1b", point_index="2", point_default_owner="2"),
            ent("team_control_point_round", cpr_cp_names="s2a", cpr_priority="50"),
            ent("team_control_point_round", cpr_cp_names="s1a s1b", cpr_priority="100"),
        ]
        self.assertEqual(
            names(point_spots(entities)), ["Stage 1 point A", "Stage 1 point B", "Stage 2 point A"]
        )


class CartTest(unittest.TestCase):
    def test_start_node_of_the_watcher(self):
        entities = [
            ent("path_track", "10 20 30", targetname="track_1"),
            ent("path_track", "99 99 99", targetname="track_2"),
            ent("team_train_watcher", start_node="track_1"),
        ]
        spots = cart_spots(entities)
        self.assertEqual(names(spots), ["Cart start"])
        self.assertEqual(spots[0]["origin"], [10.0, 20.0, 30.0])


class CandidateTest(unittest.TestCase):
    def test_order_and_hand_picked_last(self):
        entities = [
            ent("team_control_point", "0 0 0", point_default_owner="0"),
            ent("info_player_teamspawn", "0 0 0", teamnum="3"),
        ]
        hand = [{"id": "bridge", "name": "Bridge", "origin": [1, 2, 3], "yaw": None}]
        spots = spot_candidates(entities, hand)
        self.assertEqual([s["id"] for s in spots], ["blu-spawn", "control-point", "bridge"])
        self.assertEqual(spots[-1]["lift"], 0.0)
        self.assertGreater(spots[0]["lift"], 0.0)


class LightTest(unittest.TestCase):
    def test_sun_straight_down_and_colours(self):
        entities = [ent("light_environment", angles="0 0 0", pitch="-90", _light="255 128 0 700", _ambient="0 0 255 60")]
        found = light(entities)
        self.assertEqual(found["ambient"], "#0000ff")
        self.assertEqual(found["sun"]["color"], "#ff8000")
        self.assertEqual(found["sun"]["direction"], [0.0, -1.0, -0.0])

    def test_sun_slanted_towards_source_x(self):
        entities = [ent("light_environment", angles="0 0 0", pitch="-45", _light="255 255 255 1", _ambient="1 1 1 1")]
        x, y, z = light(entities)["sun"]["direction"]
        self.assertAlmostEqual(x, 0.7071, places=3)
        self.assertAlmostEqual(y, -0.7071, places=3)
        self.assertAlmostEqual(z, 0.0, places=3)

    def test_no_light_environment(self):
        self.assertEqual(light([])["ambient"], DEFAULT_AMBIENT)

    def test_sky_name(self):
        self.assertEqual(sky_name([ent("worldspawn", skyname="Sky_Well_01")]), "sky_well_01")
        self.assertEqual(sky_name([]), "")


if __name__ == "__main__":
    unittest.main()
