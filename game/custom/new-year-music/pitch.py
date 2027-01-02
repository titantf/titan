"""Finds the pitch of a sound (YIN: de Cheveigné and Kawahara, 2002), to tune the recordings and to check the tune."""
import numpy as np

RATE = 44100


def note_of(hertz):
    return 69 + 12 * np.log2(hertz / 440)


def hertz_of(note):
    return 440 * 2 ** ((note - 69) / 12)


def drum_tone(x, around, rate=RATE):
    """The main tone of a kettledrum near the note `around`: its overtones are no multiples of it, which misleads YIN."""
    found = []
    for start in (0.15, 1.0, 2.0):
        piece = x[int(start * rate) : int((start + 1.2) * rate)]
        if len(piece) < 0.6 * rate:
            continue
        power = np.abs(np.fft.rfft((piece - piece.mean()) * np.hanning(len(piece)), 1 << 19))
        note = note_of(np.maximum(np.arange(len(power)) * rate / (1 << 19), 1.0))
        found.append(float(note[np.argmax(np.where(np.abs(note - around) < 2.5, power, 0))]))
    return (float(np.median(found)), 0.0) if found else (None, 1.0)


def frame_pitch(x, low, high, rate=RATE):
    """(note, doubt 0 to 1) of one piece of sound, looked for between the frequencies low and high."""
    longest = int(rate / low) + 2
    size = len(x) - longest
    if size < longest // 2 or not np.any(x):
        return None, 1.0
    x = x - x.mean()
    n = 1 << int(np.ceil(np.log2(len(x) + size)))
    cross = np.fft.irfft(np.fft.rfft(x, n) * np.conj(np.fft.rfft(x[:size], n)), n)[:longest]
    power = np.concatenate(([0.0], np.cumsum(x * x)))
    difference = np.maximum(power[size] + power[size : size + longest] - power[:longest] - 2 * cross, 0)
    mean = np.cumsum(difference[1:]) / np.arange(1, longest)
    shape = np.concatenate(([1.0], difference[1:] / np.maximum(mean, 1e-20)))
    first = max(int(rate / high), 2)
    inside = shape[first : longest - 1]
    dips = np.nonzero((inside[1:-1] < 0.18) & (inside[1:-1] <= inside[:-2]) & (inside[1:-1] <= inside[2:]))[0]
    at = first + (dips[0] + 1 if len(dips) else int(np.argmin(inside)))
    a, b, c = shape[at - 1], shape[at], shape[min(at + 1, longest - 1)]
    bend = a - 2 * b + c
    return float(note_of(rate / (at + (0.5 * (a - c) / bend if bend > 0 else 0)))), float(b)


def pitch(x, around, rate=RATE, octaves=1.15):
    """The middle pitch of a sound near the note `around`, and how doubtful it is; None when there is none."""
    low, high = hertz_of(around) / 2**octaves, hertz_of(around) * 2**octaves
    size = min(len(x), int(max(3.2 * rate / low, 0.06 * rate)))
    found = [frame_pitch(x[i : i + size], low, high, rate) for i in np.linspace(0, len(x) - size, 7).astype(int)]
    found = [f for f in found if f[0] is not None]
    if not found:
        return None, 1.0
    sure = [f for f in found if f[1] < 0.35] or found
    return float(np.median([f[0] for f in sure])), float(np.median([f[1] for f in sure]))
