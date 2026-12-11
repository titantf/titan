"""TF2's light for what has no lightmap (mercs, props): every leaf ambient
sample of the map, with the spot and point lights that reach it folded in,
whether the sun reaches it, and the map's sun. Written as one small binary
file the stage reads (packages/tf-stage/src/map-probes.ts reads the same
layout). Plain Python; the ray cast comes from Blender (blender_map_scene.
caster) or a test.

  probes = build_probes(light, cast)   # cast(origin, direction, distance) -> distance | None, Source units
  write_probes(path, probes, sun_of(light), unit)

TF2 lights a model with its leaf's ambient cube plus the world lights vrad
left out of that cube (spots, points and the sun, flags 0), traced to the
model. The spots and points go into each probe's cube here, traced once
and eased under LAMP_CAP; the sun stays apart, so the stage can light a
merc with it as a lamp. Light is linear, 1.0 a surface shown as its own
texture (bsp_light.py).

The file is JSON, {"format": "tf-probes", "version": 1, "data": base64},
so any asset host that serves .json serves it; the data, little-endian:
  "TFLP", u32 version (1), u32 probe count,
  f32[3] sun intensity (linear), f32[3] the way sunlight travels (GLB space),
  per probe (40 bytes): f32[3] point (GLB space, metres),
    6 x u8[4] colours for +x -x +y -y +z -z in GLB axes, each r, g, b and a
    signed power of two (colour = byte * 2^e), u8 sun (255 lit, 0 shaded),
    3 bytes of padding.
"""

import base64
import json
import math
import struct

from bsp_light import POINT, SPOT, SUN
from source_space import gltf_direction, gltf_point

MAGIC = b"TFLP"
VERSION = 1
# Light below this (linear, a luxel's units) is left out.
FAINT = 0.004
# Farthest a lamp can reach, in Source units.
REACH = 4096.0
CELL = 512.0
# Most a probe's face takes from lamps. A probe is a point and what it
# lights (a prop, a merc) is not: right beside a lamp a point's light is
# many times a sunlit wall's (about 1.5 on 2Fort), and a whole prop lit
# like that is a white blot.
LAMP_CAP = 1.5
SKY_DISTANCE = 32768.0
# GLB +x, -x, +y, -y, +z, -z are Source +x, -x, +z, -z, -y, +y.
GLB_FACES = (0, 1, 4, 5, 3, 2)

_HEAD = struct.Struct("<4sII6f")
_PROBE = struct.Struct("<3f24BB3x")


def sun_of(light):
    """(intensity, direction it travels in Source space) of the map's sun,
    or None."""
    for lamp in light.world_lights():
        if lamp.kind == SUN:
            return lamp.intensity, lamp.normal
    return None


def _reach(lamp):
    """How far the lamp lights more than FAINT, in Source units."""
    strongest = max(lamp.intensity)
    if strongest <= 0:
        return 0.0
    c, l, q = lamp.attenuation
    target = strongest / FAINT
    if q > 0:
        far = (-l + math.sqrt(max(0.0, l * l - 4 * q * (c - target)))) / (2 * q)
    elif l > 0:
        far = (target - c) / l
    else:
        far = REACH
    if lamp.radius > 0:
        far = min(far, lamp.radius)
    return max(0.0, min(far, REACH))


def lamp_light(lamp, point):
    """(r, g, b) the spot or point lamp gives `point` before shadows, and
    the unit direction from the point to it; None when it gives none."""
    delta = [lamp.origin[k] - point[k] for k in range(3)]
    distance = math.sqrt(sum(v * v for v in delta))
    if distance < 1e-3 or (lamp.radius > 0 and distance > lamp.radius):
        return None
    toward = [v / distance for v in delta]
    falloff = 1.0
    if lamp.kind == SPOT:
        dot = -sum(toward[k] * lamp.normal[k] for k in range(3))
        if dot <= lamp.stopdot2:
            return None
        if dot < lamp.stopdot:
            falloff = (dot - lamp.stopdot2) / max(1e-6, lamp.stopdot - lamp.stopdot2)
            if lamp.exponent not in (0.0, 1.0):
                falloff **= lamp.exponent
    c, l, q = lamp.attenuation
    attenuation = c + l * distance + q * distance * distance
    if attenuation <= 0:
        return None
    colour = tuple(v * falloff / attenuation for v in lamp.intensity)
    if max(colour) < FAINT:
        return None
    return colour, toward, distance


