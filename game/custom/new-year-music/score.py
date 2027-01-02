"""Who plays what: every player of the arrangement, with place, loudness and feel, and the tempo of the song."""
from typing import NamedTuple

import score_band as band
import score_finale as finale
import score_opening as opening
from harmony import comp
from notation import Clock, Note
from tune import CHORUS, LAST_LINE, VERSE

# About 80 a minute for the opening, 144 in swing time, and the last line broad again.
CLOCK = Clock(
    [(0, 76), (1, 79), (16, 85), (26, 82), (30, 70), (32, 62), (32, 144), (191, 144), (193, 98), (193, 84), (201, 82), (205, 70), (212, 70)],
    (32, 191, 0.64),
)
END = 209  # the beat the song ends on; the loop starts again with the pickup
SECTIONS = (("opening", 0, 32), ("verse", 32, 64), ("chorus", 64, 95.5), ("sax solo", 95.5, 128), ("piano solo", 128, 160),
            ("finale", 160, 192), ("last line", 192, 209))


class Part(NamedTuple):
    name: str
    stem: str
    instrument: str
    notes: list
    loud: tuple  # (beat, 0 to 1) points, joined by straight lines
    pan: float = 0.0  # -1 left to 1 right
    late: float = 0.0  # milliseconds behind the beat
    loose: float = 8.0  # how far single notes stray, in milliseconds
    slur: bool = False  # notes without a mark run into each other
    tune: tuple = ()  # (first beat, pitches, semitones up) where this part plays the tune


def voice(notes, index):
    """One player's notes out of a section's chords; a chord with fewer notes than players leaves the lowest one out."""
    out = []
    for n in notes:
        if len(n.pitches) > index:
            out.append(n._replace(pitches=(n.pitches[::-1][index],)))
    return out


def parts():
    brass = ((45, 0.42), (64, 0.45), (65, 0.36), (76, 0.36), (77, 0.56), (80, 0.5), (81, 0.36), (92, 0.38), (93, 0.6), (96, 0.6),
             (113, 0.34), (128, 0.38), (141, 0.5), (154, 0.6), (160, 0.78), (161, 0.76), (185, 0.72), (192, 0.8), (205, 0.9))
    strings = ((0, 0.44), (1, 0.46), (15, 0.56), (17, 0.66), (26, 0.78), (32, 0.7), (65, 0.34), (81, 0.42), (96, 0.38), (161, 0.74), (193, 0.84), (205, 0.92))
    horns = ((0, 0.56), (1, 0.6), (13, 0.68), (17, 0.44), (28, 0.54), (161, 0.6), (174, 0.72), (193, 0.68), (205, 0.8))
    both_horns = lambda inner: opening.HORN_TUNE + inner
    out = [
        Part("muted trumpet", "muted_trumpet", "harmon", band.MUTED_TRUMPET, ((32, 0.5), (48, 0.58), (64, 0.55), (78, 0.66), (96, 0.55)),
             -0.08, 16, 9, True, ((32, VERSE, 0), (64, CHORUS, 0))),
        Part("tenor sax", "sax", "tenor", band.TENOR_SAX, ((95, 0.5), (109, 0.7), (117, 0.72), (129, 0.55)), 0.1, 20, 10, True),
        Part("horn 1", "horns", "horn", both_horns(opening.HORN_1) + finale.HORN_1, horns, -0.38, 4, 11, True, ((0, VERSE[:14], -12),)),
        Part("horn 2", "horns", "horn", both_horns(opening.HORN_2) + finale.HORN_2, horns, -0.28, 8, 13, True, ((0, VERSE[:14], -12),)),
        Part("violins 1", "strings", "violins", opening.VIOLINS_1 + band.VIOLINS_1 + finale.VIOLINS_1, strings, -0.55, 0, 12, True,
             ((16, VERSE[14:], 12), (160, CHORUS, 15), (192, LAST_LINE, 15))),
        Part("violins 2", "strings", "violins", opening.VIOLINS_2 + band.VIOLINS_2 + finale.VIOLINS_2, strings, -0.22, 2, 13, True,
             ((16, VERSE[14:], 0),)),
        Part("violas", "strings", "violas", opening.VIOLAS + band.VIOLAS + finale.VIOLAS, strings, 0.2, 3, 13, True),
        Part("cellos", "strings", "cellos", opening.CELLOS + band.CELLOS + finale.CELLOS, strings, 0.45, 2, 12, True),
        Part("basses", "low_strings", "basses", opening.BASSES + finale.BASSES, strings, 0.5, 0, 10, True),
        Part("tuba", "tuba", "tuba", finale.TUBA, ((185, 0.62), (205, 0.84)), 0.3, 4, 9),
        Part("harp", "harp", "harp", opening.HARP + finale.HARP, ((1, 0.4), (28, 0.56), (193, 0.62), (205, 0.8)), -0.5, 0, 9),
        Part("glockenspiel", "percussion", "glock", finale.GLOCK, ((205, 0.5),), -0.3, 0, 6),
        Part("upright bass", "bass", "pizz", band.WALK + finale.WALK, ((33, 0.5), (65, 0.56), (97, 0.6), (129, 0.56), (161, 0.74), (193, 0.8)), 0.0, -3, 5),
    ]
    under = tuple((beat, loud - 0.07 * (beat >= 161)) for beat, loud in brass)  # in the finish the first trumpet leads
    for i, pan in enumerate((0.16, 0.3, 0.44)):
        out.append(Part(f"trumpet {i + 1}", "trumpets", "trumpet", voice(band.TRUMPETS + finale.TRUMPETS, i), under if i else brass, pan, 5 + i, 7, True,
                        ((160, CHORUS, 3), (192, LAST_LINE, 3)) if i == 0 else ()))
        out.append(Part(f"trombone {i + 1}", "trombones", "trombone", voice(band.TROMBONES + finale.TROMBONES, i), brass, pan + 0.16, 7 + i, 7, True))
    left = comp(33, "a b d a  b d e h  a b c e  a d h -") + comp(97, "a d b e  c d a b") + comp(161, "e b e d  e b h h")
    shells = [n._replace(pitches=n.pitches[:3]) for n in comp(129, "a b d e  a b h e")]
    piano = ((33, 0.4), (64, 0.44), (97, 0.44), (128, 0.5), (161, 0.66), (193, 0.78), (205, 0.86))
    out.append(Part("piano chords", "piano", "piano", left + finale.PIANO, piano, 0.0, 6, 6))
    out.append(Part("piano left hand", "piano", "piano", shells, ((129, 0.36), (160, 0.5)), 0.0, 6, 6))
    out.append(Part("piano solo", "piano", "piano", band.PIANO_SOLO, ((128, 0.6), (141, 0.72), (153, 0.66), (161, 0.8)), 0.0, 10, 7))
    return out
