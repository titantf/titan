"""Loudness after ITU-R BS.1770: K-weighting, 400 ms blocks, and the two gates."""
import numpy as np
from scipy.signal import bilinear, lfilter, resample_poly

RATE = 44100


def _weights(rate):
    # The two filters of the standard, as analog prototypes for any sample rate.
    gain, q, centre = 3.999843853973347, 0.7071752369554196, 1681.974450955533
    k = np.tan(np.pi * centre / rate)
    vh = 10 ** (gain / 20)
    vb = vh**0.4996667741545416
    a0 = 1 + k / q + k * k
    shelf = (np.array([vh + vb * k / q + k * k, 2 * (k * k - vh), vh - vb * k / q + k * k]) / a0,
             np.array([1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]))
    w = 2 * np.pi * 38.13547087602444
    low = bilinear([1, 0, 0], [1, w / 0.5003270373238773, w * w], rate)
    return shelf, low


SHELF, LOW = _weights(RATE)


def weigh(x):
    return lfilter(*LOW, lfilter(*SHELF, x, axis=0), axis=0)


def db(x):
    return 20 * np.log10(max(float(x), 1e-9))


def blocks(x):
    """Loudness of every 400 ms block (100 ms apart) of a stereo or mono sound."""
    y = weigh(x.reshape(len(x), -1))
    total = np.vstack([np.zeros((1, y.shape[1])), np.cumsum(y * y, axis=0)])
    size, hop = int(0.4 * RATE), int(0.1 * RATE)
    starts = np.arange(0, max(len(y) - size, 0) + 1, hop)
    ends = np.minimum(starts + size, len(y))
    return -0.691 + 10 * np.log10(np.maximum(((total[ends] - total[starts]) / size).sum(axis=1), 1e-12))


def lufs(x):
    """Integrated loudness; about -120 for silence."""
    each = blocks(x)
    mean = lambda part: 10 * np.log10(np.mean(10 ** (part / 10)))
    loud = each[each > -70]
    if not len(loud):
        return -120.0
    return float(mean(loud[loud > mean(loud) - 10]))


def true_peak(x):
    return db(np.abs(resample_poly(x, 4, 1, axis=0)).max())
