"""Who lives in Lantern Creek (scenes/lantern_creek.py): the cook, the fruit
thief and the bush it hides in, made from nothing. Each stands on 0 and looks
at the viewer. Also the colours of the camp. #1836."""

import math

import numpy as np

import sweets
from greens import crown, fern, leaf, strewn, tuft
from sweets import ball, blend, join, plain, smooth, stripes, tube, turned

CORAL, MARIGOLD, CREAM, TEAL, PLUM = "#ee6a4d", "#f2ae2e", "#fbeecb", "#1f8f8a", "#5a3350"
WOOD_DARK, ROPE, SKIN, INK = "#7a4d2c", "#c9a66b", "#9c6242", "#2a2430"
GREENS = (("#0f4a38", "#3f9a55"), ("#17603c", "#7dbb4a"), ("#0d4f4a", "#3fa58a"))
FRESH = (("#2a7a34", "#b7d957"), ("#1f7a4c", "#86cf6a"))
DEEP = (("#0b3a34", "#2b7a55"), ("#0d4440", "#2f8a74"))

# --- the cook -----------------------------------------------------------------------

# leg phase, the pan's hand, the spoon's hand (right, up, near), lean, turn, mouth
POSES = (
    (None, (-27, 44, 14), (27, 42, 12), 0, -24, 0.3),  # stands
    (0.0, (-29, 46, 14), (28, 48, 10), 5, -58, 0.3),  # four steps
    (0.25, (-28, 48, 16), (28, 46, 12), 5, -58, 0.3),
    (0.5, (-27, 46, 18), (28, 44, 14), 5, -58, 0.3),
    (0.75, (-28, 48, 16), (28, 46, 12), 5, -58, 0.3),
    (None, (-31, 70, 22), (38, 88, 2), -6, -50, 0.7),  # the spoon is up
    (None, (-15, 76, 32), (8, 80, 38), 7, -50, 1.0),  # it hits the pan
    (None, (-30, 38, 10), (31, 92, 4), -3, -20, 1.0),  # and cheers
)


