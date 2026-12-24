wrench = site(C+"c_wrench/c_wrench"); w = next(iter(wrench.values()))
print("wrench", {k: v.size for k, v in wrench.items()})
subj = {"Shotgun": (C+"c_shotgun/c_shotgun", 90, 8), "Huntsman": (C+"c_bow/c_bow", 90, 5), "Bat": (C+"c_bat", 60, 15)}
S = {}
for n, (p, y, q) in subj.items():
    t = site(p); m = model(p); S[n] = (m, t, y, q); print(n, "size", (m[2]-m[1]).round(1), [x[0] for x in m[0]], list(t))
white = (1, 1, 1)
cands = [("Now (wrench, white)", (w, WRENCH, white, 1)), ("Gold colour", (w, WRENCH, GOLD, 1)), ("Gold colour, 75%", (w, WRENCH, GOLD, .75)), ("Gold colour, 50%", (w, WRENCH, GOLD, .5)), ("White, 50%", (w, WRENCH, white, .5)), ("Tint only, no copy", None)]
for b, nm in ((1., "bright"), (.18, "dark")):
    cells = []
    for n, (m, t, y, q) in S.items():
        row = [draw(m, t, c, y, q, b) for _, c in cands]
        if row: row[-1] = draw(m, t, (w, WRENCH, white, 0), y, q, b)
        bg = np.array([[row[0][0, 0]]]); print(nm, n, [rough(x, bg) for x in row]); cells.append(row)
    sheet(list(S), [c for c, _ in cands], cells, f"Offline render, not a game screenshot. {nm} light. Same room reflection in every picture.", f"wrench-{nm}.jpg")
ov = {"wrench metal war paint": ("c_wrench/c_wrench", kit((.08,.06,.04),15.,5.,(.5,.4,.4),(.3,.5,3),20.,.25,0)), "pistol norim": ("c_pistol/c_pistol", kit((.1,.1,.1),30.,2.5,(1,1,1),(.3,.5,3),4.,0.,1,0)), "knife metal": ("c_knife/c_knife", kit((.1,.07,.04),25.,5.,(.5,.4,.4),(.25,.5,1),4.,2.,0)),
 "smg metal": ("c_smg/c_smg", kit((.1,.07,.04),30.,2.5,(.5,.4,.4),(.3,.5,3),1.,2.25,1)), "revolver metal": ("c_revolver/c_revolver", kit((.08,.06,.04),30.,2.,(.5,.4,.4),(.3,.5,3),1.,1.5,1)), "minigun metal": ("c_minigun/c_minigun", kit((.1,.07,.04),30.,4.,(.5,.4,.4),(.3,.5,3),2.,2.,1)),
 "medigun metal": ("c_medigun/c_medigun", kit((.1,.07,.04),30.,4.,(.5,.4,.4),(.3,.5,3),2.,2.5,1)), "rocket rainbow": ("c_rocketlauncher/c_rocketlauncher", kit((.1,.1,.1),30.,10.,(.5,.4,.4),(.45,.7,1),5.,.5,0,0)), "sniper rainbow": ("c_sniperrifle/c_sniperrifle", kit((.1,.1,.1),30.,10.,(.5,.4,.4),(.45,.7,1),5.,.5,0,0)),
 "flamethrower rainbow": ("c_flamethrower/c_flamethrower", kit((.1,.1,.1),30.,10.,(.5,.4,.4),(.45,.7,1),5.,.5,0,0)), "grenade gold": ("c_grenadelauncher/c_grenadelauncher", kit((.1,.07,.04),255.,4.,(.5,.4,.4),(.3,.5,3),80.,.4,1)), "sticky gold": ("c_stickybomb_launcher/c_stickybomb_launcher", kit((.1,.07,.04),255.,4.,(.5,.4,.4),(.3,.5,3),80.,.4,1)),
 "shotgun metal": ("c_shotgun/c_shotgun", kit((.08,.06,.04),30.,2.5,(.5,.4,.4),(.3,.5,3),1.,2.25,1)), "scattergun metal": ("c_scattergun/c_scattergun", kit((.1,.07,.04),30.,6.,(.5,.4,.4),(.3,.5,3),1.,1.5,1))}
cols, mats = [], []
for n, (p, mt) in ov.items():
    t = site(C+p, C+p.split("/")[0])
    if t: cols.append(n); mats.append((next(iter(t.values())), mt, GOLD, 1))
for part in range(0, len(cols), 7):
    cells = []
    for n, (m, t, y, q) in S.items():
        row = [draw(m, t, c, y, q, 1.) for c in mats[part:part+7]]; print("ov", n, list(zip(cols[part:part+7], [rough(x, np.array([[x[0, 0]]])) for x in row]))); cells.append(row)
    sheet(list(S), cols[part:part+7], cells, "Offline render, not a game screenshot. Other stock war paint metals, with the gold colour.", f"others-{part//7+1}.jpg")
m, t, y, q = S["Huntsman"]; g = (w, WRENCH, white, 1); fp = (60, 14)
row = [draw(m, t, None, *fp, 1., first=(True, True)), draw(m, t, g, *fp, 1., first=(True, True)), draw(m, t, g, *fp, 1., first=(False, True, True)), draw(m, t, (w, WRENCH, GOLD, 1), *fp, 1., first=(False, True, True))]
sheet(["Huntsman\nfirst person\nculling"], ["No skin", "Now: mirrored view", "Not mirrored, white", "Not mirrored, gold colour"], [row], "Offline render of the draw rule, not a game screenshot.", "bow-first.jpg")
