"""Inside Blender: one TF2 map, from its BSP to a raw GLB, its sky faces and
its spots on the floor.

  blender -b --factory-startup --python convert_map.py -- <job json>

maps.py writes the job:

  {"map": "ctf_2fort", "bsp": "<tf>/maps/ctf_2fort.bsp", "unit": 0.0254,
   "raw": "<work>/maps/raw/ctf_2fort.glb", "result": "<work>/maps/jobs/ctf_2fort.result.json",
   "sky": "sky_tf2_04", "sky_dir": "<out>/maps/sky", "skybox": [[x, y, z], [x, y, z]] | null,
   "texture": 1024, "prop_texture": 512, "cap": 8,
   "lightmap": "<out>/maps/light/ctf_2fort.png", "probes": "<out>/maps/light/ctf_2fort.json",
   "props": [{"model", "origin", "angles", "skin"}],
   "spots": [{"id", "name", "origin", "yaw", "lift"}]}   (Source units)

SourceIO imports the world, displacements, brush entities and props
(blender_map_scene.py), every material is made a plain one as it loads
(blender_map_materials.py), TF2's baked light becomes a lightmap atlas and
a second UV layer on brushes and displacements (blender_lightmap.py), the
scene is baked to static meshes with tool
faces and the 3D skybox cut away, each spot is put on open floor against
that mesh (spot_placement.py), and the sky's faces are written
(blender_sky.py), and the light probes mercs and props are lit with are
written (map_probes.py). The result json holds the spots in GLB space, the sky's
face files and counts. Prints "OK <map>" or "FAIL <map> <why>".
"""

import json
import os
import sys
import traceback

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # Blender leaves this folder off the path.
from blender_sourceio import script_args, start_sourceio  # noqa: E402

job_path = script_args(1)[0]
with open(job_path, encoding="utf-8") as handle:
    job = json.load(handle)

start_sourceio()

import blender_lightmap  # noqa: E402
import blender_map_materials  # noqa: E402
import blender_map_scene  # noqa: E402
from blender_sky import write_sky  # noqa: E402
from bsp import read_bsp  # noqa: E402
from bsp_light import read_light  # noqa: E402
from map_probes import build_probes, sun_of, write_probes  # noqa: E402
from SourceIO.blender_bindings.utils.resource_utils import deserialize_mounted_content  # noqa: E402
from SourceIO.library.shared.content_manager import ContentManager  # noqa: E402
from source_space import facing, gltf_point  # noqa: E402
from spot_placement import Placer, place_spots  # noqa: E402
from toolkit import make_log  # noqa: E402

note = make_log()


def skybox_box(unit):
    if not job.get("skybox"):
        return None
    low, high = job["skybox"]
    return tuple(v * unit for v in low), tuple(v * unit for v in high)


def export(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if os.path.exists(path):
        os.remove(path)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_image_format="WEBP",
        export_image_quality=85,
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_apply=False,
        export_yup=True,
        export_extras=False,
        export_lights=False,
        export_cameras=False,
    )
    return os.path.exists(path)


def convert():
    unit = job["unit"]
    box = skybox_box(unit)
    blender_map_materials.install(job["texture"], job["prop_texture"])
    blender_lightmap.install()
    blender_map_scene.import_map(job["bsp"], unit)
    note("imported", len(bpy.data.objects), "objects")
    note("left out", blender_map_scene.drop_entities(box), "entities")
    light = read_light(read_bsp(job["bsp"]))
    os.makedirs(os.path.dirname(job["lightmap"]), exist_ok=True)
    note("lightmap", blender_lightmap.bake(light, job["lightmap"], unit))
    blender_map_scene.add_props(job["props"], unit)
    note("loaded", blender_map_scene.load_props(), "prop placeholders")
    blender_map_materials.settle_unbuilt()
    objects = blender_map_scene.flatten(box)
    note("flattened to", len(objects), "objects,", len({o.data for o in objects}), "meshes")
    if not objects:
        return "no geometry left"
    blender_lightmap.keep_texture_uvs(objects)

    cast = blender_map_scene.caster(objects, unit)
    probes = build_probes(light, cast)
    write_probes(job["probes"], probes, sun_of(light), unit)
    note("probes", len(probes), "sunlit", sum(1 for p in probes if p[2]))

    placer = Placer(cast)
    placed, dropped = place_spots(placer, job["spots"], job["cap"])
    for ident, why in dropped.items():
        note("spot", ident, "dropped:", why)
    spots = [
        {"facing": facing(s["yaw"]), "id": s["id"], "name": s["name"], "position": gltf_point(s["point"], unit)}
        for s in placed
    ]

    content = ContentManager()
    deserialize_mounted_content(content)
    faces = write_sky(content, job["sky"], job["sky_dir"]) if job.get("sky") else None
    note("sky", job.get("sky"), "faces" if faces else "not found")

    if not export(job["raw"]):
        return "export wrote nothing"
    result = {
        "dropped": dropped,
        "meshes": len({o.data for o in objects}),
        "objects": len(objects),
        "sky": {"faces": [f"sky/{name}" for name in faces]} if faces else None,
        "spots": spots,
    }
    with open(job["result"], "w", encoding="utf-8") as handle:
        json.dump(result, handle, indent="\t")
    return None


try:
    problem = convert()
except Exception as error:  # noqa: BLE001
    traceback.print_exc()
    problem = f"{type(error).__name__}: {error}"
print(f"FAIL {job['map']} {problem}" if problem else f"OK {job['map']}", flush=True)
print("DONE 1", flush=True)
