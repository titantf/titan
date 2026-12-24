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

def paint2(k, v):
    global SEED
    r = json.load(open(ROOT + f"recipes/{k}.json")); tree = r["trees"][r["variants"][v]]
    for p in names(tree): store.setdefault(p, pic(p))
    c = run(tree, SEED); s = np.where(c[..., :3] <= .0031308, c[..., :3]*12.92, 1.055*np.maximum(c[..., :3], 1e-9)**(1/2.4)-.055)
    im = Image.fromarray((np.dstack([s, c[..., 3]]).clip(0, 1)*255+.5).astype("u1"), "RGBA"); im.convert("RGB").resize((512, 512)).save(os.path.join(OUT, f"tex-{k}-{v}.jpg")); store.clear(); return tex(im)
wrim = pic("textures/models/weapons/c_models/c_wrench/c_wrench.webp"); wr = tex(wrim)
KN = kit((.1, .07, .04), 25., 5., (.5, .4, .4), (.25, .5, 1), 4., 2., 0)
own = {"Shotgun": "shotgun", "Pistol": "pistol", "Revolver": "revolver"}
white = (1, 1, 1); flat = tex(Image.new("RGBA", (8, 8), (200, 200, 200, 60)))
Z = (0, 0, 1); Y = (0, 1, 0)
subj = {"Shotgun": (C+"c_shotgun/c_shotgun", 1.3), "Huntsman": (C+"c_bow/c_bow", 1.5), "Bat": (C+"c_bat", 1.3), "Pistol": (C+"c_pistol/c_pistol", 1.2), "Revolver": (C+"c_revolver/c_revolver", 1.2), "Kukri": (C+"c_machete/c_machete", 1.2), "Fire Axe": (C+"c_fireaxe_pyro/c_fireaxe_pyro", 1.2), "Syringe Gun": (C+"c_syringegun/c_syringegun", 1.2),
  "Direct Hit": (C+"c_directhit/c_directhit", 1.2), "Shovel": (C+"c_shovel/c_shovel", 1.2), "Sapper": (C+"c_sapper/c_sapper", 1.1), "Bonk Bat": ("workshop/weapons/c_models/c_bonk_bat/c_bonk_bat", 1.2), "Cow Mangler": ("workshop/weapons/c_models/c_drg_cowmangler/c_drg_cowmangler", 1.2)}
S = {}
for n, (p, z) in subj.items():
    try: m = model(p)
    except Exception as e: print("no model", p, type(e).__name__); continue
    t = site(p, p.split("/c_")[0] if p.count("/") > 3 else p) or {"x": flat}
    d = m[2]-m[1]; ax = int(np.argmax(d)); rest = [i for i in range(3) if i != ax]; thin = min(rest, key=lambda i: d[i]); tall = max(rest, key=lambda i: d[i])
    e = np.zeros(3); e[tall] = 1; S[n] = (m, t, {0: 0, 1: 90, 2: 0}[thin] if n != "Bat" else 60, 15 if n == "Bat" else 8, z, tuple(e))
T3 = [("246", "back_scratcher"), ("246", "knife"), ("246", "sniperrifle"), ("144", "back_scratcher"), ("223", "knife"), ("211", "knife"), ("211", "sniperrifle")]
F1 = [("207", "back_scratcher"), ("259", "back_scratcher"), ("246", "back_scratcher"), ("211", "sniperrifle")]
tx = {q: paint2(q[0], f"c_{q[1]}_red_w0") for q in dict.fromkeys(T3+F1)}; P = {n: paint(w) for n, w in own.items()}; store.clear()
cands = [("Gold tint alone", []), ("Now: Golden Wrench metal", [(wr, WRENCH, white, 1)])] + [(f"paint {k} {w}", [(tx[k, w], KN, GOLD, 1)]) for k, w in T3] + [("211 made for it", "own")]
for b, nm in ((1., "bright"), (.18, "dark")):
    cells = []
    for n, (m, t, y, q, z, up) in S.items():
        row = []
        for cn, c in cands:
            if c == "own": c = [(P[n], KN, GOLD, 1)] if n in P else None
            x = draw(m, t, c, y, q, b, z, None, up) if c is not None else np.full((H, W, 3), 24, "u1"); row.append(x)
            if c is not None: r = rough(x, np.array([[x[0, 0]]])); print(nm, n, "|", cn, "| brightness", r[2], "uneven", round(r[3]/r[2], 2), "grey", r[1])
        cells.append(row)
    sheet(list(S), [n for n, _ in cands], cells, f"Offline render, not a game screenshot. Others see it, {nm} light.", f"third-{nm}.jpg")
    cells = []
    for n, (m, t, y, q, z, up) in S.items():
        f = (n == "Huntsman", True); row = [draw(m, t, None, y, q, b, z, f, up, white), draw(m, t, [(wr, WRENCH, white, 1)], y, q, b, z, f, up, white)]
        fix = lambda l: np.fliplr(draw(m, t, l, y, q, b, z, None, up)) if f[0] else draw(m, t, l, y, q, b, z, f, up, white)
        row.append(fix([(wr, WRENCH, white, 1)])); row += [fix([(tx[k], KN, white, 1)]) for k in F1]; cells.append(row)
    sheet(list(S), ["No gold", "Now", "Metal, bow fixed"]+[f"paint {k} {w}" for k, w in F1], cells, f"Offline render, not a game screenshot. The player's own view, {nm} light.", f"first-{nm}.jpg")
