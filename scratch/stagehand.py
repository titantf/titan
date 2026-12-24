"""Scratch, not for main (titantf/titan#1856): actors, fire and ground for the cover scene."""
import math, os, sys
sys.path.insert(0, "tools/theme-art")
import bpy, numpy as np
from mathutils import Matrix, Vector
from stage import Stage, UNIT, _matrix
from tf_places import looking
def setup(size, samples):
    s = bpy.context.scene; s.render.engine = "CYCLES"; s.render.resolution_x, s.render.resolution_y = size; s.render.resolution_percentage = 100
    c = s.cycles; c.device = "CPU"; c.samples = samples; c.use_adaptive_sampling = True; c.adaptive_threshold = .02; c.use_denoising = True; c.max_bounces, c.diffuse_bounces = 5, 2; c.transparent_max_bounces = 24; c.sample_clamp_indirect = 6; c.volume_step_rate = 1; c.volume_max_steps = 128
    s.render.use_persistent_data = True; s.view_settings.view_transform = "AgX"; return s
def ground(x, y, z):
    hit, at, *_ = bpy.context.scene.ray_cast(bpy.context.evaluated_depsgraph_get(), Vector((x*UNIT, y*UNIT, z*UNIT)), Vector((0, 0, -1)))
    return at.z/UNIT if hit else None
def actor(name, height, rough=.5, metal=.3):
    """A robot of one of our sites, standing on 0,0,0, `height` game units tall, facing +x (yaw 0)."""
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=os.path.join(os.environ["GLB"], name + ".glb"))
    new = [o for o in bpy.data.objects if o not in before]; bpy.context.scene.frame_set(0); bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get(); pts = []; meshes = [o for o in new if o.type == "MESH" and not o.name.startswith("Icosphere")]
    for o in new:
        if o.type == "MESH" and o not in meshes: o.hide_render = True
    for o in meshes:
        e = o.evaluated_get(dg); m = e.to_mesh(); a = np.empty(len(m.vertices)*3, np.float32); m.vertices.foreach_get("co", a); a = a.reshape(-1, 3); w = np.array(e.matrix_world); pts.append(a @ w[:3, :3].T + w[:3, 3]); e.to_mesh_clear()
    P = np.concatenate(pts); lo, hi = P.min(0), P.max(0); print(name, "box", lo.round(2), hi.round(2), "meshes", len(meshes)); k = height*UNIT/(hi[2]-lo[2])
    root = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(root)
    fix = Matrix.Scale(k, 4) @ Matrix.Translation(Vector((-(lo[0]+hi[0])/2, -(lo[1]+hi[1])/2, -lo[2])))
    for o in new:
        if o.parent is None: o.parent = root; o.matrix_parent_inverse = fix
    for mat in {s.material for o in meshes for s in o.material_slots if s.material}:
        for n in mat.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED": n.inputs["Roughness"].default_value = rough; n.inputs["Metallic"].default_value = metal
    return root
def place(root, at, yaw): root.matrix_world = Matrix.Translation(Vector([a*UNIT for a in at])) @ Matrix.Rotation(math.radians(yaw), 4, "Z")
def camera(eye, yaw, pitch, fov, ortho=None):
    d = bpy.data.cameras.new("c"); d.sensor_fit = "HORIZONTAL"; d.angle = math.radians(fov); d.clip_start, d.clip_end = .02, 1e5
    if ortho: d.type = "ORTHO"; d.ortho_scale = ortho*UNIT
    o = bpy.data.objects.new("c", d); bpy.context.scene.collection.objects.link(o); o.matrix_world = _matrix(looking(np.array(eye, float)*UNIT, yaw, pitch)); bpy.context.scene.camera = o; return o
def shot(path):
    s = bpy.context.scene; s.render.image_settings.file_format = "JPEG"; s.render.image_settings.quality = 88; s.render.filepath = os.path.abspath(path); bpy.ops.render.render(write_still=True)
