"""Stand poses from a model's own animation data (mdl_anim.py, stances.py),
on a small MDL laid out as studio.h lays TF2's out."""

import math
import struct
import unittest

import mdl
import mdl_anim
import stances

HEADER = 408
BONE_SIZE = 216
ANIM_SIZE = 100
SEQ_SIZE = 212


class Blob:
    """A byte buffer that grows as parts are added; answers where each went."""

    def __init__(self, size):
        self.data = bytearray(size)

    def add(self, raw):
        at = len(self.data)
        self.data += raw
        return at

    def put(self, fmt, at, *values):
        struct.pack_into(fmt, self.data, at, *values)

    def name(self, base, field, text):
        """A string after the data, its offset from `base` at `base + field`."""
        self.put("<i", base + field, self.add(text.encode() + b"\0") - base)


def quat48_bytes(x, y, z, negative_w=False):
    return struct.pack("<3H", round(x * 32768) + 32768, round(y * 32768) + 32768,
                       (round(z * 16384) + 16384) | (0x8000 if negative_w else 0))


def half_bytes(*values):
    return b"".join(struct.pack("<e", value) for value in values)


def bone_track(bone, flags, body, last=False):
    """One mstudioanim_t: bone, flags, offset to the next, then its body."""
    return struct.pack("<BBh", bone, flags, 0 if last else 4 + len(body)) + body


def model(bones, tracks, sequences, ani=False):
    """(mdl bytes, ani bytes or None). `bones` are (name, parent, pos, quat,
    rot, rotscale); `tracks` the animation's bytes; `sequences` (name,
    activity, weight)."""
    blob = Blob(HEADER)
    bone_at = blob.add(bytes(BONE_SIZE * len(bones)))
    blob.put("<2i", 156, len(bones), bone_at)
    for i, (name, parent, pos, quat, rot, rotscale) in enumerate(bones):
        base = bone_at + i * BONE_SIZE
        blob.put("<i", base + 4, parent)
        blob.put("<3f4f3f3f3f", base + 32, *pos, *quat, *rot, 1.0, 1.0, 1.0, *rotscale)
        blob.name(base, 0, name)
    anim_at = blob.add(bytes(ANIM_SIZE))
    blob.put("<2i", 180, 1, anim_at)
    blob.name(anim_at, 4, "@stand")
    blob.put("<fii", anim_at + 8, 30.0, 0, 1)
    ani_bytes = None
    if ani:
        ani_bytes = bytes(8) + tracks
        blocks = blob.add(struct.pack("<4i", 0, 0, 8, len(ani_bytes)))
        blob.put("<2i", 352, 2, blocks)
        blob.put("<2i", anim_at + 52, 1, 0)
    else:
        blob.put("<2i", anim_at + 52, 0, blob.add(tracks) - anim_at)
    seq_at = blob.add(bytes(SEQ_SIZE * len(sequences)))
    blob.put("<2i", 188, len(sequences), seq_at)
    for i, (label, activity, weight) in enumerate(sequences):
        base = seq_at + i * SEQ_SIZE
        blob.name(base, 4, label)
        blob.name(base, 8, activity)
        blob.put("<3i", base + 12, 0, i, weight)
        blob.put("<i", base + 56, 1)
        blob.put("<i", base + 60, blob.add(struct.pack("<h", 0)) - base)
    return bytes(blob.data), ani_bytes


IDENTITY = (0.0, 0.0, 0.0, 1.0)
REST = [
    ("bip_pelvis", -1, (1.0, 2.0, 3.0), IDENTITY, (0.0, 0.0, 0.0), (0.0, 0.0, 0.0)),
    ("bip_spine_0", 0, (0.0, 0.0, 5.0), IDENTITY, (0.1, 0.0, 0.0), (0.001, 0.0, 0.0)),
]


def tracks():
    """The pelvis turned and moved (raw values), the spine turned about x by
    0.2 radians over its rest (an animated channel, 200 * 0.001)."""
    pelvis = bone_track(0, mdl_anim._RAWROT | mdl_anim._RAWPOS, quat48_bytes(0.5, 0, 0) + half_bytes(4, 5, 6))
    values = struct.pack("<BBh", 1, 1, 200)
    spine = bone_track(1, mdl_anim._ANIMROT, struct.pack("<3h", 6, 0, 0) + values, last=True)
    return pelvis + spine


