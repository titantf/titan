"""Finds the camera a weapon's backpack picture was taken with (festive.py).

TF2 does not say from where its pictures are taken. This turns the model until
its outline and its colours lie on the picture: thousands of random turns
first, then the best ones step by step. Needs numpy and Pillow, and about half
a minute for a picture. The result is right when `iou` (how much of the two
outlines is the same) is over about 0.8; look at the finished picture anyway.
"""

import numpy as np
from PIL import Image

POINTS = 26000
LIGHT = np.array([-0.35, -0.75, -0.55])


def _turn(quaternion):
    w, x, y, z = quaternion / np.linalg.norm(quaternion)
    return np.array(
        [
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ]
    )


def _small_turn(vector):
    angle = np.linalg.norm(vector)
    if angle < 1e-9:
        return np.eye(3)
    return _turn(np.r_[np.cos(angle / 2), np.sin(angle / 2) * np.asarray(vector) / angle])


def _surface(model, random):
    """Points spread evenly over the model: place, normal, colour."""
    faces = []
    for part in model["parts"]:
        a, b, c = (part["at"][part["faces"][:, corner]] for corner in range(3))
        faces.append(np.linalg.norm(np.cross(b - a, c - a), axis=1))
    whole = sum(area.sum() for area in faces)
    found = []
    for part, area in zip(model["parts"], faces, strict=True):
        count = int(POINTS * area.sum() / whole)
        if not count:
            continue
        chosen = part["faces"][random.choice(len(area), count, p=area / area.sum())]
        share = random.random((count, 2))
        share[share.sum(1) > 1] = 1 - share[share.sum(1) > 1]
        weights = np.c_[1 - share.sum(1), share][:, :, None]
        at, normal, uv = ((part[key][chosen] * weights).sum(1) for key in ("at", "normal", "uv"))
        high, wide = part["texture"].shape[:2]
        down = np.floor(uv[:, 1] % 1 * high).astype(int) % high
        colour = part["texture"][down, np.floor(uv[:, 0] % 1 * wide).astype(int) % wide, :3]
        found.append((at, normal, colour))
    return tuple(np.concatenate(column) for column in zip(*found, strict=True))


def _project(at, turn, depth, box=None, view=None):
    """Points on the picture. Without a view: the one that fills the box."""
    seen = at @ turn.T
    near = 1 / (1 + depth * seen[:, 2])
    x, y = seen[:, 0] * near, seen[:, 1] * near
    if view is None:
        wide, high = np.ptp(x), np.ptp(y)
        left, top, right, bottom = box
        zoom = ((right - left) * wide + (bottom - top) * high) / (wide**2 + high**2)
        view = (
            zoom,
            (left + right) / 2 - zoom * (x.min() + x.max()) / 2,
            (top + bottom) / 2 - zoom * (y.min() + y.max()) / 2,
        )
    return view[0] * x + view[1], view[0] * y + view[2], seen[:, 2], view


def _outline(x, y, size):
    mask = np.zeros((size, size), bool)
    across, down = (x * size).astype(int), (y * size).astype(int)
    inside = (across >= 0) & (across < size) & (down >= 0) & (down < size)
    mask[down[inside], across[inside]] = True
    return _step(_step(mask, False, np.logical_or), True, np.logical_and)


def _step(mask, edge, join):
    """Grows or shrinks a mask by a pixel; one after the other closes gaps."""
    wide = np.pad(mask, 1, constant_values=edge)
    around = (wide[:-2, 1:-1], wide[2:, 1:-1], wide[1:-1, :-2], wide[1:-1, 2:])
    return join.reduce((mask, *around))


def _overlap(a, b):
    return (a & b).sum() / max(1, (a | b).sum())


def _scaled(picture, size):
    return np.asarray(picture.resize((size, size), Image.BOX), np.float32) / 255


def _likeness(points, turn, seen, picture):
    """How alike the colours are, -1 to 1: brightness, and red against blue."""
    _, normal, colour = points
    x, y, far, _ = seen
    size = len(picture)
    order = np.argsort(-far)
    column, row = ((axis * size).astype(int).clip(0, size - 1) for axis in (x, y))
    shade = 0.45 + 0.55 * np.clip(normal @ turn.T @ LIGHT, 0, 1)
    drawn, hit = np.zeros((size, size, 3)), np.zeros((size, size), bool)
    drawn[row[order], column[order]] = (colour * shade[:, None])[order]
    hit[row, column] = True
    both = hit & (picture[..., 3] > 0.9)
    if both.sum() < 30:
        return 0
    total = 0
    for read in (lambda rgb: rgb.mean(1), lambda rgb: rgb[:, 0] - rgb[:, 2]):
        a, b = read(drawn[both]), read(picture[both][:, :3])
        a, b = a - a.mean(), b - b.mean()
        size_of_both = np.sqrt((a * a).sum() * (b * b).sum())
        total += (a * b).sum() / size_of_both if size_of_both > 1e-6 else 0
    return total / 2


