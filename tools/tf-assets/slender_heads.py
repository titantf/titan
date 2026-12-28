"""The heads of the Slender Fortress bosses as GLB files, one per boss, as
lists/slender-heads.jsonl says (needs Pillow):

  python tools/tf-assets/slender_heads.py --game <files of the download server> \
      --vpk <TF2>/tf/tf2_misc_dir.vpk --vpk <TF2>/tf/tf2_textures_dir.vpk --out <folder> [key ...]

Writes boss-head-sf-<key>.glb. Each line of the list: the model, what is kept of
it (a bone, a box in inches, or all of it) and how it is turned to the viewer.
The game files are not ours: the output is served to players, never committed.
"""

import argparse
import json
import os

import mdl_glb

LIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "lists", "slender-heads.jsonl")


def heads():
    with open(LIST, encoding="utf-8") as handle:
        return [json.loads(line) for line in handle]


def look_of(head):
    """How the converter cuts and turns this head."""
    return mdl_glb.Look(
        bone=head.get("bone"),
        box=tuple(head["box"]) if "box" in head else None,
        turn=tuple(head["turn"]),
        skins=(head["skin"],) if "skin" in head else (),
        sequence=head.get("sequence"),
        without=tuple(head.get("without", ())),
        outline=tuple(head["outline"]) if "outline" in head else None,
        tinted=True,
    )


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("keys", nargs="*", help="only these bosses")
    parser.add_argument("--game", help="folder holding models/ and materials/")
    parser.add_argument("--vpk", action="append", default=[], help="a *_dir.vpk to read from")
    parser.add_argument("--out", required=True)
    args = parser.parse_args(argv)
    if not (args.game or args.vpk):
        parser.error("--game or --vpk")
    read = mdl_glb._reader(args.game, args.vpk)
    os.makedirs(args.out, exist_ok=True)
    for head in heads():
        if args.keys and head["key"] not in args.keys:
            continue
        glb, warnings = mdl_glb.convert(read, head["model"], 512, True, True, look_of(head))
        with open(os.path.join(args.out, f"boss-head-sf-{head['key']}.glb"), "wb") as handle:
            handle.write(glb)
        print(f"{head['key']}: {len(glb) // 1024} KB" + "".join(f"\n  {w}" for w in warnings))


if __name__ == "__main__":
    main()
