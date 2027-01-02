"""The drummer: brushes on the snare under the tune, the ride for the solos and the finish, and the orchestra's drums.

A hit is (beat, what, how hard 0 to 1, beats long). Every bar is written here; the sampler adds the human part.
"""
from notation import midi

A, B, SAX, KEYS, SWING, TAG, END = 33, 65, 97, 129, 161, 193, 209
# Taps of the brush inside a bar, in beats: the jazz "ding, ding-a-ding" on the snare.
TAPS = ((0, 0.30), (1, 0.46), (1.5, 0.26), (2, 0.30), (3, 0.46), (3.5, 0.26))
RIDE = ((0, 0.36), (1, 0.50), (1.5, 0.30), (2, 0.36), (3, 0.50), (3.5, 0.30))
# What the drummer answers with on the snare and the bass drum, bar by bar of an eight bar phrase.
CHAT = {1: ((1.5, "snare", 0.30),), 2: ((3.5, "kick", 0.34),), 3: ((0.5, "snare", 0.28), (2.5, "snare", 0.34)),
        4: ((2.5, "kick", 0.34), (3.5, "snare", 0.38)), 5: ((1.5, "snare", 0.32), (3.5, "kick", 0.32)),
        6: ((2.5, "snare", 0.34),), 7: ((0.5, "kick", 0.34), (1.5, "snare", 0.36), (3.5, "snare", 0.40))}
# The band's hits that the drums play along with: (beat, how hard).
SHOTS = ((B + 12.5, 0.5), (B + 13.5, 0.6), (B + 28.5, 0.5), (B + 29.5, 0.62), (KEYS + 15.5, 0.5), (KEYS + 25.5, 0.6),
         (KEYS + 28.5, 0.6), (KEYS + 29.5, 0.66), (KEYS + 30, 0.7), (SWING + 12.5, 0.7), (SWING + 13.5, 0.74))
# Turns into the next phrase, as triplets and eighths on snare, toms and bass drum.
FILLS = (
    (A - 1, ((0, "snare", 0.4), (1 / 3, "snare", 0.3), (2 / 3, "snare", 0.48))),
    (B - 2, ((0.5, "snare", 0.4), (1, "snare", 0.34), (4 / 3, "snare", 0.4), (5 / 3, "snare", 0.5))),
    (SAX - 2, ((0, "snare", 0.4), (0.5, "tom_low", 0.44), (1, "snare", 0.44), (1.5, "tom_low", 0.5))),
    (KEYS - 2, ((1, "snare", 0.4), (4 / 3, "tom_high", 0.44), (5 / 3, "tom_low", 0.5))),
    (SWING - 2, ((0, "snare", 0.56), (1 / 3, "snare", 0.5), (2 / 3, "tom_high", 0.6), (1, "tom_high", 0.66),
                 (4 / 3, "tom_low", 0.7), (5 / 3, "tom_low", 0.78))),
    (SWING + 14.5, ((0, "snare", 0.6), (0.5, "tom_high", 0.66), (1, "tom_low", 0.72))),
    (TAG - 2, ((0, "snare", 0.56), (0.5, "snare", 0.6), (1, "tom_high", 0.66), (1.5, "tom_low", 0.74))),
)


def kit():
    """Everything the jazz drummer plays."""
    hits = []
    for start, end, where in ((A, SAX, "snare"), (SAX, KEYS, "ride"), (KEYS, SWING, "snare"), (SWING, TAG - 2, "ride")):
        big = 0.16 if start == SWING else 0
        bars = -(-(end - start) // 4)
        for bar in range(bars):
            at = start + 4 * bar
            if where == "snare":  # one sweep of the brush per half bar, one tap pattern on top
                hits += [(at, "stir", 0.5, 2.1), (at + 2, "stir", 0.45, 2.1)]
            pattern = RIDE if where == "ride" else TAPS
            hits += [(at + b, "ride" if where == "ride" else "brush", v + big, 1) for b, v in pattern if at + b < end]
            hits += [(at + b, "hat_foot", 0.42 + big, 1) for b in (1, 3) if at + b < end]
            hits += [(at + b, "kick", (0.16 if b % 2 else 0.22) + big, 1) for b in range(4) if at + b < end]
            if where == "ride":
                hits += [(at + b, what, v + big, 1) for b, what, v in CHAT.get(bar % 8, ()) if at + b < end]
    for beat, force in SHOTS:
        hits += [(beat, "snare", force, 1), (beat, "kick", force, 1)]
    for start, figure in FILLS:
        hits += [(start + b, what, v, 1) for b, what, v in figure]
    for beat, force in ((SAX, 0.4), (SWING, 0.72), (SWING + 13.5, 0.6), (SWING + 16, 0.62), (SWING + 28, 0.66), (TAG, 0.74), (TAG + 12, 0.8)):
        hits += [(beat, "crash", force, 4), (beat, "kick", force, 1)]
    return sorted(hits)


def orchestra():
    """Timpani (with a pitch), cymbals of the orchestra; a swell is placed so that it peaks on its beat."""
    return [
        (17, "timpani", 0.34, 2, midi("C3")), (28, "timpani_roll", 0.46, 4, midi("C3")), (A, "swell_long", 0.5, 1, None),
        (SWING - 2, "timpani_roll", 0.6, 1.9, midi("Eb3")), (SWING, "swell", 0.62, 1, None),
        (SWING, "timpani", 0.66, 2, midi("C3")), (SWING, "clash", 0.6, 4, None), (SWING + 12, "timpani", 0.6, 1, midi("Db3")),
        (SWING + 16, "timpani", 0.62, 2, midi("Eb3")), (SWING + 28, "timpani", 0.66, 1, midi("E3")),
        (SWING + 30, "timpani_roll", 0.6, 1.9, midi("Eb3")), (TAG, "swell", 0.66, 1, None), (TAG, "clash", 0.7, 4, None),
        (TAG, "timpani", 0.74, 2, midi("Eb3")), (TAG + 4, "timpani", 0.62, 2, midi("Bb2")), (TAG + 6, "timpani", 0.62, 2, midi("Eb3")),
        (TAG + 8, "timpani", 0.66, 2, midi("Db3")), (TAG + 10, "timpani_roll", 0.66, 1.9, midi("Eb3")),
        (TAG + 12, "swell", 0.72, 1, None), (TAG + 12, "clash", 0.8, 4, None), (TAG + 12, "timpani", 0.8, 3, midi("Ab2")),
    ]
