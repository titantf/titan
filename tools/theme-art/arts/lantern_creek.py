"""The pictures of Lantern Creek: a green noon with sun through the leaves, and
a teal night in which the lanterns, the hut and the fire bowl glow. The cook,
the fruit thief and its bush move on the site (living-lantern-creek.ts), so
only the still pictures have them baked in."""

import numpy as np

import kit
import mix
import spots
from campers import POSES, THIEVES
from scenes import lantern_creek as theme
from scenes.lantern_creek import BOWL, BUSH_AT, COOK_ACROSS, COOK_AT, COOK_CELL, COOK_FOOT, DECK, THIEF_ACROSS, THIEF_CELL, place

SUNS = {
    "day": {"sun": ("#ffefc4", 0.95), "sky": ("#c4ebdc", 1.15)},
    "night": {"moon": ("#9fd0e6", 0.4), "sky": ("#3f8a92", 0.75)},
}
LAMP = {"day": ("#ffd9a0", 0.1), "night": ("#ffc070", 0.42)}
FIRE = {"day": ("#ffb070", 0.12), "night": ("#ff9648", 0.6)}
EYES = {"day": 0.12, "night": 0.9}
FOG = {"day": ("#b4dc8c", 1050, 3800), "night": ("#2c7d80", 1000, 3400)}
SKY = {
    "day": ((0, "#7ccdb4"), (0.45, "#b9e39a"), (1, "#f3eda0")),
    "night": ((0, "#0a2a3c"), (0.45, "#1d5a68"), (1, "#4a9a90")),
}
SOFT = ("far", "lamp-a", "lamp-b")
QUALITY = {"sky": 80, "near": 70, "hill": 72}
STILL = {"lamp-b": 0.85}
BAKED = ("cast",)
CROPS = {
    "thumb": ("tile", 0, 0, 960),
    "backdrop": ("phone", 200, 330, 660),
    "plate": ("tile", 90, 285, 640),
}
CARDS = {"glow": ("lamp-b",)}


def at(view, right, deep, up=DECK):
    return spots.on(theme, view, place(right, deep, up))


def heaven(view, mode):
    """Bright mist behind the trunks, lightest where the wood is open."""
    width, height = view.size
    sky = mix.ramp(view.size, [(share, colour) for share, colour in SKY[mode]], 0.62)
    x, y, unit = at(view, 230, 1600, 420)
    rows, columns = np.mgrid[0:height, 0:width]
    far = np.hypot(columns - x, (rows - y) * 1.2) / (900 * unit)
    glow = np.exp(-(far**2))[..., None]
    sky = sky + mix.rgb("#fff0b0" if mode == "day" else "#8fd8c4") * glow * (0.35 if mode == "day" else 0.16)
    if mode == "night":
        sky = sky + mix.stars(view.size, 260, 0.5) * 0.9
    return mix.screen(sky, 1.1)


def halo(view, group, lamp, soft):
    """The light in the air round what glows."""
    core = np.minimum(view.one("hill", group), 1.2) * mix.rgb(lamp[0]) * lamp[1]
    return mix.glow(kit.halo(core, soft) * 0.2 + kit.halo(core, soft * 3) * 0.16)


def layers(art, view, mode):
    """Sky, the wood in its mist, the camp, the lanterns' light, the fire's
    light, the cast of the still pictures, and the leaves in front."""
    base, (colour, start, thick) = SUNS[mode], FOG[mode]
    out = {"sky": heaven(view, mode)}
    out["far"] = view.shown("far", view.fog("far", view.light("far", base), colour, start, thick))
    plain = view.fog("hill", view.light("hill", base), colour, start + 100, thick * 2.4)
    out["hill"] = view.shown("hill", plain)
    unit = at(view, *BOWL)[2]
    for name, group, lamp, soft in (("lamp-a", "lamp", LAMP[mode], 12), ("lamp-b", "fire", FIRE[mode], 18)):
        light = view.added("hill", plain, view.light("hill", {group: lamp}))
        shine = mix.put(halo(view, group, lamp, soft * unit), light)
        # Light too faint to see costs a third of the picture's bytes.
        out[name] = shine * np.clip((shine[..., 3:] - 0.03) / 0.05, 0, 1)
    out["cast"] = cast(art, view, mode)
    out["near"] = np.zeros_like(out["hill"])
    if "near" in view.names:
        dim = {group: (tint, power * (0.8 if mode == "day" else 0.55)) for group, (tint, power) in base.items()}
        out["near"] = view.shown("near", view.light("near", dim))
    return out


