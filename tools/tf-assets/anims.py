"""TF2's animations per class, from the game's VPKs to clips for the stage.

  python -I anims.py --out E:\\party-tf\\assets [--list lists/anims.txt] \
      [--classes soldier,heavy] [--game <TF2 install>\\tf] [--work E:\\party-tf\\work]

For every class it

  1. pulls the class model and the animation models it includes
     (<class>_animations.mdl, the workshop taunts' <class>_workshop_animations.mdl)
     out of tf2_misc_dir.vpk into <work>/tf,
  2. reads their sequence tables (mdl.py) and picks the clips the list
     (lists/anims.txt) asks for,
  3. has Blender (convert_anims.py) put those clips on the class skeleton the
     stage uses and write one GLB of them into <work>/anims-raw,
  4. shrinks it with gltf-transform (meshopt, keyframes deduplicated) into
     <out>/anims/<class>.glb, beside the clip index <out>/anims/<class>.json:

       {"v": 1, "class": "soldier", "fps": 30, "list": "<hash>",
        "clips": [{"name": "kazotsky_kick", "title": "Kazotsky Kick",
                   "category": "taunt", "length": 11.73, "loop": true}, ...]}

A class whose clips are already written for the same picks is skipped, so a
stopped run picks up where it left off. <out>/anims/manifest.json reports per
class the clips written, the ones that failed and why, and the list's clips
the class does not have.
"""

import argparse
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
# Run with python -I, which leaves the script's folder off the path.
sys.path.insert(0, HERE)

from clip_list import CLASS_MODELS, class_sequences, expand, read_clip_list  # noqa: E402
from toolkit import add_tool_args, make_log, open_game, optimize, read_results, run_blender, tool_env  # noqa: E402

INDEX_VERSION = 1
FPS = 30

parser = argparse.ArgumentParser()
parser.add_argument("--out", required=True)
parser.add_argument("--list", default=os.path.join(HERE, "lists", "anims.txt"))
parser.add_argument("--classes", default=",".join(CLASS_MODELS))
add_tool_args(parser)
args = parser.parse_args()

TF = os.path.join(args.work, "tf")
RAW = os.path.join(args.work, "anims-raw")
JOBS = os.path.join(args.work, "anims-jobs")
OUT = os.path.join(args.out, "anims")
for folder in (TF, RAW, JOBS, OUT):
    os.makedirs(folder, exist_ok=True)

log = make_log()
GAME = open_game(args, textures=False)
log("vpk index", len(GAME), "files")
env = tool_env(args)


def index_path(cls):
    return os.path.join(OUT, f"{cls}.json")


def written_for(cls, digest):
    """True when this class's clips are on disk for exactly these picks."""
    try:
        with open(index_path(cls), encoding="utf-8") as handle:
            index = json.load(handle)
    except (OSError, ValueError):
        return False
    return index.get("list") == digest and os.path.exists(os.path.join(OUT, f"{cls}.glb"))


def convert(cls, clips):
    """Blender, then gltf-transform. Answers the clips written and
    {clip: why} for the rest."""
    job_path = os.path.join(JOBS, f"{cls}.json")
    raw_path = os.path.join(RAW, f"{cls}.glb")
    log_path = os.path.join(JOBS, f"{cls}.log")
    job = {
        "clips": [{key: clip[key] for key in ("anim", "base", "clip", "post", "source")} for clip in clips],
        "fps": FPS,
        "model": f"player/{CLASS_MODELS[cls]}",
    }
    with open(job_path, "w", encoding="utf-8") as handle:
        json.dump(job, handle, indent="\t")
    if os.path.exists(raw_path):
        os.remove(raw_path)
    run_blender(args, env, os.path.join(HERE, "convert_anims.py"), [TF, job_path, raw_path], log_path)
    done, failed = read_results(log_path, 1, [clip["clip"] for clip in clips])
    if not os.path.exists(raw_path):
        return set(), {clip["clip"]: failed.get(clip["clip"], "Blender wrote no GLB") for clip in clips}
    problem = optimize(
        args,
        env,
        raw_path,
        os.path.join(OUT, f"{cls}.glb"),
        [
            "--compress",
            "meshopt",
            "--texture-compress",
            "false",
            # A skeleton without a skin is still a skeleton: keep every bone
            # where it is and named as it is.
            "--flatten",
            "false",
            "--join",
            "false",
            "--instance",
            "false",
            "--palette",
            "false",
            "--simplify",
            "false",
            # Bones nothing animates are leaves; pruning would drop them.
            "--prune",
            "false",
        ],
    )
    if problem:
        return set(), {clip["clip"]: f"gltf-transform: {problem}" for clip in clips}
    return done, failed


def write_index(cls, clips, done, digest):
    entries = [
        {
            "category": clip["category"],
            "length": round(clip["seconds"], 3),
            "loop": clip["loop"],
            "name": clip["clip"],
            "title": clip["title"],
        }
        for clip in clips
        if clip["clip"] in done
    ]
    index = {"class": cls, "clips": entries, "fps": FPS, "list": digest, "v": INDEX_VERSION}
    with open(index_path(cls), "w", encoding="utf-8") as handle:
        json.dump(index, handle, indent="\t")
    return len(entries)


entries = read_clip_list(args.list)
manifest_path = os.path.join(OUT, "manifest.json")
try:
    with open(manifest_path, encoding="utf-8") as handle:
        manifest = json.load(handle)
except (OSError, ValueError):
    manifest = {}

for cls in [name.strip() for name in args.classes.split(",") if name.strip()]:
    if cls not in CLASS_MODELS:
        log("unknown class", cls)
        continue
    sequences = class_sequences(GAME, CLASS_MODELS[cls], TF)
    clips, missing = expand(entries, cls, sequences)
    digest = hashlib.sha1(json.dumps(clips, sort_keys=True).encode("utf-8")).hexdigest()[:16]
    if written_for(cls, digest):
        log(cls, "already written for these picks")
        continue
    log(cls, len(clips), "clips to convert,", len(missing), "not in this class")
    done, failed = convert(cls, clips)
    written = write_index(cls, clips, done, digest) if done else 0
    manifest[cls] = {"clips": written, "failed": failed, "not in this class": missing}
    log(cls, written, "clips written,", len(failed), "failed")
    for clip, why in failed.items():
        log("  FAILED", cls, clip, "->", why)
    with open(manifest_path, "w", encoding="utf-8") as handle:
        json.dump(manifest, handle, indent="\t", sort_keys=True)

total = sum(entry.get("clips", 0) for entry in manifest.values())
failures = sum(len(entry.get("failed", {})) for entry in manifest.values())
log("done:", total, "clips over", len(manifest), "classes,", failures, "failed")
