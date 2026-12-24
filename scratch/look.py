"""Scratch, not for main (titantf/titan#1659): the gold copy over a weapon, drawn with the game's own shader rule.
Models from the server files, base textures from the site's converted models. Reflections are a stand-in picture."""
import io, json, os, struct, sys, urllib.request
sys.path[:0] = ["scripts/game"]
import numpy as np, moderngl
from PIL import Image, ImageDraw, ImageFont
from srctools.filesys import VPKFileSystem
from mapstills.props import load_model
fs = VPKFileSystem(sys.argv[1]); OUT = sys.argv[2]; os.makedirs(OUT, exist_ok=True)
SITE = "https://titan.tf/assets/tf/models/"
def textures(path):
    req = urllib.request.Request(SITE + path + ".glb", headers={"User-Agent": "render-check"})
    b = urllib.request.urlopen(req, timeout=60).read()
    n = struct.unpack_from("<I", b, 12)[0]; j = json.loads(b[20:20+n]); blob = b[28+n:]
    out = {}
    for m in j.get("materials", []):
        t = m.get("pbrMetallicRoughness", {}).get("baseColorTexture")
        if not t: continue
        tx = j["textures"][t["index"]]; src = tx.get("source")
        if src is None: src = next(iter(tx["extensions"].values()))["source"]
        v = j["bufferViews"][j["images"][src]["bufferView"]]; o = v.get("byteOffset", 0)
        out[m.get("name", "").lower().split("/")[-1]] = Image.open(io.BytesIO(blob[o:o+v["byteLength"]])).convert("RGBA")
    return out
ctx = moderngl.create_context(standalone=True, backend="egl")
VS = """#version 330
in vec3 p; in vec3 n; in vec2 t; uniform mat4 mvp; out vec3 P; out vec3 N; out vec2 T;
void main(){ P=p; N=n; T=t; gl_Position=mvp*vec4(p,1); }"""
FS = """#version 330
in vec3 P; in vec3 N; in vec2 T; out vec4 o; uniform sampler2D base; uniform vec3 eye, tint, envTint, fr, specTint; uniform float alpha, exponent, boost, rimExp, rimBoost, bright;
uniform int env, phong, selfillum, albedoTint; uniform vec3 L1, L2;
float sat(float x){return clamp(x,0,1);}
vec3 room(vec3 d){ // a plain room: light above, a window, a darker floor. Stand-in for the cube map
  float up=d.z*.5+.5; float v=mix(.10,.55,smoothstep(.2,.95,up)); v+=1.1*smoothstep(.80,.97,dot(d,normalize(vec3(.5,-.6,.7)))); v+=.5*smoothstep(.75,.95,dot(d,normalize(vec3(-.8,-.3,.4))));
  v+=.25*smoothstep(.08,.0,abs(d.z)); return vec3(v); }
void main(){ vec4 b=texture(base,T); vec3 n=normalize(N), v=normalize(eye-P); float nv=dot(n,v);
  float f=(1-sat(nv)); f*=f; float F=f>.5?mix(fr.y,fr.z,2*f-1):mix(fr.x,fr.y,2*f); vec3 r=2*n*nv-v;
  vec3 amb=mix(vec3(.16,.15,.14),vec3(.42,.45,.50),n.z*.5+.5)*bright; vec3 c1=vec3(1.25,1.15,1.0)*bright, c2=vec3(.35,.38,.45)*bright;
  float h1=pow(dot(n,L1)*.5+.5,2.), h2=pow(dot(n,L2)*.5+.5,2.); vec3 lit=amb+c1*h1+c2*h2; vec3 alb=b.rgb*tint; vec3 dif=alb*lit; if(selfillum==1) dif=mix(dif,alb,b.a);
  vec3 col=dif;
  if(phong==1){ float m=b.a*F*boost; vec3 s=c1*pow(sat(dot(r,L1)),exponent)*sat(dot(n,L1))+c2*pow(sat(dot(r,L2)),exponent)*sat(dot(n,L2)); s*=m;
    float f4=f*f; vec3 rim=(c1*pow(sat(dot(r,L1)),rimExp)*sat(dot(n,L1))+c2*pow(sat(dot(r,L2)),rimExp)*sat(dot(n,L2)))*f4; s=max(s,rim); s+=amb*rimBoost*sat(f4*n.z);
    col+=s*(albedoTint==1?b.rgb:specTint); }
  if(env==1) col+=b.a*room(r)*envTint*mix(.35,1.,bright);
  o=vec4(col,alpha); }"""
