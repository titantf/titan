"""Scratch, not for main (titantf/titan#1856): a real flame, baked by Blender's own fluid solver."""
import bpy, glob, os, sys
import numpy as np
def bake(where, res=160, last=64):
    """A strip of fire 2 wide, .6 deep, in a box 2.4 x 1.2 x 2.4. Returns its frames."""
    s = bpy.context.scene; bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 1.2)); box = bpy.context.object; box.scale = (2.4, 1.2, 2.4); bpy.ops.object.transform_apply(scale=True, location=False)
    m = box.modifiers.new("f", "FLUID"); m.fluid_type = "DOMAIN"; d = m.domain_settings; d.domain_type = "GAS"; d.resolution_max = res; d.cache_directory = where
    d.cache_type = "ALL"; d.cache_data_format = "OPENVDB"; d.cache_frame_start, d.cache_frame_end = 1, last; d.use_adaptive_domain = False; d.time_scale = 1.1
    d.burning_rate = .55; d.flame_smoke = .5; d.flame_vorticity = .7; d.flame_ignition = 1.5; d.flame_max_temp = 3.2; d.vorticity = .25; d.beta = 1.2; d.use_dissolve_smoke = True; d.dissolve_speed = 40
    rng = np.random.default_rng(4)
    for i in range(16):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=rng.uniform(.06, .15), location=(rng.uniform(-.92, .92), rng.uniform(-.25, .25), .1)); o = bpy.context.object
        o.keyframe_insert("location", frame=1)
        for f in range(8, last+8, 8): o.location = (o.location.x+rng.uniform(-.1, .1), rng.uniform(-.28, .28), rng.uniform(.04, .16)); o.keyframe_insert("location", frame=f)
        q = o.modifiers.new("f", "FLUID"); q.fluid_type = "FLOW"; q.flow_settings.flow_type = "FIRE"; q.flow_settings.flow_behavior = "INFLOW"; q.flow_settings.fuel_amount = rng.uniform(.7, 1.5); q.flow_settings.surface_distance = .6; o.hide_render = True
    s.frame_start, s.frame_end = 1, last; bpy.context.view_layer.objects.active = box; box.select_set(True)
    with bpy.context.temp_override(object=box, active_object=box): bpy.ops.fluid.bake_all()
    for o in list(bpy.data.objects):
        if any(k.type == "FLUID" for k in o.modifiers): bpy.data.objects.remove(o)
    return sorted(glob.glob(where + "/data/*.vdb"))
bpy.ops.wm.read_factory_settings(use_empty=True); f = bake(sys.argv[-2], int(sys.argv[-1])); print("baked", len(f), sum(map(os.path.getsize, f))//2**20, "MB", flush=True); sys.exit(0 if f else 3)
