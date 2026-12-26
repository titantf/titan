"""Lantern Creek: a cook's camp high up in the jungle, on a deck round a fig
tree, with a tent, a fire bowl, lanterns and a rope bridge. The cook, the
fruit thief and its bush are sheets of their own, for they move on the site.
All of it is made here (greens.py, sweets.py); no game file is read. #1836."""

import math

import numpy as np

import sweets
from bench import APART, MIDDLE, bench_view
from campers import CORAL, CREAM, DEEP, FRESH, GREENS, MARIGOLD, PLUM, POSES, ROPE, TEAL, THIEVES, WOOD_DARK, bush, cook, thief
from greens import bark, box, cloth, crown, fern, leaf, rope, shades, strewn, trunk, tuft
from sweets import ball, blend, join, plain, smooth, stripes, tube, turned

PACKS = ()

STAND, HIGH = 120, 330  # how far right the viewer is, and how high
EYE = [0, -STAND, HIGH]
STANDS = ["far", "hill", "near"]
VIEWS = {
    "page": {"eye": EYE, "yaw": 0, "pitch": -5, "fov": 66, "layers": STANDS},
    "banner": {"eye": EYE, "yaw": 0, "pitch": -2.5, "fov": 84, "layers": STANDS},
    "phone": {"eye": EYE, "yaw": -2, "pitch": -3, "fov": 40, "layers": STANDS},
    "tile": {"eye": EYE, "yaw": -2, "pitch": -5, "fov": 50, "layers": STANDS},
    "cook": bench_view("cook", 1, 560, 280, sharp=2.2),
    "thief": bench_view("thief", 2, 510, 340, sharp=2),
    "bush": bench_view("bush", 3, 220, 180, sharp=2),
    "frame": bench_view("frame", 0),
}
DECK = 250.0  # its height
COOK_AT, BUSH_AT = (205, 690), (22, 668)  # right, deep
BOWL = (292, 650)
COOK_CELL, COOK_ACROSS, COOK_FOOT = 140, 4, 12
THIEF_CELL, THIEF_ACROSS = 170, 3


def place(right, deep, up):
    """A place of this land in the game's axes (stage.py)."""
    return deep, -right, up


# --- the tree, the deck and what stands on it ---------------------------------------


def fig():
    """The great tree, its roots over the deck and the branch over the camp."""
    dark, light = "#4c3a30", "#a08468"
    parts = [trunk([(-90, -420, -985), (-84, 0, -980), (-78, 300, -975), (-96, 560, -985), (-120, 900, -1000)], (190, 128, 100, 96, 120), dark, light, 96, 150)]
    for way, reach in ((-70, 190), (-25, 150), (20, 165), (62, 200), (110, 170)):
        spin = math.radians(way)
        out = np.array([math.sin(spin), 0, math.cos(spin)])
        foot = np.array([-80, DECK, -976.0])
        parts.append(trunk([foot + out * 60 + (0, 170, 0), foot + out * 98 + (0, 70, 0), foot + out * reach * 0.8 + (0, 14, 0), foot + out * reach + (0, -16, 0)], (22, 30, 20, 9), dark, light, 28, 50))
    parts.append(trunk([(-80, 470, -960), (40, 540, -900), (210, 556, -850), (420, 590, -850), (640, 660, -880)], (52, 36, 27, 20, 10), dark, light, 36, 90))
    parts.append(trunk([(-110, 500, -970), (-260, 570, -940), (-460, 580, -920), (-680, 640, -960)], (46, 32, 22, 9), dark, light, 36, 70))
    random = np.random.default_rng(4)
    for number in range(13):  # Air roots that hang from the branches.
        right = random.uniform(-420, 520)
        top = 552 + abs(right) * 0.06
        drop = random.uniform(40, 130) if -60 < right < 330 else random.uniform(120, 300)
        near = -870 + random.uniform(-14, 14)
        parts.append(tube(smooth([(right, top, near), (right + random.uniform(-9, 9), top - drop * 0.5, near), (right + random.uniform(-6, 6), top - drop, near)], 24), np.linspace(3.2, 0.8, 24), bark(dark, light), 8))
    return join(parts)


