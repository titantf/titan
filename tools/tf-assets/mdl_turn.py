"""Turns as quaternions (x, y, z, w), for mdl_glb.py."""

import math


def turned(degrees):
    """The quaternion of a turn around z, then y, then x, as three's Euler has it."""
    out = [0.0, 0.0, 0.0, 1.0]
    for axis, angle in enumerate(degrees):
        half = math.radians(angle) / 2
        step = [math.sin(half) if part == axis else 0.0 for part in range(3)] + [math.cos(half)]
        out = _times(out, step)
    return out


def _times(a, b):
    """Two turns as one: b, then a."""
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return [
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ]


def rotated(turn, spot):
    """A spot after a turn; the same one without."""
    if not turn:
        return spot
    back = [-turn[0], -turn[1], -turn[2], turn[3]]
    return _times(_times(turn, [*spot, 0.0]), back)[:3]
