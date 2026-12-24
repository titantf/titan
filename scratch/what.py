RAW = "https://raw.githubusercontent.com/Rhgx/warpaint-viewer/HEAD/public/data/"
def get(p):
    return urllib.request.urlopen(urllib.request.Request(RAW + p, headers={"User-Agent": "render-check"}), timeout=60).read()
def pic(p): return Image.open(io.BytesIO(get(p))).convert("RGBA")
from concurrent.futures import ThreadPoolExecutor
recipe = json.loads(get("recipes/211.json")); NT = 1024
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
wrim = pic("textures/models/weapons/c_models/c_wrench/c_wrench.webp"); a = np.asarray(wrim)[..., 3]; print("wrench alpha", a.min(), a.mean().round(1), a.max()); wr = tex(wrim)
GL = kit((.1, .07, .04), 255., 4., (.5, .4, .4), (.3, .5, 3), 2., 2.5, 1)
don = {"grenadelauncher": GL, "stickybomb_launcher": GL, "knife": kit((.1, .07, .04), 25., 5., (.5, .4, .4), (.25, .5, 1), 4., 2., 0), "wrench": kit((.08, .06, .04), 15., 5., (.5, .4, .4), (.3, .5, 3), 20., .25, 0), "minigun": kit((.1, .07, .04), 30., 4., (.5, .4, .4), (.3, .5, 3), 2., 2., 1), "sniperrifle": kit((.1, .1, .1), 30., 10., (.5, .4, .4), (.45, .7, 1), 5., .5, 0, 0)}
P = {k: paint(k) for k in don}; white = (1, 1, 1)
flat = tex(Image.new("RGBA", (8, 8), (200, 200, 200, 60)))
subj = {"Shotgun": (C+"c_shotgun/c_shotgun", 0, 8, 1.), "Huntsman": (C+"c_bow/c_bow", 0, 5, 1.), "Bat": (C+"c_bat", 60, 15, 1.2)}
more = ["c_pistol/c_pistol", "c_machete/c_machete", "c_bonesaw/c_bonesaw", "c_fireaxe_pyro/c_fireaxe_pyro", "c_shovel/c_shovel", "c_bottle/c_bottle", "c_syringegun/c_syringegun", "c_knife/c_knife", "c_revolver/c_revolver", "c_flaregun_pyro/c_flaregun_pyro"]
S = {}
for n, (p, y, q, z) in subj.items(): S[n] = (model(p), site(p) or {"x": flat}, y, q, z)
cands = [("Now: Golden Wrench metal", (wr, WRENCH, white, 1))] + [("Paint on "+k.replace("_", " "), (P[k], don[k], GOLD, 1)) for k in don]
def score(cs, b):
    tot = {}
    for p in more:
        try: m = model(C+p)
        except Exception as e: print("no model", p, type(e).__name__); continue
        for n, c in cs:
            for y in (0, 90, 200):
                x = draw(m, {"x": flat}, c, y, 10, b); tot.setdefault(n, []).append(rough(x, np.array([[x[0, 0]]])))
    for n, v in tot.items(): v = np.array(v).mean(0); print("score", b, n, "brightness", v[2].round(1), "spread", v[3].round(1), "spread/brightness", (v[3]/v[2]).round(3), "grey share", v[1].round(3))
score(cands, 1.); score(cands, .18)
for b, nm in ((1., "bright"), (.18, "dark")):
    cells = [[draw(m, t, (wr, WRENCH, white, 0), y, q, b, z)]+[draw(m, t, c, y, q, b, z) for _, c in cands] for m, t, y, q, z in S.values()]
    sheet(list(S), ["Tint only, no copy"]+[n for n, _ in cands], cells, f"Offline render, not a game screenshot. {nm} light.", f"look-{nm}.jpg")
