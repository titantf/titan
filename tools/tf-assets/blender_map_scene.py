"""Inside Blender: one TF2 map as plain static meshes, ready for glTF.

  import_map(bsp_path, unit)       SourceIO's BSP import: world, displacements,
                                   brush entities, prop placeholders
  drop_entities(box)               leaves out what is not part of the look
  add_props(props, unit)           placeholders SourceIO does not make (intel)
  load_props()                     SourceIO loads every placeholder's model
  flatten(box) -> objects          every visible mesh baked in place, posed,
                                   tool faces and the 3D skybox cut away
  caster(objects, unit)            a ray cast for spot_placement.py

`box` is the 3D skybox's ((x, y, z), (x, y, z)) in Blender units, or None.
Used by convert_map.py.
"""

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from SourceIO.blender_bindings.source1.bsp.entities import base_entity_handler
from SourceIO.library.utils.math_utilities import convert_rotation_source1_to_blender

from blender_map_materials import is_hidden, is_water

# Brush and point entities with no look of their own (volumes, hints,
# respawn barriers only the other team sees).
DROPPED = {
    "dispenser_touch_trigger",
    "func_areaportal",
    "func_areaportalwindow",
    "func_capturezone",
    "func_clip_vphysics",
    "func_dustcloud",
    "func_dustmotes",
    "func_flagdetectionzone",
    "func_ladderendpoint",
    "func_nav_prefer",
    "func_nobuild",
    "func_nogrenades",
    "func_occluder",
    "func_regenerate",
    "func_respawnflag",
    "func_respawnroom",
    "func_respawnroomvisualizer",
    "func_smokevolume",
    "func_suggested_build",
    "func_tf_capture_zone",
    "func_upgradestation",
    "func_useableladder",
}


def _no_equirect_sky(*_args, **_kwargs):
    raise base_entity_handler.SkyboxException("sky faces are written by blender_sky.py")


def import_map(bsp_path, unit):
    # SourceIO's own sky is one 4096 px panorama; the stage takes cube faces.
    base_entity_handler.load_skybox_texture = _no_equirect_sky
    bpy.ops.sourceio.bsp(
        filepath=bsp_path,
        discover_resources=True,
        scale=unit,
        import_textures=True,
        import_cubemaps=False,
        load_static_props=True,
        load_props=True,
        load_lights=False,
        load_decals=False,
        load_info=False,
        load_triggers=False,
        load_logic=False,
        load_ropes=False,
        use_bvlg=False,
    )


def _entity(obj):
    data = obj.get("entity_data")
    entity = data.get("entity") if data else None
    return entity.to_dict() if hasattr(entity, "to_dict") else dict(entity or {})


def _inside(box, point):
    return box is not None and all(box[0][k] <= point[k] <= box[1][k] for k in range(3))


def _not_shown(entity):
    classname = str(entity.get("classname", "")).lower()
    return (
        classname in DROPPED
        or classname.startswith("trigger_")
        or str(entity.get("startdisabled", "0")) == "1"
        or str(entity.get("rendermode", "0")) == "10"
    )


def drop_entities(box):
    """Removes entities that are not seen in play and placeholders in the
    3D skybox; answers how many went."""
    # Static prop placeholders are made after SourceIO's last update.
    bpy.context.view_layer.update()
    doomed = [
        obj
        for obj in bpy.data.objects
        if obj.get("entity_data")
        and (_not_shown(_entity(obj)) or (obj.type == "EMPTY" and _inside(box, obj.matrix_world.translation)))
    ]
    bpy.data.batch_remove(doomed)
    return len(doomed)


def add_props(props, unit):
    """Placeholders like SourceIO's static props, for models it does not
    place itself: {"model", "origin", "angles", "skin"} in Source units."""
    for n, prop in enumerate(props):
        obj = bpy.data.objects.new(f"party_prop_{n}", None)
        obj.location = Vector(prop["origin"]) * unit
        obj.rotation_euler = convert_rotation_source1_to_blender(prop["angles"])
        obj.scale = (unit, unit, unit)
        skin = str(prop["skin"])
        obj["entity_data"] = {
            "entity": {"angles": " ".join(map(str, prop["angles"])), "skin": skin, "type": "static_prop"},
            "prop_path": prop["model"],
            "scale": unit,
            "skin": skin,
            "type": "static_props",
        }
        bpy.context.scene.collection.objects.link(obj)


