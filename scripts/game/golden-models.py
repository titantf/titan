#!/usr/bin/env python3
"""Class models of ours: the statue skins Golden (titantf/titan#1346) and Ice (#1487), and the
Civilian and the Yeti fitted to each class (#1591, fitted_models.py).

Makes "models/titan/gold/<class>.mdl" and "models/titan/ice2/<class>.mdl" from the nine stock class
models in a TF2 install's tf2_misc VPK: the stock .vvd, .dx90.vtx and .phy unchanged, and an .mdl
whose every material is ours. No new textures and no recompile: the .mdl gets two strings appended
and its texture and $cdmaterials offsets pointed at them, so bones, animations, hitboxes and the
VVD/VTX checksum stay the stock ones.

Both use the textures of a stock statue material with their own values. Gold (the Saxxy's): the stock
one has an almost black base, so it looks dark brown where the reflection is weak. Ice (the
Spy-cicle's): the stock one has very strong white highlights and looks shiny white, not like ice, in
sunlight. Both were compared on a client with HDR on and off (#1487).

A client keeps a file it has, so a changed material or model needs a new folder (the first sets
were models/titan/golden and models/titan/ice).

  python3 golden-models.py archives <tf/tf2_misc_dir.vpk>   VPK archive numbers holding the models
  python3 golden-models.py build <tf/tf2_misc_dir.vpk> <own> <out>  writes <out>/models and
                                                             <out>/materials; <own>/models holds
                                                             the source meshes that are not stock
  python3 golden-models.py list <out>                         "<git blob sha1>\t<bytes>\t<path>" lines

Run by .github/workflows/golden-models.yml, which uploads <out> to the FastDL; the game servers fetch
the same files (game/server/golden-files.txt, setup-golden.sh) and titan-cosmetics (skin_statue.sp)
puts them in the downloads table. The files are made from Valve's and never go into git.
"""

import hashlib
import os
import struct
import sys

import fitted_models

CLASSES = ("scout", "soldier", "pyro", "demo", "medic", "heavy", "sniper", "spy", "engineer")
PARTS = (".mdl", ".vvd", ".dx90.vtx", ".phy")
GOLD_VMT = """"VertexlitGeneric"
{
	"$basetexture" "models/player/shared/gold_player"
	"$color2" "[4 3.2 1.4]"

	"$phong" "1"
	"$phongexponent" "10"
	"$phongboost" "1"
	"$phongtint" "[1 .62 .12]"
	"$phongfresnelranges" "[.25 1 4]"
	"$basemapalphaphongmask" "1"

	"$envmap" "cubemaps/cubemap_gold001"
	"$envmaptint" "[1.5 1.2 .2]"

	"$rimlight" "1"
	"$rimlightexponent" "4"
	"$rimlightboost" "2"
}
"""
ICE_VMT = """"VertexlitGeneric"
{
	"$basetexture" "models/player/shared/ice_player"
	"$bumpmap" "models/weapons/c_items/c_xms_cold_shoulder_normal"
	"$color2" "[.6 .85 1.1]"
	"$phong" "1"
	"$phongexponent" "200"
	"$phongboost" "20"
	"$phongtint" "[.45 .8 1]"
	"$phongfresnelranges" "[.25 1 4]"
	"$basemapalphaphongmask" "1"
	"$lightwarptexture" "models/player/shared/ice_player_lightwarp"
	"$envmap" "Effects/cubemapper"
	"$envmaptint" "[.08 .17 .26]"
	"$rimlight" "1"
	"$rimlightexponent" "50"
	"$rimlightboost" "6"
}
"""
# Folder below models/titan and materials/models/titan, and the material's name -> the material.
STATUES = {"gold": GOLD_VMT, "ice2": ICE_VMT}


def vpk_tree(path):
    """{path: (archive, offset, length, preload, data start)} of a VPK directory file (v1 or v2)."""
    with open(path, "rb") as f:
        sig, ver, size = struct.unpack("<III", f.read(12))
        if sig != 0x55AA1234:
            sys.exit(f"{path}: not a VPK directory")
        head = 12 if ver == 1 else 28
        f.seek(head)
        data = f.read(size)
    pos, out = 0, {}

    def cstr():
        nonlocal pos
        end = data.index(b"\0", pos)
        s = data[pos:end].decode("latin-1")
        pos = end + 1
        return s

    while ext := cstr():
        while folder := cstr():
            while name := cstr():
                _crc, pre, idx, off, length, _end = struct.unpack_from("<IHHIIH", data, pos)
                pos += 18
                full = (folder + "/" if folder != " " else "") + name + ("." + ext if ext != " " else "")
                out[full.lower()] = (idx, off, length, data[pos : pos + pre], head + size)
                pos += pre
    return out


