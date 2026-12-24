"""Scratch, not for main (titantf/titan#1659): the plain colour of a few stock pictures, printed as single numbers."""
import importlib.util, os, re, struct, sys
import numpy as np
sys.path.insert(0, "scripts/game")
sp = importlib.util.spec_from_file_location("g", "scripts/game/golden-models.py"); g = importlib.util.module_from_spec(sp); sp.loader.exec_module(g)
R = sys.argv[1]; L = []
WANT = {"tf/tf2_textures": r"gold_player\.vtf|shared/ice_player|tiledfire/firelayeredslowtiled512\.vtf|cubemap_gold001\.vtf", "hl2/hl2_textures": r"vgui/white\.vtf|flat_normal\.vtf|debug/debugwhite|/white\.vtf"}
for v, w in WANT.items():
    t = g.vpk_tree(f"{R}/{v}_dir.vpk")
    for p, e in sorted(t.items()):
        if re.search(w, p, re.I): L.append((v, p, e))
t = g.vpk_tree(f"{R}/tf/tf2_misc_dir.vpk") if os.path.exists(f"{R}/tf/tf2_misc_dir.vpk") else {}
for p, e in t.items():
    if re.search(r"(gold_player|flat_normal|vgui/white)\.vmt", p): print("MAT", p, e[0])
if len(sys.argv) > 2:
    print(" ".join(sorted({f"{v}_{e[0]:03d}.vpk" for v, p, e in L if e[0] != 0x7FFF}))); print([(v, p, e[0], e[2]) for v, p, e in L], file=sys.stderr); sys.exit()
def dxt(b, w, h, five):
    n = max(1, (w+3)//4)*max(1, (h+3)//4); s = 16 if five else 8; c = []; a = []
    for i in range(n):
        k = b[i*s:(i+1)*s]
        if five: a += [k[0], k[1]]; k = k[8:]
        q0, q1 = struct.unpack("<HH", k[:4]); bits, = struct.unpack("<I", k[4:]); f = lambda q: np.array([(q >> 11)*255/31, (q >> 5 & 63)*255/63, (q & 31)*255/31]); e0, e1 = f(q0), f(q1)
        c += [[e0, e1, (2*e0+e1)/3, (e0+2*e1)/3][bits >> 2*j & 3] for j in range(16)]
    c = np.array(c); return c.mean(0).round(1).tolist(), c.min(0).round().tolist(), c.max(0).round().tolist(), (min(a), max(a)) if a else None
for v, p, e in L:
    f = f"{R}/{v}_dir.vpk" if e[0] == 0x7FFF else f"{R}/{v}_{e[0]:03d}.vpk"
    if not os.path.exists(f): print("no", f); continue
    try: d = g.vpk_read(f"{R}/{v}_dir.vpk", e)
    except Exception as x:
        with open(f, "rb") as h: h.seek(e[1]); d = e[3]+h.read(e[2])
    mj, mi, hs, w, h, fl, fr = struct.unpack("<IIIHHIH", d[4:26]); refl = struct.unpack("<3f", d[32:44]); fmt, mips = struct.unpack("<iB", d[52:57])
    print("PIC", p, f"{w}x{h} frames {fr} mips {mips} format {fmt} flags {fl:#x} average colour", [round(x, 3) for x in refl])
    if fmt in (13, 15) and fr == 1 and w < 600:
        o = len(d); q = [(max(1, w >> m), max(1, h >> m)) for m in range(mips)]
        for m, (a, b) in enumerate(q):
            n = max(1, (a+3)//4)*max(1, (b+3)//4)*(16 if fmt == 15 else 8); o -= n
            if d[o:o+n]: print("   mip", m, a, b, dxt(d[o:o+n], a, b, fmt == 15))
