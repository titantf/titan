RAW = "https://raw.githubusercontent.com/Rhgx/warpaint-viewer/HEAD/public/data/"
ROOT = os.environ["PAINTS"] + "/public/data/"
def get(p): return open(ROOT + p, "rb").read()
def pic(p): return Image.open(io.BytesIO(get(p))).convert("RGBA")
from concurrent.futures import ThreadPoolExecutor
recipe = json.loads(get("recipes/211.json")); NT = 1024; SEED = (1.1, .3, .7)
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
def paint(weapon):
    tree = recipe["trees"][recipe["variants"][f"c_{weapon}_red_w0"]]; want = [p for p in names(tree) if p not in store]
    for p, im in zip(want, ThreadPoolExecutor(8).map(pic, want)): store[p] = im
    c = run(tree, (1.1, .3, .7)); s = np.where(c[..., :3] <= .0031308, c[..., :3]*12.92, 1.055*np.maximum(c[..., :3], 1e-9)**(1/2.4)-.055)
    a = np.dstack([s, c[..., 3]]).clip(0, 1); L = a[..., :3].mean(2); print("paint", weapon, "brightness", round(float(L.mean()), 3), "p5", round(float(np.percentile(L, 5)), 3), "p1", round(float(np.percentile(L, 1)), 3), "under .3:", round(float((L < .3).mean()), 4), "alpha mean", round(float(a[..., 3].mean()), 3), "alpha p95", round(float(np.percentile(a[..., 3], 95)), 3))
    return tex(Image.fromarray((a*255+.5).astype("u1"), "RGBA"))

import glob, time, multiprocessing as mp
# points on the real weapons: where a borrowed texture would be read
rng = np.random.default_rng(1); UV = {}
for p in open(os.path.join(os.path.dirname(__file__), "none.py")).read().split():
    if "xmas" in p or "festiv" in p or "weapons/" not in p: continue
    try:
        m = load_model(fs, "models/" + p + ".mdl"); pts = []; ar = []
        for _, tri in m["meshes"]:
            t = tri.reshape(-1, 3); P = m["positions"][t]; ar.append(np.linalg.norm(np.cross(P[:, 1]-P[:, 0], P[:, 2]-P[:, 0]), axis=1)); pts.append(m["uvs"][t])
        ar = np.concatenate(ar); pts = np.concatenate(pts); i = rng.choice(len(ar), 1500, p=ar/ar.sum()); w = rng.dirichlet((1, 1, 1), 1500); UV[p] = ((pts[i]*w[..., None]).sum(1) % 1)
    except Exception as e: print("no points", p, type(e).__name__)
print("weapons measured", len(UV)); XY = np.stack(list(UV.values())); NT = 256; G = np.array(GOLD); LW = np.array((.3, .6, .1))
def small(p):
    if p not in store: store[p] = pic(p).resize((256, 256), Image.LANCZOS if "group" not in p else Image.NEAREST)
def has(n, t): return n["type"] == t or any(has(c, t) for c in n.get("nodes", []))
def stats(c, tint):
    q = (XY*NT).astype(int) % NT; o = c[q[..., 1], q[..., 0], :3]*tint  # weapon, point, colour
    L = np.sqrt(np.maximum(o@LW, 0)); m = L.mean(1); sp = L.std(1)/np.maximum(m, .02); low = (L < .5*np.median(L, 1)[:, None]).mean(1)
    rg = np.sqrt(np.maximum(o[..., 1], 0)/np.maximum(o[..., 0], 1e-3)); M = o.mean((0, 1))
    return float(sp.mean()), float(np.percentile(sp, 90)), float(low.mean()), float(m.mean()), float(rg.std(1).mean()), float(M[1]/max(M[0], 1e-3)), float(M[2]/max(M[0], 1e-3)), float(M[0])
