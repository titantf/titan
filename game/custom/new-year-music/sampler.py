"""Plays notes on the recordings: picks a take, tunes it, shapes it, and slurs, scoops or drops as written."""
from pathlib import Path

import numpy as np
import soundfile
from scipy.signal import butter, lfilter

from loudness import RATE, weigh
from pitch import pitch
from samples import INSTRUMENTS, read_name

SECTION = {"violins", "violas", "cellos"}
BRASS = {"trumpet", "trombone", "horn", "tuba", "harmon"}
LOUD_RANGE = 24.0  # decibels between the softest and the loudest playing
# Kinds of drum that are not as loud as a tap on the snare when hit as hard.
TRIM = {"ride": -6, "hat_foot": -8, "kick": -3, "stir": -6, "crash": 1, "timpani_roll": -2, "swell": -3, "swell_long": -3, "clash": 1}


class Sound:
    """One recording: where it starts, how long it takes to speak, how loud and how well in tune it is."""

    def __init__(self, paths, folder, named, layer):
        takes = []
        for path in paths:  # several microphones of one drum hit are added up
            data, self.rate = soundfile.read(str(path), dtype="float32", always_2d=True)
            takes.append(data if data.shape[1] == 2 else np.repeat(data, 2, axis=1))
        data = sum(t[: min(map(len, takes))] for t in takes) / len(takes)
        self.named, self.layer, self.struck, self.file = named, layer, folder.struck, Path(paths[0]).stem
        hop = int(0.005 * self.rate)
        loud = np.sqrt(np.mean(data[: len(data) // hop * hop].reshape(-1, hop * 2) ** 2, axis=1))
        self.silent = float(loud.max()) < 1e-4
        begin = int(np.argmax(loud > loud.max() * (0.05 if folder.struck else 0.03)))
        self.data = data[max(begin - 1, 0) * hop :]
        loud = loud[max(begin - 1, 0) :]
        steady = np.median(loud[30:120]) if len(loud) > 60 else loud.max()
        self.attack = 0.0 if folder.struck else min(float(np.argmax(loud > 0.6 * steady)) * 0.005, 0.25)
        self.peak_at = float(np.argmax(np.convolve(loud, np.ones(20) / 20, "same"))) * 0.005
        # How loud it is: the first third of a second of a struck sound, or the pieces of a held one near its loudest.
        size = int(0.05 * self.rate)
        part = weigh(self.data[: int((0.35 if folder.struck else 2.5) * self.rate)])
        power = np.mean(part[: max(len(part) // size, 1) * size].reshape(-1, min(size, len(part)) * 2) ** 2, axis=1) + 1e-12
        self.level = 10 * np.log10(np.mean(power if folder.struck else power[power > power.max() / 10]))
        self.heard, self.doubt = None, 1.0
        if named is not None or self.file.startswith("Timpani"):
            a = 0.12 if folder.struck else self.attack + 0.1
            tone = self.data[int(a * self.rate) : int((a + 1.0) * self.rate)].mean(axis=1)
            self.heard, self.doubt = pitch(tone, named if named is not None else 46, self.rate)
        self.note = named

    def longer(self, seconds):
        """The data, made longer by going round its steady middle when a note is held past the recording's end."""
        need = int(seconds * self.rate) + 8
        data = self.data
        if len(data) >= need or self.struck:
            return data
        a, b, fade = int(len(data) * 0.35), int(len(data) * 0.8), int(0.25 * self.rate)
        if b - a < 2 * fade:
            return data
        up = np.sin(np.linspace(0, np.pi / 2, fade, dtype="float32"))[:, None]
        out = data[:b]
        while len(out) < need:
            out = np.concatenate([out[:-fade], out[-fade:] * up[::-1] + data[a : a + fade] * up, data[a + fade : b]])
        return out


class Instrument:
    def __init__(self, name, folder):
        self.name, self.styles, self.used = name, {}, {}
        for style, source in INSTRUMENTS[name].items():
            groups = {}
            for path in sorted((Path(folder) / name / style).glob("*.flac")):
                note, layer, take, drum, mic = read_name(source, path.stem + ".wav")
                groups.setdefault((note, drum if note is None else "", layer, take), []).append(path)
            if not groups:
                raise SystemExit(f"::error::no recordings for {name}, {style}")
            sounds = [Sound(paths, source, key[0], key[2]) for key, paths in groups.items()]
            for s in sounds:
                if s.silent:
                    raise SystemExit(f"::error::{name}: {s.file} is silent")
            if name == "orchestra" and style.startswith("timpani"):
                self._name_timpani(sounds)
            self.styles[style] = sounds

    def _name_timpani(self, sounds):
        """The drums' files carry no note: each drum gets the pitch most of its hits are heard at."""
        for drum in {s.file[:8] for s in sounds}:
            mine = [s for s in sounds if s.file[:8] == drum]
            known = getattr(self, "drums", {}).get(drum)
            note = known or round(float(np.median([s.heard for s in mine if s.heard is not None])))
            for s in mine:
                s.note = s.named = note
            self.drums = {**getattr(self, "drums", {}), drum: note}

    def tuning(self):
        """Per style: how far the pitches heard are from the names of the files, in semitones."""
        report = {}
        for style, sounds in self.styles.items():
            off = [s.heard - s.named for s in sounds if s.named is not None and s.heard is not None and s.doubt < 0.35]
            if off:
                report[style] = {"recordings": len(sounds), "heard": len(off), "middle": round(float(np.median(off)), 2),
                                 "worst": round(float(max(off, key=abs)), 2)}
        return report

    def choose(self, style, note, force, rng):
        """A recording for this note: the nearest pitch, the layer for this loudness, and not the take used last."""
        sounds = self.styles.get(style) or self.styles["long"]
        if note is not None:
            near = min(abs(s.note - note) for s in sounds)
            # With one take per note, the neighbour takes turns with it, so a repeated note is not the same recording twice.
            sounds = [s for s in sounds if abs(s.note - note) <= max(near, min(near + 2, 3))]
        layers = sorted({s.layer for s in sounds})
        want = layers[int(np.clip((force + rng.normal(0, 0.03)) * len(layers), 0, len(layers) - 1))]
        sounds = [s for s in sounds if s.layer == want]
        key = (style, note, want)
        last = self.used.get(key, [])
        fresh = [s for s in sounds if s.file not in last[-max(len(sounds) - 1, 0) :]] if len(sounds) > 1 else sounds
        picked = min(fresh, key=lambda s: (abs((s.note or 0) - (note or 0)) if len(last) % 2 == 0 else 0, rng.random()))
        self.used.setdefault(key, []).append(picked.file)
        return picked


def read_at(data, where):
    """The sound at broken positions (cubic, through four points)."""
    i = np.clip(where.astype(np.int64), 1, len(data) - 3)
    f = (where - i).astype("float32")[:, None]
    a, b, c, d = data[i - 1], data[i], data[i + 1], data[i + 2]
    out = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
    out[(where >= len(data) - 3) | (where < 0)] = 0
    return out


def play(sound, note, seconds, decibels, rng, *, skip=0.0, rise=0.003, fall=0.09, marks="", swell=0.0, shape="", bend=0.0, name=""):
    """One note as stereo sound. `swell` is the change in decibels until its end, `bend` a slide in from that many cents."""
    size = int((seconds + fall) * RATE)
    t = np.arange(size) / RATE
    cents = np.full(size, rng.normal(0, 4 if name not in ("piano", "harp", "glock", "pizz") else 1))
    if note is not None and sound.note is not None:
        cents += 100.0 * (note - sound.note)
        # Most of what the recording itself is out of tune goes; a grand piano's stretched octaves stay.
        if sound.heard is not None and sound.doubt < 0.35 and abs(sound.heard - sound.named) < 0.7 and name not in ("piano", "glock", "harp"):
            cents -= 90.0 * (sound.heard - sound.named)
    if bend:
        cents += bend * np.exp(-t / 0.03)
    if "*" in marks:
        cents -= 130 * np.exp(-t / 0.045)
    if name == "harmon" and seconds > 0.55:  # a slow hand vibrato, late in long notes
        cents += 13 * np.clip((t - 0.28) / 0.35, 0, 1) * np.sin(2 * np.pi * 5.2 * t + rng.uniform(0, 6))
    if "\\" in marks:
        cents -= 420 * np.clip((t - seconds + 0.16) / 0.2, 0, 1) ** 1.5
    speed = 2 ** (cents / 1200) * sound.rate / RATE
    where = skip * sound.rate + np.concatenate(([0], np.cumsum(speed[:-1])))
    out = read_at(sound.longer(where[-1] / sound.rate + 0.05), where)
    x = np.clip(t / max(seconds, 0.01), 0, 1)
    gain = np.full(size, decibels - sound.level)
    gain += swell * x
    if "<" in marks:
        gain += np.interp(x, (0, 0.06, 0.25, 1), (0, 0, -9, 1))
    elif shape == "sing":
        gain += np.interp(x, (0, 0.35, 1), (-0.5, 1, -1.5)) if seconds > 0.35 else 0
    elif shape == "roll":
        gain += np.interp(x, (0, 1), (-15, 0))
    elif shape == "stir":
        gain += 20 * np.log10(0.5 + 0.5 * np.sin(np.pi * np.clip(x * 2.1, 0, 2.1)) ** 2)
    env = np.minimum(1, t / rise) if rise else np.ones(size)
    env = np.sin(env * np.pi / 2) * np.cos(np.clip((t - seconds) / fall, 0, 1) * np.pi / 2)
    return out * (10 ** (gain / 20) * env).astype("float32")[:, None]


def darken(x, force):
    """Brass and bows lose their edge when they play softly."""
    b, a = butter(1, min(1100 * 2 ** (4.3 * force), 19000), fs=RATE)
    return (0.35 * x + 0.65 * lfilter(b, a, x, axis=0)).astype("float32")


def place(x, pan, width):
    """Puts a sound in the room's width: level and a trace of delay towards the far ear."""
    mid, side = x.mean(axis=1), (x[:, 0] - x[:, 1]) * 0.5 * width
    angle = (pan + 1) * np.pi / 4
    late = int(abs(pan) * 0.00035 * RATE)
    ears = [np.sqrt(2) * np.cos(angle) * mid + side, np.sqrt(2) * np.sin(angle) * mid - side]
    far = 1 if pan < 0 else 0
    if late:
        ears[far] = np.concatenate([np.zeros(late, ears[far].dtype), ears[far][:-late]])
    return np.stack(ears, axis=1).astype("float32")
