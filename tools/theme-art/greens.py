"""Plants and timber for a scene that is made from nothing: leaves strewn over
a crown, ferns, trunks with roots, planks and canvas. Shapes as in sweets.py,
places are (right, up, near)."""

import numpy as np

from sweets import Shape, blend, grid, join, smooth, stripes, tone, tube


def leaf(long=1.0, wide=0.4, lift=0.25, droop=0.45, fold=0.3, notch=0, rows=9, sides=5):
    """One leaf that grows to the right from its stalk: its corners, its faces
    and how light each corner is (the rib and the rim are lighter)."""
    along, side = np.meshgrid(np.linspace(0, 1, rows), np.linspace(-1, 1, sides), indexing="ij")
    half = wide / 2 * np.sin(np.pi * along**0.72) ** 0.8 + wide * 0.015
    if notch:  # Torn between its veins, as large leaves are.
        half = half * (1 - 0.3 * (np.abs(side) > 0.9) * stripes(along * notch, 0.3))
    up = long * (lift * along - droop * along**2) + fold * np.abs(side) * half
    place = np.stack([long * along, up, side * half], -1).reshape(-1, 3)
    light = np.clip(0.18 + 0.6 * (np.abs(side) < 0.12) + 0.3 * np.abs(side) ** 3 + 0.2 * along, 0, 1)
    return place, grid(rows, sides, False), light.ravel()


def strewn(one, places, ways, normals, sizes, darks, lights):
    """The same leaf many times: where, which way it grows, which way its face
    looks, how large, and its two colours (linear, one row each)."""
    place, faces, light = one
    ahead = ways / np.maximum(np.linalg.norm(ways, axis=1, keepdims=True), 1e-9)
    up = normals - ahead * (normals * ahead).sum(1, keepdims=True)
    up = up / np.maximum(np.linalg.norm(up, axis=1, keepdims=True), 1e-9)
    turn = np.stack([ahead, up, np.cross(ahead, up)], -1)
    corners = places[:, None] + np.einsum("nij,mj->nmi", turn, place) * np.asarray(sizes)[:, None, None]
    colour = darks[:, None] * (1 - light[None, :, None]) + lights[:, None] * light[None, :, None]
    count = len(places)
    every = faces[None] + np.arange(count)[:, None, None] * len(place)
    return Shape(corners.reshape(-1, 3), every.reshape(-1, 4), colour.reshape(-1, 3))


def shades(random, count, pairs):
    """Two colours for each leaf, from pairs of them, each a little its own."""
    dark, light = (np.array([tone(pair[i]) for pair in pairs]) for i in (0, 1))
    which, much = random.integers(len(pairs), size=count), random.uniform(0.75, 1.2, (count, 1))
    return dark[which] * much, light[which] * much


def crown(seed, size, count, long, pairs, one=None, low=-0.6):
    """A crown or a bush: leaves all over an egg of `size`, the lower ones
    hanging. Nothing grows under `low` (-1 is its lowest point)."""
    random = np.random.default_rng(seed)
    up = random.uniform(low, 1, count)
    way = random.uniform(0, 2 * np.pi, count)
    out = np.sqrt(np.maximum(1 - up**2, 0))
    ball = np.stack([out * np.sin(way), up, out * np.cos(way)], 1)
    # Bumps, so it is no egg any more.
    bump = 1 + 0.16 * np.sin(way * 3 + seed) + 0.13 * np.sin(up * 7 + way * 2 + seed * 2)
    deep = random.uniform(0.72, 1.0, count) * bump
    places = ball * np.array(size) / 2 * deep[:, None]
    ways = ball + random.normal(0, 0.45, (count, 3)) - np.array([0, 0.35, 0])
    normals = ball * 0.7 + np.array([0, 1.0, 0.25]) + random.normal(0, 0.25, (count, 3))
    dark, light = shades(random, count, pairs)
    shade = (0.35 + 0.65 * np.clip((deep - 0.6) / 0.5, 0, 1))[:, None]
    return strewn(one or leaf(rows=5, sides=3), places, ways, normals, long * random.uniform(0.65, 1.25, count), dark * shade, light * shade)


def tuft(seed, count, long, pairs, one, steep=(0.25, 1.4)):
    """Large leaves that all grow from one foot."""
    random = np.random.default_rng(seed)
    way = np.arange(count) * 2.39996 + random.uniform(-0.3, 0.3, count)
    rise = random.uniform(*steep, count)
    ways = np.stack([np.sin(way), rise, np.cos(way)], 1)
    normals = np.stack([-np.sin(way) * rise, np.ones(count), -np.cos(way) * rise], 1)
    dark, light = shades(random, count, pairs)
    return strewn(one, np.zeros((count, 3)) + ways * 0.03 * long, ways, normals, long * random.uniform(0.7, 1.15, count), dark, light)


