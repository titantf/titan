# Draws stills of TF2 maps from the map files, at the maps' own spectator
# cameras: no Steam account, no game client, no graphics card.
#
#   python -m mapstills --game <folder with tf/ and hl2/> --textures tex.zip --out stills pl_upward [some/map.bsp]
#
# Writes <out>/<map>/<n>.webp and <out>/<map>/stills.json. See README.md.

import argparse
import json
import os
import time
import traceback
import zlib

from PIL import Image

from .draw import Drawing
from .materials import game_files
from .pick import choose
from .scene import load


def bsp_crc(path: str) -> str:
    crc = 0
    with open(path, "rb") as handle:
        while block := handle.read(1 << 20):
            crc = zlib.crc32(block, crc)
    return f"{crc:08x}"


def stills(path: str, systems: list, out: str, count: int, texture_size: int) -> str:
    started = time.time()
    scene = load(path, systems, texture_size)
    loaded = time.time()
    drawing = Drawing(scene)
    views = choose(drawing, count)
    folder = os.path.join(out, scene.name)
    os.makedirs(folder, exist_ok=True)
    rows = []
    for index, view in enumerate(views):
        file = f"{index + 1}.webp"
        picture = Image.fromarray(drawing.still(view["camera"]))
        picture.save(os.path.join(folder, file), "WEBP", quality=90, method=4)
        camera = view["camera"]
        rows.append({"file": file, "camera": camera.label, "origin": [round(float(v), 1) for v in camera.origin],
                     "forward": [round(float(v), 4) for v in camera.forward], "fov": camera.fov,
                     "score": round(view["score"], 2), "bright": round(view["bright"], 3), "width": picture.width, "height": picture.height,
                     "tint": "#%02x%02x%02x" % picture.convert("RGB").resize((1, 1), Image.BOX).getpixel((0, 0))})
    report = {"map": scene.name, "crc": bsp_crc(path), "stills": rows, "cameras": len(scene.cameras), **scene.notes}
    with open(os.path.join(folder, "stills.json"), "w", encoding="utf8") as handle:
        json.dump(report, handle, indent=1)
    return (f"{scene.name}: {len(rows)} stills {[r['camera'] for r in rows]}, {len(scene.cameras)} own cameras, "
            f"{scene.notes}, read {loaded - started:.0f} s, drawn {time.time() - loaded:.0f} s")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("maps", nargs="+", help="names of the game's maps, or paths of .bsp files")
    parser.add_argument("--game", required=True)
    parser.add_argument("--textures", default="")
    parser.add_argument("--out", required=True)
    parser.add_argument("--count", type=int, default=3)
    parser.add_argument("--texture-size", type=int, default=1024)
    args = parser.parse_args()
    systems = game_files(args.game, args.textures)
    failed = 0
    for name in args.maps:
        path = name if name.lower().endswith(".bsp") else os.path.join(args.game, "tf", "maps", f"{name}.bsp")
        try:
            print(stills(path, systems, args.out, args.count, args.texture_size), flush=True)
        except Exception:  # one broken map must not stop the rest
            failed += 1
            print(f"{name}: failed\n{traceback.format_exc()}", flush=True)
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
