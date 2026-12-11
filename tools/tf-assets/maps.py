"""TF2 maps for Easy SFM, from the game's BSPs to GLBs the stage can load.

  python -I maps.py [--maps ctf_2fort,cp_well] [--force] [--out E:\\party-tf\\assets] \
      [--list lists/maps.txt] [--texture 1024] [--prop-texture 512] [--game <TF2 install>\\tf]

For every map in the list (lists/maps.txt, its format at its top) it

  1. reads the BSP's entity lump (bsp.py, map_entities.py): spawns, intel,
     control points and the cart's start as spot candidates, the sun and
     ambient light, the sky's name, and where the 3D skybox is,
  2. has Blender (convert_map.py) import the map with SourceIO, bake it to
     static meshes with plain textured materials, put the spots on open
     floor and write the sky's six faces to <out>/maps/sky, and write TF2's
     baked light: a lightmap atlas and light probes in <out>/maps/light,
  3. shrinks the raw GLB with gltf-transform (meshopt, WebP at most
     --texture px, dedup, prune, weld, instancing, meshes joined per
     material) into <out>/maps/<id>.glb; over 40 MB it is shrunk again with
     512 px textures, over 80 MB the map fails,
  4. writes <out>/maps/index.json from every map present (the format is in
     map_index.py) and <out>/maps/manifest.json (per map: bytes, triangles,
     textures, seconds, spots dropped; and the maps that failed and why).

A map already written for the same inputs (BSP, list entry, options and the
converter's code) is skipped unless --force. A map that fails is logged as
"FAIL <map> <why>", keeps its last good GLB, and the run goes on.
"""

import argparse
import hashlib
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
# Run with python -I, which leaves the script's folder off the path.
sys.path.insert(0, HERE)

from bsp import read_bsp  # noqa: E402
from map_entities import flag_props, light, sky_camera, sky_name, spot_candidates  # noqa: E402
from map_index import build_index, glb_stats, read_manifest, write_json, written_for  # noqa: E402
from map_list import read_map_list  # noqa: E402
from source_space import UNIT  # noqa: E402
from toolkit import DEFAULT_ASSETS, add_tool_args, make_log, optimize, read_results, run_blender, tool_env  # noqa: E402

TARGET_BYTES = 40_000_000
CAP_BYTES = 80_000_000
SMALL_TEXTURE = 512
# The code that shapes a map's files; a change to any of it converts again.
CONVERTER = (
    "bsp.py",
    "bsp_light.py",
    "lightmap_atlas.py",
    "map_probes.py",
    "blender_lightmap.py",
    "blender_map_materials.py",
    "blender_map_scene.py",
    "blender_sky.py",
    "convert_map.py",
    "map_entities.py",
    "source_space.py",
    "spot_placement.py",
)

parser = argparse.ArgumentParser()
parser.add_argument("--out", default=DEFAULT_ASSETS)
parser.add_argument("--list", default=os.path.join(HERE, "lists", "maps.txt"))
parser.add_argument("--maps", default="", help="comma-separated map ids; all in the list when left out")
parser.add_argument("--force", action="store_true")
parser.add_argument("--texture", type=int, default=1024)
parser.add_argument("--prop-texture", type=int, default=512)
parser.add_argument("--spots", type=int, default=8, help="most spots per map")
add_tool_args(parser)
args = parser.parse_args()

OUT = os.path.join(args.out, "maps")
WORK = os.path.join(args.work, "maps")
for folder in (OUT, os.path.join(OUT, "sky"), os.path.join(OUT, "light"), os.path.join(WORK, "raw"), os.path.join(WORK, "jobs")):
    os.makedirs(folder, exist_ok=True)
MANIFEST = os.path.join(OUT, "manifest.json")

log = make_log()
env = tool_env(args)


def code_digest():
    digest = hashlib.sha1()
    for name in CONVERTER:
        with open(os.path.join(HERE, name), "rb") as handle:
            digest.update(handle.read())
    return digest.hexdigest()


def skybox(bsp, entities, spawns):
    """The 3D skybox's box (Source units), or None when the map has none or
    its area would take in the playable map too."""
    camera = sky_camera(entities)
    if camera is None:
        return None
    box = bsp.area_bounds(bsp.leaf_at(camera).area)
    if box is None:
        return None
    if any(all(box[0][k] <= s["origin"][k] <= box[1][k] for k in range(3)) for s in spawns):
        log("  3D skybox area holds a spawn; nothing cut as skybox")
        return None
    return [list(box[0]), list(box[1])]


def plan(entry):
    """Everything about a map that comes from its BSP and the list."""
    path = os.path.join(args.game, "maps", entry["id"] + ".bsp")
    if not os.path.exists(path):
        return None, f"no {entry['id']}.bsp in the game's maps"
    bsp = read_bsp(path)
    entities = bsp.entities()
    spots = spot_candidates(entities, entry["spots"])
    job = {
        "bsp": path,
        "cap": args.spots,
        "map": entry["id"],
        "prop_texture": args.prop_texture,
        "props": flag_props(entities),
        "sky": sky_name(entities),
        "skybox": skybox(bsp, entities, spots),
        "spots": spots,
        "texture": args.texture,
        "unit": UNIT,
    }
    stat = os.stat(path)
    inputs = {"bsp": [stat.st_size, int(stat.st_mtime)], "code": code_digest(), "entry": entry, "job": job}
    job["inputs"] = hashlib.sha1(json.dumps(inputs, sort_keys=True).encode("utf-8")).hexdigest()[:16]
    job["light"] = light(entities)
    return job, None


