# Puts one map together for drawing: the world with its baked light, the
# props with theirs, the model entities that stand when a round starts, the
# 3D skybox at full size around the map, the 2D sky, the fog and the cameras.
# Ported from Renown's tools/map3d/convert.py.

import math
import os
import tempfile
from dataclasses import dataclass, field

import numpy as np
from srctools.bsp import BSP
from srctools.vmf import Output

from .bsp import area_at, area_faces, leaf_at, read_bsp
from .bsp_light import light_at
from .bsp_pack import is_packed, unpack_bsp
from .materials import Library, open_filesystem
from .props import baked_light, load_model, material_names
from .world import SCALE, SKY_SUFFIX, build_world, to_scene

_parse_output = Output.parse


def _lenient_output(prop) -> Output:
    """A few maps have badly written outputs. A picture needs none of them, so
    they must not stop the whole map."""
    try:
        return _parse_output(prop)
    except ValueError:
        return Output(prop.real_name, "", "")


Output.parse = staticmethod(_lenient_output)

TURN = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], dtype=np.float64)
BRUSH_CLASSES = {"func_brush", "func_wall", "func_door", "func_door_rotating", "func_detail",
                 "func_illusionary", "func_breakable", "func_movelinear", "func_tracktrain", "func_lod"}
MODEL_CLASSES = {"prop_dynamic", "prop_dynamic_override", "prop_physics", "prop_physics_override",
                 "prop_physics_multiplayer"}
# Models of a later moment that some maps leave switched on: the hatch blown
# open and the bomb path's hologram arrows.
LATER_MODELS = ("hatch_destruction", "robot_hologram")
SKY_SIDES = ("ft", "bk", "lf", "rt", "up", "dn")
# How the pieces of a map are lit.
LIGHTMAP, VERTEX, UNLIT = 0, 1, 2


@dataclass
class Camera:
    origin: np.ndarray  # map units
    forward: np.ndarray  # map space
    fov: float
    label: str
    welcome: bool = False  # the first view a joining player gets


@dataclass
class Part:
    """Triangles of one material, lit one way."""

    material: object
    mode: int
    rows: list = field(default_factory=list)  # (n, 11): place, uv, light uv, light, blend
    indices: list = field(default_factory=list)
    count: int = 0

    def add(self, positions, uv, uv_light, light, blend, triangles):
        n = len(positions)
        row = np.zeros((n, 11), dtype=np.float32)
        row[:, 0:3] = positions
        row[:, 3:5] = uv
        if uv_light is not None:
            row[:, 5:7] = uv_light
        row[:, 7:10] = 1.0 if light is None else light
        if blend is not None:
            row[:, 10] = blend
        self.rows.append(row)
        self.indices.append((np.asarray(triangles).reshape(-1) + self.count).astype(np.uint32))
        self.count += n


@dataclass
class Scene:
    name: str
    parts: dict  # (in 3D skybox, mode, material name) -> Part
    atlas: np.ndarray
    sky: dict  # side -> picture
    fog: dict | None
    sky_fog: dict | None
    exposure: tuple
    cameras: list
    made: list  # cameras of our own, for maps whose own ones do not do
    solid: object  # whether a point is inside a wall
    notes: dict


def vector(text) -> np.ndarray:
    values = [float(v) for v in str(text).split()[:3]]
    return np.array(values + [0.0] * (3 - len(values)))


def number(text, default: float) -> float:
    try:
        return float(text)
    except (TypeError, ValueError):
        return default


def angle_matrix(pitch, yaw, roll) -> np.ndarray:
    p, y, r = (math.radians(a) for a in (pitch, yaw, roll))
    sp, cp, sy, cy, sr, cr = math.sin(p), math.cos(p), math.sin(y), math.cos(y), math.sin(r), math.cos(r)
    return np.array([
        [cp * cy, sr * sp * cy - cr * sy, cr * sp * cy + sr * sy],
        [cp * sy, sr * sp * sy + cr * cy, cr * sp * sy - sr * cy],
        [-sp, sr * cp, cr * cp],
    ])


def hidden(ent) -> bool:
    return ent["StartDisabled", "0"] == "1" or ent["rendermode", "0"] == "10" or ent["renderamt", "255"] == "0"


def model_entities(ents) -> list:
    """(model, skin, origin, angles, scale) of the models shown when a round
    starts."""
    out = []
    for classname in sorted(MODEL_CLASSES):
        for ent in ents.by_class[classname]:
            model = ent["model", ""]
            if not model.lower().endswith(".mdl") or hidden(ent):
                continue
            if any(later in model.lower() for later in LATER_MODELS):
                continue
            out.append((model, int(number(ent["skin", "0"], 0)), vector(ent["origin", "0 0 0"]),
                        vector(ent["angles", "0 0 0"]), number(ent["modelscale", "1"], 1.0)))
    return out