class AnimTest(unittest.TestCase):
    def test_compressed_values(self):
        self.assertEqual(mdl_anim.quat48(quat48_bytes(0, 0, 0), 0), (0.0, 0.0, 0.0, 1.0))
        x, y, z, w = mdl_anim.quat48(quat48_bytes(0.5, 0, 0, negative_w=True), 0)
        self.assertEqual((x, y, z), (0.5, 0.0, 0.0))
        self.assertAlmostEqual(w, -math.sqrt(0.75))
        bits = (1048576 + 524288) | (1048576 << 21) | (1048576 << 42)
        self.assertAlmostEqual(mdl_anim.quat64(bits.to_bytes(8, "little"), 0)[0], 0.5, places=5)
        self.assertEqual(mdl_anim.half(0x3C00), 1.0)

    def test_run_length_values_hold_the_last_stored_one(self):
        runs = struct.pack("<BBhh", 2, 3, 10, 20) + struct.pack("<BBh", 1, 2, 30)
        frames = [mdl_anim.anim_value(runs, 0, frame, 1.0) for frame in range(5)]
        self.assertEqual(frames, [10.0, 20.0, 20.0, 30.0, 30.0])
        self.assertEqual(mdl_anim.anim_value(struct.pack("<BB", 0, 0), 0, 3, 1.0), 0.0)

    def test_euler_quat_is_the_engines(self):
        x, y, z, w = mdl_anim.euler_quat((0.4, 0.0, 0.0))
        self.assertAlmostEqual(x, math.sin(0.2))
        self.assertAlmostEqual(w, math.cos(0.2))
        self.assertEqual((y, z), (0.0, 0.0))

    def test_frame_pose_inline_and_in_the_ani_file(self):
        for in_ani in (False, True):
            with self.subTest(ani=in_ani):
                data, ani = model(REST, tracks(), [("stand", "ACT_STAND", 1)], ani=in_ani)
                self.assertEqual([bone.name for bone in mdl_anim.bones(data)], ["bip_pelvis", "bip_spine_0"])
                self.assertEqual(mdl_anim.animation_index(data), {"@stand": 0})
                pose = mdl_anim.frame_pose(data, ani, 0)
                self.assertEqual(pose[0][1], (4.0, 5.0, 6.0))
                self.assertAlmostEqual(pose[1][0][0], math.sin(0.15))
                self.assertIsNone(pose[1][1])
                local = mdl_anim.local_pose(mdl_anim.bones(data), pose)
                self.assertAlmostEqual(local[1][1][2], 5.0)

    def test_an_animation_in_a_missing_ani_file_is_an_error(self):
        data, _ = model(REST, tracks(), [], ani=True)
        with self.assertRaises(ValueError):
            mdl_anim.frame_pose(data, None, 0)


class StanceTest(unittest.TestCase):
    def test_root_turn_rounding_and_helper_bones_at_rest(self):
        data, ani = model(REST, tracks(), [])
        anim_bones = mdl_anim.bones(data)
        helper = mdl_anim.Bone("hlp_spine", 0, (0.0, 1.0, 0.0), IDENTITY, (0, 0, 0), (0, 0, 0), (0, 0, 0))
        class_bones = [*anim_bones, helper]
        out = stances.stance(class_bones, anim_bones, mdl_anim.frame_pose(data, ani, 0))
        self.assertEqual(list(out), ["bip_pelvis", "bip_spine_0", "hlp_spine"])
        turned = stances.quat_mul(stances.ROOT_TURN, (0.5, 0.0, 0.0, math.sqrt(0.75)))
        self.assertEqual(out["bip_pelvis"], [*(stances.number(v) for v in turned), 5, 6, 4])
        self.assertEqual(out["bip_spine_0"][0], round(math.sin(0.15), 4))
        self.assertEqual(out["hlp_spine"], [0, 0, 0, 1, 0, 1, 0])

    def test_w_kept_positive_and_numbers_as_the_files_write_them(self):
        self.assertEqual(stances.entry((0.0, 0.0, -0.6, -0.8), (1.00001, -0.00001, 2.5)), [0, 0, 0.6, 0.8, 1, 0, 2.5])

    def test_tree_order_lists_parents_first(self):
        bones = [mdl_anim.Bone("b", parent, (0, 0, 0), IDENTITY, (0, 0, 0), (0, 0, 0), (0, 0, 0)) for parent in (-1, 2, 0, 0)]
        self.assertEqual(stances.tree_order(bones), [0, 2, 1, 3])

    def test_the_heaviest_sequence_of_an_activity_in_the_first_model_that_has_one(self):
        first, _ = model(REST, tracks(), [("a_light", "ACT_MP_STAND_PRIMARY", 1), ("a_heavy", "ACT_MP_STAND_PRIMARY", 3)])
        second, _ = model(REST, tracks(), [("b", "ACT_MP_STAND_MELEE", 1)])
        self.assertEqual([seq["weight"] for seq in mdl.sequences(first)], [1, 3])
        found = stances.stand_sequence([(first, None), (second, None)], "ACT_MP_STAND_PRIMARY")
        self.assertEqual(found[2]["name"], "a_heavy")
        self.assertEqual(stances.stand_sequence([(first, None), (second, None)], "ACT_MP_STAND_MELEE")[0], second)
        self.assertIsNone(stances.stand_sequence([(first, None)], "ACT_MP_STAND_PDA"))

    def test_every_anim_slot_of_the_schema_has_its_stand_activity(self):
        # PRIMARY2 has no stand activity of its own in TF2 and stands in primary.
        self.assertEqual(stances.STAND_ACTIVITY["PRIMARY2"], stances.STAND_ACTIVITY["PRIMARY"])
        for slot in ("SECONDARY2", "MELEE_ALLCLASS", "ITEM1", "ITEM2", "ITEM4", "PDA", "BUILDING"):
            self.assertEqual(stances.STAND_ACTIVITY[slot], f"ACT_MP_STAND_{slot}")


if __name__ == "__main__":
    unittest.main()
