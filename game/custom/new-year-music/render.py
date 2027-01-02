"""Plays the score on the recordings of one group of instruments, one sound file (stem) per section of the orchestra.

    python3 render.py <group> <recordings> <stems>

Ends with 1 when a recording is missing or silent, an instrument's files are named for another octave than they sound
in, a stem is silent where it has notes, or a part that carries the tune is not heard playing the tune's own pitches.
"""
import json
import sys
import zlib
from pathlib import Path

import numpy as np
import soundfile

import drums
from loudness import RATE, blocks, lufs
from notation import level, midi
from pitch import pitch
from sampler import BRASS, LOUD_RANGE, SECTION, TRIM, Instrument, darken, place, play
from samples import GROUPS
from score import CLOCK, END, SECTIONS, parts

BEFORE, AFTER = 0.5, 9.0  # seconds of stem before beat 0 and after the last beat; the mix folds both into the loop
SIZE = int((CLOCK.seconds(END) + BEFORE + AFTER) * RATE)
RINGS = {"harp": 2.4, "glock": 2.5}  # these are never damped, and ring for at least this many seconds
WIDTH = {"piano": 0.8, "harp": 0.6, "pizz": 0.3, "violins": 0.8, "violas": 0.8, "cellos": 0.7, "harmon": 0.35, "tenor": 0.35}
KIT = {"ride": (0.35, 0.6), "hat_foot": (-0.35, 0.4), "crash": (-0.3, 0.8), "tom_low": (0.3, 0.5), "tom_high": (-0.1, 0.5), "kick": (0, 0.2)}
SWUNG = lambda beat: 32 <= beat < 192


class Report:
    def __init__(self):
        self.lines, self.wrong = {}, []


def add(stem, sound, seconds):
    at = int(round((seconds + BEFORE) * RATE))
    if at < 0:
        sound, at = sound[-at:], 0
    sound = sound[: SIZE - at]
    stem[at : at + len(sound)] += sound


def drift(rng):
    """A player's slow wandering around the beat, in milliseconds per beat."""
    steps = rng.normal(0, 1, END + 12)
    walk = np.convolve(steps, np.hanning(9) / np.sqrt(np.sum(np.hanning(9) ** 2)), "same")
    return lambda beat: float(np.interp(beat, np.arange(len(walk)), walk))