def skybox(raw, ents) -> dict | None:
    """The 3D skybox: the room the sky_camera stands in, which the game draws
    around the map at sky_camera scale (16 times as a rule)."""
    for ent in ents.by_class["sky_camera"]:
        origin = vector(ent["origin", "0 0 0"])
        scale = number(ent["scale", "16"], 16.0)
        area = area_at(raw, origin)
        if area <= 0 or scale <= 0:
            return None
        faces = area_faces(raw, area)
        world = raw.models[0]
        for index in range(world.first_face, world.first_face + world.num_faces):
            face = raw.faces[index]
            if face.dispinfo >= 0 and area_at(raw, face.points.mean(axis=0) + [0, 0, 16]) == area:
                faces.add(index)
        return {"area": area, "faces": faces, "origin": origin, "scale": scale, "fog": fog_of(ent, scale)}
    return None


def fog_of(ent, scale=1.0) -> dict | None:
    if ent["fogenable", "0"] != "1":
        return None
    start = number(ent["fogstart", "500"], 500.0) * scale * SCALE
    end = number(ent["fogend", "4000"], 4000.0) * scale * SCALE
    return {"color": vector(ent["fogcolor", "128 128 128"]) / 255, "start": start, "end": max(end, start + 1),
            "most": min(1.0, max(0.0, number(ent["fogmaxdensity", "1"], 1.0)))}


def exposure(ents) -> tuple:
    """The range the map keeps the game's auto exposure in (its
    env_tonemap_controller is told so when the map starts), else the game's."""
    low, high = 0.5, 2.0
    for ent in ents.entities:
        for out in ent.outputs:
            name = out.input.lower()
            if name == "setautoexposuremin":
                low = number(out.params, low)
            elif name == "setautoexposuremax":
                high = number(out.params, high)
    low = min(max(low, 0.05), 8.0)
    return low, max(high, low)


def look(origin, target, label, fov=80.0) -> Camera | None:
    delta = np.asarray(target, dtype=np.float64) - origin
    length = np.linalg.norm(delta)
    return Camera(np.asarray(origin, dtype=np.float64), delta / length, fov, label) if length > 64 else None


def map_cameras(ents) -> list:
    """The map's own spectator cameras, where players look when they join."""
    out = []
    for index, ent in enumerate(ents.by_class["info_observer_point"]):
        if ent["match_summary", "0"] == "1":
            continue  # the winners' stage, the same room in every map
        pitch, yaw, _roll = vector(ent["angles", "0 0 0"])
        p, y = math.radians(pitch), math.radians(yaw)
        forward = np.array([math.cos(p) * math.cos(y), math.cos(p) * math.sin(y), -math.sin(p)])
        fov = number(ent["fov", "0"], 0.0)
        out.append(Camera(vector(ent["origin", "0 0 0"]), forward, fov if 40 <= fov <= 100 else 80.0, f"spectator-{index}",
                          ent["defaultwelcome", "0"] == "1"))
    return out


