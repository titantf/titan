"""Speaks the lines of episode1.json with Kokoro (README.md): one WAV per line, the
whole episode, and a table of the time each line took."""

import argparse
import hashlib
import json
import multiprocessing
import os
import re
import time
import urllib.request
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import soundfile
import torch
from huggingface_hub import snapshot_download
from kokoro import KModel, KPipeline
from script import place, read_lines, spoken

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
RATE = 24_000
# One line per process, one core per process.
WORKERS = os.cpu_count() or 1

model = None
pipelines = {}


def check_weights(loaded: KModel, file: Path) -> None:
    """Kokoro skips weights that do not fit and then speaks noise: stop instead."""
    for part, saved in torch.load(file, map_location="cpu", weights_only=True).items():
        module = getattr(loaded, part)
        named = {name.removeprefix("module."): value for name, value in saved.items()}
        missing = set(module.load_state_dict(named, strict=False).missing_keys)
        missing &= {name for name, _ in module.named_parameters()}
        # Kokoro's file leaves these out on purpose (AdaIN1d in its istftnet.py):
        # a new InstanceNorm1d has weight 1 and bias 0, which changes nothing.
        for name, layer in module.named_modules():
            if isinstance(layer, torch.nn.InstanceNorm1d):
                missing -= {f"{name}.weight", f"{name}.bias"}
        if missing:
            raise SystemExit(f"{part}: no weights for {sorted(missing)[:5]}")


def load(files: Path, repo: str) -> None:
    """Runs once in every process. The files are on the disk already."""
    global model
    torch.set_num_threads(1)
    weights = files / "kokoro-v1_0.pth"
    model = KModel(
        repo_id=repo, config=str(files / "config.json"), model=str(weights)
    ).eval()
    check_weights(model, weights)
    for language in "ab":
        pipelines[language] = KPipeline(language, repo_id=repo, model=model)
        # Without it, a word that is not in the dictionary would be left out.
        if pipelines[language].g2p.fallback is None:
            raise SystemExit("espeak-ng did not load")


def speak(name: str, text: str, voice: str, file: Path) -> tuple:
    """A voice's first letter is its language: a = American, b = British."""
    began = time.perf_counter()
    parts = list(pipelines[file.name[0]](text, voice=str(file)))
    sound = np.concatenate([part.audio.numpy() for part in parts])
    took = time.perf_counter() - began
    if len(sound) < RATE // 4 or np.abs(sound).max() < 0.01:
        raise SystemExit(f"{name}: {voice} gave no sound")
    return name, sound, took, " ".join(part.phonemes for part in parts)


def main() -> None:
    args = argparse.ArgumentParser()
    args.add_argument("--out", type=Path, required=True)
    out = args.parse_args().out
    (out / "lines").mkdir(parents=True, exist_ok=True)

    episode = json.loads((HERE / "episode1.json").read_text(encoding="utf-8"))
    source, voices = episode["source"], episode["voices"]
    with urllib.request.urlopen(source["url"], timeout=30) as answer:
        raw = answer.read()
    if hashlib.sha256(raw).hexdigest() != source["sha256"]:
        raise SystemExit("the episode file is not the one this was written for")
    timing = (REPO / episode["timing"]).read_text(encoding="utf-8")
    lines = read_lines(raw.decode("utf-8-sig"), timing, list(voices))
    order = [name for scene in episode["scenes"] for name in scene]
    if len(lines) != source["lines"] or sorted(order) != sorted(lines):
        raise SystemExit(f"{len(lines)} spoken lines, {len(order)} in the scenes")

    repo = episode["model"]["repo"]
    files = Path(
        snapshot_download(
            repo,
            revision=episode["model"]["revision"],
            allow_patterns=[
                "config.json",
                "kokoro-v1_0.pth",
                *(f"voices/{voice}.pt" for voice in voices.values()),
            ],
        )
    )

    began = time.perf_counter()
    jobs = []
    with ProcessPoolExecutor(
        WORKERS, multiprocessing.get_context("spawn"), load, (files, repo)
    ) as pool:
        # The longest first, so that no process is left with one at the end.
        for line in sorted(lines.values(), key=lambda line: -len(line.text)):
            voice = voices[line.speaker]
            text = spoken(line.text, episode["say"])
            file = files / "voices" / f"{voice}.pt"
            jobs.append(pool.submit(speak, line.name, text, voice, file))
        done = {name: rest for name, *rest in (job.result() for job in jobs)}
    wall = time.perf_counter() - began

    seconds = {name: len(sound) / RATE for name, (sound, *_) in done.items()}
    scenes = [[lines[name] for name in scene] for scene in episode["scenes"]]
    placed = place(scenes, seconds)
    length = max(placed[name].start + seconds[name] for name in order)
    whole = np.zeros(round(length * RATE) + RATE, dtype=np.float32)

    rows = []
    for number, name in enumerate(sorted(order, key=lambda n: placed[n].start), 1):
        line, at = lines[name], placed[name]
        sound, took, phonemes = done[name]
        first = round(at.start * RATE)
        whole[first : first + len(sound)] += sound
        file = f"{number:02d}-{line.speaker.lower()}-{re.sub(r'[^a-z0-9]+', '-', name.lower())}.wav"
        soundfile.write(out / "lines" / file, sound, RATE)
        rows.append(
            f"| {number} | {line.speaker} | {voices[line.speaker]} | {line.text} | {phonemes} "
            f"| {at.start:.1f} | {seconds[name]:.1f} | {took:.1f} | {at.late:.1f} | {at.over:.1f} |"
        )
    soundfile.write(out / "episode1.wav", whole, RATE)

    speech = sum(seconds.values())
    work = sum(took for _, took, _ in done.values())
    (out / "table.md").write_text(
        "\n".join(
            [
                "# Machine Attacks episode 1, spoken by Kokoro",
                "",
                f"- {len(rows)} lines, {speech:.0f} s of speech, {length:.0f} s with the subtitle timing",
                f"- {wall:.0f} s to speak all of it, {WORKERS} lines at a time, loading the model included",
                f"- {work:.0f} s of work on one core each, {work / speech:.2f} s per second of speech",
                "",
                "Late: seconds after its subtitle, because the line before was still spoken.",
                "Over: seconds the speech goes on after its subtitle is gone.",
                "",
                "| # | Class | Voice | Line | Sounds | Starts at (s) | Length (s) | Time to make (s) | Late (s) | Over (s) |",
                "|---|---|---|---|---|---|---|---|---|---|",
                *rows,
                "",
            ]
        ),
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