# --- what moves ---------------------------------------------------------------------

FIGURES = {
    "day": {"sun": ("#fff0cc", 1.05), "sky": ("#d0ecdf", 0.75), "fire": ("#ffb070", 0.05)},
    "night": {"moon": ("#a8d4ea", 0.5), "sky": ("#4c98a0", 0.45), "fire": ("#ff9a50", 0.6)},
}


# How far the cook's sheet moves down in its cells, in units.
COOK_DROP = 5


def figures(art, name, mode):
    view = art.view(name)
    lamps = FIGURES[mode] | ({"eyes": ("#ffffff", EYES[mode])} if name == "thief" else {})
    sheet = view.shown(name, view.light(name, lamps))
    if name == "cook":
        # The raised pan passes the top of its cell, and there is room under the feet.
        sheet = np.roll(sheet, round(sheet.shape[1] / COOK_ACROSS * COOK_DROP / COOK_CELL), axis=0)
    return sheet


def cell(sheet, number, count, across):
    rows = -(-count // across)
    high, wide = sheet.shape[0] // rows, sheet.shape[1] // across
    top, left = number // across * high, number % across * wide
    return sheet[top : top + high, left : left + wide]


def shadow(size=(256, 64)):
    """What lies under every foot: a soft dark oval."""
    rows, columns = np.mgrid[0 : size[1], 0 : size[0]]
    far = np.hypot((columns + 0.5) / size[0] * 2 - 1, (rows + 0.5) / size[1] * 2 - 1)
    out = np.zeros((size[1], size[0], 4), np.float32)
    out[..., :3] = (0.09, 0.07, 0.08)
    out[..., 3] = 0.6 * np.clip(1 - far, 0, 1) ** 1.3
    return out


def cast(art, view, mode):
    """The cook, the thief and the bush where living-lantern-creek.ts has them
    at rest. A sheet's cell is so many units wide, its foot so far up."""
    page = np.zeros((view.size[1], view.size[0], 4), np.float32)

    def show(page, picture, where, wide, foot):
        x, y, unit = at(view, *where)
        high = wide * picture.shape[0] / picture.shape[1]
        size = (max(2, round(wide * unit)), max(2, round(high * unit)))
        spot = (round(x - size[0] / 2), round(y + foot * unit - size[1]))
        return mix.put(page, mix.place(view.size, mix.fit(picture, size), spot))

    page = show(page, shadow(), COOK_AT, 84, 10)
    page = show(page, cell(figures(art, "cook", mode), 0, len(POSES), COOK_ACROSS), COOK_AT, COOK_CELL, COOK_FOOT - COOK_DROP)
    page = show(page, shadow(), BUSH_AT, 156, 14)
    page = show(page, cell(figures(art, "thief", mode), 0, len(THIEVES), THIEF_ACROSS), (BUSH_AT[0], BUSH_AT[1] + 12), THIEF_CELL, 24 - 14)
    return show(page, figures(art, "bush", mode), BUSH_AT, 180, 16)


def art(art):
    kit.write(art)
    for mode in kit.MODES:
        art.save(figures(art, "cook", mode), f"cook-{mode}", 76, (1232, 616))
        art.save(figures(art, "thief", mode), f"thief-{mode}", 72, (1020, 680))
        art.save(figures(art, "bush", mode), f"bush-{mode}", 74, (440, 360))
    art.save(shadow(), "shadow", 70)
    lamps = {"sun": ("#fff1d6", 0.95), "sky": ("#d8f0e6", 0.8), "lamp": ("#ffd08a", 0.4)}
    view = art.view("frame")
    art.save(view.shown("frame", view.light("frame", lamps)), "frame", 88, (264, 264))
    art.save(kit.shine(view, "frame", "lamp", None, 4, 0.3), "frame-glow", 80, (264, 264))
