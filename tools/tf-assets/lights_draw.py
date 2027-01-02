"""Draws the festive lights of a weapon over its backpack picture (festive.py).

TF2's Festivizer hangs a second model on the weapon: the same bones, a wire, a
battery and the bulbs. Here that model is drawn from the camera the picture
was taken with (picture_camera.py); the weapon itself only hides what is
behind it. Needs numpy and Pillow.
"""

import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import mdl  # noqa: E402
import mdl_mesh  # noqa: E402
import vmt  # noqa: E402
import vtf  # noqa: E402

# Each pixel is drawn as 4 x 4 and averaged.
FINE = 4
# How far lights may sink into the weapon and still show, of its radius: the
# wires lie right on its skin.
SUNK = 0.012
# The bulbs of TF2's own festive pictures are larger than the model's, or
# they would be specks in a tile.
BULB_PX, MAX_GROWTH, WIRE_PX = 11, 3, 1.5
LIGHT = np.array([-0.4, -0.75, -0.53]) / np.linalg.norm([-0.4, -0.75, -0.53])
HALF = (LIGHT + [0, 0, -1]) / np.linalg.norm(LIGHT + [0, 0, -1])


def _bone(rows):
    matrix = np.eye(4)
    matrix[:3] = np.array(rows).reshape(3, 4)
    return matrix


def _texture(game, params):
    key = vmt.texture_key(params.get("$basetexture", ""))
    data = game.read(f"materials/{key}.vtf") if key else None
    if not data:
        return np.full((1, 1, 4), 0.5, np.float32)
    picture = vtf.load(data).convert("RGBA")
    picture.thumbnail((512, 512))
    return np.asarray(picture, np.float32) / 255


def load_model(game, key):
    """A model's first look: its parts as arrays and its bones."""
    data = game.read(f"models/{key}.mdl")
    if data is None:
        raise ValueError(f"{key}: not in the game files")
    vtx = next(end for end in (".dx90.vtx", ".vtx") if game.exists(f"models/{key}{end}"))
    model = mdl_mesh.read(data, game.read(f"models/{key}.vvd"), game.read(f"models/{key}{vtx}"))
    names, folders = mdl.materials(data)
    look = (mdl.skins(data) or [names])[0]
    parts = []
    for _, choices in model.bodygroups:
        for part in choices[0].parts:
            path = mdl.material_path(look[part.material], folders, game.exists)
            params = (vmt.params(game.text, f"materials/{path}.vmt") if path else None) or {}
            parts.append(
                {
                    "at": np.array(part.positions, np.float32),
                    "bone": np.array(part.joints)[:, 0],
                    "bulb": "lights" in (path or ""),
                    "faces": np.array(part.indices).reshape(-1, 3),
                    "normal": np.array(part.normals, np.float32),
                    "texture": _texture(game, params),
                    "uv": np.array(part.uvs, np.float32),
                }
            )
    return {"bones": [(bone.name.lower(), _bone(bone.pose_to_bone)) for bone in model.bones], "parts": parts}


def hang(lights, weapon):
    """The parts of the lights in the weapon's space, each on the bone of the
    same name; on the first one when the weapon lacks it."""
    bones = dict(weapon["bones"])
    first = weapon["bones"][0][1]
    hung = []
    for part in lights["parts"]:
        at, normal = part["at"].copy(), part["normal"].copy()
        for number in np.unique(part["bone"]):
            name, own = lights["bones"][number]
            turn = np.linalg.inv(bones.get(name, first)) @ own
            here = part["bone"] == number
            at[here] = part["at"][here] @ turn[:3, :3].T + turn[:3, 3]
            normal[here] = part["normal"][here] @ turn[:3, :3].T
        hung.append({**part, "at": at, "normal": normal})
    return hung


def place(camera, at):
    """Points as the picture has them: across and down in 0..1, and depth."""
    seen = (at - np.array(camera["mid"])) / camera["radius"] @ np.array(camera["turn"]).reshape(3, 3).T
    near = camera["zoom"] / (1 + camera["depth"] * seen[:, 2])
    return seen[:, 0] * near + camera["x"], seen[:, 1] * near + camera["y"], seen[:, 2]


def _bulbs(part):
    """A number per point: the same for all points of one bulb."""
    _, same = np.unique(np.round(part["at"], 3), axis=0, return_inverse=True)
    same = same.reshape(-1)
    faces = same[part["faces"]]
    number = np.arange(same.max() + 1)
    while True:
        lowest = number.copy()
        for corner in range(3):
            np.minimum.at(lowest, faces[:, corner], number[faces].min(1))
        lowest = lowest[lowest]
        if (lowest == number).all():
            return number[same]
        number = lowest