prog = ctx.program(vertex_shader=VS, fragment_shader=FS)
def u(k, v):
    if k in prog: prog[k].value = tuple(v) if hasattr(v, "__len__") else v
def norm(v): v = np.array(v, float); return v/np.linalg.norm(v)
u("L1", norm((.45, -.6, .75))); u("L2", norm((-.8, -.4, .1)))
def lin(c): c = np.array(c)/255.; return np.where(c <= .04045, c/12.92, ((c+.055)/1.055)**2.4)
def tex(im):
    a = np.asarray(im).astype(np.float32); rgb = lin(a[..., :3]); d = np.dstack([rgb, a[..., 3]/255.]).astype("f4")
    t = ctx.texture((im.width, im.height), 4, d.tobytes(), dtype="f4"); t.build_mipmaps(); t.anisotropy = 8; return t
def model(path, skip=()):
    m = load_model(fs, "models/" + path + ".mdl"); parts = []
    for mat, tri in m["meshes"]:
        idx = tri.reshape(-1); d = np.hstack([m["positions"][idx], m["normals"][idx], m["uvs"][idx]]).astype("f4")
        parts.append((m["textures"][m["skins"][0][mat]].split("/")[-1], ctx.vertex_array(prog, [(ctx.buffer(d.tobytes()), "3f 3f 2f", "p", "n", "t")])))
    used = np.unique(np.concatenate([t.reshape(-1) for _, t in m["meshes"]])); P = m["positions"][used]
    return parts, P.min(0), P.max(0)
def look_at(eye, at, up=(0, 0, 1)):
    f = norm(at-eye); s = norm(np.cross(f, up)); q = np.cross(s, f); M = np.eye(4); M[0, :3] = s; M[1, :3] = q; M[2, :3] = -f; M[:3, 3] = -M[:3, :3]@eye; return M
def persp(fov, asp, n=1, f=2000):
    t = 1/np.tan(np.radians(fov)/2); M = np.zeros((4, 4)); M[0, 0] = t/asp; M[1, 1] = t; M[2, 2] = (f+n)/(n-f); M[2, 3] = 2*f*n/(n-f); M[3, 2] = -1; return M
GOLD = lin((255, 196, 48))
WRENCH = dict(envTint=(1.5, 1.2, .2), exponent=8., boost=5., fr=(.25, 1, 4), rimExp=4., rimBoost=2., specTint=(1, 1, 1), env=1, phong=1, selfillum=0, albedoTint=0)
def kit(env, exponent, boost, st, fr, re, rb, at, si=1): return dict(envTint=env, exponent=exponent, boost=boost, fr=fr, rimExp=re, rimBoost=rb, specTint=st, env=1, phong=1, selfillum=si, albedoTint=at)
def setmat(mt, tint, alpha):
    for k, v in mt.items(): u(k, v)
    u("tint", tint); u("alpha", float(alpha))
