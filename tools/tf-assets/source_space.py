"""From Source's space (z up, Hammer units) to the stage's GLB space (y up,
metres), the same axis swap Blender's glTF export gives the class models:
GLB (x, y, z) = (x, z, -y) * unit. Shared by map_entities.py (sun),
spot_placement.py and convert_map.py (spots).
"""

import math

# Metres per Hammer unit: the class models' scale (their source_root is
# scaled 0.0254, one unit an inch), so a merc and a map match.
UNIT = 0.0254


def gltf_point(point, unit=UNIT):
    """A Source point in GLB space, rounded to the millimetre."""
    x, y, z = point
    return [round(x * unit, 3), round(z * unit, 3), round(-y * unit, 3)]


def gltf_direction(vector):
    """A Source direction in GLB space, unit length."""
    x, y, z = vector
    size = math.sqrt(x * x + y * y + z * z) or 1.0
    return [round(x / size, 4), round(z / size, 4), round(-y / size, 4)]


def facing(yaw):
    """A Source yaw (degrees, 0 = +x, 90 = +y) as the stage's facing:
    radians about y, 0 = facing +z, as three's rotation.y turns +z."""
    rad = math.radians(yaw)
    return round(math.atan2(math.cos(rad), -math.sin(rad)), 4)


def heading(yaw):
    """The unit vector a Source yaw (degrees) points along, in Source space."""
    rad = math.radians(yaw)
    return (math.cos(rad), math.sin(rad), 0.0)


def light_direction(pitch, yaw):
    """Where a light_environment's light travels, in Source space: vrad's
    normal from its pitch and yaw (pitch -90 is straight down)."""
    p, y = math.radians(pitch), math.radians(yaw)
    return (math.cos(p) * math.cos(y), math.cos(p) * math.sin(y), math.sin(p))


def parse_vector(text, size=3):
    """"1 2 3" as a tuple of floats; missing parts are 0."""
    parts = []
    for word in (text or "").split():
        try:
            parts.append(float(word))
        except ValueError:
            break
    return tuple((parts + [0.0] * size)[:size])