def perform(part, instrument, stem):
    rng = np.random.default_rng(zlib.crc32(part.name.encode()))
    wander, notes = drift(rng), sorted(part.notes)
    name, used = part.instrument, []
    held = name in BRASS | SECTION | {"basses", "tenor"}
    slurred = False
    for i, n in enumerate(notes):
        start, end = CLOCK.seconds(n.beat), CLOCK.seconds(n.beat + n.beats)
        after = notes[i + 1] if i + 1 < len(notes) else None
        joins = bool(part.slur and after and abs(after.beat - n.beat - n.beats) < 0.02)
        joins = joins and not set(".\\") & set(n.marks) and not set(".'>*") & set(after.marks)
        length = end - start
        # How far a section may ring into the next note: not through the whole of a quick one.
        room = float(np.clip((CLOCK.seconds(after.beat + after.beats) - CLOCK.seconds(after.beat) - 0.15) / 0.25, 0, 1)) if joins else 1.0
        if "." in n.marks:
            length = min(max(length * 0.5, 0.09), 0.2)
        elif name in RINGS:
            length = max(length, RINGS[name])
        elif joins:
            length += 0.05 * room if name in SECTION | {"basses"} else 0.02
        elif name == "pizz":
            length *= 0.96
        else:
            length *= 0.93
        force = level(part.loud, n.beat)
        force += 0.09 * (">" in n.marks) + 0.03 * ("." in n.marks)
        if SWUNG(n.beat) and name not in SECTION:  # the off-beat is what swings, and the last note before a rest gets a push
            force += 0.035 * (n.beat % 1 > 0.3) + 0.03 * (not joins and n.beats < 1)
        else:
            force += 0.03 * (n.beat % 4 == 1)
        force = float(np.clip(force + rng.normal(0, 0.025), 0.05, 1))
        swell = LOUD_RANGE * (level(part.loud, n.beat + n.beats) - level(part.loud, n.beat))
        style = "short" if "." in n.marks or (length < 0.17 and not slurred) else "middle" if length < 0.75 else "long"
        late = (part.late * (1 if SWUNG(n.beat) else 0.5) + part.loose * (0.55 * rng.normal() + 0.5 * wander(n.beat))) / 1000
        rolled = 0.0
        for k, p in enumerate(n.pitches):
            sound = instrument.choose(style, p, force, rng)
            used.append(sound.file)
            speak = 0.7 * sound.attack
            lead = min(speak, 0.09, 0.35 * length)
            skip, rise, bend = speak - lead, 0.004, 0.0
            if held and style != "short":
                rise = 0.02 if name in SECTION | {"basses"} else 0.008
                if slurred:  # no new attack: in the middle of the sound, and sliding in from the note before
                    skip += 0.06
                    rise, lead = 0.045, lead + 0.02
                    gap = notes[i - 1].pitches[0] - p
                    bend = float(np.clip(gap * 9, -40, 40)) if name != "tenor" else float(np.clip(gap * 14, -60, 60))
            loud = -30 + LOUD_RANGE * force + rng.normal(0, 0.6)
            if name == "piano" and len(n.pitches) > 1:
                loud += 1.5 if k == len(n.pitches) - 1 else -0.8
            fall = {"piano": 0.14, "harp": 0.7, "glock": 0.8, "pizz": 0.07}.get(name, 0.045 + 0.065 * room if name in SECTION | {"basses"} else 0.07)
            if "." in n.marks or (joins and name not in SECTION | {"basses"}):
                fall = 0.05
            out = play(sound, p, length + lead, loud, rng, skip=skip, rise=rise, fall=fall, marks=n.marks, swell=swell,
                       shape="sing" if held and style != "short" else "", bend=bend, name=name)
            if name in BRASS | SECTION:
                out = darken(out, force)
            if name in ("piano", "harp") and len(n.pitches) > 2:
                rolled += rng.uniform(0.001, 0.005) if name == "piano" else 0.02
            pan = part.pan + (np.clip((p - 60) / 60, -0.35, 0.35) if name == "piano" else 0)
            add(stem, place(out, pan, WIDTH.get(name, 0.5)), start + late - lead + rolled)
        slurred = joins
    return used


def hit_all(hits, instrument, stem, who):
    """Drums and cymbals: hits are (beat, what, force, beats, pitch)."""
    rng = np.random.default_rng(zlib.crc32(who.encode()))
    wander, used = drift(rng), []
    for beat, what, force, beats, note in hits:
        start = CLOCK.seconds(beat)
        length = CLOCK.seconds(beat + beats) - start
        force = float(np.clip(force + rng.normal(0, 0.03), 0.04, 1))
        sound = instrument.choose(what, note, force, rng)
        used.append(sound.file)
        late, rise, fall, shape = (4 * rng.normal() + 2 * wander(beat)) / 1000, 0.0, 0.3, ""
        if what == "ride":
            late -= 0.003
        if what.startswith("swell"):  # placed so that its loudest moment is on the beat
            length, start, rise, fall = sound.peak_at + 0.6, start - sound.peak_at, 0.05, 2.5
        elif what == "stir":
            rise, fall, shape = 0.08, 0.12, "stir"
        elif what == "timpani_roll":
            rise, fall, shape = 0.03, 0.15, "roll"
        elif what in ("crash", "clash", "ride", "timpani"):
            length, fall = max(length, 1.2 if what == "ride" else 2.0), 1.4
        else:
            length = 0.5
        loud = -30 + LOUD_RANGE * force + TRIM.get(what, 0) + rng.normal(0, 0.7)
        out = play(sound, note, length, loud, rng, rise=rise, fall=fall, shape=shape, name=what)
        pan, width = KIT.get(what, (0.3 if who == "timpani" else 0.0, 0.5))
        add(stem, place(out, pan, width), start + late)
    return used


