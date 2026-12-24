"""Scratch, not for main: which settings TF2's own override materials have, and what the weapon models hold.
Prints single settings for comparison (titantf/titan#1659), never whole files."""
import re, struct, sys, os
sys.path[:0] = ["scripts/game", "tools/tf-assets"]
import importlib.util
from proto_defs import read_proto_defs, message
spec = importlib.util.spec_from_file_location("gm", "scripts/game/golden-models.py"); gm = importlib.util.module_from_spec(spec); spec.loader.exec_module(gm)
D = sys.argv[1]; mode = sys.argv[2]
tree = gm.vpk_tree(D)
IG = "scripts/items/items_game.txt"; PD = "scripts/protodefs/proto_defs.vpd"
mats = [p for p in tree if p.endswith(".vmt") and (p.startswith("materials/models/paintkits/") or p.startswith("materials/models/weapons/c_items/") or p.startswith("materials/models/weapons/c_models/") or p.startswith("materials/models/workshop/weapons/") or p.startswith("materials/models/workshop_partner/weapons/") or p in ("materials/models/player/shared/gold_player.vmt","materials/models/effects/goldenwrench.vmt","materials/models/flag/chrome_gold.vmt"))]
mdls = [p for p in tree if p.endswith(".mdl") and "weapons/c_models/" in p]
if mode == "archives":
    print(" ".join(f"{i:03d}" for i in sorted({tree[p][0] for p in mats + mdls if p in tree} - {0x7FFF}))); sys.exit()
def rd(p): return gm.vpk_read(D, tree[p])
KEYS = ("$basetexture","$bumpmap","$normalmap","$color2","$color","$envmap","$envmaptint","$envmapmask","$nocull","$phong","$phongexponent","$phongexponenttexture","$phongboost","$phongtint","$phongfresnelranges","$phongalbedotint","$basemapalphaphongmask","$basemapluminancephongmask","$normalmapalphaenvmapmask","$basealphaenvmapmask","$selfillum","$lightwarptexture","$rimlight","$rimlightexponent","$rimlightboost","$blendtintbybasealpha","$blendtintcoloroverbase","$translucent","$alphatest","$additive","$detail","$detailblendmode","$detailscale","$halflambert","$envmapcontrast","$envmapsaturation","$envmapfresnel")
def params(t):
    out = {}
    for a, b in re.findall(r'^\s*"?(\$[a-z0-9]+)"?\s+(?:"([^"\n]*)"|\S+)', t, re.M | re.I):
        out.setdefault(a.lower(), b)
    for a, b in re.findall(r'^\s*"?(\$[a-z0-9]+)"?\s+([^"\s]\S*)', t, re.M | re.I): out[a.lower()] = b
    sh = re.match(r'\s*(?://[^\n]*\n\s*)*"?(\w+)"?', t)
    px = re.findall(r'^\s*"?(WeaponSkin|ItemTintColor|YellowLevel|ModelGlowColor|invis|weapon_invis|vm_invis|BurnLevel|AnimatedWeaponSheen|SelectFirstIfNonZero)"?\s*$', t, re.M | re.I)
    return sh.group(1) if sh else "?", out, px
WANT = re.compile(r"gold|_metal|cig/|chrome|saxxy|c_bow|norim|rainbow")
for p in sorted(mats):
    t = rd(p).decode("latin-1"); sh, o, px = params(t)
    s = p.startswith("materials/models/paintkits/") or WANT.search(p)
    if mode == "vmt" and s:
        print("VMT", p[len("materials/models/"):-4], sh, " ".join(f"{k[1:]}={o[k]}" for k in KEYS if k in o), "PX", ",".join(sorted({x.lower() for x in px})))
    elif mode == "vmt" and o.get("$nocull", "0") != "0": print("NOCULL", p[17:-4])
if mode == "mdl":
    def cs(b, a): e = b.index(0, a); return b[a:e].decode("latin-1")
    for p in sorted(mdls):
        b = rd(p); i = lambda a: struct.unpack_from("<i", b, a)[0]
        nb, bi = i(156), i(160); bones = [cs(b, bi+216*k+i(bi+216*k)) for k in range(nb)]
        nt, ti = i(204), i(208); tx = [cs(b, ti+64*k+i(ti+64*k)) for k in range(nt)]
        nr, nf, si = i(220), i(224), i(228); fam = [struct.unpack_from(f"<{nr}h", b, si+2*nr*f) for f in range(nf)]
        nbp, bpi = i(232), i(236); bp = [(cs(b, bpi+16*k+i(bpi+16*k)), i(bpi+16*k+4)) for k in range(nbp)]
        flags = i(152)
        print("MDL", p[7:-4], "flags", hex(flags), "bones", ",".join(bones), "| tex", ",".join(tx), "| skins", len(fam), fam[:10] if nf < 12 else "", "| body", bp)
if mode == "kits":
    import json
    raw = open(os.path.join(os.path.dirname(D), PD), "rb").read()
    kinds = read_proto_defs(raw)
    print({k: len(v) for k, v in kinds.items()})
    def dump(m, d=0):
        out = {}
        for f, vs in m.items():
            r = []
            for v in vs:
                if isinstance(v, (bytes, bytearray)):
                    v = bytes(v)
                    try:
                        s = v.decode("ascii")
                        if s.isprintable(): r.append(s); continue
                    except UnicodeDecodeError: pass
                    try: r.append(dump(message(v), d+1)); continue
                    except Exception: r.append("0x"+v.hex()[:40]); continue
                r.append(v)
            out[f] = r[0] if len(r) == 1 else r
        return out
    for k in sorted(kinds):
        for m in kinds[k]: print(k, json.dumps(dump(m), separators=(",", ":")))
