"""The prop of every TF2 taunt that has one (a guitar, a scooter, a barrel) as a
GLB for the site's 3D merc, in plain Python: about a minute, no Blender.

  python tools/tf-assets/taunt_props.py [--tf2 "<Team Fortress 2>"]
      [--out E:\\party-tf\\assets] [--only 1015,1172]

Writes <out>/models/taunts/<definition index>/<class>.glb, for the taunts of
packages/tf-equipped/src/taunt-clips.ts. items_game.txt names the model for
each class, and says how the game moves it:

- most hang on the player: their bones are bones of the class (weapon_bone,
  prop_bone), which the taunt's own clip moves. The file holds the model, and
  the stage puts it on as any item;
- the others play a scene of their own beside him (a rocking chair). Their file
  has that as its one clip, and OWN before every bone's name, so that none is
  taken for one of his.

Both teams' skins are in the file. Run it again for a new taunt, and put its
files on the site before the table names the taunt. Game files are Valve's: the
output is served to players, never committed.
"""

import argparse
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import mdl  # noqa: E402
import mdl_glb  # noqa: E402
from add_clips import ClipWriter, bone_tracks, read_glb, write_glb  # noqa: E402
from clip_list import CLASS_MODELS  # noqa: E402
from pet_models import game_reader  # noqa: E402
from scene_image import SceneImage  # noqa: E402
from stances import ROOT_TURN, quat_mul  # noqa: E402
from taunt_clips import SCENES, TABLE, per_class, read_table  # noqa: E402
from toolkit import DEFAULT_ASSETS, DEFAULT_GAME  # noqa: E402
from trade_goods import resolve  # noqa: E402
from vdf import lower_keys, parse_vdf  # noqa: E402
from vpk import clean_path  # noqa: E402

FOLDER = os.path.join("models", "taunts")
SCHEMA = os.path.join("tf", "scripts", "items", "items_game.txt")
# Of a prop that plays its own scene, before the name of each bone.
OWN = "own_"
CLIP = "taunt"
TEAMS = (0, 1)
TEXTURE_SIZE = 512
# Parts that the game shows only during the taunt, by the end of the model's
# name: the pool (1) and the duck (8) of Pool Party.
BODY = {"pyro_poolparty.mdl": 9}
# Props whose place the player takes, and the second of his clip when he does
# (the Yeti smashes, then he stands there). The stage reads it from the file.
SWAP = {"yeti.mdl": 5.27}
# The stage lays an item's space a quarter about x (ITEM_SPACE_TURN in
# packages/tf-stage/src/dress.ts), so the file is turned back by as much.
_BACK = (-math.sqrt(0.5), 0, 0, math.sqrt(0.5))
ITEM_TURN = quat_mul(_BACK, ROOT_TURN)


def props_of(entry, image):
    """{class: (model, the sequences of its own scene)} of one taunt item."""
    taunt = entry.get("taunt", {})
    out = {}
    for cls in CLASS_MODELS:
        models = per_class(taunt, "custom_taunt_prop_per_class", cls)
        if models:
            scenes = [image.scene(path) for path in per_class(taunt, "custom_taunt_prop_scene_per_class", cls)]
            sequences = [name for scene in scenes if scene for name in scene["sequences"]]
            out[cls] = (clean_path(models[0]), tuple(sequences))
    return out


def by_name(table, model):
    """What a table says of a model by the end of its name; 0 for the others."""
    return next((value for name, value in table.items() if model.endswith(name)), 0)


def with_swap(glb, model):
    """The GLB, noting when the player takes the prop's place."""
    seconds = by_name(SWAP, model)
    if not seconds:
        return glb
    document, binary = read_glb(glb)
    document.setdefault("extras", {})["swap"] = seconds
    return write_glb(document, binary)


def still_prop(read, model):
    """The GLB of a prop that hangs on the player: what he has no bone for
    stands as in the first frame of the model's first sequence."""
    data = read(model)
    if data is None:
        raise FileNotFoundError(model)
    first = next((s["name"] for s in mdl.sequences(data) if s["anim"] and not s["delta"]), None)
    look = mdl_glb.Look(body=by_name(BODY, model), masks=True, rotation=ITEM_TURN, sequence=first, skins=TEAMS)
    return mdl_glb.convert(read, model, TEXTURE_SIZE, web=True, look=look)


def with_clip(glb, tracks, fps, frames):
    """The GLB with one clip, its bones renamed and standing in its first frame."""
    document, binary = read_glb(glb)
    for node in document["nodes"]:
        if node.get("name") in tracks and "mesh" not in node:
            quats, places = tracks[node["name"]]
            node.update(name=OWN + node["name"], rotation=list(quats[0]), translation=list(places[0]))
    document["animations"] = []
    writer = ClipWriter(document, binary)
    writer.add(CLIP, {OWN + bone: track for bone, track in tracks.items()}, fps, frames)
    return writer.glb()


def moving_prop(read, model, name):
    """The GLB of a prop that plays a sequence of its own beside the player."""
    glb, warnings = mdl_glb.convert(
        read, model, TEXTURE_SIZE, web=True, look=mdl_glb.Look(body=by_name(BODY, model), masks=True, skins=TEAMS)
    )
    found, ani, _ = mdl_glb._find_sequence(read, model, read(model), name)
    sequences = {s["name"].lower(): s for s in mdl.sequences(found)}
    sequence = sequences[name.lower()]
    # One that stands still has its moves in the layer it plays on top.
    if sequence["empty"] and sequence["layers"]:
        sequence = sequences[sequence["layers"][0].lower()]
    anim = sequence["anim"]
    return with_clip(glb, *bone_tracks(found, ani, anim)), warnings


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--tf2", default=os.path.dirname(DEFAULT_GAME), help="the Team Fortress 2 folder")
    parser.add_argument("--out", default=DEFAULT_ASSETS)
    parser.add_argument("--only", help="definition indexes, with commas")
    args = parser.parse_args(argv)
    read = game_reader(args.tf2)
    with open(os.path.join(args.tf2, SCHEMA), encoding="utf-8", errors="replace") as handle:
        schema = lower_keys(parse_vdf(handle.read(), escapes=False))["items_game"]
    image = SceneImage(read(SCENES))
    only = {int(number) for number in args.only.split(",")} if args.only else None
    done, failed = {}, 0
    for defindex in sorted(read_table(TABLE)):
        if only is not None and defindex not in only:
            continue
        entry = resolve(schema["items"][str(defindex)], schema["prefabs"])
        for cls, prop in props_of(entry, image).items():
            model, sequences = prop
            try:
                if prop not in done:
                    done[prop] = moving_prop(read, model, sequences[0]) if sequences else still_prop(read, model)
            except (ValueError, FileNotFoundError) as error:
                failed += 1
                print(f"{defindex} {cls}: FAILED, {error}")
                continue
            glb, warnings = done[prop]
            glb = with_swap(glb, model)
            folder = os.path.join(args.out, FOLDER, str(defindex))
            os.makedirs(folder, exist_ok=True)
            with open(os.path.join(folder, f"{cls}.glb"), "wb") as handle:
                handle.write(glb)
            print(f"{defindex} {cls}: {len(glb) // 1024} KB" + "".join(f"\n  {w}" for w in warnings))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