def heard_tune(stem, part, report):
    """Finds the pitch of every note of the tune in the finished sound of the part that plays it."""
    notes = sorted(part.notes)
    for start, names, up in part.tune:
        mine = [n for n in notes if n.beat >= start - 0.01][: len(names)]
        off = []
        for n, name in zip(mine, names):
            a, b = CLOCK.seconds(n.beat), CLOCK.seconds(n.beat + n.beats)
            a, b = a + 0.3 * (b - a) + part.late / 1000, b - 0.08 * (b - a)
            found, doubt = pitch(stem[int((a + BEFORE) * RATE) : int((b + BEFORE) * RATE)].mean(axis=1), midi(name) + up)
            off.append((name, round(found - midi(name) - up, 2) if found is not None else None, round(doubt, 2)))
        bad = [o for o in off if o[1] is None or abs(o[1]) > 0.5]
        report.lines[f"tune: {part.name} from beat {start}"] = {
            "notes": len(off), "right": len(off) - len(bad), "worst": max((abs(o[1]) for o in off if o[1] is not None), default=None), "bad": bad}
        if bad or len(off) != len(names):
            report.wrong.append(f"{part.name} from beat {start}: {len(bad)} of {len(names)} notes of the tune are not heard: {bad}")


def main(group, recordings, target):
    Path(target).mkdir(parents=True, exist_ok=True)
    report, stems, played = Report(), {}, {}
    buffer = lambda name: stems.setdefault(name, np.zeros((SIZE, 2), "float32"))
    for name in GROUPS[group]:
        instrument = Instrument(name, recordings)
        tuning = instrument.tuning()
        report.lines[f"tuning: {name}"] = tuning
        for style, t in tuning.items():
            # The set's notes for the timpani are rough; the sampler tunes each of those recordings by its own tone.
            if t["heard"] >= 5 and abs(t["middle"]) > (1 if style.startswith("timpani") else 0.5):
                report.wrong.append(f"{name}, {style}: sounds {t['middle']} semitones from the notes in its file names")
        if name == "kit":
            hits = {"drums": [h + (None,) for h in drums.kit()]}
        elif name == "orchestra":
            every = drums.orchestra()
            hits = {who: [h for h in every if h[1].startswith("timpani") == (who == "timpani")] for who in ("timpani", "cymbals")}
        else:
            hits = {}
        for who, mine in hits.items():
            stem = "drums" if who == "drums" else "percussion"
            used = hit_all(mine, instrument, buffer(stem), who)
            played.setdefault(stem, []).extend(h[0] for h in mine)
            report.lines[f"played: {who}"] = {"hits": len(used), "recordings": len(set(used))}
        for part in (p for p in parts() if p.instrument == name):
            own = np.zeros((SIZE, 2), "float32")
            used = perform(part, instrument, own)
            played.setdefault(part.stem, []).extend(n.beat for n in part.notes)
            twice = sum(a == b for a, b in zip(used, used[1:]))
            report.lines[f"played: {part.name}"] = {"notes": len(used), "recordings": len(set(used)), "same one twice running": twice}
            heard_tune(own, part, report)
            buffer(part.stem)[:] += own
    for name, stem in stems.items():
        each = blocks(stem)
        for section, first, end in SECTIONS:
            if sum(first <= b < end for b in played[name]) > 1:
                a, b = (int((CLOCK.seconds(x) + BEFORE) * 10) for x in (first, end))
                if each[a:b].max() < -60:
                    report.wrong.append(f"{name} is silent in the {section}")
        if not np.isfinite(stem).all():
            report.wrong.append(f"{name} has broken numbers")
        report.lines[f"stem: {name}"] = {"lufs": round(lufs(stem), 1), "peak": round(float(np.abs(stem).max()), 3)}
        soundfile.write(str(Path(target) / f"{name}.wav"), stem, RATE, subtype="FLOAT")
    for key, value in report.lines.items():
        print(f"{key}: {json.dumps(value)}")
    for text in report.wrong:
        print(f"::error::{text}")
    return 1 if report.wrong else 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:]))
