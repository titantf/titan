"""Inside Blender: TF2's baked light on the map's brushes and displacements.

  install()                       before the BSP import: tags each brush
                                  mesh SourceIO makes with its brush model
  bake(light, path) -> stats      after it: writes the lightmap atlas PNG
                                  (lightmap_atlas.py) and gives every brush
                                  and displacement mesh a second UV layer,
                                  "party_light", into it
  keep_texture_uvs(objects)       after flatten: meshes without that layer
                                  keep only their first UV layer, so on the
                                  stage a second UV set means "lightmapped"

A brush polygon finds its BSP face by its bounds' centre and its normal
(SourceIO keeps one polygon per face but drops some, so order alone does
not tell); a displacement mesh is named after its face and keeps SourceIO's
vertex grid, whose base points give the lightmap coordinates as the engine
does (CCoreDispInfo: the base face's corners, bilinear across the grid).
Used by convert_map.py.
"""

import math
import re

import bpy

from SourceIO.blender_bindings.source1.bsp.entities.abstract_entity_handlers import AbstractEntityHandler

from lightmap_atlas import build_atlas

LAYER = "party_light"
_DISP = re.compile(r"_disp_(\d+)(?:\.\d+)?$")
_CELL = 4.0
_SAME_NORMAL = 0.9


def install():
    original = AbstractEntityHandler._load_brush_model
    if getattr(original, "party_tagged", False):
        return

    def load_brush_model(self, model_id, model_name):
        obj = original(self, model_id, model_name)
        obj["party_model"] = int(model_id)
        return obj

    load_brush_model.party_tagged = True
    AbstractEntityHandler._load_brush_model = load_brush_model


def _newell(points):
    n = [0.0, 0.0, 0.0]
    for a, b in zip(points, points[1:] + points[:1], strict=True):
        n[0] += (a[1] - b[1]) * (a[2] + b[2])
        n[1] += (a[2] - b[2]) * (a[0] + b[0])
        n[2] += (a[0] - b[0]) * (a[1] + b[1])
    size = math.sqrt(sum(v * v for v in n)) or 1.0
    return [v / size for v in n]


def _centre(points):
    return [(min(p[k] for p in points) + max(p[k] for p in points)) / 2 for k in range(3)]


def _cell(point):
    return tuple(math.floor(point[k] / _CELL) for k in range(3))


class _FaceFinder:
    """A brush model's faces by where they are and which way they face."""

    def __init__(self, light, model):
        self.light = light
        self.cells = {}
        for index in light.model_faces(model):
            face = light.faces[index]
            if face.disp >= 0 or face.texinfo < 0:
                continue
            corners = light.corners(index)
            if len(corners) < 3:
                continue
            # Source winds a face clockwise seen from the front.
            front = [-v for v in _newell(corners)]
            centre = _centre(corners)
            self.cells.setdefault(_cell(centre), []).append((index, centre, front))

    def find(self, centre, normal):
        x, y, z = _cell(centre)
        best, best_score = None, None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    for index, at, front in self.cells.get((x + dx, y + dy, z + dz), ()):
                        facing = sum(front[k] * normal[k] for k in range(3))
                        if facing < _SAME_NORMAL:
                            continue
                        score = math.dist(at, centre)
                        if score < 0.5 and (best_score is None or score < best_score):
                            best, best_score = index, score
        return best


def _brush_uvs(mesh, finder, atlas, unit):
    """UVs per loop for a brush mesh; answers (uvs, polygons matched)."""
    points = [tuple(v.co[k] / unit for k in range(3)) for v in mesh.vertices]
    uvs = [0.0] * (2 * len(mesh.loops))
    matched = 0
    for polygon in mesh.polygons:
        corners = [points[i] for i in polygon.vertices]
        index = finder.find(_centre(corners), list(polygon.normal))
        matched += index is not None
        for loop, vertex in zip(polygon.loop_indices, polygon.vertices, strict=True):
            u, v = atlas.uv(index, points[vertex]) if index is not None else atlas.fullbright
            uvs[2 * loop], uvs[2 * loop + 1] = u, 1.0 - v
    return uvs, matched


def _disp_points(light, index, grid):
    """Base face points of a displacement's (grid x grid) vertices, in the
    order SourceIO lays them out."""
    corners = light.corners(index)
    start = light.displacements()[index][0]
    first = min(range(4), key=lambda k: math.dist(corners[k], start))
    c0, c1, c2, c3 = (corners[(first + k) & 3] for k in range(4))
    step = 1.0 / (grid - 1)
    out = []
    for i in range(grid):
        left = [c0[k] + (c1[k] - c0[k]) * step * i for k in range(3)]
        right = [c3[k] + (c2[k] - c3[k]) * step * i for k in range(3)]
        for j in range(grid):
            out.append(tuple(left[k] + (right[k] - left[k]) * step * j for k in range(3)))
    return out


def _disp_uvs(mesh, light, index, atlas):
    grid = int(round(math.sqrt(len(mesh.vertices))))
    if grid * grid != len(mesh.vertices) or light.faces[index].edge_count != 4:
        return None
    base = [atlas.uv(index, point) for point in _disp_points(light, index, grid)]
    uvs = [0.0] * (2 * len(mesh.loops))
    for loop in mesh.loops:
        u, v = base[loop.vertex_index]
        uvs[2 * loop.index], uvs[2 * loop.index + 1] = u, 1.0 - v
    return uvs


def _set_layer(mesh, uvs):
    layer = mesh.uv_layers.get("lightmap") or mesh.uv_layers.get(LAYER)
    if layer is None:
        layer = mesh.uv_layers.new(name=LAYER)
    layer.name = LAYER
    layer.data.foreach_set("uv", uvs)
    mesh.uv_layers.active_index = 0


def bake(light, path, unit):
    """Writes the atlas to `path` and the "party_light" UVs onto every brush
    and displacement mesh; answers counts for the log."""
    brushes, disps = [], []
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        if "party_model" in obj:
            brushes.append(obj)
        elif (found := _DISP.search(obj.name)) and int(found.group(1)) < len(light.faces):
            disps.append((obj, int(found.group(1))))
    faces = set()
    for obj in brushes:
        faces.update(light.model_faces(int(obj["party_model"])))
    faces.update(index for _obj, index in disps)
    atlas = build_atlas(light, sorted(faces))
    atlas.write_png(path)

    polygons = matched = 0
    finders = {}
    for obj in brushes:
        model = int(obj["party_model"])
        finder = finders.get(model) or finders.setdefault(model, _FaceFinder(light, model))
        uvs, hits = _brush_uvs(obj.data, finder, atlas, unit)
        _set_layer(obj.data, uvs)
        polygons += len(obj.data.polygons)
        matched += hits
    lit_disps = 0
    for obj, index in disps:
        uvs = _disp_uvs(obj.data, light, index, atlas)
        if uvs is not None:
            _set_layer(obj.data, uvs)
            lit_disps += 1
    return {
        "atlas": [atlas.width, atlas.height],
        "brush polygons": polygons,
        "matched": matched,
        "displacements": f"{lit_disps}/{len(disps)}",
    }


def keep_texture_uvs(objects):
    """Leaves "party_light" second on lightmapped meshes and every other
    mesh with its first UV layer only."""
    for mesh in {obj.data for obj in objects}:
        layers = mesh.uv_layers
        if LAYER in layers and len(layers) >= 2 and layers.find(LAYER) == 1:
            for name in [layer.name for layer in layers][2:]:
                layers.remove(layers[name])
            continue
        for name in [layer.name for layer in layers][1:]:
            layers.remove(layers[name])
