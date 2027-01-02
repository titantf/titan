"""How the score is written down, and when each beat sounds.

One line of music is a text of `pitch:beats` tokens, `|` and line breaks only help the eye:
    "F4:1.5 F4:.5 | r:1 Bb3+D4+F4:1>"      r = rest, + = a chord, C4 = middle C
Marks after the length: . short   > accent   ' tongued (no slur from the note before)   * scooped up to
                        < hit, drop back, grow   \\ falls off at the end
The pickup to the opening is beat 0, so bar n of a part that starts on beat s begins at s + 4 * (n - 1).
"""
import re
from bisect import bisect_right
from typing import NamedTuple

STEPS = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
TOKEN = re.compile(r"^(r|[A-G][#b]?\d(?:\+[A-G][#b]?\d)*):(\d*\.?\d+)([.>'*<\\]*)$")


class Note(NamedTuple):
    beat: float
    beats: float
    pitches: tuple
    marks: str


def midi(name):
    step, sign, octave = re.match(r"^([A-G])([#b]?)(-?\d)$", name).groups()
    return STEPS[step] + {"#": 1, "b": -1, "": 0}[sign] + 12 * (int(octave) + 1)


def line(start, text, length=None):
    """The notes of one line of music; `length` in beats is checked when given."""
    notes, beat = [], float(start)
    for token in text.replace("|", " ").split():
        found = TOKEN.match(token)
        if not found:
            raise ValueError(f"cannot read {token!r}")
        beats = float(found[2])
        if found[1] != "r":
            notes.append(Note(round(beat, 4), beats, tuple(midi(p) for p in found[1].split("+")), found[3]))
        beat += beats
    if length is not None and abs(beat - start - length) > 0.02:
        raise ValueError(f"{beat - start:g} beats, not {length}: {text[:60]}")
    return notes


class Clock:
    """Beats to seconds: tempo points (beat, bpm) joined by straight lines; two points on one beat are a jump."""

    def __init__(self, points, swing):
        self.points, self.swing = points, swing
        self.starts = [0.0]
        for (b0, t0), (b1, t1) in zip(points, points[1:]):
            self.starts.append(self.starts[-1] + self._span(b1 - b0, t0, t1))

    @staticmethod
    def _span(beats, t0, t1):
        # The mean of 60/bpm by Simpson's rule: exact enough (well under a microsecond) for these gentle ramps.
        return beats * 60 * (1 / t0 + 8 / (t0 + t1) + 1 / t1) / 6

    def seconds(self, beat):
        first, last, ratio = self.swing
        if first <= beat < last:
            whole = int(beat + 1e-6)
            part = beat - whole
            # Only eighths (and sixteenths) swing; triplets are written as thirds and stay.
            if min(abs(part - x) for x in (0.25, 0.5, 0.75)) < 0.02:
                beat = whole + (part * 2 * ratio if part <= 0.5 else ratio + (part - 0.5) * 2 * (1 - ratio))
        i = min(max(bisect_right([b for b, _ in self.points], beat) - 1, 0), len(self.points) - 2)
        (b0, t0), (b1, t1) = self.points[i], self.points[i + 1]
        if b1 == b0:
            return self.starts[i + 1]
        x = (beat - b0) / (b1 - b0)
        return self.starts[i] + self._span(beat - b0, t0, t0 + (t1 - t0) * x)


def level(curve, beat):
    """The loudness (0 to 1) a part is played at, from its (beat, loudness) points."""
    before = [p for p in curve if p[0] <= beat]
    after = [p for p in curve if p[0] > beat]
    if not before:
        return after[0][1]
    if not after:
        return before[-1][1]
    (b0, v0), (b1, v1) = before[-1], after[0]
    return v0 + (v1 - v0) * (beat - b0) / (b1 - b0)