def deck():
    random, parts = np.random.default_rng(8), []
    for number, deep in enumerate(np.arange(586, 1040, 21)):
        left = -215 + 26 * math.sin(number * 1.7) - (deep - 586) * 0.1
        right = 485 + 20 * math.sin(number * 2.3 + 1) + (deep - 586) * 0.12
        cut = random.uniform(left + 150, right - 150)
        # The board in front is one piece: a gap there shows as a dark notch.
        for a, b in ((left, cut - 1.5), (cut + 1.5, right)) if number else ((left, right),):
            tint = random.uniform(0, 1)
            colour = ("#a8764a", "#bd8752", "#9a6b45", "#b57d4c")[int(tint * 4)]
            parts.append(box((b - a, 9, 19.4), colour, WOOD_DARK).moved(((a + b) / 2, DECK - 4.5 + random.uniform(-0.8, 0.8), -deep), (random.uniform(-0.7, 0.7), random.uniform(-0.25, 0.25), 0)))
    for right in (-150, 60, 270, 440):  # The beams and struts under it.
        parts.append(box((15, 18, 470), WOOD_DARK).moved((right, DECK - 18, -810)))
        parts.append(tube([(right, DECK - 24, -606), (right * 0.55 - 30, DECK - 230, -930)], 9, bark("#5b3b26", "#8d6240"), 14))
    return join(parts)


def rails():
    """Posts with a rope between them, and the bridge to the next tree."""
    posts, parts = [(-226, 640), (-236, 780), (-240, 930), (492, 640), (505, 790), (514, 950)], []
    for right, deep in posts:
        parts.append(tube([(right, DECK - 30, -deep), (right + 2, DECK + 40, -deep), (right, DECK + 78, -deep)], 6.5, bark("#6d482e", "#a97848"), 14))
        parts.append(ball((17, 9, 17), plain(CORAL), 16).moved((right, DECK + 80, -deep)))
    for (a, b), (c, d) in ((posts[1], posts[2]), (posts[3], posts[4]), (posts[4], posts[5])):
        for up in (66, 36):
            parts.append(rope((a, DECK + up, -b), (c, DECK + up, -d), 7, 2.3, ROPE)[0])
    start, end = np.array([-236.0, DECK, -705]), np.array([-1010.0, 262, -1290])
    hang = lambda side, up, sag: rope(start + (side * 24, up, side * -30), end + (side * 24, up, side * -30), sag, 2.6, ROPE, 60)
    for side in (-1, 1):
        low, line = hang(side, 2, 52)
        high, over = hang(side, 66, 46)
        parts += [low, high] + [tube([line[i], over[i]], 1.3, plain(ROPE), 6) for i in range(3, 58, 5)]
    lines = [hang(side, 4, 52)[1] for side in (-1, 1)]
    for number in range(1, 59):
        if number in (21, 40):  # Two planks are gone.
            continue
        middle = (lines[0][number] + lines[1][number]) / 2
        parts.append(box((11, 4, 74), ("#a8764a", "#8f6340", "#bd8752")[number % 3], WOOD_DARK).moved(middle, (0, 37, 0)))
    return join(parts)


def tent():
    """A coral tent with cream stripes, open to the viewer."""
    striped = lambda across, down: blend(CORAL, CREAM, stripes(across * 5, 0.05) * 0.95)
    left, right, front, back, top = 272, 478, -735, -925, DECK + 172
    middle = (left + right) / 2
    parts = [
        cloth([(middle, top, front + 14), (middle, top - 10, back), (left, DECK + 6, front), (left + 10, DECK + 4, back)], striped, 7),
        cloth([(middle, top, front + 14), (middle, top - 10, back), (right, DECK + 6, front), (right - 10, DECK + 4, back)], striped, 7),
        cloth([(middle - 2, top - 8, back + 3), (middle + 2, top - 8, back + 3), (left + 12, DECK, back + 3), (right - 12, DECK, back + 3)], lambda a, d: blend("#a8452f", "#c65a40", d), 2),
    ]
    for side, edge in ((-1, left), (1, right)):  # The flaps, tied back.
        parts.append(cloth([(middle, top - 3, front + 15), (middle + side * 4, top - 3, front + 15), (middle + side * 58, DECK + 60, front + 8), (edge, DECK + 60, front + 4)], lambda a, d: blend(CREAM, "#f3d9a4", d), 5))
        parts.append(cloth([(middle + side * 58, DECK + 60, front + 8), (edge, DECK + 60, front + 4), (edge - side * 34, DECK + 5, front + 12), (edge, DECK + 5, front + 6)], lambda a, d: blend("#f3d9a4", CREAM, d), 3))
        parts.append(ball((13, 8, 9), plain(TEAL), 14).moved((middle + side * 70, DECK + 60, front + 14)))
    parts.append(tube([(middle, DECK, front + 10), (middle, top + 24, front + 10)], 4, bark("#6d482e", "#a97848"), 12))
    pennant = cloth([(middle, top + 24, front + 10), (middle + 44, top + 14, front + 16), (middle, top + 4, front + 10), (middle + 42, top + 11, front + 16)], lambda a, d: blend(TEAL, "#49c1b0", a), 2)
    parts.append(pennant)
    bed = [ball((122, 24, 70), plain("#f6e3b4"), 32).moved((middle + 18, DECK + 12, -840)), ball((44, 26, 60), plain(TEAL), 24).moved((middle + 62, DECK + 24, -842))]
    rug = cloth([(left + 24, DECK + 1.5, -765), (right - 24, DECK + 1.5, -765), (left + 14, DECK + 1.5, -690), (right - 60, DECK + 1.5, -684)], lambda a, d: blend(PLUM, MARIGOLD, stripes(d * 6, 0.1) * (np.abs(a - 0.5) < 0.44)), 0)
    return join(parts + bed + [rug])


