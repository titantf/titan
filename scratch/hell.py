"""Scratch, not for main (titantf/titan#1856): where the street is and how the robots stand."""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from stagehand import *
out = sys.argv[1]; st = Stage(); w = st.world("mvm_coaltown"); st.add("map", w); s = setup((640, 360), 16)
st.sky(); st.sun("sun", 60, 48); bpy.context.view_layer.update()
near = w.pick(~w.far); print("box", near.place.min((0, 1)).round(), near.place.max((0, 1)).round())
for x in (-600, -300, 0, 300, 600): print("ground x", x, [(y, None if (g := ground(x, y, 700)) is None else round(g)) for y in range(-3000, 5001, 400)])
s.render.resolution_x, s.render.resolution_y = 700, 1000; camera((0, 800, 5000), 90, 90, 40, 6500); s.camera.data.sensor_fit = "VERTICAL"; s.camera.data.ortho_scale = 90; shot(out + "/top.jpg")
s.render.resolution_x, s.render.resolution_y = 640, 360
for n, (x, y, yaw) in enumerate([(0, 527, 95), (0, 1400, 90), (0, -400, 90), (300, 2200, 100), (0, 2200, 270), (0, 700, 270), (-500, 400, 60), (500, 800, 120)]):
    g = ground(x, y, 640); g = 400 if g is None else g; camera((x, y, g+70), yaw, -4, 65); shot(f"{out}/s{n}.jpg"); print(n, x, y, yaw, "ground", g)
cast = [actor(n, 150) for n in ("champion", "nuclearmaster", "deadlychaos", "hellsucker", "spencer", "hhh", "tank")]
for k, a in enumerate(cast): place(a, ((k % 4)*260-390, 20000-(k//4)*300, 5000), -90)
s.render.resolution_x, s.render.resolution_y = 1200, 640; camera((0, 18900, 5180), 90, 6, 60); shot(out + "/cast.jpg")