def _lowest(cost, start, step, rounds):
    """Nelder and Mead's way downhill, without a slope."""
    points = [np.array(start, float)]
    points += [points[0] + np.eye(len(start))[axis] * step[axis] for axis in range(len(start))]
    costs = [cost(point) for point in points]
    for _ in range(rounds):
        order = np.argsort(costs)
        points, costs = [points[one] for one in order], [costs[one] for one in order]
        middle = np.mean(points[:-1], 0)
        over = 2 * middle - points[-1]
        at_over = cost(over)
        if at_over < costs[0]:
            further = 3 * middle - 2 * points[-1]
            at_further = cost(further)
            points[-1], costs[-1] = (further, at_further) if at_further < at_over else (over, at_over)
        elif at_over < costs[-2]:
            points[-1], costs[-1] = over, at_over
        else:
            inside = (middle + (over if at_over < costs[-1] else points[-1])) / 2
            at_inside = cost(inside)
            if at_inside < min(at_over, costs[-1]):
                points[-1], costs[-1] = inside, at_inside
            else:
                points = [points[0]] + [(points[0] + point) / 2 for point in points[1:]]
                costs = [costs[0]] + [cost(point) for point in points[1:]]
    best = int(np.argmin(costs))
    return points[best], costs[best]


def _first_turns(at, picture, box, tries, random):
    """The 14 random turns whose outline fits best, no two nearly the same."""
    outline = _scaled(picture, 48)[..., 3] > 0.5
    some = at[random.permutation(len(at))[:2600]]
    found = []
    for quaternion in random.normal(size=(tries, 4)):
        turn = _turn(quaternion)
        x, y, _, _ = _project(some, turn, 0.15, box)
        found.append((_overlap(_outline(x, y, 48), outline), turn))
    kept = []
    for _, turn in sorted(found, key=lambda one: -one[0]):
        if all(np.trace(turn @ other.T) < 2.75 for other in kept):
            kept.append(turn)
    return kept[:14]


def find_camera(model, picture, tries=2500, seed=1):
    """The camera (see lights_draw.place) and how well it fits."""
    random = np.random.default_rng(seed)
    at, normal, colour = _surface(model, random)
    middle = (at.min(0) + at.max(0)) / 2
    radius = np.linalg.norm(np.ptp(at, axis=0)) / 2
    points = ((at - middle) / radius, normal, colour)
    left, top, right, bottom = picture.getchannel("A").point(lambda alpha: 255 * (alpha > 127)).getbbox()
    box = (left / picture.width, top / picture.height, right / picture.width, bottom / picture.height)

    def better(turn, start, step, size, rounds, weight):
        outline, colours = _scaled(picture, size)[..., 3] > 0.5, _scaled(picture, size // 2)

        def cost(values):
            if not 0 <= values[3] < 0.7:
                return 2
            now = _small_turn(values[:3]) @ turn
            seen = _project(points[0], now, values[3], box, tuple(values[4:]) or None)
            return -_overlap(_outline(*seen[:2], size), outline) - weight * _likeness(points, now, seen, colours)

        values, at_best = _lowest(cost, start, step, rounds)
        return at_best, _small_turn(values[:3]) @ turn, values[3:]

    rough = [
        better(turn, [0, 0, 0, 0.15], [0.15, 0.15, 0.15, 0.12], 96, 45, 0.25)
        for turn in _first_turns(points[0], picture, box, tries, random)
    ]
    best = None
    for _, turn, (depth,) in sorted(rough, key=lambda one: one[0])[:3]:
        view = _project(points[0], turn, depth, box)[3]
        step = [0.04, 0.04, 0.04, 0.05, view[0] * 0.02, 0.01, 0.01]
        fine = better(turn, [0, 0, 0, depth, *view], step, 128, 90, 0.3)
        best = fine if best is None or fine[0] < best[0] else best
    _, turn, (depth, zoom, x, y) = best
    seen = _project(points[0], turn, depth, view=(zoom, x, y))
    return {
        "depth": float(depth),
        "mid": middle.tolist(),
        "radius": float(radius),
        "turn": turn.reshape(-1).tolist(),
        "x": float(x),
        "y": float(y),
        "zoom": float(zoom),
    }, float(_overlap(_outline(*seen[:2], 128), _scaled(picture, 128)[..., 3] > 0.5))
