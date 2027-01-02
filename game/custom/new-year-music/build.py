"""Turns the stems into the game files and the zip for FastDL, and ends with 1 when a check fails.

    python3 build.py <stems> <out>
"""
import hashlib
import json
import re
import subprocess
import sys
import zipfile
from pathlib import Path

import numpy as np
import soundfile

from checks import clipped, octaves, picture, seam, tune_in_mix
from loudness import RATE, lufs, true_peak
from mix import BALANCE, LOOP, SIZE, balance, finish, glue, section_loudness

NAME = "newyear_auld_lang_syne.mp3"
# folder, item, channels, kbit/s, loudness in LUFS, highest peak in dBFS
FILES = ((78, "Spawn Music", 2, 128, -16.0, -3.5), (22, "Dispenser Music", 1, 80, -14.0, -1.0))
# Upgrade Station Music is heard by one player in one place, like Spawn Music: the same file again in its own folder.
AGAIN = (81, "Upgrade Station Music")
HERE = Path(__file__).parent


def ffmpeg(*words):
    return subprocess.run(["ffmpeg", "-hide_banner", "-y", *map(str, words)], check=True, capture_output=True, text=True).stderr


def mp3(path, channels, rate):
    """Writes sound as an mp3 without tags and gives back what a player decodes from it."""
    def through(x):
        soundfile.write(str(path.with_suffix(".wav")), x, RATE, subtype="FLOAT")
        ffmpeg("-i", path.with_suffix(".wav"), "-map_metadata", -1, "-c:a", "libmp3lame", "-b:a", f"{rate}k", "-ac", channels,
               "-id3v2_version", 0, "-write_id3v1", 0, "-fflags", "+bitexact", "-flags:a", "+bitexact", path)
        back = path.with_suffix(".back.wav")
        ffmpeg("-i", path, "-c:a", "pcm_f32le", back)
        made = soundfile.read(str(back), dtype="float32", always_2d=True)[0]
        for extra in (back, path.with_suffix(".wav")):
            extra.unlink()
        return made
    return through


def main(stems, out):
    out, wrong, rows = Path(out), [], []
    missing = [name for name in BALANCE if not (Path(stems) / f"{name}.wav").is_file()]
    if missing:
        sys.exit(f"::error::stems are missing: {', '.join(missing)}")
    loaded = {name: soundfile.read(str(Path(stems) / f"{name}.wav"), dtype="float32")[0] for name in BALANCE}
    mixed, each, table = balance(loaded)
    sections = list(next(iter(table.values())))
    print("LUFS per section".ljust(18) + "".join(s.rjust(12) for s in sections))
    for name, row in [*table.items(), ("the whole mix", section_loudness(mixed))]:
        print(name.ljust(18) + "".join(f"{row[s]:12.1f}" if row[s] > -60 else "-".rjust(12) for s in sections))
    glued, cut = glue(mixed * np.float32(10 ** ((-16 - lufs(mixed)) / 20)))
    print(f"the compressor takes off up to {-cut:.1f} dB")
    report = {"loop seconds": float(LOOP), "samples": SIZE, "files": {}}
    for folder, item, channels, rate, loudness, peak in FILES:
        path = out / f"sound/Titan2.1/Content/Items/{folder}/{NAME}"
        path.parent.mkdir(parents=True, exist_ok=True)
        sound = glued if channels == 2 else glued.mean(axis=1, keepdims=True)
        _, made, result = finish(sound, loudness, peak, mp3(path, channels, rate))
        step, change, level = seam(made)
        data = path.read_bytes()
        result |= {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(), "samples": len(made), "true peak": round(true_peak(made), 2),
                   "clipped in a row": clipped(made), "seam step": round(step, 2), "seam change dB": round(change, 1), "seam level dB": round(level, 1),
                   "sections": {k: round(v, 1) for k, v in section_loudness(made).items()}, "octaves dB": octaves(made),
                   "ffmpeg": re.findall(r"I:\s+(-[\d.]+) LUFS", ffmpeg("-i", path, "-af", "ebur128", "-f", "null", "-"))[-1]}
        tune = tune_in_mix(made)
        result["tune in the mix (notes, strongest, in the top three)"] = tune
        report["files"][str(path.relative_to(out).as_posix())] = result
        say = lambda text: wrong.append(f"{item}: {text}")
        if not result["reached"]:
            say(f"{result['lufs']} LUFS with a peak of {result['peak']} dBFS is not {loudness} and {peak}")
        if abs(float(result["ffmpeg"]) - result["lufs"]) > 0.3:
            say(f"ffmpeg measures {result['ffmpeg']} LUFS, this tool {result['lufs']}")
        if len(made) != SIZE or not 60 <= LOOP <= 120:
            say(f"{len(made)} samples long, not {SIZE}")
        if result["clipped in a row"] > 1:
            say("clips")
        if step > 1.5:
            say(f"a jump at the loop seam, {step:.1f} times the usual step")
        if level < -55 or abs(change) > 15:
            say(f"a hole at the loop seam: {level:.0f} dB, change {change:.0f} dB")
        if made.shape[1] != channels or data[:3] == b"ID3" or data[-128:-125] == b"TAG":
            say("wrong channels, or it has a tag")
        for where, (notes, _, near) in tune.items():
            if near < 0.6 * notes:
                say(f"the tune is hard to find in the mix: {where}, {near} of {notes} notes")
        rows.append((path.relative_to(out).as_posix(), f"{item}: Auld Lang Syne (Titan New Year 2027)",
                     f"{'stereo' if channels == 2 else 'mono'} 44.1 kHz, {rate} kbps", f"{LOOP:.2f} s", len(data), result["sha256"]))
        if channels == 2:
            second = f"sound/Titan2.1/Content/Items/{AGAIN[0]}/{NAME}"
            (out / second).parent.mkdir(parents=True, exist_ok=True)
            (out / second).write_bytes(data)
            rows.append((second, f"{AGAIN[1]}: Auld Lang Syne (Titan New Year 2027)", *rows[-1][2:]))
            picture(out / "spectrogram.png", made, each)
    credits = (HERE / "CREDITS.md").read_text(encoding="utf-8")
    for row in rows:
        line = "| `{}` | {} | {} | {} | {} | {} |".format(*row)
        credits, found = re.subn(rf"(?m)^\| `{re.escape(row[0])}` \|.*$", line, credits)
        if found != 1:
            wrong.append(f"CREDITS.md has no row for {row[0]}")
    (out / "CREDITS.md").write_text(credits, encoding="utf-8", newline="\n")
    with zipfile.ZipFile(out / "content.zip", "w", zipfile.ZIP_DEFLATED) as zipped:
        for name in ("CREDITS.md", *(row[0] for row in rows)):
            zipped.writestr(zipfile.ZipInfo(name, (2027, 1, 1, 0, 0, 0)), (out / name).read_bytes())
    report["content.zip"] = {"bytes": (out / "content.zip").stat().st_size, "sha256": hashlib.sha256((out / "content.zip").read_bytes()).hexdigest()}
    (out / "report.json").write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps(report, indent=1))
    for text in wrong:
        print(f"::error::{text}")
    return 1 if wrong else 0


if __name__ == "__main__":
    sys.exit(main(*sys.argv[1:]))
