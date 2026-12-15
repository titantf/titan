"""TF2's stand poses per class, one still frame per weapon slot, for the
stage (packages/tf-stage/src/stance.ts reads them).

  python -I tools/tf-assets/stances.py [--out E:\\party-tf\\assets] [--game <TF2 install>\\tf]
      [--classes demoman,scout] [--check]

For every class it reads the class model and the animation models it
includes (<class>_animations.mdl and the rest) out of tf2_misc_dir.vpk,
finds the sequence the engine stands the merc in for every slot TF2 holds
a weapon in (STAND_ACTIVITY: the anim_slot names of items_game.txt and the
ACT_MP_STAND_ activity of each), and writes
frame 0 of its animation (mdl_anim.py) as each bone's local rotation and
position:

  <out>/stances/<class>.json   {"primary": {"bip_pelvis": [qx, qy, qz, qw, px, py, pz], ...}, ...}

A slot the class has no stand sequence for is left out; the stage then has
no pose for it and puts the weapon away rather than hold it in another
slot's pose. --check writes nothing and exits 1 when a file on disk differs
from what the game files give.
"""

import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import mdl  # noqa: E402
import mdl_anim  # noqa: E402
from clip_list import CLASS_MODELS  # noqa: E402
from toolkit import DEFAULT_ASSETS, DEFAULT_GAME  # noqa: E402
from vpk import Vpk  # noqa: E402

# The slots a held item animates by (items_game.txt's anim_slot, else its
# item_slot) and the activity the engine stands the merc in for each: the
# class model's sequence of that activity is the pose. TF2's client.dll
# names a stand activity for every slot here but PRIMARY2: it has no
# ACT_MP_STAND_PRIMARY2, so a PRIMARY2 weapon (the Cow Mangler) stands in
# the primary pose. PASSTIME_BALL (the PASS Time JACK) and FORCE_NOT_USED
# (worn items, never the weapon in hand) need no stand pose.
STAND_ACTIVITY = {
    "PRIMARY": "ACT_MP_STAND_PRIMARY",
    "PRIMARY2": "ACT_MP_STAND_PRIMARY",
    "SECONDARY": "ACT_MP_STAND_SECONDARY",
    "SECONDARY2": "ACT_MP_STAND_SECONDARY2",
    "MELEE": "ACT_MP_STAND_MELEE",
    "MELEE_ALLCLASS": "ACT_MP_STAND_MELEE_ALLCLASS",
    "ITEM1": "ACT_MP_STAND_ITEM1",
    "ITEM2": "ACT_MP_STAND_ITEM2",
    "ITEM3": "ACT_MP_STAND_ITEM3",
    "ITEM4": "ACT_MP_STAND_ITEM4",
    "PDA": "ACT_MP_STAND_PDA",
    "BUILDING": "ACT_MP_STAND_BUILDING",
}
# A root bone's animation is stored turned from its rest frame: (x, y, z)
# of the animation is (z, x, y) of the bone's frame (Source's root
# transform), a third of a turn about (1, 1, 1).
ROOT_TURN = (-0.5, -0.5, -0.5, 0.5)
DIGITS = 4


def quat_mul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (
        aw * bx + bw * ax + ay * bz - az * by,
        aw * by + bw * ay + az * bx - ax * bz,
        aw * bz + bw * az + ax * by - ay * bx,
        aw * bw - ax * bx - ay * by - az * bz,
    )


def number(value):
    """A value as the files write it: 4 decimals, whole numbers bare."""
    rounded = round(value, DIGITS)
    if rounded == 0:
        return 0
    return int(rounded) if rounded == int(rounded) else rounded


def tree_order(model_bones):
    """The bones parent first, each one's children in the model's order: the
    order the class skeleton lists them in."""
    children = {}
    for index, bone in enumerate(model_bones):
        children.setdefault(bone.parent, []).append(index)
    out, stack = [], list(reversed(children.get(-1, [])))
    while stack:
        index = stack.pop()
        out.append(index)
        stack.extend(reversed(children.get(index, [])))
    return out