def cook(legs, pan_hand, spoon_hand, lean, yaw, mouth):
    """A small round cook in a marigold raincoat, with a headscarf, green
    glasses and a pan as large as the head."""
    parts, swing = [], (0, 0) if legs is None else (math.sin(legs * 2 * math.pi), -math.sin(legs * 2 * math.pi))
    lifts = (0, 0) if legs is None else tuple(max(0, math.cos(legs * 2 * math.pi + turn)) for turn in (0, math.pi))
    for side, step, lift in zip((-1, 1), swing, lifts):
        foot = np.array([side * 11, 6 + lift * 6, step * 14])
        parts.append(tube([(side * 10, 30, 0), foot + (0, 5, -1)], 7, plain(PLUM), 16))
        parts.append(ball((17, 14, 26), plain(PLUM), 20).moved(foot + (0, 0, 4)))
        parts.append(ball((18, 5, 27), plain(CREAM), 20).moved(foot + (0, -4.5, 4)))
    coat = turned(smooth([(0, 21), (29, 20), (31, 24), (27, 42), (21, 60), (15, 71), (0, 73)], 50), lambda w, a: blend(MARIGOLD, "#ffcf5e", 0.5 + 0.5 * np.sin(w * 4 * np.pi)), 72, lambda w, a: 1 + 0.045 * np.cos(w * 16 * np.pi) * np.clip(1 - a * 1.5, 0, 1))
    hem = turned([(29.5, 20), (32, 22), (31, 27), (28.5, 27)], plain(CREAM), 72, lambda w, a: 1 + 0.04 * np.cos(w * 16 * np.pi))
    upper = [coat, hem, turned(smooth([(11, 66), (20, 68), (18, 75), (10, 76)], 16), plain(TEAL), 40)]
    upper += [ball((5, 5, 4), plain(PLUM), 12).moved((0, up, out)) for up, out in ((34, 28.5), (45, 25.5), (56, 22))]
    pack = [ball((38, 40, 22), plain(TEAL), 28).moved((0, 50, -27)), tube([(-23, 74, -25), (23, 74, -25)], 7, lambda w, a: blend(CORAL, CREAM, stripes(a * 5, 0.1)), 20), ball((24, 15, 8), plain("#2fb3a6"), 20).moved((0, 42, -38))]
    head = [ball((40, 38, 38), plain(SKIN), 40).moved((0, 90, 2)), ball((10, 9, 10), plain("#b8714b"), 18).moved((0, 87, 22))]
    head += [ball((9, 11, 7), plain(SKIN), 14).moved((side * 20, 89, 2)) for side in (-1, 1)]
    scarf = turned(smooth([(21.4, 93), (22, 99), (18.5, 108), (9, 114.5), (0, 116)], 26), lambda w, a: blend(CORAL, CREAM, (np.sin(w * 2 * np.pi * 9) * np.sin(a * 13) > 0.72) * 0.95), 90).moved((0, 0, 2.5))
    curls = [ball((10, 9, 9), plain("#d9d2d4"), 12).moved((19.5 * math.sin(a), 97 + 1.5 * math.cos(a * 5), 2.5 + 19.5 * math.cos(a))) for a in np.linspace(-1.25, 1.25, 10)]
    knot = [ball((9, 9, 9), plain(CORAL), 14).moved((0, 99, -21)), ball((8, 21, 5), plain(CORAL), 14).moved((-6, 90, -25), (0, 0, 24)), ball((8, 21, 5), plain(CORAL), 14).moved((6, 90, -25), (0, 0, -24))]
    face = []
    for side in (-1, 1):
        face.append(tube([(side * 8.6 + 6.4 * math.cos(a), 92 + 6.4 * math.sin(a), 20.5 - abs(side * 8.6 + 6.4 * math.cos(a)) * 0.17) for a in np.linspace(0, 6.35, 30)], 1.5, plain("#2f9e63"), 8))
        face.append(ball((11, 11, 3), plain("#f4f6ea"), 18).moved((side * 8.6, 92, 18.6), (0, side * 12, 0)))
        face.append(ball((4.6, 5.4, 3), plain(INK), 12).moved((side * 8.2, 92, 20.6)))
        face.append(ball((9, 2.4, 3), plain("#cfc7ca"), 10).moved((side * 8.6, 101 + mouth, 19.6), (0, 0, side * 10)))
    face.append(ball((13, 2.5 + 7 * mouth, 4), plain("#5b2630"), 18).moved((0, 78.5, 18.4)))
    head = join(head + [scarf, *curls, *knot, *face])
    upper += pack + [head]
    for side, hand in ((-1, pan_hand), (1, spoon_hand)):
        shoulder, hand = np.array([side * 17.0, 64, 2]), np.array(hand, float)
        elbow = (shoulder + hand) / 2 + (side * 8, -7, -3)
        arm = smooth([shoulder, elbow, hand], 24)
        upper += [tube(arm, np.linspace(8, 6.6, 24), plain("#eda62a"), 20), ball((15, 15, 15), plain("#eda62a"), 16).moved(shoulder)]
        upper += [ball((14, 13, 14), plain(CORAL), 16).moved(arm[-3]), ball((12, 12, 12), plain(SKIN), 16).moved(hand)]
    pan = join([turned([(0, 0), (17, 0), (19.5, 5), (18.3, 5), (16.4, 1.6), (0, 1.6)], lambda w, a: blend("#4a4a58", "#8d8c9c", a), 40), tube([(0, 2, -18), (0, 5, -40)], 2.4, plain(CORAL), 12)])
    # The pan stands on its edge, its handle in the hand.
    upper.append(pan.moved((0, 0, 40), (0, 0, 0)).moved(np.array(pan_hand, float), (-90, 0, 14)))
    spoon = join([tube([(0, -8, 0), (0, 27, 0)], 2, plain("#d9a566"), 10), ball((11, 15, 5), plain("#e8ba7c"), 16).moved((0, 32, 0))])
    tip = -62 if mouth == 1.0 and lean > 0 else 16
    upper.append(spoon.moved(np.array(spoon_hand, float), (12, 0, tip)))
    return join([join(parts), join(upper).moved((0, 0, 0), (lean, 0, 0))]).moved((0, 0, 0), (0, yaw, 0))


# --- the fruit thief ----------------------------------------------------------------

# The first two of THIEVES look out of the bush, the others run.


