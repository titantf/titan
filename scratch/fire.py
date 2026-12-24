"""Scratch, not for main (titantf/titan#1856): a real flame, baked by Blender's own fluid solver, as volumes to put about."""
from stagehand import *
import glob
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
def skin(glow=30, soot=3):
    mat = bpy.data.materials.new("fire"); mat.use_nodes = True; t = mat.node_tree; t.nodes.clear(); N = t.nodes.new; L = t.links.new
    a = N("ShaderNodeAttribute"); a.attribute_name = "flame"; d = N("ShaderNodeAttribute"); d.attribute_name = "density"
    r = N("ShaderNodeValToRGB"); e = r.color_ramp.elements; e[0].position, e[0].color = 0, (.5, .012, 0, 1); e[1].position, e[1].color = 1, (1, .62, .2, 1)
    for p, c in ((.3, (1, .07, .003, 1)), (.65, (1, .24, .025, 1))): k = e.new(p); k.color = c
    p = N("ShaderNodeMath"); p.operation = "POWER"; p.inputs[1].default_value = 1.6; g = N("ShaderNodeMath"); g.operation = "MULTIPLY"; g.inputs[1].default_value = glow
    em = N("ShaderNodeEmission"); ab = N("ShaderNodeVolumeAbsorption"); ab.inputs["Color"].default_value = (.06, .04, .03, 1); q = N("ShaderNodeMath"); q.operation = "MULTIPLY"; q.inputs[1].default_value = soot
    add = N("ShaderNodeAddShader"); o = N("ShaderNodeOutputMaterial")
    L(a.outputs["Fac"], r.inputs[0]); L(a.outputs["Fac"], p.inputs[0]); L(p.outputs[0], g.inputs[0]); L(r.outputs[0], em.inputs[0]); L(g.outputs[0], em.inputs[1]); L(d.outputs["Fac"], q.inputs[0]); L(q.outputs[0], ab.inputs["Density"]); L(em.outputs[0], add.inputs[0]); L(ab.outputs[0], add.inputs[1]); L(add.outputs[0], o.inputs["Volume"]); return mat
_kept = {}
def flame(path, at, height, yaw=0, wide=1.0, mat=None):
    """The flame of one frame, its foot at `at`, its box `height` game units tall."""
    if path not in _kept:
        v = bpy.data.volumes.new("fire"); v.filepath = os.path.abspath(path); v.grids.load(); print(os.path.basename(path), [(g.name, g.data_type) for g in v.grids]); _kept[path] = v
        g = next(g for g in v.grids if g.name == "flame"); print("grid", [tuple(round(x, 4) for x in row) for row in g.matrix_object])
    o = bpy.data.objects.new("fire", _kept[path]); bpy.context.scene.collection.objects.link(o)
    if mat and not o.data.materials: o.data.materials.append(mat)
    bpy.context.view_layer.update(); B = np.array(o.evaluated_get(bpy.context.evaluated_depsgraph_get()).bound_box); lo, hi = B.min(0), B.max(0)
    if len(_kept) == 1 and at[0] == 0: print("bounds", lo, hi)
    k = height*UNIT/max(hi[2]-lo[2], 1e-6)
    o.matrix_world = Matrix.Translation(Vector([a*UNIT for a in at])) @ Matrix.Rotation(math.radians(yaw), 4, "Z") @ Matrix.Diagonal(Vector((k*wide, k, k, 1))) @ Matrix.Translation(Vector((-(lo[0]+hi[0])/2, -(lo[1]+hi[1])/2, -lo[2]))); return o