def shrink(raw, glb):
    """gltf-transform into the map's GLB, again with smaller textures when
    it is over the target. Answers None or why the map fails."""
    # Unused attributes stay: the lightmap's UV set (TEXCOORD_1) is read by
    # the stage, not by any glTF material, and pruning would drop it.
    flags = ["--compress", "meshopt", "--texture-compress", "webp", "--prune-attributes", "false"]
    problem = optimize(args, env, raw, glb, [*flags, "--texture-size", str(args.texture)])
    if problem:
        return f"gltf-transform: {problem}"
    if os.path.getsize(glb) > TARGET_BYTES and args.texture > SMALL_TEXTURE:
        log("  over", TARGET_BYTES // 1_000_000, "MB, shrinking textures to", SMALL_TEXTURE, "px")
        smaller = glb[: -len(".glb")] + ".small.glb"
        problem = optimize(args, env, glb, smaller, [*flags, "--texture-size", str(SMALL_TEXTURE)])
        if problem:
            return f"gltf-transform (512 px): {problem}"
        os.replace(smaller, glb)
    if os.path.getsize(glb) > CAP_BYTES:
        size = os.path.getsize(glb)
        os.remove(glb)
        return f"{size / 1e6:.1f} MB is over the {CAP_BYTES // 1_000_000} MB cap"
    return None


def convert(entry, job):
    """Blender, then gltf-transform. Answers the map's record, or None and
    why it failed."""
    started = time.time()
    jobs = os.path.join(WORK, "jobs")
    raw = os.path.join(WORK, "raw", entry["id"] + ".glb")
    result_path = os.path.join(jobs, entry["id"] + ".result.json")
    log_path = os.path.join(jobs, entry["id"] + ".log")
    job_path = os.path.join(jobs, entry["id"] + ".json")
    for stale in (raw, result_path):
        if os.path.exists(stale):
            os.remove(stale)
    blender_job = {key: job[key] for key in job if key not in ("inputs", "light")}
    light_files = {"atlas": f"light/{entry['id']}.png", "probes": f"light/{entry['id']}.json"}
    blender_job.update(
        raw=raw,
        result=result_path,
        sky_dir=os.path.join(OUT, "sky"),
        lightmap=os.path.join(OUT, light_files["atlas"]),
        probes=os.path.join(OUT, light_files["probes"]),
    )
    write_json(job_path, blender_job)
    run_blender(args, env, os.path.join(HERE, "convert_map.py"), [job_path], log_path)
    _done, failed = read_results(log_path, 1, [entry["id"]])
    if entry["id"] in failed:
        return None, failed[entry["id"]]
    with open(result_path, encoding="utf-8") as handle:
        result = json.load(handle)
    glb = os.path.join(OUT, entry["id"] + ".glb")
    problem = shrink(raw, glb)
    if problem:
        return None, problem
    stats = glb_stats(glb)
    record = {
        "ambient": job["light"]["ambient"],
        "bytes": os.path.getsize(glb),
        "dropped": result["dropped"],
        "file": entry["id"] + ".glb",
        "id": entry["id"],
        "inputs": job["inputs"],
        "light": light_files,
        "name": entry["name"],
        "seconds": round(time.time() - started, 1),
        "sky": result["sky"],
        "spots": result["spots"],
        "sun": job["light"]["sun"],
        "textures": stats["textures"],
        "triangles": stats["triangles"],
        "unit": UNIT,
    }
    return record, None


entries = read_map_list(args.list)
wanted = {name.strip() for name in args.maps.split(",") if name.strip()}
unknown = wanted - {entry["id"] for entry in entries}
for name in sorted(unknown):
    log("FAIL", name, "is not in", os.path.basename(args.list))
manifest = read_manifest(MANIFEST)
for entry in entries:
    if wanted and entry["id"] not in wanted:
        continue
    job, problem = plan(entry)
    if job and not args.force and written_for(manifest["maps"].get(entry["id"]), job["inputs"], OUT):
        log(entry["id"], "already written for these inputs")
        continue
    if job:
        log(entry["id"], len(job["spots"]), "spot candidates, sky", job["sky"] or "none")
        record, problem = convert(entry, job)
    if problem:
        manifest["failed"][entry["id"]] = problem
        log("FAIL", entry["id"], problem)
    else:
        manifest["maps"][entry["id"]] = record
        manifest["failed"].pop(entry["id"], None)
        log(
            "OK",
            entry["id"],
            f"{record['bytes'] / 1e6:.1f} MB,",
            record["triangles"],
            "triangles,",
            record["textures"],
            "textures,",
            len(record["spots"]),
            "spots,",
            f"{record['seconds']} s",
        )
        if len(record["spots"]) < 4:
            log("  only", len(record["spots"]), "spots fit; dropped:", record["dropped"])
    write_json(MANIFEST, manifest)
    write_json(os.path.join(OUT, "index.json"), build_index(manifest["maps"], [e["id"] for e in entries], OUT))

index = build_index(manifest["maps"], [e["id"] for e in entries], OUT)
write_json(os.path.join(OUT, "index.json"), index)
log("done:", len(index["maps"]), "maps in index.json,", len(manifest["failed"]), "failed")
sys.exit(1 if unknown or any(m in manifest["failed"] for m in (wanted or {e["id"] for e in entries})) else 0)