def thief(step=None, shock=0.0):
    """A round animal with cream and teal fur, ears like leaves and a long
    ringed tail that holds a fruit. Without a step it sits and looks."""
    parts, random = [], np.random.default_rng(3)
    coat = lambda way, along: blend("#17646b", CREAM, stripes(along * 4 + 0.1 * np.sin(way * 12 * np.pi), 0.14))
    run = step is not None
    swing = math.sin((step or 0) * 2 * math.pi)
    reach = 13 * swing

    def furry(size, paint, at, turn=(0, 0, 0), hairs=520, long=8):
        body = ball(size, paint, 40)
        pick = random.integers(len(body.place), size=hairs)
        out = body.place[pick] / np.array(size) ** 2
        out = out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-9)
        tint = body.colour[pick]
        fur = strewn(leaf(1, 0.42, 0.1, 0.3, rows=4, sides=3), body.place[pick] * 0.97, out + (0, -0.6, -0.35) + random.normal(0, 0.2, (hairs, 3)), out, long * random.uniform(0.7, 1.3, hairs), tint * 0.85, np.minimum(tint * 1.15, 1))
        return join([body, fur]).moved(at, turn)

    if run:  # Stretched out, along its own way (near).
        parts.append(furry((46, 42, 72), lambda w, a: blend("#17646b", CREAM, stripes(w * 5, 0.2)), (0, 42 + 3 * swing, 0), hairs=800))
        for side, front, push in ((-1, 1, reach), (1, 1, -reach), (-1, -1, -reach), (1, -1, reach)):
            top = np.array([side * 13.0, 32, front * 21])
            end = np.array([side * 14.0, 7 + max(0, push) * 0.5, front * 25 + push * 1.7])
            parts.append(tube(smooth([top, (top + end) / 2 + (side * 2, 0, front * 5), end], 14), 6, plain("#17646b"), 14))
            parts.append(ball((13, 9, 17), plain("#7a3b4c"), 16).moved(end + (0, -2, 3)))
        head, tail = np.array([0, 58 + 3 * swing, 38.0]), [(0, 46, -32), (0, 58, -56), (4, 88, -66), (8, 108, -52), (6, 112, -36)]
    else:
        parts.append(furry((58, 62, 50), coat, (0, 31, -8), hairs=700))
        for side in (-1, 1):
            paw = (side * (17 + 10 * shock), 38 + 26 * shock, 20)
            parts.append(tube(smooth([(side * 22, 44, 6), (side * 27, 36 + 14 * shock, 16), paw], 12), 6, plain("#17646b"), 14))
            parts.append(ball((12, 11, 12), plain("#7a3b4c"), 14).moved(paw))
        head, tail = np.array([0, 72 + 4 * shock, 2.0]), [(18, 14, -20), (44, 20, -24), (56, 52, -24), (46, 80, -22), (54, 94, -20)]
    face = [furry((54, 48, 46), plain(CREAM), (0, 0, 0), hairs=520, long=7)]
    for side in (-1, 1):
        ear = strewn(leaf(1, 0.62, 0.1, 0.1, 0.5, rows=12, sides=9), np.array([[side * 17.0, 15, -4]]), np.array([[side * (0.95 - 0.4 * shock), 0.9 + 0.5 * shock, -0.1]]), np.array([[0, 0.2, 1.0]]), [40], sweets.tone("#17646b")[None], sweets.tone("#e98f7c")[None])
        patch = ball((19, 22, 8), plain("#1b5a62"), 20).moved((side * 11.5, 2, 18.5), (0, side * 22, side * 14))
        eye = ball((12.5 + 2 * shock, 13.5 + 3 * shock, 7), plain("#ffc83a"), 24, 1.0).moved((side * 11, 2.5, 21), (0, side * 20, 0))
        pupil = ball((5 - 1.4 * shock, 7.5 - 2 * shock, 3), plain(INK), 14).moved((side * 10.3, 2.5, 24.4))
        face += [ear, patch, eye, pupil]
    face += [ball((9, 7, 7), plain("#7a3b4c"), 16).moved((0, -5, 23.5)), ball((6 + 4 * shock, 1.5 + 7 * shock, 4), plain("#5b2630"), 14).moved((0, -13, 21))]
    parts.append(join(face).moved(head, (-4 if run else 4, 0, 0)))
    line = smooth(tail, 60)
    parts.append(tube(line, 6.5 + 1.5 * np.sin(np.linspace(0, 1, 60) * 16 * np.pi) ** 2, lambda w, a: blend("#17646b", CREAM, stripes(a * 7, 0.1)), 20))
    parts.append(ball((21, 24, 21), lambda w, a: blend(CORAL, MARIGOLD, a), 22).moved(line[-1] + (0, 9, 3)))
    return join(parts).moved((0, 0, 0), (0, -76 if run else 14, 0))


THIEVES = ((None, 0.0), (None, 1.0), (0.0, 0), (0.25, 0), (0.5, 0), (0.75, 0))


def bush():
    """What the thief hides in; its foot is the middle of the lower edge."""
    broad = leaf(1, 0.5, 0.3, 0.5, 0.35, 9, 28, 7)
    parts = [
        crown(3, (132, 92, 70), 420, 27, GREENS, leaf(rows=7, sides=5), -0.55).moved((0, 32, 0)),
        tuft(4, 13, 66, FRESH, broad, (0.3, 1.0)).moved((-34, 4, 14)),
        tuft(6, 13, 62, FRESH, broad, (0.3, 0.9)).moved((36, 4, 14)),
        fern(7, 9, 62, FRESH).moved((0, 6, 26)),
    ]
    flowers = [ball((9, 9, 6), plain(MARIGOLD), 12).moved((x, y, 40)) for x, y in ((-46, 46), (-12, 58), (30, 50), (52, 32))]
    flowers += [ball((8, 13, 3), plain(CORAL), 10).moved((x + 8 * math.sin(a), y + 8 * math.cos(a), 38), (0, 0, math.degrees(a))) for x, y in ((-46, 46), (-12, 58), (30, 50), (52, 32)) for a in np.arange(5) * 1.2566]
    return join(parts + flowers)
