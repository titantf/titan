"""Inside Blender: a map's 2D sky as six WebP faces in three.js's cube
order (px, nx, py, ny, pz, nz), ready for
`scene.background = new CubeTextureLoader().load(faces)`.

Source's sides are rt (+x), bk (-x), lf (+y), ft (-y), up (+z), dn (-z),
each drawn as seen from inside. The stage's space is (x, z, -y) of Source's,
and three samples a cube texture with x mirrored, so the face it shows
towards +x is the one given as nx: px is bk, nx is rt, pz is ft, nz is lf,
and up and dn turn a quarter (clockwise, anticlockwise) to y up. A side's
$basetexturetransform scale is kept: TF2's skies draw one half-height
"side" texture on the upper half of every side, its last row below.

Under the horizon every side is its horizon's row. In the game the 3D
skybox hides what a side paints there, and the 3D skybox is cut away here:
Doublecross's night sky (sky_nightfall_01) is plain white under its
horizon, a white slab behind the bridge at night.
Used by convert_map.py.
"""

import os
import re

import bpy
import numpy as np

from SourceIO.library.source1.vmt import VMT
from SourceIO.library.utils.tiny_path import TinyPath

from blender_map_materials import texture_image

# three's face, Source's side, quarter turns (numpy, anticlockwise).
FACES = (("px", "bk", 0), ("nx", "rt", 0), ("py", "up", -1), ("ny", "dn", 1), ("pz", "ft", 0), ("nz", "lf", 0))
FACE_PX = 1024
# The sides the horizon runs across, and where it is on them from the top:
# a hair over the middle, the last row sky_nightfall_01's white stays out of.
SIDES = ("bk", "rt", "ft", "lf")
HORIZON = 0.495


def _scale(vmt):
    """The (u, v) scale of the side's $basetexturetransform, (1, 1) if none."""
    text = vmt.get_string("$basetexturetransform", "") or ""
    found = re.search(r"scale\s+(-?[\d.]+)\s+(-?[\d.]+)", text)
    return (float(found.group(1)), float(found.group(2))) if found else (1.0, 1.0)


def _pixels(image):
    """An image's RGBA rows, top row first."""
    width, height = image.size
    flat = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(flat)
    return flat.reshape(height, width, 4)[::-1]


def _side(content_manager, sky, side):
    """One side as a square, top row first, or None when the game has no
    such side."""
    path = TinyPath(f"materials/skybox/{sky}{side}.vmt")
    found = content_manager.find_file(path)
    if found is None:
        return None
    vmt = VMT(found, path, content_manager)
    base = vmt.get_string("$basetexture", None)
    image = texture_image(content_manager, base, FACE_PX) if base else None
    if image is None:
        return None
    rows = _pixels(image)
    height, width = rows.shape[:2]
    size = max(width, height)
    scale_u, scale_v = _scale(vmt)
    steps = (np.arange(size) + 0.5) / size
    cols = np.clip((steps * scale_u * width).astype(int), 0, width - 1)
    lines = np.clip((steps * scale_v * height).astype(int), 0, height - 1)
    square = rows[lines][:, cols]
    if side in SIDES:
        horizon = int(size * HORIZON)
        square[horizon:] = square[horizon]
    return square


def _save(rows, path):
    height, width = rows.shape[:2]
    image = bpy.data.images.new(os.path.basename(path), width=width, height=height, alpha=False)
    image.pixels.foreach_set(np.ascontiguousarray(rows[::-1]).ravel())
    image.filepath_raw = path
    image.file_format = "WEBP"
    image.save()
    bpy.data.images.remove(image)


def write_sky(content_manager, sky, folder):
    """Writes <folder>/<sky>_<face>.webp; answers the faces' file names in
    three's order, or None when the sky has no sides at all. A missing
    side (often dn) is the average colour of the sides' lowest rows."""
    sides = {side: _side(content_manager, sky, side) for _face, side, _turn in FACES}
    present = [rows for rows in sides.values() if rows is not None]
    if not present:
        return None
    fill = np.mean([rows[-1].mean(axis=0) for rows in present], axis=0)
    size = max(rows.shape[0] for rows in present)
    os.makedirs(folder, exist_ok=True)
    names = []
    for face, side, turn in FACES:
        rows = sides[side]
        if rows is None:
            rows = np.broadcast_to(fill, (size, size, 4)).copy()
        name = f"{sky}_{face}.webp"
        _save(np.rot90(rows, turn), os.path.join(folder, name))
        names.append(name)
    return names
