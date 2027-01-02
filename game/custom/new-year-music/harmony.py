"""The chords of the arrangement, the piano's voicings, and which notes each chord allows."""
import re

from notation import STEPS, Note, midi

CHART = """
F6:2 Dm7:2 | Gm7:2 C7:2 | F6:2 F7:2 | Bbmaj7:2 Bdim7:2 | F6:2 Dm7:2 | Gm7:2 C7:2 | Bbmaj7:2 Gm7:1 C7:1 | F6:2 C7sus:1 C7:1 |
F6:2 Dm7:2 | Gm7:2 C7:2 | F6:2 F7:2 | Bbmaj7:2 Bdim7:2 | F6:2 D7alt:2 | Gm7:2 C7:2 | Dm7:2 Gm7:1 C7:1 | F6:3 D7alt:1 |
Am7:2 D7alt:2 | Gm7:2 C7:2 | Cm7:2 F7:2 | Bbmaj7:2 Bdim7:2 | F6:2 D7alt:2 | Gm7:2 C7:2 | Bb6:2 Gm7:1 C7:1 | F6:2 Bb7:2 |
F6:2 Dm7:2 | Gm7:2 C7alt:2 | F6:2 F7:2 | Bb7:2 Bdim7:2 | F6:2 D7alt:2 | Gm7:4 | C7alt:4 | F6:3 D7alt:1 |
Am7:2 D7alt:2 | Gm7:2 C7:2 | Cm7:2 F7:2 | Bbmaj7:2 Bdim7:2 | F6:2 D7alt:2 | Gm7:2 C7:2 | F6:2 Db7:2 | Bbm7:2 Eb7alt:1 Eb7:1 |
Cm7:2 F7alt:2 | Bbm7:2 Eb7:2 | Ebm7:2 Ab7:2 | Dbmaj7:2 Ddim7:2 | Ab6:2 F7alt:2 | Bbm7:2 Eb7:2 | Dbmaj7:2 Bbm7:1 Eb7:1 | Emaj7:2 Eb7sus:2 |
Ab6:2 Fm7:2 | Bbm7:2 Eb7sus:1 Eb7:1 | Dbmaj7:2 Eb7sus:1 Eb7:1 | Ab6:4
"""

# Semitones above the root that may be held: the chord and the tensions that belong to it.
ALLOWED = {
    "6": {0, 2, 4, 6, 7, 9, 11}, "maj7": {0, 2, 4, 6, 7, 9, 11}, "7": {0, 2, 4, 6, 7, 9, 10},
    "7alt": {0, 1, 3, 4, 6, 7, 8, 10}, "7sus": {0, 2, 5, 7, 9, 10}, "m7": {0, 2, 3, 5, 7, 9, 10},
    "dim7": {0, 2, 3, 5, 6, 8, 9, 11},
}
# Two or three middle voices and a colour on top; the bass plays the roots.
VOICINGS = {
    "F6": "A3 C4 D4 G4", "Dm7": "F3 A3 C4 E4", "Gm7": "F3 A3 Bb3 D4", "C7": "E3 A3 Bb3 D4", "F7": "Eb3 G3 A3 D4",
    "Bbmaj7": "D3 F3 A3 C4", "Bb6": "D3 F3 G3 C4", "Bdim7": "D3 F3 Ab3 B3", "D7alt": "F#3 Bb3 C4 F4", "Am7": "G3 B3 C4 E4",
    "Cm7": "Eb3 G3 Bb3 D4", "C7alt": "E3 Ab3 Bb3 Eb4", "Bb7": "D3 G3 Ab3 C4", "Db7": "F3 Bb3 B3 Eb4", "Bbm7": "Ab3 C4 Db4 F4",
    "Eb7alt": "G3 B3 Db4 F#4", "F7alt": "A3 Db4 Eb4 Ab4", "Eb7": "G3 C4 Db4 F4", "Ebm7": "Gb3 Bb3 Db4 F4",
    "Ab7": "Gb3 Bb3 C4 F4", "Dbmaj7": "F3 Ab3 C4 Eb4", "Ddim7": "F3 Ab3 B3 D4", "Ab6": "G3 C4 Eb4 F4",
    "Emaj7": "G#3 B3 D#4 F#4", "Eb7sus": "Ab3 C4 Db4 F4",
}
# Where the piano comps in a bar: (beat in the bar, beats long).
RHYTHMS = {
    "a": ((0, 1.2), (1.5, 0.4)), "b": ((0.5, 0.4), (2.5, 1.2)), "c": ((1.5, 1.0), (3.5, 0.4)),
    "d": ((1, 0.35), (2.5, 0.4)), "e": ((0, 0.4), (1.5, 0.4), (3, 0.5)), "h": ((0, 1.6), (2, 1.6)), "-": (),
}
ROOT = re.compile(r"^([A-G]b?)(.*)$")


def chords():
    """(first beat, beat after the last, name) for the whole song."""
    out, beat = [], 1.0
    for token in CHART.replace("|", " ").split():
        name, beats = token.split(":")
        out.append((beat, beat + float(beats), name))
        beat += float(beats)
    return out


def chord_at(beat):
    return next((name for first, end, name in chords() if first - 1e-6 <= beat < end - 1e-6), None)


def allowed(name):
    root, kind = ROOT.match(name).groups()
    base = STEPS[root[0]] - (len(root) > 1)
    return {(base + step) % 12 for step in ALLOWED[kind]}, base % 12


def comp(start, bars, voices=slice(None)):
    """The piano's chords from bar `start`: one rhythm letter per bar; a chord on an 'and' belongs to the next beat."""
    notes = []
    for i, letter in enumerate(bars.replace(" ", "")):
        for at, beats in RHYTHMS[letter]:
            beat = start + 4 * i + at
            name = chord_at(beat + (0.5 if at % 1 else 0))
            notes.append(Note(beat, beats, tuple(midi(p) for p in VOICINGS[name].split()[voices]), "." if beats < 0.5 else ""))
    return notes