def job(f):
    k = os.path.basename(f)[:-5]; r = json.load(open(f)); out = []; done = {}; store.clear()
    for v, i in r.get("variants", {}).items():
        if "_red_w" not in v or v[-1] not in "02": continue
        try:
            if i not in done:
                tree = r["trees"][i]
                if has(tree, "apply_sticker"): continue
                for p in names(tree): small(p)
                c = run(tree, SEED); done[i] = (stats(c, G), stats(c, np.ones(3)), float(c[..., 3].mean()))
            out.append((k, v, *done[i]))
        except Exception as e: out.append(type(e).__name__+str(e)[:50])
    return out
t0 = time.time(); fs_ = sorted(glob.glob(ROOT + "recipes/*.json"))
with mp.get_context("fork").Pool(4) as pool: res = [x for l in pool.imap_unordered(job, fs_, 4) for x in l]
bad = [x for x in res if isinstance(x, str)]; res = [x for x in res if not isinstance(x, str)]
print("scanned", len(res), "seconds", round(time.time()-t0), "failed", {b: bad.count(b) for b in set(bad)})
def show(tag, l):
    for x, s in l: print(tag, "kit", x[0], x[1], "spread %.3f p90 %.3f dark %.3f bright %.3f hue %.3f g/r %.2f b/r %.2f red %.2f" % s, "alpha %.2f" % x[4])
score = lambda s: s[0]+s[2]+s[4]
tinted = sorted(((x, x[2]) for x in res), key=lambda y: score(y[1])); show("TINT", tinted[:50])
light = [y for y in tinted if y[1][3] > .5]; show("TINTLIGHT", light[:40])
plain = sorted(((x, x[3]) for x in res if .42 < x[3][5] < .8 and x[3][6] < .38 and x[3][7] > .2), key=lambda y: score(y[1])); print("gold by themselves", len(plain)); show("OWNGOLD", plain[:50])
def best(l, n):
    out = []
    for x, s in l:
        if all(t[5] != x[0] for t in out): out.append((0, 0, 0, 0, 0, x[0], x[1]))
        if len(out) == n: break
    return out
top = best(light or tinted, 4); own_gold = best(plain, 3)
store.clear(); NT = 1024
def paint2(k, v):
    r = json.load(open(ROOT + f"recipes/{k}.json")); tree = r["trees"][r["variants"][v]]
    for p in names(tree): store.setdefault(p, pic(p))
    c = run(tree, SEED); s = np.where(c[..., :3] <= .0031308, c[..., :3]*12.92, 1.055*np.maximum(c[..., :3], 1e-9)**(1/2.4)-.055)
    im = Image.fromarray((np.dstack([s, c[..., 3]]).clip(0, 1)*255+.5).astype("u1"), "RGBA"); im.convert("RGB").resize((512, 512)).save(os.path.join(OUT, f"tex-{k}-{v}.jpg")); store.clear(); return tex(im)