def grow(parts, camera, size):
    """Bulbs and wires large enough to see in a picture of `size` pixels. A
    bulb grows out of its socket."""
    pixels = camera["zoom"] / camera["radius"] * size
    wires = [part["at"] for part in parts if not part["bulb"]]
    sockets = np.concatenate(wires) if wires else None
    grown = []
    for part in parts:
        at = part["at"].copy()
        if part["bulb"] and sockets is not None:
            numbers = _bulbs(part)
            for number in np.unique(numbers):
                bulb = numbers == number
                points = at[bulb]
                long = np.linalg.norm(np.ptp(points, axis=0)) * pixels
                times = min(MAX_GROWTH, max(1, BULB_PX / long))
                near = np.argsort(np.linalg.norm(sockets - points.mean(0), axis=1))[:6]
                socket = sockets[near].mean(0)
                at[bulb] = socket + (points - socket) * times
        elif not part["bulb"]:
            at += part["normal"] * min(1.5, max(0, WIRE_PX / pixels / 2 - 0.12))
        grown.append({**part, "at": at.astype(np.float32)})
    return grown


def _corners(part, seen, size):
    return [axis[part["faces"]] * scale for axis, scale in zip(seen, (size, size, 1), strict=True)]


def _weights(x, y, at_x, at_y):
    """How much of each corner of a triangle a point has."""
    area = (y[..., 1] - y[..., 2]) * (x[..., 0] - x[..., 2]) + (x[..., 2] - x[..., 1]) * (y[..., 0] - y[..., 2])
    one = ((y[..., 1] - y[..., 2]) * (at_x - x[..., 2]) + (x[..., 2] - x[..., 1]) * (at_y - y[..., 2])) / area
    two = ((y[..., 2] - y[..., 0]) * (at_x - x[..., 2]) + (x[..., 0] - x[..., 2]) * (at_y - y[..., 2])) / area
    return one, two, 1 - one - two


def _fill(corners, size, depth, face):
    """Puts the nearest triangle of each pixel in `depth` and `face`."""
    x, y, z = corners
    left, top = (np.floor(axis.min(1)).clip(0, size).astype(int) for axis in (x, y))
    right, bottom = (np.ceil(axis.max(1)).clip(0, size).astype(int) + 1 for axis in (x, y))
    area = (y[:, 1] - y[:, 2]) * (x[:, 0] - x[:, 2]) + (x[:, 2] - x[:, 1]) * (y[:, 0] - y[:, 2])
    for one in np.where((np.abs(area) > 1e-9) & (left < size) & (top < size))[0]:
        box = (slice(top[one], min(size, bottom[one])), slice(left[one], min(size, right[one])))
        across = np.arange(box[1].start, box[1].stop) + 0.5
        down = (np.arange(box[0].start, box[0].stop) + 0.5)[:, None]
        a, b, c = _weights(x[one], y[one], across, down)
        far = a * z[one, 0] + b * z[one, 1] + c * z[one, 2]
        seen = (a >= 0) & (b >= 0) & (c >= 0) & (far < depth[box])
        depth[box][seen] = far[seen]
        face[box][seen] = one


def _paint(part, corners, face, turn):
    """The colours of a part's pixels: its texture under one light; a bulb
    shines by itself."""
    rows, columns = np.where(face >= 0)
    number = face[rows, columns]
    weights = np.stack(_weights(corners[0][number], corners[1][number], columns + 0.5, rows + 0.5), 1)[:, :, None]
    points = part["faces"][number]
    uv = (part["uv"][points] * weights).sum(1)
    normal = (part["normal"][points] * weights).sum(1) @ turn.T
    normal /= np.linalg.norm(normal, axis=1, keepdims=True) + 1e-9
    high, wide = part["texture"].shape[:2]
    down = np.floor(uv[:, 1] % 1 * high).astype(int) % high
    texture = part["texture"][down, np.floor(uv[:, 0] % 1 * wide).astype(int) % wide]
    spot = (np.clip(normal @ HALF, 0, 1) ** 40)[:, None]
    lit = texture[:, :3] * (0.45 + 0.75 * np.clip(normal @ LIGHT, 0, 1))[:, None] + 0.5 * spot
    if part["bulb"]:
        facing = np.clip(-normal[:, 2], 0, 1)[:, None]
        glow = texture[:, :3] * (1.15 + 0.35 * facing) + 0.35 * spot
        lit = np.where(texture[:, 3:] > 0.5, glow, lit)
    return rows, columns, lit


def draw(weapon, parts, camera, size):
    """The lights alone, on a clear picture of `size` pixels."""
    wide = size * FINE
    depth = np.full((wide, wide), 1e9, np.float32)
    none = np.full((wide, wide), -1)
    for part in weapon["parts"]:
        across, down, far = place(camera, part["at"])
        _fill(_corners(part, (across, down, far + SUNK), wide), wide, depth, none.copy())
    turn = np.array(camera["turn"]).reshape(3, 3)
    picture = np.zeros((wide, wide, 4), np.float32)
    for part in parts:
        face = none.copy()
        corners = _corners(part, place(camera, part["at"]), wide)
        _fill(corners, wide, depth, face)
        rows, columns, lit = _paint(part, corners, face, turn)
        picture[rows, columns, :3] = lit.clip(0, 1)
        picture[rows, columns, 3] = 1
    small = picture.reshape(size, FINE, size, FINE, 4).mean((1, 3))
    small[..., :3] /= np.maximum(small[..., 3:], 1e-6)
    return Image.fromarray((small.clip(0, 1) * 255).round().astype(np.uint8), "RGBA")
