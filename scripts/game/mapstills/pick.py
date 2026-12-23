# Picks a map's best views: open ones that show a good part of the map, not
# too dark, not full of surfaces without a picture, and not two of the same.

import numpy as np

from .draw import Drawing, to_srgb
from .scene import Camera
from .world import SCALE

LOOK = (160, 90)
# Views under this are only used when the map has nothing better: a small
# room, a corner, mostly one wall.
GOOD = 2.3
ENOUGH = 2


def study(drawing: Drawing, camera: Camera) -> dict | None:
    """What a view shows, and None for one that is no picture of the map:
    inside a wall, up against one, dark, empty, or missing its textures."""
    if drawing.scene.solid(camera.origin):
        return None
    what = drawing.frame(camera, LOOK, show=1)
    sky = what[..., 1] > 0.5
    ground = ~sky
    if ground.mean() < 0.3 or (what[..., 3] <= 0).mean() > 0.02:
        return None  # mostly sky, or holes where nothing is drawn
    if (what[..., 0] > 0.5).mean() > 0.03 or (what[..., 2] > 0.5).mean() > 0.03:
        return None  # surfaces without a picture, or walls seen from behind
    far = what[..., 3][ground] / SCALE
    near = float((far < 150).mean() * ground.mean())
    if near > 0.25:
        return None
    picture = to_srgb(drawing.frame(camera, LOOK, exposure=drawing.meter(camera))[..., :3])
    grey = picture @ np.array([0.2126, 0.7152, 0.0722])
    bright = float(grey[ground].mean())
    if bright < 0.13 or float(grey.std()) < 0.05:
        return None
    detail = float(np.abs(np.diff(grey, axis=0)).mean() + np.abs(np.diff(grey, axis=1)).mean())
    colour = float((picture.max(axis=2) - picture.min(axis=2)).mean())
    depth = float(np.median(far))
    fog = drawing.scene.fog
    haze = float(np.clip((far * SCALE - fog["start"]) / (fog["end"] - fog["start"]), 0, fog["most"]).mean()) if fog else 0.0
    score = (min(depth, 1800) / 1800 + min(float(np.percentile(far, 85)), 4000) / 4000 + min(detail / 0.08, 1.0)
             + min(bright / 0.35, 1.0) + min(colour / 0.2, 1.0) * 0.5 - near * 3 - abs(float(sky.mean()) - 0.2) * 1.5 - haze * 1.5
             + 0.3 * camera.welcome)
    small = picture[::10, ::10].reshape(-1)
    return {"camera": camera, "score": score, "bright": bright, "depth": depth, "sky": float(sky.mean()), "small": small}


def different(a: dict, b: dict) -> float:
    """0 for the same view, about 1 and up for two clearly different ones."""
    if float(np.abs(a["small"] - b["small"]).mean()) < 0.02:
        return 0.0  # the same picture from another place: copied rooms
    apart = np.linalg.norm(a["camera"].origin - b["camera"].origin) / 1500
    turned = (1 - float(a["camera"].forward @ b["camera"].forward)) / 2
    return min(apart, 1.0) + turned + float(np.abs(a["small"] - b["small"]).mean()) * 2


def choose(drawing: Drawing, count: int) -> list:
    """The best views. A map too dark for any gets a longer exposure than the
    game's own."""
    low, high = drawing.scene.exposure
    for longer in (1, 4, 12):
        drawing.scene.exposure = (low, high * longer)
        if chosen := best_of(drawing, count):
            return chosen
    return []


def best_of(drawing: Drawing, count: int) -> list:
    """The best `count` views, best first: the map's own cameras, then, for a
    map with fewer than ENOUGH good ones, views of ours, then what is left."""
    chosen: list[dict] = []
    look_at = lambda cameras: [s for s in (study(drawing, camera) for camera in cameras) if s]  # noqa: E731
    own = look_at(drawing.scene.cameras)
    good = [view for view in own if view["score"] >= GOOD]
    made = look_at(drawing.scene.made) if len(good) < ENOUGH else []
    good_made = [view for view in made if view["score"] >= GOOD]
    rest = [view for view in own + made if view["score"] < GOOD]
    for left, most in ((good, count), (good_made, ENOUGH), (rest, ENOUGH)):
        left = [v for v in left if all(different(v, c) > 0.45 for c in chosen)]
        while left and len(chosen) < most:
            def worth(view):
                return view["score"] + 1.2 * min((min(different(view, c), 1.2) for c in chosen), default=0.0)
            best = max(left, key=worth)
            left = [v for v in left if v is not best and different(v, best) > 0.45]
            chosen.append(best)
        if len(chosen) >= count:
            break
    return chosen
