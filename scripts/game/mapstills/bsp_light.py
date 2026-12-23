# Light on the models that have no baked light of their own (props, and the
# squad's spots), as the game lights its moving models: the leaf's ambient
# cube, the sun where the sky is in sight and the strongest lamps in sight.
# Read from the map by bsp.py.

import numpy as np

from .bsp import LIGHT_SPOT, LIGHT_SUN, SURF_SKY, SURF_SKY2D, Bsp, leaf_at


def ambient_at(bsp: Bsp, point) -> np.ndarray | None:
    """The ambient cube (6, 3) at a point: the leaf's samples, the nearer
    the stronger. None in a wall or where the map has no ambient light."""
    if bsp.leaf_ambient is None:
        return None
    leaf = leaf_at(bsp, point)
    first, count = bsp.leaf_ambient[leaf]
    if count <= 0 or first + count > len(bsp.ambient_cubes):
        return None
    mins, maxs = bsp.leaf_boxes[leaf]
    spots = mins + (maxs - mins) * bsp.ambient_spots[first : first + count]
    weight = 1.0 / (np.sum((spots - np.asarray(point, dtype=np.float64)) ** 2, axis=1) + 64.0)
    cubes = bsp.ambient_cubes[first : first + count]
    return (cubes * weight[:, None, None]).sum(axis=0) / weight.sum()


def _reach(bsp: Bsp, start: np.ndarray, direction: np.ndarray, far: float, step=12.0):
    """How far a ray goes before it is in a wall (far when it never is), and
    the last open leaf on its way."""
    last = leaf_at(bsp, start)
    travelled = step
    while travelled < far:
        leaf = leaf_at(bsp, start + direction * travelled)
        if bsp.leaf_solid[leaf]:
            return travelled, last
        last = leaf
        travelled += step
    return far, last


def sees(bsp: Bsp, start, end) -> bool:
    """Whether nothing of the world stands between two points."""
    start = np.asarray(start, dtype=np.float64)
    delta = np.asarray(end, dtype=np.float64) - start
    length = float(np.linalg.norm(delta))
    if length < 1.0:
        return True
    return _reach(bsp, start, delta / length, length)[0] >= length


def sees_sky(bsp: Bsp, start, direction) -> bool:
    """Whether a ray from a point ends on the sky: where it meets the world,
    the face it meets is a sky face."""
    start = np.asarray(start, dtype=np.float64)
    direction = np.asarray(direction, dtype=np.float64)
    direction = direction / max(np.linalg.norm(direction), 1e-9)
    travelled, leaf = _reach(bsp, start, direction, 40000.0, step=16.0)
    best, sky = None, False
    for index in bsp.leaf_faces[leaf]:
        face = bsp.faces[index]
        points = face.points
        if len(points) < 3 or face.texinfo < 0:
            continue
        normal = np.cross(points[1] - points[0], points[2] - points[0])
        facing = float(normal @ direction)
        if abs(facing) < 1e-9:
            continue
        along = float(normal @ (points[0] - start)) / facing
        if along < 0 or abs(along - travelled) > 48.0:
            continue
        hit = start + direction * along
        edges = np.roll(points, -1, axis=0) - points
        sides = np.cross(edges, hit - points) @ normal
        if not ((sides >= -1e-3).all() or (sides <= 1e-3).all()):
            continue
        if best is None or along < best:
            best = along
            sky = bool(bsp.texinfo[face.texinfo].flags & (SURF_SKY | SURF_SKY2D))
    return sky


def light_at(bsp: Bsp, point, normals: np.ndarray, strongest=4) -> np.ndarray | None:
    """The light on a model that has no baked light of its own, as the game
    lights its moving models: the ambient cube where it stands, plus the sun
    when it can see the sky and the few strongest lamps it can see.
    normals (n, 3) in map space; answers linear light (n, 3), or None in a
    wall."""
    point = np.asarray(point, dtype=np.float64)
    cube = ambient_at(bsp, point)
    if cube is None:
        return None
    squared = normals * normals
    light = np.zeros((len(normals), 3))
    for axis in range(3):
        side = np.where(normals[:, axis] >= 0, 0, 1) + axis * 2
        light += squared[:, axis : axis + 1] * cube[side]
    lamps = []
    for lamp in bsp.lights:
        if lamp.kind == LIGHT_SUN:
            toward = -lamp.normal
            if sees_sky(bsp, point, toward):
                light += lamp.color * np.clip(normals @ toward, 0, None)[:, None]
            continue
        delta = lamp.origin - point
        distance = float(np.linalg.norm(delta))
        if distance < 1.0 or (lamp.radius and distance > lamp.radius):
            continue
        constant, linear, quadratic = lamp.falloff
        fall = constant + linear * distance + quadratic * distance * distance
        if fall <= 0:
            continue
        toward = delta / distance
        strength = 1.0 / fall
        if lamp.kind == LIGHT_SPOT:
            cone = float(-toward @ lamp.normal)
            if cone <= lamp.stopdot2:
                continue
            if cone < lamp.stopdot and lamp.stopdot > lamp.stopdot2:
                strength *= ((cone - lamp.stopdot2) / (lamp.stopdot - lamp.stopdot2)) ** max(lamp.exponent, 1.0)
        color = lamp.color * strength
        if color.max() > 0.02:
            lamps.append((float(color.max()), color, toward, lamp.origin))
    lamps.sort(key=lambda item: -item[0])
    for _strength, color, toward, origin in lamps[:strongest]:
        if sees(bsp, point, origin):
            light += color * np.clip(normals @ toward, 0, None)[:, None]
    return light
