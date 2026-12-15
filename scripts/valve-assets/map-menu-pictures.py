"""Map pictures from the maps themselves, for server rows, map cards and the map pages.

Custom maps: the map's own map select picture packed in its BSP
(materials/vgui/maps/menu_photos_<map>.vtf, else menu_thumb_<map>.vtf), read from FastDL.
Stock maps: the same pictures cut from the game's tf2_textures VPK (pass a folder of the
menu_photos_*/menu_thumb_* .vtf files). Each is laid on a 640x360 card (the photos as the game
draws them over a blurred copy of themselves) and saved as WebP, with one manifest.jsonl row
per map: map, BSP crc, source file, size, tint, or picture null when the map packs none.

Run on a build server, not a PC:
  uv venv venv && VIRTUAL_ENV=$PWD/venv uv pip install srctools Pillow
  venv/bin/python map-menu-pictures.py maps.txt out [--stock vtf-folder]
Re-runs skip maps already in out/manifest.jsonl. Stock cards go to
apps/web/public/servers/stock (stock-map-pictures.ts); custom map cards go to the media bucket
at maps/<map>/<crc>/menu.webp and into the map library's thumbnail (staff can replace it).
"""
import bz2, io, json, os, re, struct, sys, urllib.request, zlib
from concurrent.futures import ThreadPoolExecutor

from PIL import Image, ImageEnhance, ImageFilter
from srctools.vtf import VTF

FASTDL = "https://zeus.titan.tf/tf/maps/"
UA = {"User-Agent": "Half-Life 2"}


def decode(data: bytes) -> Image.Image:
    vtf = VTF.read(io.BytesIO(data))
    vtf.load()
    return vtf.get(frame=0).to_PIL().convert("RGBA")


def pick(names, mapname):
    low = mapname.lower()
    photos = [n for n in names if re.search(r"materials/vgui/maps/menu_photos_[^/]+\.vtf$", n, re.I)]
    thumbs = [n for n in names if re.search(r"materials/vgui/maps/menu_thumb_[^/]+\.vtf$", n, re.I)]
    for group in (photos, thumbs):
        if group:
            group.sort(key=lambda n: (low not in n.lower(), len(n)))
            return group[0]
    return None


W, H = 640, 360


def compose(img: Image.Image) -> Image.Image:
    """The map's picture on a 16:9 card: the photos as the game draws them (trimmed to what is
    drawn), over a blurred, darkened copy of themselves that fills the card."""
    alpha = img.getchannel("A")
    if alpha.getextrema()[0] == 255:
        mask = img.convert("L").point(lambda v: 255 if v > 12 else 0)
    else:
        mask = alpha.point(lambda v: 255 if v > 16 else 0)
    box = mask.getbbox() or (0, 0, img.width, img.height)
    fg = img.crop(box)
    fmask = mask.crop(box)
    flat = Image.new("RGB", fg.size, (0, 0, 0))
    flat.paste(fg.convert("RGB"), mask=fmask)
    scale = max(W / fg.width, H / fg.height)
    bg = flat.resize((round(fg.width * scale), round(fg.height * scale)), Image.BICUBIC)
    bg = bg.crop(((bg.width - W) // 2, (bg.height - H) // 2, (bg.width - W) // 2 + W, (bg.height - H) // 2 + H))
    bg = ImageEnhance.Brightness(bg.filter(ImageFilter.GaussianBlur(22))).enhance(0.5)
    fit = min((W - 24) / fg.width, (H - 16) / fg.height)
    size = (round(fg.width * fit), round(fg.height * fit))
    bg.paste(flat.resize(size, Image.LANCZOS), ((W - size[0]) // 2, (H - size[1]) // 2), fmask.resize(size, Image.LANCZOS))
    return bg


def save(img: Image.Image, out, name):
    card = compose(img)
    path = os.path.join(out, name + ".webp")
    card.save(path, "WEBP", quality=80, method=6)
    r, g, b = card.resize((1, 1), Image.BOX).getpixel((0, 0))
    return {"w": card.width, "h": card.height, "tint": f"#{r:02x}{g:02x}{b:02x}", "bytes": os.path.getsize(path)}


def one(mapname, out):
    try:
        req = urllib.request.Request(FASTDL + mapname + ".bsp.bz2", headers=UA)
        bsp = bz2.decompress(urllib.request.urlopen(req, timeout=120).read())
    except Exception as e:
        return {"map": mapname, "error": f"download: {e}"}
    crc = f"{zlib.crc32(bsp) & 0xffffffff:08x}"
    if bsp[:4] != b"VBSP":
        return {"map": mapname, "crc": crc, "error": "not a VBSP"}
    off, ln = struct.unpack_from("<ii", bsp, 8 + 40 * 16)
    try:
        import zipfile
        z = zipfile.ZipFile(io.BytesIO(bsp[off:off + ln]))
        name = pick(z.namelist(), mapname)
        if not name:
            return {"map": mapname, "crc": crc, "picture": None}
        img = decode(z.read(name))
    except Exception as e:
        return {"map": mapname, "crc": crc, "error": f"pak: {e}"}
    info = save(img, out, mapname)
    return {"map": mapname, "crc": crc, "picture": name, **info}


def stock(vtfdir, out):
    """Stock maps: menu_photos_<map>.vtf cut from the game's tf2_textures VPK, else menu_thumb."""
    rows, have = [], {}
    for fn in sorted(os.listdir(vtfdir)):
        m = re.match(r"menu_(photos|thumb)_(.+)\.vtf$", fn, re.I)
        if m and m.group(2).lower() not in ("default", "default_download", "missing"):
            key = m.group(2).lower()
            if m.group(1) == "photos" or key not in have:
                have[key] = fn
    for key, fn in sorted(have.items()):
        try:
            info = save(decode(open(os.path.join(vtfdir, fn), "rb").read()), out, "stock-" + key)
            rows.append({"map": key, "stock": True, "picture": fn, **info})
        except Exception as e:
            rows.append({"map": key, "stock": True, "error": str(e)})
    return rows


def main():
    src, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    done = set()
    man = os.path.join(out, "manifest.jsonl")
    if os.path.exists(man):
        for line in open(man):
            done.add(json.loads(line)["map"])
    with open(man, "a") as fh:
        if "--stock" in sys.argv and "stock:done" not in done:
            for row in stock(sys.argv[sys.argv.index("--stock") + 1], out):
                fh.write(json.dumps(row) + "\n")
            fh.write(json.dumps({"map": "stock:done"}) + "\n")
            fh.flush()
        maps = [m.strip() for m in open(src) if m.strip() and m.strip() not in done]
        with ThreadPoolExecutor(8) as pool:
            for i, row in enumerate(pool.map(lambda m: one(m, out), maps)):
                fh.write(json.dumps(row) + "\n")
                fh.flush()
                if i % 50 == 0:
                    print(i, len(maps), flush=True)


if __name__ == "__main__":
    main()
