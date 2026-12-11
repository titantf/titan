"""Putting a spot on open floor, given only a ray cast against the map, so
it runs in Blender (convert_map.py casts against the converted mesh) and in
tests (a made-up room). Everything here is in Source units, z up.

  cast(origin, direction, distance) -> distance to the first hit, or None

A spot is open when a 1 m circle around it is floor at the same height
(within a stair step), nothing stands in it at knee height, and there is
headroom over it: a cast of six fits around it. A spot that is not open is
moved to the nearest open floor within reach that can be walked to in a
straight line. Its facing keeps the entity's yaw when that looks into the
open, else turns to the widest open view.
"""

import math

from source_space import UNIT

# 1 m in GLB space, in Hammer units: the radius that has to be open floor.
CLEAR = 1.0 / UNIT
STEP = 18.0
KNEE = 24.0
HEAD = 80.0
EYE = 56.0
SNAP_DEPTH = 1024.0
# How far a spot may move to find open floor, and how much higher or lower.
REACH = 384.0
RING_STEP = 16.0
CLIMB = 96.0
VIEW = 1024.0
# A yaw that looks this far into the open is kept.
OPEN_VIEW = 256.0
DIRECTIONS = 16
DOWN = (0.0, 0.0, -1.0)
UP = (0.0, 0.0, 1.0)


def _ring(count, phase=0.0):
    return [
        (math.cos(phase + 2 * math.pi * k / count), math.sin(phase + 2 * math.pi * k / count), 0.0)
        for k in range(count)
    ]


class Placer:
    """Floor snapping, the open check and facing over one ray cast."""

    def __init__(self, cast):
        self.cast = cast

    def floor(self, x, y, z_from, depth):
        """The floor's height under (x, y), looking down from z_from."""
        hit = self.cast((x, y, z_from), DOWN, depth)
        return None if hit is None else z_from - hit

    def is_open(self, point):
        x, y, z = point
        if self.cast((x, y, z + 1.0), UP, HEAD) is not None:
            return False
        for dx, dy, _ in _ring(8):
            if self.cast((x, y, z + KNEE), (dx, dy, 0.0), CLEAR) is not None:
                return False
            for reach in (CLEAR * 0.5, CLEAR):
                ground = self.floor(x + dx * reach, y + dy * reach, z + KNEE, KNEE + 2 * STEP)
                if ground is None or abs(ground - z) > STEP:
                    return False
        return True

    def _walkable(self, start, end):
        """A straight walk from start to end at knee height meets no wall."""
        dx, dy = end[0] - start[0], end[1] - start[1]
        length = math.hypot(dx, dy)
        if length < 1e-6:
            return True
        direction = (dx / length, dy / length, 0.0)
        height = max(start[2], end[2]) + KNEE
        return self.cast((start[0], start[1], height), direction, length) is None

    def place(self, origin, lift):
        """The open floor point nearest to origin, or None. The floor search
        starts `lift` above origin."""
        x, y, z = origin
        ground = self.floor(x, y, z + lift, SNAP_DEPTH + lift)
        if ground is None:
            return None
        base = (x, y, ground)
        if self.is_open(base):
            return base
        radius = RING_STEP
        while radius <= REACH:
            count = max(8, int(2 * math.pi * radius / RING_STEP))
            for dx, dy, _ in _ring(count):
                cx, cy = x + dx * radius, y + dy * radius
                found = self.floor(cx, cy, ground + CLIMB, 2 * CLIMB)
                if found is None:
                    continue
                candidate = (cx, cy, found)
                if self.is_open(candidate) and self._walkable(base, candidate):
                    return candidate
            radius += RING_STEP
        return None

    def view(self, point, yaw):
        """How far one can see from the spot at eye height along a yaw."""
        rad = math.radians(yaw)
        hit = self.cast((point[0], point[1], point[2] + EYE), (math.cos(rad), math.sin(rad), 0.0), VIEW)
        return VIEW if hit is None else hit

    def facing(self, point, yaw=None):
        """The entity's yaw when it looks into the open, else the yaw of
        the widest open view (each direction counted with its neighbours)."""
        if yaw is not None and self.view(point, yaw) >= OPEN_VIEW:
            return yaw % 360.0
        step = 360.0 / DIRECTIONS
        views = [self.view(point, k * step) for k in range(DIRECTIONS)]
        scores = [views[k] + 0.5 * (views[k - 1] + views[(k + 1) % DIRECTIONS]) for k in range(DIRECTIONS)]
        return scores.index(max(scores)) * step


def place_spots(placer, candidates, cap):
    """The first `cap` candidates that find open floor, each with its floor
    point and Source yaw; and {id: why} for the ones that found none."""
    placed, dropped = [], {}
    for candidate in candidates:
        if len(placed) >= cap:
            break
        point = placer.place(candidate["origin"], candidate["lift"])
        if point is None:
            dropped[candidate["id"]] = "no open floor within reach"
            continue
        placed.append(
            {"id": candidate["id"], "name": candidate["name"], "point": point, "yaw": placer.facing(point, candidate["yaw"])}
        )
    return placed, dropped
