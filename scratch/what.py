STOCK = dict(albedo=(.010, .006, .002), env=(1.5, 1.2, .2), tint=(1, 1, 1), fr=(.25, 1, 4), ex=10., boost=1., rex=4., rboost=2.)
def M(col, tint, boost=1., env=(1.5, 1.2, .2), rb=1., fr=(.25, 1, 4), ex=10.): return dict(albedo=gam(col), env=env, tint=tint, fr=fr, ex=ex, boost=boost, rex=4., rboost=rb)
MATS = {"now (stock)": STOCK, "old boost 4x": dict(STOCK, albedo=tuple(np.array((4, 3.2, 1.4))*STOCK["albedo"]), tint=(1, .62, .12)),
 "stock, gold tint": dict(STOCK, tint=(1, .62, .12)),
 "A": M((.62, .42, .07), (1, .62, .12)), "B": M((.72, .50, .08), (.7, .42, .06), rb=.7), "C": M((.72, .50, .08), (.5, .29, .035), rb=.5, env=(1.2, .8, .1)),
 "D": M((.80, .56, .08), (.5, .28, .03), rb=.5, env=(1., .62, .06)), "E": M((.72, .50, .08), (.4, .23, .03), rb=.5, env=(1.5, 1.0, .12), fr=(.5, 1, 2))}
def measure(px, ex):
    a = px[..., 3] > 0; s = srgb((px[a][:, :3]*ex).clip(0, 1)); mx, mn = s.max(1), s.min(1); sat = (mx-mn)/np.maximum(mx, 1e-6)
    return s, sat, mx
rows = {}; table = []; DRAW = {}
for name in MAPS:
    path = os.path.join(sys.argv[3], name+".bsp"); b = B.read_bsp(path); es, raw = ents(b, path)
    tone = re.findall(r'(?i)(SetAutoExposure(?:Min|Max)|SetBloomScale)[\x1b,]([\d.]+)', raw); lo_, hi_ = .5, 2.
    for k, v in tone:
        if k.lower().endswith("min"): lo_ = float(v)
        if k.lower().endswith("max"): hi_ = float(v)
    suns = [l for l in b.lights if l.kind == B.LIGHT_SUN]
    print("\nMAP", name, "hdr", b.hdr, "suns", [l.color.round(3).tolist() for l in suns], "tone", sorted(set(tone)), "range", lo_, hi_)
    pts = []
    for e in es:
        if re.search(r'"classname" "(info_player_teamspawn|team_control_point|item_healthkit\w*|item_ammopack\w*|info_observer_point|item_teamflag)"', e):
            o = re.search(r'"origin" "([^"]+)"', e)
            if o: pts.append(np.array([float(x) for x in o[1].split()])+(0, 0, 48))
    got = [r for r in (lights(b, p) for p in [pts[int(i)] for i in np.linspace(0, len(pts)-1, min(60, len(pts)))]) if r]; sun = [r[1] for r in got if r[0]]; sh = [r[1] for r in got if not r[0]]
    bright = lambda L: float((L[0].mean(0)+L[2].sum(0)*.5).mean())
    sun.sort(key=bright); sh.sort(key=bright); pick = lambda l, n: [l[int(i)] for i in np.linspace(0, len(l)-1, min(n, len(l)))] if l else []
    print(" points", len(pts), "in sun", len(sun), "in shade", len(sh), "| median light sun", sun and np.round(sun[len(sun)//2][0].mean(0), 3).tolist(), sun and sun[len(sun)//2][2][:2].round(3).tolist(), "shade", sh and np.round(sh[len(sh)//2][0].mean(0), 3).tolist(), sh and sh[len(sh)//2][2][:2].round(3).tolist())
    DRAW[name] = (sun[len(sun)//2] if sun else None, sh[len(sh)//2] if sh else None, lo_, hi_)
    for place, ls in (("sun", pick(sun, 5)), ("shade", pick(sh, 5))):
        for mn, mt in MATS.items():
            for ex in sorted({min(max(1., lo_), hi_), hi_}):
                S_, T_, X_ = [], [], []
                for L in ls:
                    for k in range(len(CAMS)):
                        s, sat, mx = measure(shoot(k, L, mt), ex); S_.append(s); T_.append(sat); X_.append(mx)
                if not S_: continue
                s = np.concatenate(S_); sat = np.concatenate(T_); mx = np.concatenate(X_)
                pale = float(((sat < .35) & (mx > .6)).mean()); dark = float((mx < .30).mean()); med = np.median(s, 0)
                print(f"  {place:5} x{ex:<4} {mn:17} middle {tuple((med*255).round().astype(int).tolist())!s:16} blue/red {med[2]/med[0]:.2f} pale {pale*100:4.0f}% dark {dark*100:4.0f}%")
F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 13)
cols = list(MATS); R = [(n, w, i) for n in MAPS for i, w in enumerate(("sun", "shade")) if DRAW[n][i] is not None]
for ei, en in ((0, "exposure1"), (1, "exposuremax")):
    im = Image.new("RGB", (130+W*len(cols), 24+H*len(R)), (18, 20, 26)); d = ImageDraw.Draw(im)
    for i, c in enumerate(cols): d.text((134+W*i, 5), c, font=F, fill=(255, 210, 90))
    for k, (n, w, i) in enumerate(R):
        lo_, hi_ = DRAW[n][2:]; ex = hi_ if ei else min(max(1., lo_), hi_); d.multiline_text((5, 30+H*k), n.replace("_", "\n", 2)+f"\n{w}\nx{ex}", font=F, fill=(220, 220, 220))
        for j, c in enumerate(cols):
            p = shoot(0, DRAW[n][i], MATS[c]); a = p[..., 3:]; q = np.where(a > 0, srgb((p[..., :3]*ex).clip(0, 1)), .3); im.paste(Image.fromarray((q*255).astype("u1")), (130+W*j, 24+H*k))
    im.save(os.path.join(OUT, en+".png")); print(en, im.size)