def bowl():
    """The fire bowl on three legs, with a kettle that hangs over it."""
    right, deep = BOWL
    stone = turned(smooth([(8, 20), (30, 22), (39, 36), (41, 44), (35, 44), (28, 36), (0, 33)], 34), bark("#5d5a66", "#8f8a94"), 48)
    legs = [tube([(17 * math.sin(a), 24, 17 * math.cos(a)), (30 * math.sin(a), 0, 30 * math.cos(a))], 4, plain("#4a4652"), 10) for a in (0.4, 2.5, 4.6)]
    logs = [tube([(-24, 40 + n % 2 * 5, -9 + n * 6), (24, 47 - n % 2 * 5, 9 - n * 6)], 5, bark("#3a241a", "#6f4730"), 12) for n in range(4)]
    poles = [tube([(47 * side, 0, lean), (0, 122, 0)], 3, bark("#5b3b26", "#9a6b45"), 10) for side, lean in ((-1, 12), (1, 12), (0.1, -42))]
    chain = tube([(0, 120, 0), (0, 92, 0)], 1.2, plain("#3b3844"), 6)
    pot = turned(smooth([(0, 60), (15, 61), (21, 70), (18, 82), (8, 88), (0, 89)], 26), lambda w, a: blend("#1c6f7a", "#5fc0bd", a), 36)
    spout = tube(smooth([(18, 70, 0), (28, 76, 0), (33, 87, 0)], 12), np.linspace(4.5, 2.4, 12), plain("#2a8a90"), 12)
    grip = tube(smooth([(-13, 86, 0), (-9, 99, 0), (9, 99, 0), (13, 86, 0)], 20), 1.7, plain(MARIGOLD), 8)
    coals = join([ball((13, 9, 12), plain("#ff7a2a"), 12, 1.0).moved((17 * math.sin(n * 2.4) * (n % 3) / 2, 41, 17 * math.cos(n * 2.4) * (n % 3) / 2)) for n in range(11)])
    at = (right, DECK, -deep)
    return join([stone, *legs, *logs, *poles, chain, pot, spout, grip]).moved(at), coals.moved(at)


