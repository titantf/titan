"""Scratch, not for main (titantf/titan#1659): every war paint read at the points of every weapon model without a gold of TF2's own."""
import io, json, os, sys, glob, time, multiprocessing as mp
sys.path[:0] = ["scripts/game"]
import numpy as np
from PIL import Image
from srctools.filesys import VPKFileSystem
from mapstills.props import load_model
fs = VPKFileSystem(sys.argv[1]); OUT = sys.argv[2]; SHARD, OF = int(sys.argv[3]), int(sys.argv[4]); os.makedirs(OUT, exist_ok=True)
ROOT = os.environ["PAINTS"] + "/public/data/"; NT = 256; SEED = (1.1, .3, .7); PTS = 700
def lin(c): c = np.array(c)/255.; return np.where(c <= .04045, c/12.92, ((c+.055)/1.055)**2.4)
def pic(p): return Image.open(ROOT + p).convert("RGBA")
rng = np.random.default_rng(1); UV = {}
for p in open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "models.py")).read().split():
    try:
        m = load_model(fs, "models/" + p + ".mdl"); pts = []; ar = []
        for _, tri in m["meshes"]:
            t = tri.reshape(-1, 3); P = m["positions"][t]; ar.append(np.linalg.norm(np.cross(P[:, 1]-P[:, 0], P[:, 2]-P[:, 0]), axis=1)); pts.append(m["uvs"][t])
        ar = np.concatenate(ar); pts = np.concatenate(pts); i = rng.choice(len(ar), PTS, p=ar/ar.sum()); w = rng.dirichlet((1, 1, 1), PTS); UV[p] = ((pts[i]*w[..., None]).sum(1) % 1)
    except Exception as e: print("no points", p, type(e).__name__, str(e)[:80])
NAMES = list(UV); XY = np.stack([UV[n] for n in NAMES]); IX = (XY*NT).astype(int) % NT; print("weapons measured", len(NAMES), flush=True)
GOLD = lin((255, 196, 48)); LW = np.array((.3, .6, .1)); AIM = np.sqrt(GOLD)
def smp(im, node, rot=0., tu=0., tv=0.):
    """texture_lookup: levels in screen colours, then linear."""
    a = np.asarray(im.resize((NT, NT), Image.LANCZOS)).astype(np.float32)/255
    if "scaleUV" in node or "rotation" in node:
        k = np.mean(node.get("scaleUV", [1, 1])); y, x = np.mgrid[0:NT, 0:NT]/NT; c, s = np.cos(rot), np.sin(rot); q, r = (c*x-s*y)*k+tu, (s*x+c*y)*k+tv; a = a[(r % 1*NT).astype(int) % NT, (q % 1*NT).astype(int) % NT]
    b, w, g = (np.mean(node.get(n, [d])) for n, d in (("adjustBlack", 0), ("adjustOffset", 1), ("adjustGamma", 1)))
    a = np.clip((a-b)/(w-b), 0, 1)**g if w > b else (a > b).astype(np.float32)
    return np.dstack([lin(a[..., :3]*255), a[..., 3]])
store = {}
def run(n, seed):
    t = n["type"]
    if t == "texture_lookup":
        if n["texture"].endswith("blank_white.webp"): return np.ones((NT, NT, 4), np.float32)
        return smp(store[n["texture"]], n, *seed)
    if t == "select":
        g = np.asarray(store[n["groups"]].resize((NT, NT), Image.NEAREST))[..., 0].astype(float); v = np.floor(g/16+.5); hit = np.isin(v, [np.floor(x/16+.5) for x in n["select"] if x]); return np.repeat(hit[..., None], 4, 2).astype(np.float32)
    p = [run(c, seed) for c in n["nodes"]]
    if t == "combine_multiply":
        o = p[0]
        for q in p[1:]: o = o*q
        return o
    if t == "combine_lerp": return p[0]+(p[1]-p[0])*p[2][..., :1]
    raise ValueError(t)
def names(n):
    out = {n[k] for k in ("texture", "groups") if k in n}
    for c in n.get("nodes", []): out |= names(c)
    return out

def small(p):
    if p not in store: store[p] = pic(p).resize((NT, NT), Image.LANCZOS if "group" not in p else Image.NEAREST)
def has(n, t): return n["type"] == t or any(has(c, t) for c in n.get("nodes", []))
def stats(c, tint):
    """per weapon: unevenness, share of dark points, brightness, distance from gold's hue"""
    o = c[IX[..., 1], IX[..., 0], :3]*tint; L = np.sqrt(np.maximum(o@LW, 0)); m = L.mean(1); sp = L.std(1)/np.maximum(m, .02); low = (L < .6*np.quantile(L, .7, axis=1)[:, None]).mean(1)
    q = np.sqrt(np.maximum(o, 0)); q = q/np.maximum(q.max(-1, keepdims=True), .02); hue = np.abs(q-AIM)@np.array((.8, 1., .6)); w = L/np.maximum(L.sum(1, keepdims=True), 1e-3)
    return np.stack((sp, low, m, (hue*w).sum(1)), 1).astype(np.float16)
def job(f):
    k = os.path.basename(f)[:-5]; r = json.load(open(f)); out = []; done = {}; store.clear()
    for v, i in sorted(r.get("variants", {}).items()):
        if not v.endswith("_red_w0") or v.startswith("paintkit_tool"): continue
        try:
            if i not in done:
                tree = r["trees"][i]
                if has(tree, "apply_sticker"): continue
                for p in names(tree): small(p)
                c = run(tree, SEED); done[i] = (stats(c, GOLD), stats(c, np.ones(3)))
            out.append((k+" "+v[:-7], *done[i]))
        except Exception as e: out.append(type(e).__name__+str(e)[:50])
    return out
t0 = time.time(); F = sorted(glob.glob(ROOT + "recipes/*.json"))[SHARD::OF]
with mp.get_context("fork").Pool(4) as pool: res = [x for l in pool.imap_unordered(job, F, 2) for x in l]
bad = [x for x in res if isinstance(x, str)]; res = [x for x in res if not isinstance(x, str)]
print("scanned", len(res), "seconds", round(time.time()-t0), "failed", {b: bad.count(b) for b in set(bad)})
np.savez_compressed(os.path.join(OUT, f"scan{SHARD}.npz"), names=np.array(NAMES), kits=np.array([x[0] for x in res]), tint=np.stack([x[1] for x in res]), plain=np.stack([x[2] for x in res]))
