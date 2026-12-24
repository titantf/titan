"""Scratch, not for main (titantf/titan#1856): the Hellburg cover."""
import sys, os, time; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from stagehand import *; from stage import _matrix; import fire
T = time.time(); say = lambda *a: print(f"[{time.time()-T:.0f}s]", *a, flush=True)
out = sys.argv[1]; W, H, SPP = (int(v) for v in os.environ.get("SIZE", "640 360 40").split()); WANT = os.environ.get("SHOTS", "A C D").split()
st = Stage(); bpy.context.scene.frame_set(1); w = st.world("mvm_coaltown")
frames = {int(os.path.basename(f)[-8:-4])-1: f for f in sorted(fire.glob.glob(os.environ["FIRE"] + "/data/*.vdb"))}; F = sorted(frames); print("frames", F)
names = [str(m.get("name", "")) for m in w.pack.materials]; print("signs", [n for n in names if any(k in n.lower() for k in ("sign", "overlay", "text", "word", "logo", "letter", "decal"))])
st.add("map", w); s = setup((W, H), SPP); s.cycles.volume_step_rate = 3; bpy.context.view_layer.update()
cast = {n: actor(n, h, .42, .45) for n, h in (("champion", 185), ("nuclearmaster", 175), ("hhh", 200), ("spencer", 170), ("deadlychaos", 165), ("hellsucker", 165), ("tank", 270))}
def eyes(m):
    """The lamps a robot head has in its own picture give light."""
    t = m.node_tree; b = next(n for n in t.nodes if n.type == "BSDF_PRINCIPLED"); l = b.inputs["Base Color"].links
    if not l: return
    f = l[0].from_socket; a = t.nodes.new("ShaderNodeSeparateColor"); d = t.nodes.new("ShaderNodeMath"); d.operation = "SUBTRACT"; k = t.nodes.new("ShaderNodeMapRange"); k.inputs[1].default_value, k.inputs[2].default_value, k.inputs[4].default_value = .25, .6, 14
    t.links.new(f, a.inputs[0]); t.links.new(a.outputs[1], d.inputs[0]); t.links.new(a.outputs[0], d.inputs[1]); t.links.new(d.outputs[0], k.inputs[0]); t.links.new(f, b.inputs["Emission Color"]); t.links.new(k.outputs[0], b.inputs["Emission Strength"])
for m in bpy.data.materials:
    if m.use_nodes and "bot" in m.name and "_head" in m.name: eyes(m)
