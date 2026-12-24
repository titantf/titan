"""Scratch, not for main (titantf/titan#1659): the Golden body in the light of five maps, by the game's own skin
shader rule. Prints numbers per map and draws a comparison. The class model comes from the server files."""
import io, os, re, sys, json
sys.path[:0] = ["scripts/game"]
import numpy as np
from srctools.filesys import VPKFileSystem
V, OUT = sys.argv[1], sys.argv[2]
if OUT == "archives":
    import importlib.util
    sp = importlib.util.spec_from_file_location("g", "scripts/game/golden-models.py"); sys.path.insert(0, "scripts/game"); g = importlib.util.module_from_spec(sp); sp.loader.exec_module(g)
    t = g.vpk_tree(V)
    for f in ("tf/tf2_textures_dir.vpk", "hl2/hl2_textures_dir.vpk"):
        f = os.path.join(os.path.dirname(os.path.dirname(V)), f)
        if os.path.exists(f):
            for p, e in sorted(g.vpk_tree(f).items()):
                if re.search(r"gold_player|cubemap_gold001|vgui/white\\.|c_rocketlauncher.*gold", p): print("TEX", os.path.basename(f), e[0], e[2], len(e[3]), p, file=sys.stderr)
    for p in sorted(t):
        if re.search(r"gold_player|cubemap_gold001|vgui/white|shared/gold", p): print("HAS", p, file=sys.stderr)
    print(" ".join(sorted({f"{t[p][0]:03d}" for p in t if (p in g.stock_paths() or re.search(r"gold_player|cubemap_gold001|c_rocketlauncher/c_rocketlauncher\.", p)) and t[p][0] != 0x7FFF}))); sys.exit()
import moderngl
from PIL import Image, ImageDraw, ImageFont
from mapstills import bsp as B, bsp_light as BL
from mapstills.props import load_model
MAPS = ["cp_orange_plaza_titan_v2d", "cp_orange_transport_alpha3", "cp_badlands", "cp_sunshine", "mvm_hellburg"]
os.makedirs(OUT, exist_ok=True); fs = VPKFileSystem(V); TMP = os.path.dirname(sys.argv[3])
lin = lambda c: np.where(np.asarray(c, float) <= .04045, np.asarray(c, float)/12.92, ((np.asarray(c, float)+.055)/1.055)**2.4)
gam = lambda c: [x if x > 1 else x**2.2 for x in c]
ctx = moderngl.create_context(standalone=True, backend="egl")
VS = "#version 330\nin vec3 p; in vec3 n; uniform mat4 mvp; out vec3 P; out vec3 N; void main(){P=p;N=n;gl_Position=mvp*vec4(p,1);}"
FS = """#version 330
in vec3 P; in vec3 N; out vec4 o; uniform samplerCube cube; uniform vec3 eye, albedo, envTint, specTint, fr; uniform vec3 amb[6], Ld[4], Lc[4]; uniform float ex, boost, rex, rboost, envScale;
float sat(float x){return clamp(x,0.,1.);}
vec3 ac(vec3 n){vec3 q=n*n; return q.x*(n.x>=0?amb[0]:amb[1])+q.y*(n.y>=0?amb[2]:amb[3])+q.z*(n.z>=0?amb[4]:amb[5]);}
void main(){ vec3 n=normalize(N), v=normalize(eye-P), r=2*dot(n,v)*n-v; float f0=1-sat(dot(n,v)), f=f0*f0, f4=f*f; float F=f>.5?mix(fr.y,fr.z,2*f-1):mix(fr.x,fr.y,2*f);
 vec3 d=ac(n), s=vec3(0), rim=vec3(0);
 for(int i=0;i<4;i++){ float nl=dot(n,Ld[i]), h=nl*.5+.5; d+=Lc[i]*h*h; float rl=sat(dot(r,Ld[i])); s+=Lc[i]*pow(rl,ex)*sat(nl); rim+=Lc[i]*pow(rl,rex)*sat(nl); }
 s*=F*boost; s=max(s,rim*f4); s+=ac(v)*rboost*sat(f4*n.z);
 o=vec4(s*specTint+textureLod(cube,r,1.).rgb*envTint*envScale+albedo*d,1); }"""
prog = ctx.program(vertex_shader=VS, fragment_shader=FS)
def u(k, v):
    if k in prog: prog[k].write(np.asarray(v, "f4").tobytes())
