# Turns a map's world faces into triangles grouped by material, with texture
# coordinates and coordinates into one lightmap atlas: every face's baked
# light packed into a single picture, so the still is lit the way the map is
# in game.

import numpy as np

from .bsp import HIDDEN, Bsp, face_lightmap

# Map units to scene units, and Source's Z-up to Y-up.
SCALE = 1 / 50
# The 3D skybox's faces go in their own groups, named "<material>#sky".
SKY_SUFFIX = "#sky"


def to_scene(points) -> np.ndarray:
    points = np.asarray(points, dtype=np.float64)
    return np.stack([points[..., 0], points[..., 2], -points[..., 1]], axis=-1) * SCALE


class Atlas:
    """A shelf packer: blocks of (h, w, 3) light, each with a one-luxel
    border copied from its edge so nothing bleeds between faces."""

    def __init__(self, width: int):
        self.width = width
        self.blocks = []
        self.x = self.y = self.row = 0
        # A white block for faces with no baked light.
        self.white = self.add(np.ones((2, 2, 3), dtype=np.float32))

    def add(self, light: np.ndarray):
        height, width = light.shape[:2]
        if self.x + width + 2 > self.width:
            self.x = 0
            self.y += self.row
            self.row = 0
        x, y = self.x + 1, self.y + 1
        self.blocks.append((light, self.x, self.y))
        self.x += width + 2
        self.row = max(self.row, height + 2)
        return x, y

    def image(self) -> np.ndarray:
        out = np.zeros((self.y + self.row, self.width, 3), dtype=np.float32)
        for block, x, y in self.blocks:
            h, w = block.shape[:2]
            out[y + 1 : y + 1 + h, x + 1 : x + 1 + w] = block
            out[y + 1 : y + 1 + h, x] = block[:, 0]
            out[y + 1 : y + 1 + h, x + 1 + w] = block[:, -1]
            out[y, x : x + w + 2] = out[y + 1, x : x + w + 2]
            out[y + 1 + h, x : x + w + 2] = out[y + h, x : x + w + 2]
        return out


_GRIDS: dict[int, np.ndarray] = {}


def _grid_triangles(size: int) -> np.ndarray:
    if size not in _GRIDS:
        tris = []
        for row in range(size - 1):
            for col in range(size - 1):
                i0 = row * size + col
                i1, i2, i3 = i0 + 1, i0 + size, i0 + size + 1
                tris += [(i0, i2, i1), (i1, i2, i3)] if (row + col) % 2 == 0 else [(i0, i2, i3), (i0, i3, i1)]
        _GRIDS[size] = np.array(tris, dtype=np.int64)
    return _GRIDS[size]


def displacement(bsp: Bsp, face):
    """A piece of terrain: its points, the flat points they rose from (which
    carry the texture coordinates), its blend, its triangles, and how far
    along the piece each point stands (0 to 1), which carries its light."""
    info = bsp.dispinfo[face.dispinfo]
    corners = face.points
    if len(corners) != 4:
        return None
    first = int(np.argmin(np.linalg.norm(corners - info.start, axis=1)))
    a, b, c, d = (corners[(first + step) % 4] for step in range(4))
    size = (1 << info.power) + 1
    rows = bsp.disp_verts[info.vert_start : info.vert_start + size * size]
    if len(rows) < size * size:
        return None
    steps = np.linspace(0.0, 1.0, size)
    left = a + (b - a) * steps[:, None]
    right = d + (c - d) * steps[:, None]
    base = (left[:, None, :] + (right - left)[:, None, :] * steps[None, :, None]).reshape(-1, 3)
    points = base + rows[:, :3] * rows[:, 3:4]
    return points, base, np.clip(rows[:, 4] / 255.0, 0, 1), _grid_triangles(size), (
        np.tile(steps, size), np.repeat(steps, size))


def build_world(bsp: Bsp, library, models, atlas_width=4096, sky=None):
    """{material name: {positions, uv0, uv1, blend, indices}} and the atlas.

    models: (model number, origin) of the world and each brush entity drawn
    with it. sky, when the map has a 3D skybox: {"faces", "origin", "scale"};
    those faces are placed where the game shows them, around the map at full
    size: (point - origin) * scale."""
    atlas = Atlas(atlas_width)
    groups: dict[str, dict] = {}
    pending = []
    sky_faces = sky["faces"] if sky else set()

    def group_of(name):
        if name not in groups:
            groups[name] = {"positions": [], "uv0": [], "uv1": [], "blend": [], "indices": [], "count": 0}
        return groups[name]

    for model_index, offset in models:
        if model_index >= len(bsp.models):
            continue
        model = bsp.models[model_index]
        for face_index in range(model.first_face, model.first_face + model.num_faces):
            face = bsp.faces[face_index]
            if face.texinfo < 0:
                continue
            info = bsp.texinfo[face.texinfo]
            if info.flags & HIDDEN or info.texdata < 0:
                continue
            name, tex_w, tex_h = bsp.texdata[info.texdata]
            material = library.get(name)
            if material is None:
                continue
            light = None if material.unlit else face_lightmap(bsp, face)
            block = atlas.add(light) if light is not None else atlas.white
            if face.dispinfo >= 0:
                grid = displacement(bsp, face)
                if grid is None:
                    continue
                points, flat, blend, triangles, along = grid
            else:
                along = None
                points = flat = face.points
                count = len(points)
                if count < 3:
                    continue
                blend = np.zeros(count)
                fan = np.arange(1, count - 1)
                triangles = np.stack([np.zeros(count - 2, dtype=np.int64), fan, fan + 1], axis=1)
            uv0 = np.stack([(flat @ info.tex_s[:3] + info.tex_s[3]) / max(tex_w, 1),
                            (flat @ info.tex_t[:3] + info.tex_t[3]) / max(tex_h, 1)], axis=1)
            if light is not None and along is not None:
                # Terrain is lit along its own grid, not by the flat face's
                # light coordinates: pieces only join up this way.
                ls, lt = along[0] * face.lm_size[0], along[1] * face.lm_size[1]
            elif light is not None:
                ls = np.clip(flat @ info.lm_s[:3] + info.lm_s[3] - face.lm_mins[0], 0, face.lm_size[0])
                lt = np.clip(flat @ info.lm_t[:3] + info.lm_t[3] - face.lm_mins[1], 0, face.lm_size[1])
            else:
                ls = lt = np.zeros(len(flat))
            if model_index == 0 and face_index in sky_faces:
                name += SKY_SUFFIX
                points = (points - sky["origin"]) * sky["scale"]
            else:
                points = points + offset
            pending.append((group_of(name), points, uv0, ls, lt, block, blend, triangles))

    image = atlas.image()
    height, width = image.shape[:2]
    for group, points, uv0, ls, lt, (bx, by), blend, triangles in pending:
        group["indices"].append(triangles + group["count"])
        group["positions"].append(points)
        group["uv0"].append(uv0)
        group["uv1"].append(np.stack([(bx + ls + 0.5) / width, (by + lt + 0.5) / height], axis=1))
        group["blend"].append(blend)
        group["count"] += len(points)
    meshes = {}
    for name, group in groups.items():
        meshes[name] = {key: np.concatenate(group[key]) for key in ("uv0", "uv1", "blend", "indices")}
        meshes[name]["positions"] = to_scene(np.concatenate(group["positions"]))
    return meshes, image
