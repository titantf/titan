"""The spoken lines of an episode and when each one starts. Standard library only."""

import re
from dataclasses import dataclass

# Seconds between two scenes, and the shortest pause between two lines.
SCENE_GAP = 1.0
LINE_GAP = 0.15
# What the map file has for a text that the talk timing leaves alone.
MAP_HOLD = 5.0
FADE = 0.25


@dataclass(frozen=True)
class Line:
    name: str
    speaker: str
    text: str
    # Seconds after the start of its scene, and how long it stays on the screen.
    delay: float
    shown: float


@dataclass(frozen=True)
class Placed:
    start: float
    # Seconds later than its subtitle, because the line before was still spoken.
    late: float
    # Seconds the speech goes on after its subtitle is gone.
    over: float


def read_lines(subtitles: str, timing: str, speakers: list[str]) -> dict[str, Line]:
    """Every subtitle that starts with the name of a class, by its name in the map."""
    delays = {
        name: float(delay)
        for name, delay in re.findall(
            r'"old" "(\w+),Display,[^"]*" "delay" "([\d.]+)"', timing
        )
    }
    holds = {
        hammer: float(hold)
        for hammer, hold in re.findall(
            r'"id" "(\d+)"[^}]*"key" "holdtime"[^}]*"new" "([\d.]+)"', timing
        )
    }
    found = {}
    for name, hammer, speaker, text in re.findall(
        r'^\s*"(\w+)_(\d+)"\s+"(\w+): ([^"]+)"', subtitles, re.MULTILINE
    ):
        if speaker in speakers:
            shown = holds.get(hammer, MAP_HOLD) + 2 * FADE
            found[name] = Line(name, speaker, text, delays.get(name, 0.0), shown)
    return found


def spoken(text: str, say: dict[str, str]) -> str:
    """The text as the model gets it: a few words need their sound spelled out."""
    for word, sound in say.items():
        text = re.sub(rf"(?<!\w){re.escape(word)}(?!\w)", lambda _, s=sound: s, text)
    return text


def place(
    scenes: list[list[Line]], seconds: dict[str, float]
) -> dict[str, Placed]:
    """Each line at the time of its subtitle, never over the line before it."""
    placed = {}
    begin = 0.0
    for scene in scenes:
        end = begin - LINE_GAP
        for line in sorted(scene, key=lambda line: line.delay):
            due = begin + line.delay
            start = max(due, end + LINE_GAP)
            end = start + seconds[line.name]
            placed[line.name] = Placed(
                start, start - due, max(0.0, end - due - line.shown)
            )
        begin = end + SCENE_GAP
    return placed