def capped(colour, cap=LAMP_CAP):
    """The lamps' light on one face eased under `cap`: nearly itself while
    faint, never over the cap, its hue kept."""
    strongest = max(colour)
    if strongest <= 0:
        return colour
    scale = cap * (1.0 - math.exp(-strongest / cap)) / strongest
    return tuple(v * scale for v in colour)


class _Grid:
    """Lamps by the cells their reach covers."""

    def __init__(self, lamps):
        self.cells = {}
        for lamp in lamps:
            far = _reach(lamp)
            if far <= 0:
                continue
            low = [math.floor((lamp.origin[k] - far) / CELL) for k in range(3)]
            high = [math.floor((lamp.origin[k] + far) / CELL) for k in range(3)]
            for x in range(low[0], high[0] + 1):
                for y in range(low[1], high[1] + 1):
                    for z in range(low[2], high[2] + 1):
                        self.cells.setdefault((x, y, z), []).append(lamp)

    def near(self, point):
        return self.cells.get(tuple(math.floor(point[k] / CELL) for k in range(3)), ())


def build_probes(light, cast):
    """[(point, cube, sunlit)] in Source space, the cube six linear colours
    (+x -x +y -y +z -z) with the lamps that reach the point added."""
    lamps = [lamp for lamp in light.world_lights() if lamp.kind in (POINT, SPOT)]
    grid = _Grid(lamps)
    sun = sun_of(light)
    out = []
    for point, cube in light.ambient_samples():
        lamps_on = [[0.0, 0.0, 0.0] for _ in range(6)]
        for lamp in grid.near(point):
            found = lamp_light(lamp, point)
            if found is None:
                continue
            colour, toward, distance = found
            if cast(point, toward, distance - 2.0) is not None:
                continue
            for axis in range(3):
                face = 2 * axis if toward[axis] > 0 else 2 * axis + 1
                share = abs(toward[axis])
                for k in range(3):
                    lamps_on[face][k] += colour[k] * share
        faces = [tuple(a + b for a, b in zip(cube[n], capped(lamps_on[n]), strict=True)) for n in range(6)]
        sunlit = False
        if sun is not None:
            back = [-v for v in sun[1]]
            sunlit = cast(point, back, SKY_DISTANCE) is None
        out.append((point, faces, sunlit))
    return out


def encode_colour(colour):
    """(r, g, b) linear as four bytes: r, g, b and a signed power of two."""
    biggest = max(colour)
    if biggest < 1e-6:
        return (0, 0, 0, 0)
    exponent = max(-128, min(127, math.floor(math.log2(biggest)) - 7))
    step = 2.0**exponent
    return tuple(min(255, int(round(v / step))) for v in colour) + (exponent & 0xFF,)


def probe_bytes(probes, sun, unit):
    """The probes and the sun in the stage's binary layout."""
    intensity, travel = sun if sun else ((0.0, 0.0, 0.0), (0.0, 0.0, -1.0))
    out = bytearray(_HEAD.pack(MAGIC, VERSION, len(probes), *intensity, *gltf_direction(travel)))
    for point, cube, sunlit in probes:
        colours = []
        for face in GLB_FACES:
            colours += encode_colour(cube[face])
        out += _PROBE.pack(*gltf_point(point, unit), *colours, 255 if sunlit else 0)
    return bytes(out)


def write_probes(path, probes, sun, unit):
    """The stage's probe file at `path`."""
    data = base64.b64encode(probe_bytes(probes, sun, unit)).decode("ascii")
    with open(path, "w", encoding="utf-8") as handle:
        json.dump({"data": data, "format": "tf-probes", "version": VERSION}, handle)