def goods():
    """Crates of fruit, a pumpkin-round basket, jars and a stool."""
    parts, random = [], np.random.default_rng(6)

    def crate(right, deep, wide, high, yaw):
        made = [box((wide, high / 3.4, 4), "#c08a54", WOOD_DARK).moved((0, high * (n + 0.5) / 3, side * wide * 0.36)) for n in range(3) for side in (-1, 1)]
        made += [box((4, high / 3.4, wide * 0.72), "#a8764a", WOOD_DARK).moved((side * wide / 2, high * (n + 0.5) / 3, 0)) for n in range(3) for side in (-1, 1)]
        made += [box((6, high + 2, 6), WOOD_DARK).moved((a * wide * 0.47, high / 2, b * wide * 0.34)) for a in (-1, 1) for b in (-1, 1)]
        for _ in range(16):
            colour = (MARIGOLD, CORAL, "#f7cf4a", "#c93f55")[random.integers(4)]
            big = random.uniform(13, 18)
            made.append(ball((big, big * 1.12, big), plain(colour), 18).moved((random.uniform(-0.4, 0.4) * wide, high - 2 + random.uniform(0, 5), random.uniform(-0.28, 0.28) * wide)))
        parts.append(join(made).moved((right, DECK, -deep), (0, yaw, 0)))

    crate(96, 762, 62, 34, 12)
    crate(150, 790, 54, 48, -9)
    crate(432, 676, 58, 32, -16)
    for right, deep, high, colour in ((122, 716, 24, TEAL), (140, 712, 17, CORAL), (398, 652, 22, MARIGOLD)):
        jar = turned(smooth([(0, 0), (high * 0.42, 0), (high * 0.46, high * 0.5), (high * 0.3, high * 0.85), (high * 0.34, high)], 24), lambda w, a, c=colour: blend(c, CREAM, stripes(a * 3, 0.1) * 0.6), 28)
        parts.append(jar.moved((right, DECK, -deep)))
    stool = [turned([(0, 34), (24, 34), (25, 31), (23, 28), (0, 28)], bark("#8f6340", "#c8935c"), 32)]
    stool += [tube([(13 * math.sin(a), 30, 13 * math.cos(a)), (20 * math.sin(a), 0, 20 * math.cos(a))], 2.6, plain(WOOD_DARK), 10) for a in (0.2, 2.3, 4.4)]
    parts.append(join(stool).moved((356, DECK, -628)))
    return join(parts)


# --- lanterns -----------------------------------------------------------------------

STRINGS = (  # from, to (right, up, near), how it hangs, how many lanterns
    ((-60, 470, -880), (375, 446, -725), 40, 6),
    ((375, 446, -725), (640, 520, -860), 34, 3),
    ((-150, 462, -900), (-560, 520, -930), 40, 4),
)
PAPER = (MARIGOLD, "#ff9a5a", "#ffd97a", "#f57f5b")


def lanterns():
    """Paper lanterns on their strings; also where each of them hangs."""
    parts, places = [], []
    for start, end, sag, count in STRINGS:
        line, spots = rope(start, end, sag, 1.3, "#6b5236", 60)
        parts.append(line)
        for number in range(count):
            at = spots[int((number + 0.6) / (count + 0.2) * 59)] - (0, 19, 0)
            big = (27, 33, 24)[(number + count) % 3]
            along = np.linspace(0, 1, 30)
            outline = np.stack([big / 2 * np.sin(np.pi * np.clip(along * 0.86 + 0.07, 0, 1)) ** 0.6 * (1 + 0.03 * np.cos(along * 9 * 2 * np.pi)), big * 0.95 * (along - 0.5)], 1)
            body = turned(outline, plain(PAPER[(number * 3 + count) % 4]), 32, glow=1.0)
            caps = [turned([(0, 0), (big * 0.2, 0), (big * 0.2, 3), (0, 3)], plain(PLUM), 16).moved((0, side, 0)) for side in (big * 0.46, -big * 0.46 - 3)]
            parts.append(join([body, *caps, tube([(0, big * 0.5, 0), (0, 20, 0)], 0.8, plain("#6b5236"), 6)]).moved(at))
            places.append(at)
    return join(parts), places


# --- the jungle ---------------------------------------------------------------------


def creek(deep):
    return -160 + 210 * np.sin(np.asarray(deep) / 420 + 0.4)


def floor(right, deep):
    bank = np.clip(np.abs(right - creek(deep)) / 210, 0, 1) ** 2
    return -470 + 80 * bank + 16 * np.sin(right / 130) * np.cos(deep / 170) + 0.018 * np.maximum(deep - 1500, 0)


def moss(right, deep, up):
    spots = 0.5 + 0.3 * np.sin(right / 90 + 2 * np.sin(deep / 130)) + 0.2 * np.sin(right / 37 + deep / 51)
    return blend("#174f38", "#4f9550", spots)


