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

import glob, time
NT = 256; big = {}
def small(p):
    if p not in store: store[p] = pic(p).resize((256, 256), Image.LANCZOS if "group" not in p else Image.NEAREST)
def one(tree, seed):
    for p in names(tree): small(p)
    return run(tree, seed)
G = np.array(GOLD); res = []; t0 = time.time(); bad = {}
for f in sorted(glob.glob(ROOT + "recipes/*.json")):
    k = os.path.basename(f)[:-5]; r = json.load(open(f)); 
    if "variants" not in r: continue
    for v, i in r["variants"].items():
        if not v.endswith("_red_w0"): continue
        try: c = one(r["trees"][i], (1.1, .3, .7))
        except Exception as e: bad[type(e).__name__ + str(e)[:60]] = bad.get(type(e).__name__ + str(e)[:60], 0) + 1; continue
        o = c[..., :3]*G; L = np.sqrt(np.maximum(o@np.array((.3, .6, .1)), 0)); rg = np.sqrt(np.maximum(o[..., 1], 0)/np.maximum(o[..., 0], 1e-4))
        m = float(L.mean()); res.append((float(L.std()/max(m, .02)), m, float(np.percentile(L, 2)/max(m, .02)), float(rg.std()), float(c[..., 3].mean()), k, v))
print("scanned", len(res), "seconds", round(time.time()-t0), "failed", bad)
good = sorted((x for x in res if x[1] > .45), key=lambda x: x[0]+x[3])
for x in good[:60]: print("EVEN spread %.3f bright %.3f low %.2f hue %.3f alpha %.2f kit %s %s" % x)
store.clear(); NT = 1024
top = []
for x in good:
    if sum(t[5] == x[5] for t in top) < 1 and sum(t[6] == x[6] for t in top) < 2: top.append(x)
    if len(top) == 5: break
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
PT = [(f"kit {x[5]} {x[6][2:-7]}", paint2(x[5], x[6])) for x in top]
cands = [("Weapon in the gold tint", []), ("Now: Golden Wrench metal", [W1(1)]), ("Knife paint", [K(1)])] + [(n, [(t, KN, GOLD, 1)]) for n, t in PT] + [("War paint made for it", "own")]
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
