"""TF2's BLU team skins, from the game's VPKs to web files for the stage.

  python -I skins.py --out E:\\party-tf\\assets [--models E:\\party-tf\\lists\\models-all.txt] \
      [--game <TF2 install>\\tf] [--work E:\\party-tf\\work] [--jobs 3] [--dry]

The class models and the item GLBs are converted in their RED look (skin 0).
For the nine class models and every item in the lists this reads the skin
families (mdl.py); where skin 1 (BLU) uses another material than skin 0, it
reads both materials (vmt.py) and notes what BLU changes: another base
texture, another tint. Each BLU texture is written once as
<out>/skins/<texture>.webp (Blender, convert_items.py texture jobs), and the
index <out>/skins/blu.json maps each RED material, by the path the GLBs name
it, to its BLU look:

  {"version": 1, "materials": {
     "models/player/soldier/soldier_red": {"map": "models/player/soldier/soldier_blue"},
     "models/player/items/scout/cap_red": {"tint": "#5885a2"}}}

The stage (packages/tf-stage/src/team-skins.ts) puts these on a BLU merc, so a
model is loaded once whichever team wears it. Finished textures are skipped,
so a stopped run picks up where it left off; <out>/skins/manifest.json lists
what failed.
"""

import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
# Run with python -I, which leaves the script's folder off the path.
sys.path.insert(0, HERE)

import mdl  # noqa: E402
import vmt  # noqa: E402
from clip_list import CLASS_MODELS  # noqa: E402
from toolkit import (  # noqa: E402
    DEFAULT_LISTS,
    add_tool_args,
    convert_items_chunk,
    make_log,
    open_game,
    read_list,
    run_chunks,
    tool_env,
)

INDEX_VERSION = 1
WHITE = "#ffffff"

parser = argparse.ArgumentParser()
parser.add_argument("--out", required=True)
parser.add_argument("--models", action="append", default=[])
add_tool_args(parser)
parser.add_argument("--jobs", type=int, default=3)
parser.add_argument("--chunk", type=int, default=150)
# Item textures as large as pipeline.py writes them; the class bodies larger.
parser.add_argument("--texture", type=int, default=512)
parser.add_argument("--class-texture", type=int, default=1024)
# Reads and reports what BLU changes, and converts and writes nothing.
parser.add_argument("--dry", action="store_true")
args = parser.parse_args()

TF = os.path.join(args.work, "tf")
RAW = os.path.join(args.work, "skins-raw")
CHUNKS = os.path.join(args.work, "skins-chunks")
OUT = os.path.join(args.out, "skins")
for folder in (TF, RAW, CHUNKS, OUT):
    os.makedirs(folder, exist_ok=True)

log = make_log()
GAME = open_game(args)
log("vpk index", len(GAME), "files")


def read_text(path):
    data = GAME.read(path)
    return None if data is None else data.decode("utf-8", "replace")


def has_file(path):
    return GAME.read(path) is not None


def team_pairs(key):
    """(RED material, BLU material) for each slot whose BLU material is
    another one, by path under materials/; None when the model is missing."""
    data = GAME.read(f"models/{key}.mdl")
    if data is None:
        return None
    families = mdl.skins(data)
    if len(families) < 2:
        return []
    _, folders = mdl.materials(data)
    pairs = []
    for red, blu in zip(families[0], families[1]):
        if not (red and blu) or red == blu:
            continue
        red_path = mdl.material_path(red, folders, has_file)
        blu_path = mdl.material_path(blu, folders, has_file)
        if red_path and blu_path and red_path != blu_path:
            pairs.append((red_path, blu_path))
    return pairs


def blu_look(red_path, blu_path):
    """What the BLU material changes: {"map": texture} when it has another
    base texture, {"tint": "#rrggbb"} when another tint."""
    red = vmt.params(read_text, f"materials/{red_path}.vmt") or {}
    blu = vmt.params(read_text, f"materials/{blu_path}.vmt") or {}
    look = {}
    red_map = vmt.texture_key(red.get("$basetexture", ""))
    blu_map = vmt.texture_key(blu.get("$basetexture", ""))
    if blu_map and blu_map != red_map:
        look["map"] = blu_map
    red_tint, blu_tint = vmt.tint(red), vmt.tint(blu)
    if blu_tint != red_tint:
        look["tint"] = blu_tint or WHITE
    return look


# ---------- What BLU changes ----------

classes = [f"player/{model}" for model in CLASS_MODELS.values()]
items = read_list(args.models or [os.path.join(DEFAULT_LISTS, "models-all.txt")])
looks = {}
class_maps = set()
missing = []
for key in classes + items:
    pairs = team_pairs(key)
    if pairs is None:
        missing.append(key)
        continue
    for red_path, blu_path in pairs:
        if red_path in looks:
            continue
        look = blu_look(red_path, blu_path)
        if not look:
            continue
        looks[red_path] = look
        if key in classes and "map" in look:
            class_maps.add(look["map"])
log("models read:", len(classes) + len(items) - len(missing), "missing:", len(missing), "BLU materials:", len(looks))
if args.dry:
    maps = {look["map"] for look in looks.values() if "map" in look}
    log("dry run:", len(maps), "BLU textures,", len(class_maps), "of them on class models")
    for red_path in [path for path in looks if path.startswith("models/player/") and "/items/" not in path][:12]:
        log("  ", red_path, "->", looks[red_path])
    sys.exit(0)

# ---------- Textures ----------


def web_texture(texture):
    return os.path.join(OUT, *texture.split("/")) + ".webp"


failed = {}
todo = {args.class_texture: [], args.texture: []}
for texture in sorted({look["map"] for look in looks.values() if "map" in look}):
    if os.path.exists(web_texture(texture)):
        continue
    if GAME.extract(f"materials/{texture}.vtf", TF) is None:
        failed[f"texture {texture}"] = "not in the game files"
        continue
    size = args.class_texture if texture in class_maps else args.texture
    todo[size].append(("texture", texture))
log("textures to convert:", sum(len(jobs) for jobs in todo.values()))

env = tool_env(args)
for size, jobs in todo.items():
    chunks = [jobs[i : i + args.chunk] for i in range(0, len(jobs), args.chunk)]

    chunk_dir = os.path.join(CHUNKS, str(size))
    os.makedirs(chunk_dir, exist_ok=True)

    def run_chunk(number, chunk, size=size, chunk_dir=chunk_dir):
        return convert_items_chunk(args, env, chunk_dir, number, chunk, (TF, RAW, OUT), size)

    failed.update(run_chunks(chunks, args.jobs, run_chunk, log, f"blender {size} px chunk"))

# ---------- Index ----------

index = {}
for red_path, look in sorted(looks.items()):
    kept = dict(look)
    if "map" in kept and not os.path.exists(web_texture(kept["map"])):
        del kept["map"]
    if kept:
        index[red_path] = kept
with open(os.path.join(OUT, "blu.json"), "w", encoding="utf-8") as handle:
    json.dump({"materials": index, "version": INDEX_VERSION}, handle, indent="\t", sort_keys=True)
report = {
    "failed": failed,
    "materials": len(index),
    "missing models": missing,
    "textures": sum(1 for look in index.values() if "map" in look),
}
with open(os.path.join(OUT, "manifest.json"), "w", encoding="utf-8") as handle:
    json.dump(report, handle, indent="\t", sort_keys=True)
log("done:", len(index), "BLU materials,", report["textures"], "with their own texture,", len(failed), "failed")
for name, problem in list(failed.items())[:40]:
    log("  FAILED", name, "->", problem)