def vpk_read(dir_path, entry):
    idx, off, length, pre, start = entry
    if length == 0:
        return pre
    path, at = (dir_path, start + off) if idx == 0x7FFF else (dir_path.replace("_dir.vpk", f"_{idx:03d}.vpk"), off)
    with open(path, "rb") as f:
        f.seek(at)
        return pre + f.read(length)


def stock_paths():
    return [f"models/player/{c}{p}" for c in CLASSES for p in PARTS]


def fitted_stock_paths():
    """The fitted characters' source meshes that are in the game itself (the Yeti)."""
    return [f"models/{s}{e}" for s in fitted_models.STOCK_SOURCES for e in fitted_models.SOURCE_PARTS]


def statue_mdl(mdl, cls, statue):
    """The stock class .mdl with every texture name `statue` and every $cdmaterials its folder."""
    b = bytearray(mdl)
    ident, version = struct.unpack_from("<4si", b, 0)
    if ident != b"IDST" or not 44 <= version <= 49:
        sys.exit(f"{cls}.mdl: not a studio model ({ident!r} v{version})")
    if struct.unpack_from("<i", b, 76)[0] != len(b):
        sys.exit(f"{cls}.mdl: header length does not match the file")
    num_tex, tex_index, num_cd, cd_index = struct.unpack_from("<4i", b, 204)
    name = f"titan/{statue}/{cls}.mdl".encode()
    b[12:76] = name.ljust(64, b"\0")
    while len(b) % 4:
        b.append(0)
    cd_at = len(b)
    b += f"models\\titan\\{statue}\\\0".encode()
    tex_at = len(b)
    b += f"{statue}\0".encode()
    while len(b) % 4:
        b.append(0)
    for i in range(num_cd):
        struct.pack_into("<i", b, cd_index + 4 * i, cd_at)
    for i in range(num_tex):
        at = tex_index + 64 * i
        struct.pack_into("<i", b, at, tex_at - at)
    struct.pack_into("<i", b, 76, len(b))
    return bytes(b), num_tex, num_cd


def build(vpk, own, out):
    tree = vpk_tree(vpk)
    for path in stock_paths():
        if path not in tree:
            sys.exit(f"{path} is not in {vpk}")
        stock = vpk_read(vpk, tree[path])
        cls, part = path[len("models/player/") :].split(".", 1)
        for statue in STATUES:
            data = stock
            if part == "mdl":
                data, nt, ncd = statue_mdl(stock, cls, statue)
                print(f"{cls}.mdl: {nt} textures, {ncd} $cdmaterials -> {statue}")
            write(os.path.join(out, "models/titan", statue, f"{cls}.{part}"), data)
    for statue, vmt in STATUES.items():
        write(os.path.join(out, "materials/models/titan", statue, f"{statue}.vmt"), vmt.encode())

    def source(path):
        if path in fitted_stock_paths():
            return vpk_read(vpk, tree[path])
        with open(os.path.join(own, path), "rb") as f:
            return f.read()

    fitted_models.build(CLASSES, lambda p: vpk_read(vpk, tree[p]), source, lambda p, data: write(os.path.join(out, p), data))


def write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)


def listing(out):
    rows = []
    for root, _dirs, files in os.walk(out):
        for n in files:
            full = os.path.join(root, n)
            data = open(full, "rb").read()
            sha = hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()
            rows.append(f"{sha}\t{len(data)}\t{os.path.relpath(full, out).replace(os.sep, '/')}")
    print("\n".join(sorted(rows, key=lambda r: r.split("\t")[2])))


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "archives" and len(sys.argv) == 3:
        t = vpk_tree(sys.argv[2])
        print(" ".join(sorted({f"{t[p][0]:03d}" for p in stock_paths() + fitted_stock_paths() if p in t and t[p][0] != 0x7FFF})))
    elif cmd == "build" and len(sys.argv) == 5:
        build(sys.argv[2], sys.argv[3], sys.argv[4])
    elif cmd == "list" and len(sys.argv) == 3:
        listing(sys.argv[2])
    else:
        sys.exit(__doc__)
