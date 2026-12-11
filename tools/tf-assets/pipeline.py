"""TF2 item models and backpack icons, from the game's VPKs to web files.

  python -I pipeline.py --models <lists>\\models-all.txt --icons <lists>\\icons-all.txt \
      --out E:\\party-tf\\assets [--game <TF2 install>\\tf] [--work E:\\party-tf\\work] [--jobs 3]

This is our own GCFScape: it reads the game's VPK archives directly, so no
manual extraction step is needed.

For every model in the list (a path under models/, without .mdl) it

  1. pulls the model, its materials and their base textures out of
     tf2_misc_dir.vpk and tf2_textures_dir.vpk into <work>/tf,
  2. has Blender (convert_items.py) write a raw GLB into <work>/items-raw,
  3. shrinks it with gltf-transform (meshopt, WebP) into <out>/models.

Icons go to <out>/icons as WebP. Finished files are skipped, so a stopped run
picks up where it left off. <lists> is the folder items.py writes the lists
to (E:\\party-tf\\lists, from the game's items_game.txt); rerun it after a TF2
item update.
A report is written to <out>/manifest.json.
"""

import argparse
import concurrent.futures
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
# Run with python -I, which leaves the script's folder off the path.
sys.path.insert(0, HERE)

import mdl  # noqa: E402
import vmt  # noqa: E402
from toolkit import (  # noqa: E402
    add_tool_args,
    convert_items_chunk,
    make_log,
    open_game,
    optimize,
    read_list,
    run_chunks,
    tool_env,
)

parser = argparse.ArgumentParser()
# Each may be given more than once (starter, weapons, common cosmetics); the
# manifest then covers them all.
parser.add_argument("--models", action="append", default=[])
parser.add_argument("--icons", action="append", default=[])
parser.add_argument("--out", required=True)
add_tool_args(parser)
parser.add_argument("--jobs", type=int, default=3)
parser.add_argument("--chunk", type=int, default=80)
parser.add_argument("--limit", type=int, default=0)
parser.add_argument("--texture", type=int, default=512)
args = parser.parse_args()

TF = os.path.join(args.work, "tf")
RAW = os.path.join(args.work, "items-raw")
CHUNKS = os.path.join(args.work, "items-chunks")
OUT_MODELS = os.path.join(args.out, "models")
OUT_ICONS = os.path.join(args.out, "icons")
for folder in (TF, RAW, CHUNKS, OUT_MODELS, OUT_ICONS):
    os.makedirs(folder, exist_ok=True)

log = make_log()


# ---------- VPK ----------

GAME = open_game(args)
log("vpk index", len(GAME), "files")


def extract(path):
    """Writes one game file under <work>/tf; answers its bytes, or None."""
    return GAME.extract(path, TF)


# ---------- What a model needs ----------


def extract_material(vmt_path, depth=0):
    """Writes a material, what it includes and every base texture it names
    under <work>/tf; answers False when the game has no such material."""
    data = extract(vmt_path)
    if data is None:
        return False
    text = vmt.strip_comments(data.decode("utf-8", "replace"))
    include = vmt.include_of(text)
    if include and depth < 4:
        extract_material(include, depth + 1)
    for key, value in vmt.pairs(text):
        texture = vmt.texture_key(value) if key == "$basetexture" else ""
        if texture:
            extract(f"materials/{texture}.vtf")
    return True


def extract_model(key):
    data, problem = GAME.extract_model(key, TF)
    if problem:
        return problem
    names, folders = mdl.materials(data)
    for name in names:
        mdl.material_path(name, folders, extract_material)
    return None


def extract_icon(key):
    found = False
    for suffix in ("_large", ""):
        if extract(f"materials/{key}{suffix}.vtf") is not None:
            found = True
            break
    return None if found else "not in the game files"


# ---------- Work list ----------

models = read_list(args.models)
icons = read_list(args.icons)
if args.limit:
    models = models[: args.limit]
    icons = icons[: args.limit]


def web_model(key):
    return os.path.join(OUT_MODELS, *key.split("/")) + ".glb"


def raw_model(key):
    return os.path.join(RAW, *key.split("/")) + ".glb"


def web_icon(key):
    return os.path.join(OUT_ICONS, *key.split("/")) + ".webp"


report = {"failed": {}, "icons": 0, "models": 0}
todo = []
for key in models:
    if os.path.exists(web_model(key)):
        report["models"] += 1
        continue
    if os.path.exists(raw_model(key)):
        continue
    problem = extract_model(key)
    if problem:
        report["failed"][f"model {key}"] = problem
    else:
        todo.append(("model", key))
for key in icons:
    if os.path.exists(web_icon(key)):
        report["icons"] += 1
        continue
    problem = extract_icon(key)
    if problem:
        report["failed"][f"icon {key}"] = problem
    else:
        todo.append(("icon", key))
log("extracted; to convert:", len(todo), "already done:", report["models"], "models", report["icons"], "icons")

# ---------- Blender ----------

env = tool_env(args)


def run_chunk(number, jobs):
    return convert_items_chunk(args, env, CHUNKS, number, jobs, (TF, RAW, OUT_ICONS), args.texture)


chunks = [todo[i : i + args.chunk] for i in range(0, len(todo), args.chunk)]
report["failed"].update(run_chunks(chunks, args.jobs, run_chunk, log, "blender chunk"))

# ---------- Shrinking ----------


def shrink(key):
    src, dst = raw_model(key), web_model(key)
    if not os.path.exists(src):
        return key, "no raw glb"
    problem = optimize(
        args,
        env,
        src,
        dst,
        ["--compress", "meshopt", "--texture-compress", "webp", "--texture-size", str(args.texture)],
    )
    return key, problem


pending = [key for key in models if not os.path.exists(web_model(key)) and os.path.exists(raw_model(key))]
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    for count, (key, problem) in enumerate(pool.map(shrink, pending), 1):
        if problem:
            report["failed"][f"model {key}"] = problem
        if count % 50 == 0:
            log("shrunk", count, "of", len(pending))

report["models"] = sum(1 for key in models if os.path.exists(web_model(key)))
report["icons"] = sum(1 for key in icons if os.path.exists(web_icon(key)))
report["bytes"] = sum(os.path.getsize(web_model(key)) for key in models if os.path.exists(web_model(key)))
report["wanted"] = {"icons": len(icons), "models": len(models)}
with open(os.path.join(args.out, "manifest.json"), "w", encoding="utf-8") as handle:
    json.dump(report, handle, indent="\t", sort_keys=True)
log(
    "done:",
    report["models"],
    "of",
    len(models),
    "models,",
    report["icons"],
    "of",
    len(icons),
    "icons,",
    f"{report['bytes'] / 1e6:.1f} MB,",
    len(report["failed"]),
    "failed",
)
for name, problem in list(report["failed"].items())[:40]:
    log("  FAILED", name, "->", problem)