away = lambda: [place(a, ((k % 4)*260-390, 20000-(k//4)*300, 5000), 0) for k, a in enumerate(cast.values())]
world = bpy.data.worlds.new("n"); s.world = world; world.use_nodes = True; t = world.node_tree; bg = t.nodes["Background"]; bg.inputs[0].default_value = (.5, .5, .5, 1); bg.inputs[1].default_value = 1
if "X" in WANT:
    for k, a in enumerate(cast.values()): place(a, (k*230-690, 20000, 5000), 0)
    s.render.resolution_x, s.render.resolution_y = 1400, 420; camera((0, 18900, 5120), 90, 1, 72); shot(out + "/cast.jpg"); say("cast")
s.render.resolution_x, s.render.resolution_y = W, H
t.nodes.clear(); N = t.nodes.new; g = N("ShaderNodeTexCoord"); x = N("ShaderNodeSeparateXYZ"); r = N("ShaderNodeValToRGB"); b = N("ShaderNodeBackground"); o = N("ShaderNodeOutputWorld"); e = r.color_ramp.elements
e[0].position, e[0].color = 0, (.42, .07, .012, 1); e[1].position, e[1].color = .75, (.006, .006, .014, 1); k = e.new(.3); k.color = (.09, .014, .008, 1); b.inputs[1].default_value = .7
t.links.new(g.outputs["Generated"], x.inputs[0]); t.links.new(x.outputs[2], r.inputs[0]); t.links.new(r.outputs[0], b.inputs[0]); t.links.new(b.outputs[0], o.inputs[0])
world.mist_settings.start, world.mist_settings.depth, world.mist_settings.falloff = 3, 22, "LINEAR"; s.view_layers[0].use_pass_mist = True
s.view_settings.look = "AgX - Medium High Contrast"
mat = fire.skin(9); made = []
def panel(at, yaw, pitch, w, h, watts, col):
    d = bpy.data.lights.new("p", "AREA"); d.shape = "RECTANGLE"; d.size, d.size_y = w*UNIT, h*UNIT; d.energy = watts; d.color = col; o = bpy.data.objects.new("p", d); s.collection.objects.link(o); o.matrix_world = _matrix(looking(np.array(at, float)*UNIT, yaw, pitch)); o.visible_camera = False; made.append(o)
ORANGE, DEEP = (1, .3, .06), (1, .16, .02)
def dark(cam_name, box):
    """What stands behind the fire in this part of the picture gives no light of its own."""
    from bpy_extras.view3d_utils import region_2d_to_vector_3d
    c = s.camera; fr = [c.matrix_world @ v for v in c.data.view_frame(scene=s)]; tr, br, bl, tl = fr; eye = c.matrix_world.translation; dg = bpy.context.evaluated_depsgraph_get(); hit = {}
    for u in np.linspace(box[0], box[2], 60):
        for v in np.linspace(box[1], box[3], 40):
            p = tl.lerp(tr, u).lerp(bl.lerp(br, u), v); ok, at, no, face, ob, _ = bpy.context.scene.ray_cast(dg, eye, (p-eye).normalized())
            if ok and ob.type == "MESH" and ob.material_slots: m = ob.material_slots[ob.evaluated_get(dg).data.polygons[face].material_index].material; hit[m.name] = hit.get(m.name, 0)+1
    print("seen", cam_name, box, hit); return hit
def scene(name, who, fires, lights, cam):
    global made
    for o in made: bpy.data.objects.remove(o)
    made = []; away(); bpy.context.view_layer.update()
    spots = [(n, x, y, ground(x, y, z) or 200, yaw) for n, x, y, yaw, z in who]; feet = [(x, y, z if z is not None else (ground(x, y, 1500) or 200), h, turn, wide) for x, y, z, h, turn, wide in fires]; eye = cam[0], cam[1], (ground(cam[0], cam[1], 460) or 200)+cam[2]
    print(name, "stand", [(n, round(z)) for n, _, _, z, _ in spots], "fires", [round(q[2]) for q in feet], "eye", eye)
    for n, x, y, z, yaw in spots: place(cast[n], (x, y, z), yaw+90)
    for k, (x, y, z, h, turn, wide) in enumerate(feet): made.append(fire.flame(frames[F[(k*2+1) % len(F)]], (x, y, z-15), h, turn, wide, mat))
    for q in lights: panel(*q)
    camera(eye, *cam[3:]); bpy.context.view_layer.update(); wood = max((n for n in dark("wall", (.02, .46, .1, .6)).items() if n[0].startswith("map-")), key=lambda n: n[1])[0]
    for n in dark("sign", (.18, .4, .232, .48)):
        if n.startswith("map-") and n != wood:
            for o in bpy.data.objects:
                for q in o.material_slots:
                    if q.material and q.material.name == n: q.material = bpy.data.materials[wood]
    for n in dark("carrier", (.66, .1, .95, .33)):
        m = bpy.data.materials[n]; lit = [q for q in (m.node_tree.nodes if m.use_nodes else []) if q.type == "EMISSION" or q.type == "BSDF_PRINCIPLED" and (q.inputs["Emission Strength"].default_value or q.inputs["Emission Strength"].links)]; print("lit", n, len(lit))
        for q in lit:
            k = q.inputs["Strength" if q.type == "EMISSION" else "Emission Strength"]
            for l in list(k.links): m.node_tree.links.remove(l)
            k.default_value = 0
    os.makedirs(f"{out}/{name}", exist_ok=True)
    s.render.image_settings.file_format = "OPEN_EXR_MULTILAYER"; s.render.filepath = os.path.abspath(f"{out}/{name}/scene.exr"); bpy.ops.render.render(write_still=True); say(name)
# A: up the street, seen from its low end
if "A" in WANT: scene("A", [("champion", 205, 1850, 90, 450), ("hhh", 10, 1840, 92, 450), ("nuclearmaster", 330, 1640, 85, 450), ("spencer", -130, 1600, 95, 450), ("deadlychaos", 300, 1400, 88, 450), ("hellsucker", -90, 1380, 92, 450), ("tank", 105, 1420, 90, 450)],
    [(-420, 640, None, 800, 0, 1.2), (60, 600, None, 950, 180, 1.3), (520, 640, None, 800, 0, 1.2), (-520, 1980, None, 420, 90, 1), (-520, 1500, None, 520, 270, 1), (760, 1960, None, 420, 90, 1), (720, 1350, None, 560, 270, 1)],
    [((60, 720, 900), 90, 14, 1100, 500, 14000, ORANGE), ((-560, 1900, 700), 0, 35, 500, 250, 2600, ORANGE), ((800, 1900, 700), 180, 35, 500, 250, 2600, ORANGE), ((-200, 2420, 300), 300, 2, 200, 160, 500, DEEP), ((400, 2500, 560), 242, 20, 300, 300, 800, (.35, .5, 1))],
    (107, 2330, 34, 270, -8, 58))
# C, D: out of the mine gate, under the carrier
gate = lambda front, back: [("champion", -35, front, 270, 440), ("hhh", 158, front+20, 268, 440), ("nuclearmaster", -170, front+190, 275, 440), ("spencer", 300, front+190, 265, 440), ("tank", 62, back, 270, 440)]
def burn(k): return [(-420, 2980, None, 700*k, 0, 1.2), (60, 3060, None, 900*k, 180, 1.4), (520, 3000, None, 700*k, 0, 1.2), (-420, 2150, None, 420, 90, 1), (-420, 1850, None, 380, 270, 1), (640, 2150, None, 400, 90, 1), (640, 1880, None, 380, 270, 1), (-250, 2680, None, 260, 0, 1), (330, 2660, None, 240, 180, 1)]
def lamps(cool, warm): return [((60, 2900, 820), 270, 16, 1100, 500, 14000, ORANGE), ((-420, 2150, 700), 0, 35, 500, 250, 2600, ORANGE), ((640, 2150, 700), 180, 35, 500, 250, 2600, ORANGE), ((-140, 1640, 330), 70, 6, 200, 160, warm, DEEP), ((300, 1560, 560), 105, 18, 300, 300, cool, (.35, .5, 1)), ((-160, 1500, 420), 75, 8, 300, 300, cool*.6, (.35, .55, 1))]
if "E" in WANT: scene("E", gate(2130, 2520), burn(.74), lamps(2400, 300), (60, 1720, 34, 90, -8, 60))
if "G" in WANT: scene("G", gate(2130, 2470), burn(.8), lamps(3600, 200), (60, 1735, 26, 90, -10, 62))