def fern(seed, count, long, pairs, pinnae=17):
    """Fronds: a bent rib with small leaves on both sides."""
    random, small, parts = np.random.default_rng(seed), leaf(1, 0.3, 0.05, 0.3, 0.2, rows=5, sides=3), []
    for number in range(count):
        way = number * 2.39996 + random.uniform(-0.3, 0.3)
        reach, rise = long * random.uniform(0.75, 1.1), random.uniform(0.5, 1.1)
        out = np.array([np.sin(way), 0, np.cos(way)])
        at = np.linspace(0, 1, pinnae * 2)[:, None]
        rib = out * reach * at + np.array([0, 1, 0]) * reach * (rise * at - (rise * 0.55 + 0.35) * at**2)
        parts.append(tube(rib, np.linspace(0.012, 0.003, len(rib)) * long, lambda w, a: blend(pairs[0][0], pairs[0][1], a), 6))
        side = np.array([out[2], 0, -out[0]])
        spots = rib[4:]
        flip = np.where(np.arange(len(spots)) % 2, 1.0, -1.0)[:, None]
        ways = side * flip + out * 0.45 - np.array([0, 0.12, 0])
        sizes = reach * 0.3 * np.sin(np.pi * np.linspace(0.16, 0.985, len(spots))) ** 0.8
        dark, light = shades(random, len(spots), pairs)
        parts.append(strewn(small, spots, ways, np.tile([0.0, 1, 0], (len(spots), 1)), sizes, dark, light))
    return join(parts)


def bark(one, two, rings=0.0):
    """Long uneven ridges down a trunk."""

    def paint(way, along):
        ridge = 0.5 + 0.28 * np.sin(way * 2 * np.pi * 9 + 3 * np.sin(along * 11)) + 0.22 * np.sin(way * 2 * np.pi * 17 + along * 23)
        return blend(one, two, np.clip(ridge + rings * np.sin(along * 90), 0, 1))

    return paint


def trunk(path, wide, one, two, sides=64, rows=90, ridge=0.07):
    """A tree's stem along some points; `wide` is its radius at each of them."""
    line = smooth(path, rows)
    radius = np.interp(np.linspace(0, 1, rows), np.linspace(0, 1, len(wide)), wide)
    made = tube(line, radius, bark(one, two), sides)
    way, along = np.arange(sides) / sides, np.linspace(0, 1, rows)[:, None]
    fold = 1 + ridge * np.sin(way * 2 * np.pi * 9 + 3 * np.sin(along * 11)) + ridge * 0.5 * np.sin(way * 2 * np.pi * 5 + along * 6)
    place = made.place.reshape(rows, sides, 3)
    made.place = (line[:, None] + (place - line[:, None]) * fold[..., None]).reshape(-1, 3)
    return made


def box(size, colour, dark=None):
    """A plank or a crate of (across, tall, deep), every side for itself, so
    its edges stay sharp. Its ends are a little darker."""
    corner = np.array([[-1, -1], [1, -1], [1, 1], [-1, 1]]) / 2
    places, colours = [], []
    for axis in range(3):
        for side in (-0.5, 0.5):
            face = np.insert(corner, axis, side, 1) * np.array(size)
            places.append(face)
            colours.append(np.tile(tone(dark if dark and axis == int(np.argmax(size)) else colour), (4, 1)))
    return Shape(np.concatenate(places), np.arange(24).reshape(-1, 4), np.concatenate(colours))


def cloth(corners, paint, sag=0.0, thick=1.2, rows=24, sides=18):
    """Canvas between four corners (two at the top from left to right, two at
    the bottom), hanging through by `sag`; `paint(across, down)`."""
    a, b, c, d = (np.array(corner, float) for corner in corners)
    down, across = np.meshgrid(np.linspace(0, 1, rows), np.linspace(0, 1, sides), indexing="ij")
    u, v = across[..., None], down[..., None]
    place = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
    normal = np.cross(b - a, c - a)
    normal = normal / np.linalg.norm(normal) * (1 if normal[1] > 0 else -1)
    hang = sag * 4 * (down * (1 - down)) * (0.6 + 0.4 * np.cos(across * 6 * np.pi))
    top = place - normal * hang[..., None]
    colour = paint(across, down).reshape(-1, 3)
    sheets = [Shape((top - normal * off).reshape(-1, 3), grid(rows, sides, False), colour * tint) for off, tint in ((0, 1.0), (thick, 0.8))]
    return join(sheets)


def rope(start, end, sag, wide, colour, rows=40):
    """A rope that hangs between two places, and its line of points."""
    at = np.linspace(0, 1, rows)[:, None]
    line = np.array(start, float) * (1 - at) + np.array(end, float) * at
    line[:, 1] -= sag * 4 * (at * (1 - at))[:, 0]
    twist = lambda way, along: blend(colour, "#efe0bd", stripes(way + along * 30, 0.4) * 0.5)
    return tube(line, wide, twist, 8), line
