"""The festive pictures of TF2's weapons: the site's own picture of a weapon,
its Australium or its skin, with the lights of the Festivizer on it.

  python tools/tf-assets/festive.py --game "<Team Fortress 2>/tf" --data <folder> [--only w_scattergun]

TF2 has no such pictures: it draws them in the game. The lights are the game's
own model for that weapon, drawn from the camera of the picture
(lights_draw.py). `--data` holds items-<class>.json and skins.json as the site
serves them; the skin pictures are fetched from the addresses in there, and
kept in its `skin-pictures` folder. It writes

  apps/web/public/art/tf2/festive/<name>.webp
  apps/web/src/components/tf2/festive-pictures.json   the names it made

The cameras are in lists/festive-cameras.jsonl. A weapon without one (a new one
after a TF2 update) is looked up first (picture_camera.py) and added: look at
its picture before it goes on the site. Needs numpy and Pillow, so run it
without -I. A picture that is there already is left alone; `--again` makes all.
"""

import argparse
import glob
import io
import json
import os
import re
import sys
import urllib.request

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import lights_draw  # noqa: E402
import vtf  # noqa: E402
from gold import WEAPONS  # noqa: E402
from picture_camera import find_camera  # noqa: E402
from retexture import Game  # noqa: E402
from toolkit import DEFAULT_GAME, make_log  # noqa: E402

WEB = os.path.join(HERE, "..", "..", "apps", "web")
CAMERAS = os.path.join(HERE, "lists", "festive-cameras.jsonl")
NAMES = os.path.join(WEB, "src", "components", "tf2", "festive-pictures.json")
PICTURES = os.path.join(WEB, "public", "art", "tf2", "festive")
SIZE, QUALITY = 192, 84
# A bulb that leaves the picture would be cut off: this much stays clear.
MARGIN = 0.01
SKIN_PICTURE = re.compile(r"/skins/(\d+)/(\d+)\.webp$")


def read_json(path):
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def write_lines(path, lines):
    with open(path, "w", encoding="utf-8", newline="\n") as handle:
        handle.writelines(f"{line}\n" for line in lines)


def read_cameras():
    """{name: camera}, one on each line of the file."""
    with open(CAMERAS, encoding="utf-8") as handle:
        return dict(json.loads(line) for line in handle)


def write_cameras(cameras):
    write_lines(CAMERAS, (json.dumps(one, separators=(",", ":")) for one in sorted(cameras.items())))


def weapons_with_lights(catalogs):
    """{defindex: entry} of every weapon TF2 made lights for."""
    return {
        int(number): entry
        for catalog in catalogs
        for number, entry in catalog["items"].items()
        if entry.get("l") and entry.get("i") and entry.get("m")
    }


def jobs(weapons, skins):
    """(name, camera, model, lights, picture) of every picture to make. The
    name is what the site makes of the address (festive-picture.ts)."""
    made = {}
    for entry in weapons.values():
        name = entry["i"].split("/")[-1]
        job = (name, name, entry["m"], entry["l"], entry["i"])
        if made.setdefault(name, job) != job:
            raise ValueError(f"two weapons have a picture named {name}")
    lights = {entry["m"]: entry["l"] for entry in weapons.values()}
    for model, _, picture in WEAPONS:
        if picture and model in lights:
            name = picture.split("/")[-1]
            made[name] = (name, name, model, lights[model], picture)
    for skin in skins["skins"].values():
        for number, address in skin.get("pictures", {}).items():
            entry = weapons.get(int(number))
            found = SKIN_PICTURE.search(address)
            if entry and found:
                name = f"skin-{found[1]}-{found[2]}"
                # All skins of a weapon are taken with one camera.
                made[name] = (name, f"skin-{number}", entry["m"], entry["l"], address)
    return [made[name] for name in sorted(made)]


def game_picture(game, path):
    for size in ("_large", ""):
        data = game.read(f"materials/{path}{size}.vtf")
        if data:
            return vtf.load(data).convert("RGBA")
    raise ValueError(f"{path}: no such picture in the game files")