# right, deep, up, size (across, tall, deep), how many leaves, how long one is
CROWNS = (
    (-640, 960, 690, (620, 230, 330), 950, 62), (-250, 930, 730, (560, 210, 300), 900, 58),
    (160, 890, 724, (560, 210, 260), 950, 56), (560, 900, 726, (560, 230, 300), 950, 60),
    (960, 1050, 690, (640, 330, 380), 850, 70), (-1050, 1150, 660, (640, 360, 400), 850, 74),
    (-160, 960, 900, (640, 300, 320), 900, 66), (330, 980, 910, (640, 320, 320), 900, 66),
)
BELOW = (
    (-420, 900, 10, (420, 280, 260), 900, 48), (-170, 760, 70, (330, 190, 170), 800, 38),
    (560, 860, 60, (400, 300, 260), 900, 48), (250, 780, 40, (460, 200, 180), 800, 42),
    (850, 1050, 120, (520, 460, 380), 900, 62), (-820, 1080, 40, (520, 360, 380), 900, 58),
)


def greenery():
    small, broad = leaf(rows=5, sides=3), leaf(1, 0.46, 0.3, 0.5, 0.35, 9, 28, 7)
    parts = [crown(20 + n, size, count, long, GREENS, small, -1).moved((x, up, -d)) for n, (x, d, up, size, count, long) in enumerate(CROWNS)]
    parts += [crown(40 + n, size, count, long, GREENS if n % 2 else DEEP, small, -0.4).moved((x, up, -d)) for n, (x, d, up, size, count, long) in enumerate(BELOW)]
    for n, (right, deep, up, long) in enumerate(((-196, 985, DECK, 120), (-160, 905, DECK, 84), (520, 1010, DECK, 150), (560, 720, 170, 150), (-300, 700, 150, 130), (90, 1010, DECK, 110))):
        parts.append(tuft(60 + n, 11, long, FRESH if n % 2 else GREENS, broad).moved((right, up, -deep)))
    for n, (right, deep, up, long) in enumerate(((-120, 880, DECK + 2, 62), (30, 902, DECK + 2, 58), (-40, 960, 432, 60), (120, 868, 556, 64), (300, 850, 578, 60), (-300, 938, 580, 66))):
        parts.append(fern(80 + n, 9, long, FRESH).moved((right, up, -deep)))
    return join(parts)


def next_tree():
    """The tree over the bridge, with a round hut in it."""
    dark, light = "#4c3a30", "#94785e"
    stem = trunk([(-1090, -470, -1400), (-1075, 0, -1395), (-1080, 500, -1400), (-1060, 980, -1400)], (150, 96, 84, 90), dark, light, 60, 90)
    floor_ = turned([(0, 246), (165, 246), (170, 254), (165, 262), (0, 262)], bark("#8f6340", "#bd8752"), 60).moved((-1070, 0, -1370))
    walls = turned(smooth([(92, 260), (108, 300), (108, 350), (94, 392)], 24), lambda w, a: blend("#b98a55", "#e2bd80", stripes(w * 26, 0.3)), 78).moved((-1062, 0, -1330))
    roof = turned(smooth([(150, 372), (110, 420), (50, 474), (0, 506)], 30), lambda w, a: blend("#6d5a2c", "#c4a24e", 0.5 + 0.5 * np.sin(w * 2 * np.pi * 40 + a * 30)), 120, lambda w, a: 1 + 0.03 * np.cos(w * 40 * np.pi)).moved((-1062, 0, -1330))
    glass = ball((62, 62, 16), plain("#ffce6a"), 32, 1.0).moved((-1028, 334, -1226), (0, 20, 0))
    rim = tube([(-1028 + 33 * math.cos(a), 334 + 33 * math.sin(a), -1220 - 11 * math.cos(a)) for a in np.linspace(0, 6.4, 40)], 5, plain(PLUM), 12)
    return join([stem, floor_, walls, roof, rim]), glass


def far():
    """Trunks and crowns that go off into the mist."""
    random, parts = np.random.default_rng(12), []
    small = leaf(1, 0.5, rows=4, sides=3)
    for number in range(34):
        deep = random.uniform(1750, 5200)
        right = random.uniform(-0.95, 0.95) * deep + STAND
        if abs(right - STAND - 0.05 * deep) < 0.1 * deep:  # Light comes in here.
            continue
        wide = random.uniform(44, 105)
        lean = random.uniform(-90, 90)
        parts.append(trunk([(right, -520, -deep), (right + lean * 0.3, 300, -deep), (right + lean, 1700, -deep)], (wide * 1.7, wide, wide * 0.8), "#3f4238", "#7a7a5e", 28, 40))
        for _ in range(2):
            up = random.uniform(500, 1500)
            size = np.array([1.0, 0.5, 0.8]) * random.uniform(520, 900)
            parts.append(crown(random.integers(1000), size, 300, 120, DEEP, small, -0.8).moved((right + random.uniform(-260, 260), up, -deep)))
        parts.append(crown(random.integers(1000), (760, 420, 500), 300, 110, DEEP, small, -0.3).moved((right + random.uniform(-300, 300), random.uniform(-420, -120), -deep)))
    return join(parts)


