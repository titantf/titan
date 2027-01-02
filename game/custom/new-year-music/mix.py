"""Balances the stems, puts them in one room, and brings them to the loudness the game files need.

Everything here goes round in a circle: what rings past the end is heard again at the start, and every filter, the room
and the limiter wrap around too, so the loop has no seam to begin with. checks.py still looks for one.
"""
import numpy as np
from scipy.fft import irfft, next_fast_len, rfft
from scipy.ndimage import maximum_filter1d, minimum_filter1d
from scipy.signal import get_window

from loudness import RATE, blocks, db, lufs
from render import BEFORE
from score import CLOCK, END, SECTIONS

LOOP = np.ceil(CLOCK.seconds(END) * 100) / 100  # seconds, in whole hundredths as the item function carries it
SIZE = int(round(LOOP * RATE))
# Per stem: the section its loudness is set in, decibels against the whole song there, the lowest frequency it keeps,
# how much of it goes to the hall and to the small room.
BALANCE = {
    "muted_trumpet": ("verse", -3.0, 160, -14, -12), "sax": ("sax solo", -3.0, 90, -15, -12), "horns": ("opening", -5.0, 70, -8, -30),
    "strings": ("finale", -6.0, 60, -8, -30), "low_strings": ("last line", -10.0, 35, -11, -30), "harp": ("opening", -13.0, 60, -9, -30),
    "tuba": ("last line", -12.0, 35, -12, -30), "percussion": ("last line", -9.0, 35, -9, -30), "bass": ("verse", -8.5, 38, -28, -18),
    "drums": ("verse", -11.5, 35, -20, -13), "trumpets": ("finale", -5.5, 150, -12, -14), "trombones": ("finale", -8.0, 75, -12, -14),
    "piano": ("piano solo", -4.0, 50, -17, -13),
}
# The quiet opening comes up a little and the finish down, so that the loop is even enough beside other game music.
RIDE = {"opening": 1.0, "finale": -1.5, "last line": -3.0}
# In the finish everybody plays: who has the tune (trumpets, violins) comes forward, who goes with it steps back.
STEP = {
    "trumpets": {"finale": 4.0, "last line": 3.0}, "strings": {"opening": 2.0, "finale": 4.0, "last line": 3.5},
    "piano": {"finale": -8.5, "last line": -8.5}, "horns": {"finale": -6.5, "last line": -6.0}, "bass": {"finale": -2.5},
    "trombones": {"finale": -3.5, "last line": -4.0},
}


def spectrum_gain(x, gain):
    """Filters x round the loop with a gain for each frequency."""
    return irfft(rfft(x, axis=0) * gain(np.fft.rfftfreq(len(x), 1 / RATE))[:, None], len(x), axis=0).astype("float32")


def high_pass(x, corner):
    return spectrum_gain(x, lambda f: (f / corner) ** 2 / np.sqrt(1 + (f / corner) ** 4))


