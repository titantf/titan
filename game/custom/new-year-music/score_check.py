"""Checks the written music before a single sample is loaded: ranges, harmony, the tune, and what hands can play.

    python3 score_check.py        prints what it looked at and ends with 1 when something is wrong
"""
import sys

from harmony import CHART, allowed, chord_at, chords
from notation import midi
from score import CLOCK, END, SECTIONS, parts

# Lowest and highest note of each instrument as real players have it, in concert pitch.
RANGES = {
    "harmon": ("F#3", "Bb5"), "trumpet": ("F#3", "C6"), "trombone": ("E2", "Bb4"), "horn": ("F2", "C5"), "tuba": ("F1", "D4"),
    "tenor": ("Ab2", "E5"), "violins": ("G3", "A6"), "violas": ("C3", "E5"), "cellos": ("C2", "A4"), "basses": ("E1", "G3"),
    "pizz": ("E1", "G3"), "harp": ("C1", "G7"), "glock": ("G5", "C8"), "piano": ("A0", "C8"),
}
NAMES = "C Db D Eb E F Gb G Ab A Bb B".split()
say = lambda p: f"{NAMES[p % 12]}{p // 12 - 1}"


def main():
    wrong, looked = [], 0
    if abs(chords()[-1][1] - END) > 1e-6:
        wrong.append(f"the chords end on beat {chords()[-1][1]}, the song on {END}")
    for part in parts():
        low, high = (midi(x) for x in RANGES[part.instrument])
        notes = sorted(part.notes)
        for n in notes:
            looked += 1
            where = f"{part.name}, beat {n.beat:g}"
            for p in n.pitches:
                if not low <= p <= high:
                    wrong.append(f"{where}: {say(p)} is outside {say(low)} to {say(high)}")
            if list(n.pitches) != sorted(set(n.pitches)):
                wrong.append(f"{where}: a chord is not written from the bottom up")
            if part.instrument == "piano" and len(n.pitches) == 3 and n.pitches[-1] - n.pitches[0] > 13:
                wrong.append(f"{where}: one hand cannot reach this")
            # A note that lasts must belong to every chord it sounds over; short ones may pass through.
            early = 0.5 if n.beat % 1 else 0
            for first, end, name in chords():
                heard = min(n.beat + n.beats, end) - max(n.beat + early, first)
                if heard >= 0.95 and part.instrument != "pizz":  # a walking bass leads into the next chord
                    for p in n.pitches:
                        if p % 12 not in allowed(name)[0]:
                            wrong.append(f"{where}: {say(p)} over {name}")
        for one, two in zip(notes, notes[1:]):
            if part.instrument not in ("piano", "harp", "glock") and one.beat + one.beats > two.beat + 0.01:
                wrong.append(f"{part.name}, beat {two.beat:g}: starts before the last note ends")
        for start, pitches, up in part.tune:
            written = [n.pitches[-1] for n in notes if n.beat >= start - 0.01][: len(pitches)]
            # The last line comes back to its first chord under the tune's own notes, so only its own length is compared.
            for i, name in enumerate(pitches):
                if i >= len(written) or written[i] != midi(name) + up:
                    got = say(written[i]) if i < len(written) else "nothing"
                    wrong.append(f"{part.name}: note {i + 1} of the tune from beat {start} is {got}, not {say(midi(name) + up)}")
    bass = next(p for p in parts() if p.instrument == "pizz")
    for first, _, name in chords():
        for n in bass.notes:
            if abs(n.beat - first) < 0.01 and first >= 33:
                pitches, root = allowed(name)
                if (n.pitches[0] - root) % 12 not in (0, 3, 4, 6, 7, 10):
                    wrong.append(f"the bass plays {say(n.pitches[0])} under {name} on beat {first:g}")
    for name, first, end in SECTIONS:
        print(f"{name:12s} {CLOCK.seconds(first):7.2f} s to {CLOCK.seconds(end):7.2f} s")
    print(f"{looked} notes and chords of {len(parts())} players looked at, {len(CHART.replace('|', ' ').split())} chords, {len(wrong)} wrong")
    for text in wrong:
        print("WRONG", text)
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(main())
