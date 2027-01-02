"""Looks at the finished files as a player's game hears them: length, loudness, clipping, the seam, and the tune."""
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from scipy.signal import spectrogram

from loudness import RATE, blocks, db
from notation import midi
from pitch import hertz_of
from score import CLOCK, SECTIONS, parts


def clipped(x):
    """The longest run of samples that sit at the very top."""
    top = np.abs(x).reshape(len(x), -1).max(axis=1)
    run = best = 0
    for at in np.nonzero(top >= 0.999)[0]:
        run = run + 1 if run and at == last + 1 else 1
        best, last = max(best, run), at
    return best


def seam(x):
    """(step at the seam against the largest usual step near it, loudness change over it in dB, loudness at it in dB)."""
    x = x.reshape(len(x), -1)
    near = np.concatenate([x[-RATE // 2 :], x[: RATE // 2]])
    steps = np.abs(np.diff(near, axis=0)).max(axis=1)
    middle = RATE // 2 - 1
    usual = np.percentile(np.delete(steps, middle), 99.5)
    size = int(0.03 * RATE)
    loud = lambda part: db(np.sqrt(np.mean(part**2)))
    return float(steps[middle] / max(usual, 1e-6)), loud(x[:size]) - loud(x[-size:]), min(loud(x[:size]), loud(x[-size:]))


def tune_in_mix(x):
    """Per place the tune is played: how often its pitch is the strongest of the octave around it, and among the three strongest."""
    mono, out = x.reshape(len(x), -1).mean(axis=1), {}
    for part in parts():
        for start, names, up in part.tune:
            ranks = []
            notes = [n for n in sorted(part.notes) if n.beat >= start - 0.01][: len(names)]
            for n, name in zip(notes, names):
                a, b = CLOCK.seconds(n.beat), CLOCK.seconds(n.beat + n.beats)
                piece = mono[int((a + 0.15 * (b - a)) * RATE) : int(b * RATE)]
                size = 1 << 17
                power = np.abs(np.fft.rfft(piece * np.hanning(len(piece)), size))
                def strong(p):
                    f = hertz_of(p) * np.arange(1, 6) * size / RATE
                    return sum(power[int(k * 0.985) : int(k * 1.015) + 2].max() / h**0.5 for h, k in enumerate(f, 1))
                around = np.array([strong(midi(name) + up + d) for d in range(-5, 7)])
                ranks.append(int(np.sum(around > around[5])))
            out[f"{part.name}, beat {start}"] = (len(ranks), sum(r == 0 for r in ranks), sum(r < 3 for r in ranks))
    return out


def octaves(x):
    """Loudness of each octave band against the whole, in dB, to see mud, holes or glare."""
    power = np.abs(np.fft.rfft(x.reshape(len(x), -1).mean(axis=1))) ** 2
    f = np.fft.rfftfreq(len(x), 1 / RATE)
    return {c: round(float(10 * np.log10(power[(f >= c / 2**0.5) & (f < c * 2**0.5)].sum() / power.sum())), 1)
            for c in (63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000)}


def picture(path, x, stems):
    """A spectrogram of the whole loop with its sections, the loudness of every stem, and the seam from close by."""
    mono = x.reshape(len(x), -1).mean(axis=1)
    fig, (top, middle, low) = plt.subplots(3, 1, figsize=(20, 17), height_ratios=(3, 1.6, 1.2))
    f, t, power = spectrogram(mono, RATE, nperseg=4096, noverlap=3072)
    top.pcolormesh(t, f[3:1800], 10 * np.log10(power[3:1800] + 1e-12), vmin=-100, vmax=-35, cmap="magma", shading="auto", rasterized=True)
    top.set(yscale="log", ylim=(35, 18000), ylabel="Hz", title="Auld Lang Syne, the finished loop")
    for name, first, _ in SECTIONS:
        top.axvline(CLOCK.seconds(first), color="cyan", lw=1)
        top.text(CLOCK.seconds(first) + 0.2, 13500, name, color="cyan")
    grid = np.array([blocks(s)[: int(len(x) / RATE * 10) - 4] for s in stems.values()])
    shown = middle.imshow(grid, aspect="auto", vmin=-50, vmax=-14, cmap="viridis", extent=(0, len(x) / RATE, len(stems), 0), interpolation="nearest")
    middle.set_yticks(np.arange(len(stems)) + 0.5, list(stems))
    middle.set_title("Loudness of every stem (LUFS)")
    fig.colorbar(shown, ax=middle, orientation="horizontal", pad=0.15, aspect=60)
    joined = np.concatenate([mono[-RATE // 20 :], mono[: RATE // 20]])
    low.plot(np.arange(-RATE // 20, RATE // 20)[: len(joined)] / RATE * 1000, joined, lw=0.8)
    low.axvline(0, color="red", lw=0.8)
    low.set(title="The seam: 50 ms before and after", xlabel="ms")
    fig.tight_layout()
    fig.savefig(path, dpi=80)
    plt.close(fig)