def made_cameras(ents, inside) -> list:
    """Views for a map without good cameras of its own: over the players'
    heads at the spawns and the objectives, looking at the other places."""
    def places(*names):
        return [vector(ent["origin", "0 0 0"]) for name in names for ent in sorted(
            ents.by_class[name], key=lambda e: e["origin", ""])]

    goals = places("team_control_point", "item_teamflag", "func_capturezone", "mapobj_cart_dispenser", "tf_logic_koth")
    goals = [g for g in goals if np.linalg.norm(g) > 1]
    spawns = places("info_player_teamspawn", "info_player_start", "info_player_deathmatch")
    thin = lambda points, most: points[:: max(1, len(points) // most)][:most]  # noqa: E731
    spots = thin(goals, 6) + thin(spawns, 10)
    kits = thin(places("item_healthkit_medium", "item_healthkit_small", "item_ammopack_medium",
                       "item_ammopack_full", "item_ammopack_small"), 8)
    out = []
    for index, spot in enumerate(spots + kits):
        lifts = [z for z in (220, 150, 90) if not inside(spot + [0, 0, z])]
        if not lifts:
            continue
        stand = spot + [0, 0, lifts[0]]
        others = [t for t in spots if np.linalg.norm(t - spot) > 600]
        for target in sorted(others, key=lambda t: np.linalg.norm(t - spot))[:2]:
            out.append(look(stand, target + [0, 0, 60], f"made-{index}"))
        for yaw in (45, 135, 225, 315):
            turn = math.radians(yaw)
            out.append(look(stand, stand + [600 * math.cos(turn), 600 * math.sin(turn), -80], f"made-{index}-{yaw}"))
    return [camera for camera in out if camera is not None]


def load(path: str, systems: list, texture_size: int) -> Scene:
    """Reads a .bsp. Packed (LZMA) maps are read from an unpacked copy."""
    name = os.path.splitext(os.path.basename(path))[0].lower()
    if not is_packed(path):
        return _load(name, path, systems, texture_size)
    with tempfile.TemporaryDirectory() as folder:
        plain = os.path.join(folder, f"{name}.bsp")
        with open(plain, "wb") as handle:
            handle.write(unpack_bsp(path))
        return _load(name, plain, systems, texture_size)


def _load(name: str, path: str, systems: list, texture_size: int) -> Scene:
    raw = read_bsp(path)
    meta = BSP(path)
    ents = meta.ents
    fsys = open_filesystem(systems, meta.pakfile)
    library = Library(fsys, texture_size)
    inside = lambda point: bool(raw.leaf_solid[leaf_at(raw, point)])  # noqa: E731

    models = [(0, np.zeros(3))]
    for ent in ents.entities:
        if ent["classname"].lower() in BRUSH_CLASSES and ent["model", ""].startswith("*") and not hidden(ent):
            models.append((int(ent["model"][1:]), vector(ent["origin", "0 0 0"])))
    sky = skybox(raw, ents)
    world, atlas = build_world(raw, library, models, sky=sky)
    parts: dict[tuple, Part] = {}

    def part(in_sky, mode, material_name, material):
        key = (in_sky, mode, material_name)
        if key not in parts:
            parts[key] = Part(material, mode)
        return parts[key]

    for key, mesh in world.items():
        material = library.get(key.removesuffix(SKY_SUFFIX))
        mode = UNLIT if material.unlit or material.additive else LIGHTMAP
        part(key.endswith(SKY_SUFFIX), mode, material.name, material).add(
            mesh["positions"], mesh["uv0"], mesh["uv1"], None, mesh["blend"], mesh["indices"])

    notes = add_props(raw, meta, fsys, library, sky, part)
    if (atlas[..., :3].max(axis=2) > 0.004).mean() < 0.001:
        # Built without any light: nothing to see in the game either, so the
        # map is shown evenly lit.
        atlas = np.full_like(atlas, 1.0)
        for piece in parts.values():
            for row in piece.rows:
                row[:, 7:10] = np.maximum(row[:, 7:10], 0.7)
    pictures = {}
    skyname = ents.spawn["skyname", "sky_tf2_04"]
    for side in SKY_SIDES:
        material = library.get(f"skybox/{skyname}{side}")
        if material is not None and not material.missing:
            pictures[side] = material.image
    fogs = [f for f in (fog_of(ent) for ent in ents.by_class["env_fog_controller"]) if f]
    return Scene(name, parts, atlas, pictures, fogs[0] if fogs else None, sky["fog"] if sky else None,
                 exposure(ents), map_cameras(ents), made_cameras(ents, inside), inside, notes)


def add_props(raw, meta, fsys, library, sky, part) -> dict:
    """Static props with the light baked on their vertices (sp_hdr_<n>.vhv),
    and model entities lit where they stand."""
    packed = {n.lower(): n for n in meta.pakfile.namelist()} if meta.pakfile else {}
    static = [(p.model, p.skin, np.array(list(p.origin), dtype=np.float64), tuple(p.angles), p.scaling)
              for p in meta.props]
    cache: dict[str, dict | None] = {}
    names_of: dict[tuple, list] = {}
    notes = {"props": 0, "baked": 0, "lost": 0}
    for index, (path, skin, origin, angles, scaling) in enumerate([*static, *model_entities(meta.ents)]):
        key = path.lower()
        if key not in cache:
            try:
                cache[key] = load_model(fsys, path)
            except Exception:  # one broken model must not stop the map
                cache[key] = None
        model = cache[key]
        if model is None:
            notes["lost"] += 1
            continue
        if (key, skin) not in names_of:
            names_of[key, skin] = material_names(model, skin, library)
        names = names_of[key, skin]
        scale = np.array(list(scaling) if hasattr(scaling, "__iter__") else [scaling] * 3, dtype=np.float64)
        turn = angle_matrix(*angles)
        rotation = turn @ np.diag(np.where(scale == 0, 1.0, scale))
        light = None
        if index < len(static):
            for file in ((f"sp_hdr_{index}.vhv",) if raw.hdr else ()) + (f"sp_{index}.vhv",):
                if file in packed:
                    light = baked_light(model, meta.pakfile.read(packed[file]))
                    if light is not None:
                        break
            notes["baked"] += light is not None
        if light is None:
            light = standing_light(raw, model, origin, turn, rotation)
        in_sky = sky is not None and area_at(raw, origin + [0, 0, 4]) == sky["area"]
        points = model["positions"] @ rotation.T
        points = (points + origin - sky["origin"]) * sky["scale"] if in_sky else points + origin
        points = to_scene(points)
        for slot, triangles in model["meshes"]:
            name = names[slot] if slot < len(names) else None
            material = library.get(name) if name else library.missing()
            if material is None:
                continue
            used, compact = np.unique(triangles, return_inverse=True)
            mode = UNLIT if material.unlit or material.additive else VERTEX
            part(in_sky, mode, material.name, material).add(
                points[used], model["uvs"][used], None, light[used], None, compact)
        notes["props"] += 1
    return notes


def standing_light(raw, model, origin, turn, rotation) -> np.ndarray:
    """A model with no baked light: lit where it stands, as the game lights
    its moving models."""
    normals = model["normals"] @ turn.T
    middle = origin + rotation @ model["positions"].mean(axis=0)
    for at in (middle, origin + [0, 0, 24], origin + [0, 0, 64]):
        light = light_at(raw, at, normals)
        if light is not None:
            return light
    return np.full((len(normals), 3), 0.35)