def smooth(x, seconds):
    """A running mean with soft edges, round the loop."""
    kernel = np.zeros(len(x))
    size = max(int(seconds * RATE) | 1, 3)
    kernel[:size] = get_window("hann", size, False)
    return irfft(rfft(x) * rfft(np.roll(kernel / kernel.sum(), -(size // 2))), len(x))


def fold(stem):
    """What sounds before beat 0 goes to the end of the loop, what rings past the end to its start."""
    out = np.zeros((SIZE, 2), "float32")
    at = -int(BEFORE * RATE) % SIZE
    for start in range(-at, len(stem), SIZE):
        a, b = max(start, 0), min(start + SIZE, len(stem))
        out[a - start : b - start] += stem[a:b]
    return out


def room(seconds, delay, seed, bright):
    """The answer of a room: early walls, then noise that dies away, the high notes first. Both ears get their own."""
    rng = np.random.default_rng(seed)
    size = int((seconds * 1.3 + delay) * RATE)
    t = np.arange(size) / RATE
    out = np.zeros((size, 2))
    edges = (0, 250, 500, 1000, 2000, 4000, 8000, 22050)
    times = np.array((1.1, 1.08, 1.0, 0.92, 0.78, 0.58, 0.36)) * seconds
    for ear in (0, 1):
        noise = np.fft.rfft(rng.normal(0, 1, size))
        f = np.fft.rfftfreq(size, 1 / RATE)
        for low, high, long in zip(edges, edges[1:], times):
            band = np.fft.irfft(noise * ((f >= low) & (f < high)), size)
            out[:, ear] += band * 10 ** (-3 * t / long) * (bright if high > 4000 else 1)
        out[:, ear] *= np.clip(t / 0.03, 0, 1) ** 0.5
        strong = np.sqrt(np.sum(out[:, ear] ** 2))
        for k in range(9):  # the nearest walls
            out[int(rng.uniform(0.004, 0.06) * RATE), ear] += rng.choice((-1, 1)) * strong * 0.22 * 0.86**k
    wait = int(delay * RATE)
    out = np.concatenate([np.zeros((wait, 2)), out[: size - wait]])
    return (out / np.sqrt(np.sum(out**2, axis=0))).astype("float32")


def convolve(x, answer):
    padded = np.zeros_like(x)
    padded[: len(answer)] = answer
    return irfft(rfft(x, axis=0) * rfft(padded, axis=0), len(x), axis=0).astype("float32")


def section_loudness(x):
    """LUFS of every section, from blocks that lie inside it."""
    each = blocks(np.concatenate([x, x[:RATE]]))
    out = {}
    for name, first, end in SECTIONS:
        part = each[int(CLOCK.seconds(first) * 10) : max(int(CLOCK.seconds(end) * 10) - 4, 1)]
        loud = part[part > max(part.max() - 20, -70)]
        out[name] = float(10 * np.log10(np.mean(10 ** (loud / 10)))) if len(loud) else -120.0
    return out


def ride(stem):
    """One stem's gain over the loop, as a smooth curve through the sections."""
    t = np.arange(SIZE) / RATE
    gain = np.zeros(SIZE)
    for name, first, end in SECTIONS:
        gain[(t >= CLOCK.seconds(first)) & (t < (CLOCK.seconds(end) if end < END else 1e9))] = RIDE.get(name, 0) + STEP.get(stem, {}).get(name, 0)
    return 10 ** (smooth(gain, 0.6) / 20)


def balance(stems):
    """(the mix before the last stage, every stem as loud as it is in it, the loudness table)."""
    hall, small = room(1.9, 0.022, 1799, 0.8), room(0.7, 0.008, 1788, 1.0)
    dry, far, near, table, set_to = np.zeros((SIZE, 2), "float32"), 0, 0, {}, {}
    for name, (section, target, corner, to_hall, to_room) in BALANCE.items():
        x = high_pass(fold(stems[name]), corner)
        gain = -16 + target - section_loudness(x)[section]
        x = x * (10 ** (gain / 20) * ride(name))[:, None].astype("float32")
        set_to[name], table[name] = x, section_loudness(x)
        dry, far, near = dry + x, far + x * 10 ** (to_hall / 20), near + x * 10 ** (to_room / 20)
    wet = high_pass(convolve(far, hall) + convolve(near, small), 110)
    return high_pass(dry + wet, 30), set_to, table


def glue(x, over=-15.0, ratio=1.8):
    """A slow, gentle compressor for the whole band."""
    level = 10 * np.log10(np.maximum(smooth(np.mean(high_pass(x, 120) ** 2, axis=1), 0.12), 1e-9))
    cut = np.maximum(level + 3 - over, 0) * (1 / ratio - 1)
    cut = smooth(cut, 0.25)
    return x * (10 ** (cut / 20))[:, None].astype("float32"), float(cut.min())


def limit(x, ceiling):
    """Keeps every sample under the ceiling: half of the work slowly, the rest just around each peak."""
    for window, share in ((0.09, 0.5), (0.006, 1.0)):
        size = int(window * RATE) | 1
        peak = maximum_filter1d(np.abs(x).max(axis=1), 5, mode="wrap")
        need = np.minimum(1, ceiling / np.maximum(peak, 1e-9)) ** share
        gain = smooth(minimum_filter1d(need, size, mode="wrap"), window * 0.9)
        x = x * gain[:, None].astype("float32")
    return x, db(gain.min())


def finish(x, loudness, ceiling, through):
    """Brings x to a loudness and a peak as they are after `through` (the mp3 there and back); returns what it gave."""
    gain, top, best = loudness - lufs(x), ceiling - 0.4, None
    for _ in range(7):
        y, cut = limit(x * np.float32(10 ** (gain / 20)), 10 ** (top / 20))
        made = through(y)
        loud, peak = lufs(made), db(np.abs(made).max())
        if abs(loud - loudness) < 0.15 and ceiling - 0.35 < peak <= ceiling:
            best = made
            break
        gain += loudness - loud
        top += ceiling - 0.1 - peak
    return y, made, {"lufs": round(loud, 2), "peak": round(peak, 2), "most taken off a peak": round(cut, 1), "reached": best is not None}
