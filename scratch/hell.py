"""Scratch, not for main (titantf/titan#1856): the Hellburg cover."""
import sys, os, time; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from stagehand import *; from stage import _matrix; import fire
T = time.time(); say = lambda *a: print(f"[{time.time()-T:.0f}s]", *a, flush=True)
out = sys.argv[1]; W, H, SPP = (int(v) for v in os.environ.get("SIZE", "640 360 40").split())
st = Stage(); frames = sorted(fire.glob.glob(os.environ["FIRE"] + "/data/*.vdb")); say("baked", len(frames), sum(map(os.path.getsize, frames))//2**20, "MB")
bpy.context.scene.frame_set(1); w = st.world("mvm_coaltown"); frames = {int(os.path.basename(f)[-8:-4])-1: f for f in frames}; names = [str(m.get("name", "")) for m in w.pack.materials]
print("signs", [n for n in names if any(k in n.lower() for k in ("sign", "overlay", "text", "word", "logo", "letter", "decal"))])
st.add("map", w); s = setup((W, H), SPP); s.cycles.volume_step_rate = 3; bpy.context.view_layer.update()
roof = lambda x, y: (x, y, ground(x, y, 1500) or 400)
print("roofs", [tuple(round(v) for v in roof(*p)) for p in ((-500, 2000), (-500, 1500), (740, 2000), (700, 1350), (0, 300), (-1300, 1500), (900, 1350))])
# --- who is there
def blue(root):
    for m in bpy.data.materials:
        if m.use_nodes and ("_red" in m.name or m.name.endswith("_01_red")) and "bot" in m.name and "done" not in m:
            t = m.node_tree; b = next(n for n in t.nodes if n.type == "BSDF_PRINCIPLED"); l = b.inputs["Base Color"].links
            if l:
                f = l[0].from_socket; a = t.nodes.new("ShaderNodeSeparateColor"); c = t.nodes.new("ShaderNodeCombineColor"); t.links.new(f, a.inputs[0]); t.links.new(a.outputs[0], c.inputs[2]); t.links.new(a.outputs[1], c.inputs[1]); t.links.new(a.outputs[2], c.inputs[0]); t.links.new(c.outputs[0], b.inputs["Base Color"]); m["done"] = 1
cast = {n: actor(n, h, .42, .45) for n, h in (("champion", 185), ("nuclearmaster", 170), ("hhh", 190), ("spencer", 165), ("deadlychaos", 165), ("hellsucker", 160), ("tank", 250))}; blue(None)
print("actions", [(a.name, tuple(a.frame_range)) for a in bpy.data.actions][:40])
def stand(name, x, y, yaw, drop=0): place(cast[name], (x, y, (ground(x, y, 1000) or 300)-drop), yaw+90)
for k, a in enumerate(cast.values()): place(a, ((k % 4)*260-390, 20000-(k//4)*300, 5000), 0)
world = bpy.data.worlds.new("n"); s.world = world; world.use_nodes = True; t = world.node_tree; bg = t.nodes["Background"]; bg.inputs[0].default_value = (.5, .5, .5, 1); bg.inputs[1].default_value = 1
def only(path, *a, **k): camera(*a, **k); shot(path); say(path)
s.render.resolution_x, s.render.resolution_y = 1000, 540; f = [fire.flame(frames[i], (900+j*330, 19700, 5000), 300, mat=fire.skin(9)) for j, i in enumerate((24, 40, 60))]
only(out + "/cast.jpg", (0, 18900, 5180), 90, 6, 60); bg.inputs[1].default_value = .02; only(out + "/fires.jpg", (1230, 18900, 5140), 90, 0, 60)
for o in f: bpy.data.objects.remove(o)
s.render.resolution_x, s.render.resolution_y = W, H
# --- the street, seen from its low end
stand("champion", 70, 1840, 90); stand("nuclearmaster", 265, 1720, 82); stand("hhh", -125, 1730, 98); stand("spencer", 330, 1450, 85); stand("deadlychaos", -200, 1440, 95); stand("hellsucker", 200, 1330, 90); stand("tank", 60, 1180, 90)
# --- fire: behind the tank, on the roofs, by the street
mat = fire.skin(9); n = 0
for x, y, h, wide in ((-420, 640, 800, 1.2), (60, 600, 950, 1.3), (520, 640, 800, 1.2), (-520, 1980, 420, 1), (-520, 1500, 520, 1), (760, 1960, 420, 1), (720, 1350, 560, 1), (-230, 1130, 260, 1), (370, 1120, 280, 1)):
    x, y, z = roof(x, y); fire.flame(frames[(24, 33, 41, 49, 57, 63)[n % 6]], (x, y, z-15), h, 180*(n % 2)+(90 if abs(x) > 450 and y > 1000 else 0), wide, mat); n += 1
def panel(at, yaw, pitch, w, h, watts, col):
    d = bpy.data.lights.new("p", "AREA"); d.shape = "RECTANGLE"; d.size, d.size_y = w*UNIT, h*UNIT; d.energy = watts; d.color = col; o = bpy.data.objects.new("p", d); s.collection.objects.link(o); o.matrix_world = _matrix(looking(np.array(at, float)*UNIT, yaw, pitch)); o.visible_camera = False
ORANGE, DEEP = (1, .3, .06), (1, .16, .02)
panel((60, 720, 900), 90, -14, 1100, 500, 14000, ORANGE); panel((-560, 1900, 700), 0, -35, 500, 250, 2600, ORANGE); panel((800, 1900, 700), 180, -35, 500, 250, 2600, ORANGE)
panel((-420, 2420, 260), 300, -2, 200, 160, 260, DEEP); panel((500, 2500, 620), 242, -28, 300, 300, 420, (.35, .5, 1))
t.nodes.clear(); N = t.nodes.new; g = N("ShaderNodeTexCoord"); x = N("ShaderNodeSeparateXYZ"); r = N("ShaderNodeValToRGB"); b = N("ShaderNodeBackground"); o = N("ShaderNodeOutputWorld"); e = r.color_ramp.elements
e[0].position, e[0].color = 0, (.42, .07, .012, 1); e[1].position, e[1].color = .75, (.006, .006, .014, 1); k = e.new(.3); k.color = (.09, .014, .008, 1); b.inputs[1].default_value = .7
t.links.new(g.outputs["Generated"], x.inputs[0]); t.links.new(x.outputs[2], r.inputs[0]); t.links.new(r.outputs[0], b.inputs[0]); t.links.new(b.outputs[0], o.inputs[0])
world.mist_settings.start, world.mist_settings.depth, world.mist_settings.falloff = 3, 22, "LINEAR"; s.view_layers[0].use_pass_mist = True
s.view_settings.look = "AgX - Medium High Contrast"
camera((75, 2330, (ground(75, 2330, 800) or 192)+34), 270, -9, 62)
s.render.image_settings.file_format = "OPEN_EXR_MULTILAYER"; s.render.filepath = os.path.abspath(out + "/scene.exr"); bpy.ops.render.render(write_still=True); say("scene")
im = bpy.data.images["Render Result"]; s.render.image_settings.file_format = "PNG"; s.render.image_settings.color_mode = "RGB"; im.save_render(os.path.abspath(out + "/scene.png")); say("saved")