def near():
    """Large leaves, ferns and vines close to the viewer, in the corners."""
    broad, parts = leaf(1, 0.5, 0.3, 0.5, 0.35, 8, 34, 9), []
    for side in (-1, 1):
        parts += [
            tuft(5 + side, 9, 170, GREENS, broad, (0.35, 1.3)).moved((side * 352, 96, -440)),
            tuft(9 + side, 8, 130, FRESH, broad, (0.2, 1.0)).moved((side * 285, 72, -400)),
            fern(14 + side, 10, 130, FRESH).moved((side * 330, 90, -380)),
            crown(18 + side, (330, 150, 150), 260, 44, GREENS, leaf(rows=6, sides=3), -1).moved((side * 372, 560, -420)),
        ]
        for number in range(4):  # Vines with small leaves.
            right, long = side * (238 + number * 34), 70 + 34 * number
            line = smooth([(right, 585, -430), (right + 6 * side, 555 - long * 0.4, -428), (right - 3 * side, 540 - long, -430)], 30)
            parts.append(tube(line, np.linspace(2.2, 0.8, 30), plain("#3c6b34"), 8))
            random = np.random.default_rng(30 + number)
            way = random.uniform(0, 6.28, 30)
            dark, light = shades(random, 30, FRESH)
            parts.append(strewn(leaf(1, 0.6, rows=5, sides=3), line, np.stack([np.sin(way), np.full(30, -0.7), np.cos(way)], 1), np.tile([0.0, 0.6, 1.0], (30, 1)), random.uniform(13, 21, 30), dark, light))
    return join(parts).moved((STAND, 0, 0))


# --- benches ------------------------------------------------------------------------


def bench(spot, right=0, up=0, near=0):
    return -(MIDDLE[1] + spot * APART) + right, MIDDLE[2] + up, near - MIDDLE[0]


