import urllib.request, io, json, numpy as np
from PIL import Image
from concurrent.futures import ThreadPoolExecutor
MAC = set([250, 254, 255, 264, 271, 272, 280, 285, 291, 294, 295, 296, 297, 300, 303, 307, 310, 390, 402, 403, 405, 411, 414, 415, 416, 418, 422, 423, 426, 428, 431, 433, 434, 437, 438, 439, 440, 442]); STATIC = {"c_grenadelauncher", "c_stickybomb_launcher", "c_knife", "c_wrench", "c_minigun", "c_sniperrifle"}
RAW = "https://raw.githubusercontent.com/Rhgx/warpaint-viewer/HEAD/public/data/"; NT = 192
def get(p):
    for i in range(3):
        try: return urllib.request.urlopen(urllib.request.Request(RAW+p, headers={"User-Agent": "render-check"}), timeout=60).read()
        except Exception as e: err = e
    raise err
def names(n):
    out = {(n[k], k == "groups") for k in ("texture", "groups") if k in n}
    for c in n.get("nodes", []): out |= names(c)
    return out
lin = lambda a: np.where(a <= .04045, a/12.92, ((a+.055)/1.055)**2.4)
rec = {}
def recipe(i):
    try: rec[i] = json.loads(get(f"recipes/{i}.json"))
    except Exception as e: print("no recipe", i, type(e).__name__)
P = ThreadPoolExecutor(24); ids = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 102, 104, 105, 106, 109, 112, 113, 114, 120, 122, 130, 139, 143, 144, 151, 160, 161, 163, 200, 201, 202, 203, 204, 205, 206, 207, 208, 209, 210, 211, 212, 213, 214, 215, 217, 218, 220, 221, 223, 224, 225, 226, 228, 230, 232, 234, 235, 236, 237, 238, 239, 240, 241, 242, 243, 244, 245, 246, 247, 248, 249, 250, 251, 252, 253, 254, 255, 256, 257, 258, 259, 260, 261, 262, 263, 264, 265, 266, 267, 268, 269, 270, 271, 272, 273, 275, 276, 277, 278, 279, 280, 281, 282, 283, 284, 285, 286, 287, 289, 290, 291, 292, 293, 294, 295, 296, 297, 300, 301, 302, 303, 304, 305, 306, 307, 308, 309, 310, 390, 391, 400, 401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 411, 412, 413, 414, 415, 416, 417, 418, 419, 420, 421, 422, 423, 424, 425, 426, 427, 428, 429, 430, 431, 432, 433, 434, 435, 436, 437, 438, 439, 440, 441, 442]
list(P.map(recipe, ids)); jobs = []
for i, r in rec.items():
    for v, t in r["variants"].items():
        if v.endswith("_red_w0") and (i in MAC or v[:-7] in STATIC): jobs.append((i, v[:-7], r["trees"][t]))
want = set().union(*(names(t) for *_, t in jobs)); store = {}; print("recipes", len(rec), "jobs", len(jobs), "textures", len(want))
def load(k):
    p, g = k
    try: store[k] = np.asarray(Image.open(io.BytesIO(get(p))).convert("RGBA").resize((NT, NT), Image.NEAREST if g else Image.BOX)).astype(np.float32)/255
    except Exception as e: print("no texture", p, type(e).__name__); store[k] = np.ones((NT, NT, 4), np.float32)
list(P.map(load, want)); memo = {}
def smp(n):
    a = store[(n["texture"], False)]
    if "scaleUV" in n or "rotation" in n:
        k = np.mean(n.get("scaleUV", [1, 1])); y, x = np.mgrid[0:NT, 0:NT]/NT; c, s = np.cos(1.1), np.sin(1.1); q, r = (c*x-s*y)*k+.3, (s*x+c*y)*k+.7; a = a[(r % 1*NT).astype(int) % NT, (q % 1*NT).astype(int) % NT]
    b, w, g = (np.mean(n.get(k, [d])) for k, d in (("adjustBlack", 0), ("adjustOffset", 1), ("adjustGamma", 1)))
    if n["texture"].endswith("blank_white.webp"): return np.ones_like(a)
    a = np.clip((a-b)/(w-b), 0, 1)**g if w > b else (a > b).astype(np.float32)
    return np.dstack([lin(a[..., :3]), a[..., 3]])
def run(n):
    t = n["type"]
    if t == "texture_lookup":
        k = json.dumps(n, sort_keys=True)
        if k not in memo: memo[k] = smp(n)
        return memo[k]
    if t == "select":
        v = np.floor(store[(n["groups"], True)][..., 0]*255/16+.5); return np.repeat(np.isin(v, [np.floor(x/16+.5) for x in n["select"] if x])[..., None], 4, 2).astype(np.float32)
    p = [run(c) for c in n["nodes"]]
    if t == "combine_multiply":
        o = p[0]
        for q in p[1:]: o = o*q
        return o
    if t == "combine_lerp": return p[0]+(p[1]-p[0])*p[2][..., :1]
    if t == "combine_add": return np.clip(sum(p), 0, None)
    raise ValueError(t)
srgb = lambda c: np.where(c <= .0031308, c*12.92, 1.055*np.maximum(c, 1e-9)**(1/2.4)-.055)
rows = []; bad = {}
for i, w, t in jobs:
    try: c = run(t)
    except Exception as e: bad[str(e)[:60]] = bad.get(str(e)[:60], 0)+1; continue
    a = srgb(np.clip(c[..., :3]*np.array([1, .55, .03]), 0, 1)); L = a@np.array([.3, .59, .11]); full = srgb(np.clip(c[..., :3], 0, 1))@np.array([.3, .59, .11])
    gx = np.abs(np.diff(full, axis=0)).mean()+np.abs(np.diff(full, axis=1)).mean()
    hue = (a[..., 1]/np.maximum(a[..., 0], .02)).std()
    rows.append((full.mean(), full.std()/max(full.mean(), .01), np.percentile(full, 5), (full < .25).mean(), gx, hue, c[..., 3].mean(), i, w))
print("bad", bad)
rows.sort(key=lambda r: r[1])
print("bright sd/mean p5 dark-share edges hue alpha kit weapon")
for r in rows[:45]: print(*(f"{v:.3f}" for v in r[:7]), *r[7:])
rows2 = sorted((r for r in rows if r[0] > .45), key=lambda r: r[1]); print("bright ones"); 
for r in rows2[:45]: print(*(f"{v:.3f}" for v in r[:7]), *r[7:])
byw = {}
for r in rows: byw.setdefault(r[8], []).append(r[3])
print("least dark share by weapon", sorted((round(float(min(v)), 3), k) for k, v in byw.items()))
