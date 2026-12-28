#!/usr/bin/env python3
"""Our own gold weapons, for those that have no Australium in TF2 (titantf/titan#3640). Only the Shotgun so far, as the
test of the method: its look is not proven in a real game client yet, so nothing uploads or uses these files.

    python3 scripts/game/gold-weapons/make.py <folder with TF2's models/> <out>

writes models/titan/skins/gold_shotgun.{mdl,vvd,dx90.vtx,phy} and materials/models/titan/skins/gold_shotgun.{vmt,vtf}
into <out>. The model is the stock one with an extra texture in its skin table (mesh.py), so bones, animations and
attachments stay the same. The texture is our own work, painted from the model's shape (paint.py).

The model comes from Valve's files, so it never goes into git. A game keeps a file it has: a change needs a new name.
Needs numpy and Pillow.
"""

import hashlib
import importlib.util
import os
import sys

from mesh import gold_mdl, shape
from paint import VMT, paint, vtf

HERE = os.path.dirname(os.path.abspath(__file__))
STOCK, NAME = "models/weapons/c_models/c_shotgun/c_shotgun", "titan/skins/gold_shotgun"
# The painter knows where each part of this one mesh lies. When TF2 changes it, look at the picture again.
MESH = "f329022b7ad13323af2081bb5e4bc4f412dbe83d8151463a7cdde01e460243c8"


def fox_tail_dxt1():
    """The colour half of the picture's blocks is packed as the Fox Tail's."""
    folder = os.path.join(HERE, "../fox-tail")
    sys.path.append(folder)
    spec = importlib.util.spec_from_file_location("fox_tail_paint", os.path.join(folder, "paint.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.dxt1


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    stock = {}
    for end in (".mdl", ".vvd", ".dx90.vtx", ".phy"):
        with open(os.path.join(sys.argv[1], STOCK + end), "rb") as f:
            stock[end] = f.read()
    if hashlib.sha256(stock[".vvd"]).hexdigest() != MESH:
        sys.exit(f"{STOCK}.vvd is not the mesh that paint.py was made for")
    files = {f"models/{NAME}{end}": data for end, data in stock.items()}
    files[f"models/{NAME}.mdl"] = gold_mdl(stock[".mdl"], f"{NAME}.mdl", f"models/{NAME}")
    picture = paint(*shape(stock[".mdl"], stock[".vvd"], stock[".dx90.vtx"]))
    files[f"materials/models/{NAME}.vmt"] = (VMT % NAME).encode()
    files[f"materials/models/{NAME}.vtf"] = vtf(picture, fox_tail_dxt1())
    for path, data in files.items():
        full = os.path.join(sys.argv[2], path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "wb") as f:
            f.write(data)
        print(f"{path}: {len(data)} bytes")


if __name__ == "__main__":
    main()
