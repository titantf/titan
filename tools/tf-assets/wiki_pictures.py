"""Pictures from the TF2 Wiki for what the game files have no picture of here:
skins and war paints, and the icons of taunts and new items the site has not
converted yet.

The Wiki keeps an uploaded file at an address made from its name, so a file is
asked for by name, with no search and no use of its API (which its robots.txt
closes to programs). One request a second. A file that is not there means no
picture (null), never a made-up one.
"""

import hashlib
import os
import subprocess
import tempfile
import time
import urllib.parse

WIKI = "https://wiki.teamfortress.com/w/images"
PAUSE_SECONDS = 1.0
# Field-Tested is the wear most skins are shown in; then the best ones.
WEAR_ORDER = ("Field-Tested", "Factory New", "Minimal Wear", "Well-Worn", "Battle Scarred")
PNG = b"\x89PNG\r\n\x1a\n"
SIDE = 256
MAX_BYTES = 512 * 1024


def file_url(name):
    """The address of an uploaded file: MediaWiki sorts them by the MD5 of the name."""
    clean = name.replace(" ", "_")
    digest = hashlib.md5(clean.encode(), usedforsecurity=False).hexdigest()
    return f"{WIKI}/{digest[0]}/{digest[:2]}/{urllib.parse.quote(clean)}"


def _bare(name):
    return name.removeprefix("Taunt: ").removeprefix("The ")


def skin_files(skin, weapon):
    """The Wiki's names for a skin on a weapon ("War Paint" for the war paint itself)."""
    return [f"Backpack {skin} {weapon} {wear}.png" for wear in WEAR_ORDER]


def icon_files(name):
    """The Wiki's names for an item's icon."""
    full = name.removeprefix("Taunt: ")
    names = [full, _bare(name)]
    if full != name:
        # a taunt named after something else, such as "Meet the Medic (taunt)"
        names.append(f"{_bare(name)} (taunt)")
    return [f"{kind} {each}.png" for each in dict.fromkeys(names) for kind in ("Item icon", "Backpack")]


def wanted_skins(skins, weapon_names):
    """{picture path: Wiki names}. A war paint has one picture of its own; the
    Wiki shows an older skin on its weapons, one picture each."""
    wanted = {}
    for index, skin in skins.items():
        if "warPaint" in skin:
            wanted[f"skins/{index}/war-paint"] = skin_files(skin["name"], "War Paint")
            continue
        for defindex in skin["weapons"]:
            name = weapon_names.get(str(defindex))
            if name:
                wanted[f"skins/{index}/{defindex}"] = skin_files(skin["name"], _bare(name))
    return wanted


def set_skin_pictures(skins, urls):
    """Puts the found pictures ({path: address}) on the skins."""
    for index, skin in skins.items():
        found = {
            str(defindex): urls[path] for defindex in skin["weapons"] if (path := f"skins/{index}/{defindex}") in urls
        }
        skin["picture"] = urls.get(f"skins/{index}/war-paint") or next(iter(found.values()), None)
        if found:
            skin["pictures"] = found


def web_picture(png):
    """The picture as WebP, at most SIDE pixels wide (cwebp)."""
    width = int.from_bytes(png[16:20], "big")
    with tempfile.TemporaryDirectory() as folder:
        source, out = os.path.join(folder, "in.png"), os.path.join(folder, "out.webp")
        with open(source, "wb") as handle:
            handle.write(png)
        resize = ["-resize", str(SIDE), "0"] if width > SIDE else []
        subprocess.run(["cwebp", "-quiet", "-q", "85", *resize, source, "-o", out], check=True)
        with open(out, "rb") as handle:
            data = handle.read()
    if len(data) > MAX_BYTES:
        raise ValueError(f"a picture of {len(data)} bytes is over the limit of {MAX_BYTES}")
    return data


def find(names, fetch, pause=time.sleep):
    """The first of the Wiki files that is there, or None. fetch(url) answers
    its bytes, or None for a file that is not there."""
    for name in names:
        pause(PAUSE_SECONDS)
        data = fetch(file_url(name))
        if data is not None:
            if not data.startswith(PNG):
                raise ValueError(f"the Wiki's {name} is no PNG")
            return data
    return None


def collect(wanted, have, fetch, store, pause=time.sleep):
    """{path: whatever store() or have says its address is} for every wanted
    picture there is. `have` ({path: address}) is not asked for again. Each
    picture is stored as soon as it is read, so a stopped run goes on where it was."""
    urls = {path: have[path] for path in wanted if path in have}
    for path, names in wanted.items():
        if path in urls:
            continue
        data = find(names, fetch, pause)
        if data is not None:
            urls[path] = store(path, data)
    return urls