PLAIN = dict(envTint=(0, 0, 0), exponent=20., boost=.4, fr=(.3, .5, 1), rimExp=10., rimBoost=.3, specTint=(1, 1, 1), env=0, phong=1, selfillum=0, albedoTint=0)
W, H, SS = 460, 300, 2
fbo = ctx.framebuffer([ctx.texture((W*SS, H*SS), 4, dtype="f4")], ctx.depth_renderbuffer((W*SS, H*SS)))
def draw(mdl, tx, cand, yaw, pitch, bright, zoom=1.0, first=None, up=(0, 0, 1), base=None):
    """first: None, or (mirrored, copy culled as if not mirrored)."""
    parts, lo, hi = mdl; c = (lo+hi)/2; R = np.linalg.norm(hi-lo)/2
    a, b = np.radians(yaw), np.radians(pitch); d = np.array((np.cos(b)*np.cos(a), np.cos(b)*np.sin(a), np.sin(b))); eye = c+d*R*3.3/zoom
    M = persp(34, W/H)@look_at(eye, c, up); mirrored = first is not None and first[0]
    if mirrored: M = np.diag((-1., 1, 1, 1))@M
    fbo.use(); bg = (.030, .034, .045) if bright < .5 else (.17, .20, .25); fbo.clear(*bg, 1.); ctx.enable(moderngl.DEPTH_TEST | moderngl.CULL_FACE); ctx.depth_func = "<="
    u("mvp", M.T.astype("f4").reshape(-1)); u("eye", eye); u("bright", float(bright)); u("base", 0)
    front = "cw"  # the game's triangles run clockwise
    def side(m): return ("ccw" if front == "cw" else "cw") if m else front
    ctx.disable(moderngl.BLEND); ctx.front_face = side(mirrored if first is None or len(first) < 3 else first[2])
    setmat(PLAIN, base if base is not None else (1, 1, 1) if first is not None else GOLD if cand is not None else (1, 1, 1), 1)
    for name, va in parts: tx.get(name, next(iter(tx.values()))).use(0); va.render()
    for bt, mt, tint, alpha in cand or []:
        ctx.enable(moderngl.BLEND); ctx.blend_func = moderngl.SRC_ALPHA, moderngl.ONE_MINUS_SRC_ALPHA; ctx.front_face = side(False if first is not None else mirrored)
        setmat(mt, tint, alpha)
        for name, va in parts: (tx.get(name, next(iter(tx.values()))) if bt is None else bt).use(0); va.render()
    px = np.frombuffer(fbo.read(components=4, dtype="f4"), "f4").reshape(H*SS, W*SS, 4)[::-1, :, :3].clip(0, 1)
    px = px.reshape(H, SS, W, SS, 3).mean((1, 3)); s = np.where(px <= .0031308, px*12.92, 1.055*px**(1/2.4)-.055)
    return (s*255+.5).astype("u1")
def sheet(rows, cols, cells, title, file):
    try: F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 17)
    except OSError: F = ImageFont.load_default(17)
    im = Image.new("RGB", (150+W*len(cols), 74+H*len(rows)), (18, 20, 26)); d = ImageDraw.Draw(im); d.text((10, 10), title, font=F, fill=(255, 255, 255))
    for i, c in enumerate(cols): d.text((156+W*i, 42), c, font=F, fill=(255, 210, 90))
    for k, r in enumerate(rows):
        d.multiline_text((8, 84+H*k), r, font=F, fill=(220, 220, 220))
        for i in range(len(cols)): im.paste(Image.fromarray(cells[k][i]), (150+W*i, 74+H*k))
    im.save(os.path.join(OUT, file), quality=92); print(file, im.size)
C = "weapons/c_models/"
def site(*ps):
    for p in ps:
        try: return {k: tex(v) for k, v in textures(p).items()}
        except Exception as e: print("no texture", p, type(e).__name__)
    return None
def rough(cell, bg):
    a = cell.astype(float); m = np.abs(a-bg[0, 0]).sum(2) > 12; sat = (a.max(2)-a.min(2))/np.maximum(a.max(2), 1); return round(float(sat[m].mean()), 3), round(float((sat[m] < .35).mean()), 3), round(float(a[m].mean()), 1), round(float(a.mean(2)[m].std()), 1)
exec(open(os.path.join(os.path.dirname(__file__), "what.py")).read())