def load_props():
    """SourceIO's "Load Entity" on every placeholder, models shared as
    collection instances; answers how many placeholders there were."""
    targets = [o for o in bpy.data.objects if o.get("entity_data") and o["entity_data"].get("prop_path")]
    settings = bpy.context.scene.sourceio_props
    settings.use_instances = True
    settings.import_materials = True
    settings.import_physics = False
    settings.use_bvlg = False
    if targets:
        with bpy.context.temp_override(selected_objects=targets):
            bpy.ops.sourceio.load_placeholder()
    return len(targets)


def _cut(mesh, box):
    """Drops faces of hidden materials and, in world space, faces inside
    the 3D skybox; answers the faces left."""
    hidden = {n for n, material in enumerate(mesh.materials) if is_hidden(material)}
    if not hidden and box is None:
        return len(mesh.polygons)
    shape = bmesh.new()
    shape.from_mesh(mesh)
    doomed = [f for f in shape.faces if f.material_index in hidden or _inside(box, f.calc_center_median())]
    if doomed:
        bmesh.ops.delete(shape, geom=doomed, context="FACES")
        shape.to_mesh(mesh)
    shape.free()
    return len(mesh.polygons)


def flatten(box):
    """Every mesh the scene shows (instances included) as a plain object in
    its own collection, modifiers applied (posed props), everything else
    removed. A shared model stays one mesh; meshes of one place (world,
    brushes, displacements) are cut against the 3D skybox."""
    depsgraph = bpy.context.evaluated_depsgraph_get()
    seen = [
        (inst.object.original, inst.is_instance, inst.matrix_world.copy())
        for inst in depsgraph.object_instances
        if inst.object.type == "MESH"
    ]
    shared, placed = {}, []
    for original, instanced, matrix in seen:
        if instanced:
            if _inside(box, matrix.translation):
                continue
            if original.name not in shared:
                mesh = bpy.data.meshes.new_from_object(original.evaluated_get(depsgraph), depsgraph=depsgraph)
                shared[original.name] = mesh if _cut(mesh, None) else None
            if shared[original.name] is not None:
                placed.append((shared[original.name], matrix))
        else:
            mesh = bpy.data.meshes.new_from_object(original.evaluated_get(depsgraph), depsgraph=depsgraph)
            mesh.transform(matrix)
            if _cut(mesh, box):
                placed.append((mesh, None))
    keep = bpy.data.collections.new("party_map")
    bpy.context.scene.collection.children.link(keep)
    objects = []
    for n, (mesh, matrix) in enumerate(placed):
        obj = bpy.data.objects.new(f"map_{n}", mesh)
        if matrix is not None:
            obj.matrix_world = matrix
        keep.objects.link(obj)
        objects.append(obj)
    kept = set(objects)
    bpy.data.batch_remove([o for o in bpy.data.objects if o not in kept])
    return objects


def caster(objects, unit):
    """A ray cast against the map's solid faces (water left out), in Source
    units: cast(origin, direction, distance) -> distance or None."""
    points, triangles, count = [], [], 0
    for obj in objects:
        mesh = obj.data
        mesh.calc_loop_triangles()
        corners = np.empty(len(mesh.vertices) * 3, dtype=np.float64)
        mesh.vertices.foreach_get("co", corners)
        corners = corners.reshape(-1, 3)
        matrix = np.array(obj.matrix_world)
        corners = corners @ matrix[:3, :3].T + matrix[:3, 3]
        tris = np.empty(len(mesh.loop_triangles) * 3, dtype=np.int64)
        mesh.loop_triangles.foreach_get("vertices", tris)
        slots = np.empty(len(mesh.loop_triangles), dtype=np.int64)
        mesh.loop_triangles.foreach_get("material_index", slots)
        wet = [n for n, material in enumerate(mesh.materials) if is_water(material)]
        tris = tris.reshape(-1, 3)[~np.isin(slots, wet)]
        points.append(corners)
        triangles.append(tris + count)
        count += len(corners)
    if not points:
        return lambda origin, direction, distance: None
    tree = BVHTree.FromPolygons(np.concatenate(points).tolist(), np.concatenate(triangles).tolist())

    def cast(origin, direction, distance):
        hit = tree.ray_cast(Vector(origin) * unit, Vector(direction), distance * unit)
        return None if hit[0] is None else hit[3] / unit

    return cast