wrim = pic("textures/models/weapons/c_models/c_wrench/c_wrench.webp"); a = np.asarray(wrim)[..., 3]; print("wrench alpha", a.min(), a.mean().round(1), a.max()); wr = tex(wrim)
GL = kit((.1, .07, .04), 255., 4., (.5, .4, .4), (.3, .5, 3), 2., 2.5, 1)
KN = kit((.1, .07, .04), 25., 5., (.5, .4, .4), (.25, .5, 1), 4., 2., 0)
own = {"Shotgun": ("shotgun", kit((.08, .06, .04), 30., 2.5, (.5, .4, .4), (.3, .5, 3), 1., 2.25, 1)), "Pistol": ("pistol", kit((.1, .07, .04), 30., 2.5, (.5, .4, .4), (.3, .5, 3), 2., 2.5, 1)), "Revolver": ("revolver", kit((.08, .06, .04), 30., 2., (.5, .4, .4), (.3, .5, 3), 1., 1.5, 1))}
kn = paint("knife"); white = (1, 1, 1); flat = tex(Image.new("RGBA", (8, 8), (200, 200, 200, 60)))
subj = {"Shotgun": (C+"c_shotgun/c_shotgun", 0, 8, 1.3, (0, 1, 0)), "Huntsman": (C+"c_bow/c_bow", 0, 5, 1.5, (0, 0, 1)), "Bat": (C+"c_bat", 60, 15, 1.3, (0, 0, 1)), "Pistol": (C+"c_pistol/c_pistol", 0, 8, 1.2, (0, 1, 0)), "Revolver": (C+"c_revolver/c_revolver", 0, 8, 1.2, (0, 1, 0)), "Kukri": (C+"c_machete/c_machete", 0, 8, 1.2, (0, 1, 0)), "Fire Axe": (C+"c_fireaxe_pyro/c_fireaxe_pyro", 0, 8, 1.2, (0, 1, 0)), "Syringe Gun": (C+"c_syringegun/c_syringegun", 0, 8, 1.2, (0, 1, 0))}
S = {}
for n, (p, y, q, z, up) in subj.items():
    try: m = model(p)
    except Exception as e: print("no model", p, type(e).__name__); continue
    t = site(p, p.split("/c_")[0] if p.count("/") > 3 else p) or {"x": flat}
    # the long side across: the axis with the most length is the picture's x
    d = m[2]-m[1]; ax = int(np.argmax(d)); rest = [i for i in range(3) if i != ax]; thin = min(rest, key=lambda i: d[i]); tall = max(rest, key=lambda i: d[i])
    print(n, d.round(1), "parts", [k for k, _ in m[0]], "textures", list(t)); e = np.zeros(3); e[tall] = 1
    S[n] = (m, t, {0: 0, 1: 90, 2: 0}[thin] if n != "Bat" else y, 8, z, tuple(e))
W1 = lambda a: (wr, WRENCH, white, a); T = (None, PLAIN, GOLD, 1); K = lambda a: (kn, KN, GOLD, a)
PT = [(f"kit {x[5]} {x[6][2:-7]}{x[6][-1]}", paint2(x[5], x[6])) for x in top]
PG = [(f"own gold {x[5]} {x[6][2:-7]}{x[6][-1]}", paint2(x[5], x[6])) for x in own_gold]
cands = [("Weapon in the gold tint", []), ("Now: Golden Wrench metal", [W1(1)]), ("Knife paint", [K(1)])] + [(n, [(t, KN, GOLD, 1)]) for n, t in PT] + [(n, [(t, KN, white, 1)]) for n, t in PG] + [("War paint made for it", "own")]
def pick(n, c):
    if c != "own": return c
    if n not in own: return None
    if n not in P: P[n] = paint(own[n][0])
    return [(P[n], own[n][1], GOLD, 1)]
P = {}
for b, nm in ((1., "bright"), (.18, "dark")):
    cells = []
    for n, (m, t, y, q, z, up) in S.items():
        row = []
        for cn, c in cands:
            c = pick(n, c); x = draw(m, t, c, y, q, b, z, None, up) if c is not None else np.full((H, W, 3), 24, "u1"); row.append(x)
            if c is not None: r = rough(x, np.array([[x[0, 0]]])); print(nm, n, "|", cn, "| brightness", r[2], "uneven", round(r[3]/r[2], 2), "grey", r[1])
        cells.append(row)
    sheet(list(S), [n for n, _ in cands], cells, f"Offline render, not a game screenshot. Others see it, {nm} light.", f"third-{nm}.jpg")

b0 = PT[0][1]; g0 = PG[0][1] if PG else b0; F = [("Now, copy missing on bows", None, False), ("Now: metal", [W1(1)], False), ("Hands and weapon tinted", None, True), ("Tinted + "+PT[0][0], [(b0, KN, GOLD, 1)], True), ("White + own gold", [(g0, KN, white, 1)], False)]
for b, nm in ((1., "bright"), (.18, "dark")):
    cells = [[draw(m, t, c, y, q, b, z, (n == "Huntsman", True), up, GOLD if g else white) for _, c, g in F] for n, (m, t, y, q, z, up) in S.items()]
    sheet(list(S), [f[0] for f in F], cells, f"Offline render, not a game screenshot. The player's own view, {nm} light.", f"first-{nm}.jpg")