faces = [lin(np.asarray(Image.open(os.path.join(TMP, f"cube_{f}.png")).convert("RGB"))/255.) for f in ("px", "nx", "py", "ny", "pz", "nz")]
print("cube", faces[0].shape, "mean linear", np.mean(faces, (0, 1, 2)).round(3), "p95", np.percentile(np.stack(faces).reshape(-1, 3), 95, 0).round(3))
S = faces[0].shape[0]; cube = ctx.texture_cube((S, S), 3, np.stack(faces).astype("f4").tobytes(), dtype="f4"); cube.build_mipmaps(); cube.filter = (moderngl.LINEAR_MIPMAP_LINEAR, moderngl.LINEAR); cube.use(0)
up = lambda a: np.stack([a[:, 0], -a[:, 2], a[:, 1]], 1)
gun = load_model(fs, "models/weapons/c_models/c_rocketlauncher/c_rocketlauncher.mdl"); gi = np.concatenate([t.reshape(-1) for _, t in gun["meshes"]]); gp, gn = gun["positions"][gi], gun["normals"][gi]
print("gun box", gp.min(0).round(1), gp.max(0).round(1), "materials", gun["textures"], "skins", gun["skins"][:9])
gva = ctx.vertex_array(prog, [(ctx.buffer(np.hstack([gp, gn]).astype("f4").tobytes()), "3f 3f", "p", "n")]); GC = (gp.min(0)+gp.max(0))/2; GL = float(np.ptp(gp, 0).max())
m = load_model(fs, "models/player/soldier.mdl")
idx = np.concatenate([t.reshape(-1) for _, t in m["meshes"]]); pos, nrm = up(m["positions"][idx]), up(m["normals"][idx])
va = ctx.vertex_array(prog, [(ctx.buffer(np.hstack([pos, nrm]).astype("f4").tobytes()), "3f 3f", "p", "n")])
lo, hi = pos.min(0), pos.max(0); C = (lo+hi)/2; print("model box", lo.round(), hi.round())
W, H = 190, 290
fbo = ctx.framebuffer([ctx.texture((W, H), 4, dtype="f4")], ctx.depth_renderbuffer((W, H)))
def norm(v): v = np.asarray(v, float); return v/np.linalg.norm(v)
def cam(yaw, pitch, C=C, dist=190):
    a, b = np.radians(yaw), np.radians(pitch); e = C+np.array((np.cos(b)*np.cos(a), np.cos(b)*np.sin(a), np.sin(b)))*dist
    f = norm(C-e); s = norm(np.cross(f, (0, 0, 1))); q = np.cross(s, f); M = np.eye(4); M[0, :3] = s; M[1, :3] = q; M[2, :3] = -f; M[:3, 3] = -M[:3, :3]@e
    t = 1/np.tan(np.radians(30)/2); K = np.zeros((4, 4)); K[0, 0] = t*H/W; K[1, 1] = t; K[2, 2] = -1.02; K[2, 3] = -20; K[3, 2] = -1; return e, (K@M).T
LONG = int(np.argmax(np.ptp(gp, 0))); SIDE = 0 if LONG == 1 else 90
GCAMS = [cam(SIDE+y, p, GC, GL*2.9) for y, p in ((35, 25), (-35, 12), (145, 12), (215, 25), (0, 35))]
CAMS = [cam(y, p) for y, p in ((180, 45), (150, 12), (60, 12), (-60, 12), (0, 30))]
def shoot(k, light, mat, envscale=1.0):
    e, M = (GCAMS if mat.get("gun") else CAMS)[k]; amb, dirs, cols = light; fbo.use(); fbo.clear(0, 0, 0, 0); ctx.enable(moderngl.DEPTH_TEST)
    u("mvp", M); u("eye", e); u("amb", amb); u("Ld", dirs); u("Lc", cols); u("envScale", envscale)
    for a, b in (("albedo", "albedo"), ("envTint", "env"), ("specTint", "tint"), ("fr", "fr"), ("ex", "ex"), ("boost", "boost"), ("rex", "rex"), ("rboost", "rboost")): u(a, mat[b])
    (gva if mat.get("gun") else va).render(); return np.frombuffer(fbo.read(components=4, dtype="f4"), "f4").reshape(H, W, 4)[::-1]
srgb = lambda x: np.where(x <= .0031308, x*12.92, 1.055*np.maximum(x, 1e-9)**(1/2.4)-.055)
def lights(b, pt):
    """The game's light on a moving model: ambient cube, sun if the sky is in sight, strongest lamps; at most 4."""
    a = BL.ambient_at(b, pt)
    if a is None: return None
    L, sunny = [], False
    for l in b.lights:
        if l.kind == B.LIGHT_SUN:
            if l.color.max() > 0 and BL.sees_sky(b, pt, -l.normal): L.append((float(l.color.max()), l.color, -l.normal)); sunny = True
            continue
        d = l.origin-pt; D = float(np.linalg.norm(d))
        if D < 1 or (l.radius and D > l.radius): continue
        c, li, q = l.falloff; fall = c+li*D+q*D*D
        if fall <= 0: continue
        k = 1/fall; t = d/D
        if l.kind == B.LIGHT_SPOT:
            cone = float(-t@l.normal)
            if cone <= l.stopdot2: continue
            if cone < l.stopdot and l.stopdot > l.stopdot2: k *= ((cone-l.stopdot2)/(l.stopdot-l.stopdot2))**max(l.exponent, 1.)
        if (l.color*k).max() > .02 and BL.sees(b, pt, l.origin): L.append((float((l.color*k).max()), l.color*k, t))
    L.sort(key=lambda x: -x[0]); L = L[:4]
    dirs = np.zeros((4, 3)); cols = np.zeros((4, 3)); dirs[:, 2] = 1
    for i, (_, c, d) in enumerate(L): dirs[i] = d; cols[i] = c
    return sunny, (a, dirs, cols)
def ents(b, path):
    L_ = B._lumps(open(path, "rb").read()); L_ = L_[1] if isinstance(L_, tuple) else L_; raw = bytes(L_[0]).decode("latin-1"); return re.findall(r"\{(.*?)\}", raw, re.S), raw
exec(open(os.path.join(os.path.dirname(__file__), "what.py")).read())