def sheet(spot, made, cell, across, foot):
    """Figures in rows of cells, each standing `foot` over its lower edge."""
    rows, out = -(-len(made) // across), []
    for number, one in enumerate(made):
        right = (number % across - (across - 1) / 2) * cell
        up = ((rows - 1) / 2 - number // across) * cell - cell / 2 + foot
        out.append(one.moved(bench(spot, right, up)))
    return join(out)


def frame():
    """A ring of rope and bamboo with leaves, and a lantern at its foot."""
    spin = np.linspace(0, 2 * math.pi, 480)
    path = np.stack([111 * np.sin(spin), 111 * np.cos(spin), np.zeros(480)], 1)
    parts = [tube(path, 7 + 1.4 * np.clip(np.cos(spin * 12) * 8 - 7, 0, 1), lambda w, a: blend("#8f7a2e", "#e0c765", 0.5 + 0.4 * np.sin(w * 6.28) - 0.7 * (np.cos(a * 24 * np.pi) > 0.985)), 40)]
    broad, random = leaf(1, 0.44, 0.15, 0.25, 0.3, 7, 24, 7), np.random.default_rng(2)
    for middle, count in ((215, 9), (142, 9), (322, 6), (38, 6)):
        turn = np.radians(middle + np.linspace(-30, 30, count))
        at = np.stack([111 * np.sin(turn), 111 * np.cos(turn), np.full(count, 6.0)], 1)
        ways = np.stack([np.sin(turn + 0.9 * (-1) ** np.arange(count)), np.cos(turn + 0.9 * (-1) ** np.arange(count)), np.full(count, 0.35)], 1)
        dark, light = shades(random, count, FRESH + GREENS)
        parts.append(strewn(broad, at - ways * 9, ways, np.tile([0, 0, 1.0], (count, 1)), random.uniform(24, 34, count), dark, light))
    for turn in (90, 270):
        a = math.radians(turn)
        parts.append(tube([(111 * math.sin(a) + 9.5 * math.cos(s), 6 * s - 18, 9.5 * math.sin(s * 1.0)) for s in np.linspace(0, 6.28, 90)], 2.2, plain(CORAL), 10))
    along = np.linspace(0, 1, 30)
    paper = turned(np.stack([15 * np.sin(np.pi * (along * 0.86 + 0.07)) ** 0.6, 30 * (along - 0.5)], 1), plain(MARIGOLD), 32, glow=1.0)
    caps = [turned([(0, 0), (7, 0), (7, 4), (0, 4)], plain(PLUM), 20).moved((0, up, 0)) for up in (13, -17)]
    parts.append(join([paper, *caps]).moved((0, -109, 16)))
    return join(parts).moved(bench(0))


# --- into the stage -----------------------------------------------------------------


def parts():
    """{layer: [(shape, how put() takes it)]}"""
    green, wood = {"rough": 0.42, "coat": 0.18}, {"rough": 0.72, "coat": 0.0, "grain": 0.9, "size": 5}
    bowl_, coals = bowl()
    hut, glass = next_tree()
    ground = sweets.land((-3800, 3800), (900, 6500), floor, moss, (300, 220))
    water = sweets.land((-3800, 3800), (900, 6500), lambda x, d: np.full_like(x, -452.0) + 0.018 * np.maximum(d - 1500, 0), lambda x, d, u: np.broadcast_to(sweets.tone("#1a7f86"), (*x.shape, 3)), (30, 40))
    cooks = [cook(*pose) for pose in POSES]
    thieves = [thief(*one) for one in THIEVES]
    return {
        "far": [(ground, {"rough": 0.8, "coat": 0}), (water, {"rough": 0.08, "coat": 0.4}), (far(), green)],
        "hill": [
            (fig(), wood), (deck(), wood), (rails(), wood), (hut, wood), (goods(), {"rough": 0.45, "coat": 0.2}),
            (tent(), {"rough": 0.8, "coat": 0.0, "grain": 0.25, "size": 1.5}), (bowl_, {"rough": 0.5, "coat": 0.15}),
            (coals, {"group": "fire"}), (glass, {"group": "lamp"}), (lanterns()[0], {"group": "lamp", "rough": 0.6}), (greenery(), green),
        ],
        "near": [(near(), green)],
        "cook": [(sheet(1, cooks, COOK_CELL, COOK_ACROSS, COOK_FOOT), {"rough": 0.45, "coat": 0.25})],
        "thief": [(sheet(2, thieves, THIEF_CELL, THIEF_ACROSS, 24), {"group": "eyes", "rough": 0.7, "coat": 0.05})],
        "bush": [(bush().moved(bench(3, 0, -70)), green)],
        "frame": [(frame(), {"group": "lamp", "rough": 0.45, "coat": 0.3})],
    }


DAY = {"sun": ("#fff0c8", 1.0), "sky": ("#cfeee0", 0.8)}
NIGHT = {"moon": ("#a8d4ea", 0.5), "sky": ("#3f7f8c", 0.35), "lamp": ("#ffc777", 1.0), "fire": ("#ff9a4a", 1.0), "eyes": ("#ffffff", 1.0)}
LOOK = {"day": (DAY, [(0, "#8fd0b8"), (1, "#fdf3c0")]), "night": (NIGHT, [(0, "#08272f"), (1, "#2f7470")])}


def build(stage):
    for layer, shapes in parts().items():
        for shape, how in shapes:
            sweets.put(stage, layer, shape, **how)
    stage.sky()
    stage.sun("sun", yaw=-32, pitch=48, soft=2.5, strength=3.4)
    stage.sun("moon", yaw=38, pitch=52, soft=5, strength=2.5)
    for right, up, near_ in lanterns()[1]:
        stage.lamp("lamp", place(right, -near_ - 24, up - 6), 70, 12)
    stage.lamp("lamp", place(375, 800, DECK + 90), 90, 16)
    stage.lamp("lamp", place(-1010, 1190, 330), 120, 20)
    stage.lamp("fire", place(BOWL[0], BOWL[1] - 6, DECK + 62), 170, 14)
    for spot, wide in ((1, 260), (2, 250), (3, 130)):  # The fire bowl stands right of them.
        right, up, near_ = bench(spot, wide * 1.6, 60, 330)
        stage.lamp("fire", place(right, -near_, up), 5200, 60)