def entry(quat, pos):
    """[qx, qy, qz, qw, px, py, pz], w kept positive (q and -q turn alike)."""
    if quat[3] < 0:
        quat = tuple(-value for value in quat)
    return [number(value) for value in (*quat, *pos)]


def stance(class_bones, anim_bones, decoded):
    """{bone name: [qx, qy, qz, qw, px, py, pz]} for one frame, over every
    bone of the class model: the animation's value, else the bone's rest (a
    helper bone the animation model does not have)."""
    posed = {}
    for bone, (quat, pos) in zip(anim_bones, mdl_anim.local_pose(anim_bones, decoded)):
        if bone.name in posed:
            continue
        if bone.parent < 0:
            quat = quat_mul(ROOT_TURN, quat)
            pos = (pos[1], pos[2], pos[0])
        posed[bone.name] = entry(quat, pos)
    out = {}
    for index in tree_order(class_bones):
        bone = class_bones[index]
        if bone.name not in out:
            out[bone.name] = posed.get(bone.name) or entry(bone.quat, bone.pos)
    return out


def sources(game, model):
    """(mdl bytes, ani bytes or None) of the class model's included
    animation models, then of the class model itself: the order the engine
    looks a sequence up in."""
    data = game.read(f"models/player/{model}.mdl")
    if data is None:
        raise RuntimeError(f"models/player/{model}.mdl is not in the game files")
    found = []
    for include in mdl.includes(data):
        include_data = game.read(include)
        if include_data is not None:
            found.append((include_data, game.read(include[: -len(".mdl")] + ".ani")))
    found.append((data, game.read(f"models/player/{model}.ani")))
    return found


def stand_sequence(models, activity):
    """(model data, ani, sequence) the engine picks for an activity: the
    first model that has one, its heaviest sequence of that activity (the
    first of equal weight), or None."""
    for data, ani in models:
        found = [seq for seq in mdl.sequences(data) if seq["activity"].upper() == activity and seq["anim"]]
        if found:
            return data, ani, max(found, key=lambda seq: seq["weight"])
    return None


def class_stances(game, model):
    """Every stand pose the class has, by lower-case slot name."""
    out = {}
    models = sources(game, model)
    class_bones = mdl_anim.bones(models[-1][0])
    for slot, activity in STAND_ACTIVITY.items():
        found = stand_sequence(models, activity)
        if found is None:
            continue
        data, ani, sequence = found
        index = mdl_anim.animation_index(data)[sequence["anim"]]
        out[slot.lower()] = stance(class_bones, mdl_anim.bones(data), mdl_anim.frame_pose(data, ani, index))
    return {slot: out[slot] for slot in sorted(out)}


def encode(stances):
    return json.dumps(stances, separators=(",", ":"))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--game", default=DEFAULT_GAME)
    parser.add_argument("--out", default=DEFAULT_ASSETS)
    parser.add_argument("--classes", default=",".join(CLASS_MODELS))
    parser.add_argument("--check", action="store_true", help="compare with the files on disk, write nothing")
    args = parser.parse_args(argv)
    game = Vpk([os.path.join(args.game, "tf2_misc_dir.vpk")])
    folder = os.path.join(args.out, "stances")
    os.makedirs(folder, exist_ok=True)
    differs = []
    for cls in [name.strip() for name in args.classes.split(",") if name.strip()]:
        text = encode(class_stances(game, CLASS_MODELS[cls]))
        path = os.path.join(folder, f"{cls}.json")
        if args.check:
            with open(path, encoding="utf-8") as handle:
                if handle.read() != text:
                    differs.append(cls)
            continue
        with open(path, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(text)
        print(f"{cls}: {', '.join(json.loads(text))}")
    if differs:
        print("differs from the game files:", ", ".join(differs))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