def skin_picture(address, folder):
    _, skin, weapon = address.removesuffix(".webp").rsplit("/", 2)
    path = os.path.join(folder, f"{skin}-{weapon}.webp")
    if not os.path.exists(path):
        os.makedirs(folder, exist_ok=True)
        request = urllib.request.Request(address, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(request, timeout=30) as answer, open(path, "wb") as handle:
            handle.write(answer.read())
    return Image.open(path).convert("RGBA")


def fitted(camera, parts, picture):
    """The camera and the picture, made smaller and moved as far as the lights
    need to stay inside; as they are when they do."""
    seen = [lights_draw.place(camera, part["at"]) for part in parts]
    left, top, right, bottom = picture.getchannel("A").getbbox()
    size = picture.width
    spans = []
    for axis, (low, high) in enumerate(((left / size, right / size), (top / size, bottom / size))):
        ends = [low, high, *(edge for one in seen for edge in (one[axis].min(), one[axis].max()))]
        spans.append((min(ends), max(ends)))
    room = 1 - 2 * MARGIN
    if all(low >= 0 and high <= 1 for low, high in spans):
        return camera, picture
    times = min(1, *(room / (high - low) for low, high in spans))
    moves = [
        min(max(0.5 - times * 0.5, MARGIN - times * low), 1 - MARGIN - times * high) for low, high in spans
    ]
    camera = {**camera, "zoom": camera["zoom"] * times}
    camera["x"], camera["y"] = (times * camera[key] + move for key, move in zip("xy", moves, strict=True))
    place = (1 / times, 0, -moves[0] * size / times, 0, 1 / times, -moves[1] * size / times)
    # Premultiplied, or the clear pixels would darken its edge.
    moved = picture.convert("RGBa").transform(picture.size, Image.AFFINE, place, Image.BICUBIC)
    return camera, moved.convert("RGBA")


def festive(weapon, lights, camera, picture):
    """A weapon's picture with its lights on."""
    parts = lights_draw.grow(lights_draw.hang(lights, weapon), camera, SIZE)
    camera, picture = fitted(camera, parts, picture)
    done = picture.resize((SIZE, SIZE), Image.LANCZOS)
    done.alpha_composite(lights_draw.draw(weapon, parts, camera, SIZE))
    return done


def rounded(camera):
    return {
        key: [round(one, 5) for one in value] if isinstance(value, list) else round(value, 5)
        for key, value in camera.items()
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--game", default=DEFAULT_GAME)
    parser.add_argument("--data", required=True)
    parser.add_argument("--only", help="comma-separated names")
    parser.add_argument("--again", action="store_true")
    parser.add_argument("--part", default="0/1", help="which share of the pictures, for several runs at once")
    args = parser.parse_args()
    log = make_log()
    game = Game(args.game, args.game, None)
    cameras = read_cameras()
    catalogs = [read_json(path) for path in sorted(glob.glob(os.path.join(args.data, "items-*.json")))]
    todo = jobs(weapons_with_lights(catalogs), read_json(os.path.join(args.data, "skins.json")))
    write_lines(NAMES, [json.dumps([name for name, *_ in todo], indent=2)])
    os.makedirs(PICTURES, exist_ok=True)
    share, shares = map(int, args.part.split("/"))
    only = args.only and args.only.split(",")
    for name, key, model, lights, address in todo[share::shares]:
        path = os.path.join(PICTURES, f"{name}.webp")
        if (only and name not in only) or (os.path.exists(path) and not args.again):
            continue
        picture = (
            skin_picture(address, os.path.join(args.data, "skin-pictures"))
            if address.startswith("https://")
            else game_picture(game, address)
        )
        weapon = lights_draw.load_model(game, model)
        if key not in cameras:
            camera, overlap = find_camera(weapon, picture)
            cameras[key] = rounded(camera)
            write_cameras(cameras)
            log(f"{key}: a new camera, {overlap:.0%} of the outline fits. Look at the picture.")
        out = io.BytesIO()
        festive(weapon, lights_draw.load_model(game, lights), cameras[key], picture).save(
            out, "WEBP", quality=QUALITY, method=6
        )
        with open(path, "wb") as handle:
            handle.write(out.getvalue())
        log(f"{name}: {len(out.getvalue()) / 1024:.1f} KB")


if __name__ == "__main__":
    main()
