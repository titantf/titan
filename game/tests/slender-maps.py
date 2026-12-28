"""Judges the log lines of slender-maps.sh: slender-maps.py <out dir> maps|special <part> <TF2 version>

Writes a table to the step summary and ends with 1 when a map or a special round has a fault."""
import collections
import os
import pathlib
import re
import sys

out, kind, part, version = pathlib.Path(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4]


def find(lines, pattern):
    for line in lines:
        m = re.fullmatch(pattern, line)
        if m:
            return m.groups()
    return None


def judge(lines):
    """The faults, the notes and what was played."""
    faults, notes, facts = [], [], []
    server = find(lines, r"server (\w+) after (\d+) seconds")
    if server and server[0] != "done":
        faults.append("the server stopped" if server[0] == "stopped" else "no end in time")
    late = find(lines, r"too long: step (\d+), round state (\S+), (\d+) players")
    if late:
        faults.append(f"stands still at step {late[0]}, round state {late[1]}, {late[2]} players")
    if not find(lines, r"players (\d+) after .*"):
        faults.append("no round with players in it")
        return faults, notes, facts
    goal = find(lines, r"goal pages (-?\d+) placed (\d+) escape (\d)")
    odd = find(lines, r"kind (.*)")
    if odd:
        facts += re.findall(r"(\w+) 1", odd[0])
    if goal:
        want, placed, escape = map(int, goal)
        facts.append(f"{placed} pages" + (", exit" if escape else ""))
        if placed < want:
            faults.append(f"only {placed} of {want} pages")
    for where, stuck, count, what in (
        m.groups() for m in (re.fullmatch(r"stuck (\w+) (\d+) of (\d+) ?(.*)", x) for x in lines) if m
    ):
        if int(stuck):
            faults.append(f"{stuck} of {count} players stuck ({where}): {what}")
    for name, *numbers in (
        m.groups() for m in (re.fullmatch(r"movements (\w+) idle (\d+) walk (\d+) run (\d+)", x) for x in lines) if m
    ):
        if "0" in numbers or len(set(numbers)) < 3:
            faults.append(f"{name} has no legs that move: idle, walk and run are {', '.join(numbers)}")
    if "boss none" in lines:
        faults.append("no boss")
    if "boss not on the map, also when put there" in lines:
        faults.append("the boss does not appear")
    boss = find(lines, r"boss \d+ (\S+)")
    if boss:
        facts.append(boss[0])
    own = find(lines, r"own boss (\S+)")
    if own and boss and own[0].lower() != boss[0].lower() and "boxing" not in facts:
        faults.append(f"the map's own boss {own[0]} does not have the first round")
    itself = find(lines, r"boss on the map after (\d+) seconds, by itself (\d)")
    if itself and itself[1] == "0":
        notes.append("the boss did not come by itself in 30 seconds, also with the players at a page")
    moved = find(lines, r"boss moved (\d+) units, with a player next to it (\d)")
    if moved and int(moved[0]) < 100:
        notes.append(f"the boss moved {moved[0]} units, also with a player next to it")
    chosen = find(lines, r"chosen (\d+) after .*")
    if chosen and kind == "special" and chosen[0] != NAME:
        # Double roulette, surprise and vote become another special round.
        if NAME in ("9", "18", "25") and chosen[0] != "0":
            notes.append(f"became special round {chosen[0]}")
        else:
            faults.append(f"special round {chosen[0]} came instead")
    for pattern in (r"over early: .*", r"pages cannot be taken: .*", r"left by the exit \d+, still in \d+"):
        for line in lines:
            if re.fullmatch(pattern, line):
                (notes if line.startswith(("over early", "left")) else faults).append(line)
    exits = find(lines, r"exits (\d+) open (\d+) after (\d+) seconds")
    if exits and kind == "maps":
        if exits[0] == "0":
            faults.append("an escape map without an exit")
        elif exits[1] == "0":
            notes.append("the exit was still shut after 120 seconds")
        elif int(exits[2]) > 2:
            notes.append(f"the exit opened after {exits[2]} seconds")
    if any(x.startswith("no round after 60 seconds") for x in lines):
        notes.append("the first round had to be restarted")
    end = find(lines, r"end: round state (\S+), winner (\d+), escaped (\d+)")
    if goal and int(goal[0]) == 0:
        notes.append("no pages, so its win is not tested")
    elif end and (end[0] != "5" or end[1] != "2"):
        faults.append(f"RED does not win: round state {end[0]}, winner {end[1]}")
    return faults, notes, facts


rows, bad, NAME = [], 0, ""
for file in sorted(out.glob("*.txt")):
    if file.name.endswith((".errors.txt", ".console.txt")):
        continue
    groups = collections.OrderedDict()
    for line in file.read_text(encoding="utf-8", errors="replace").splitlines():
        name, _, text = line.partition(": ")
        groups.setdefault(name, []).append(text)
    errors = collections.Counter(
        re.sub(r"^L [^:]*:\d+:\d+: \[SM\] ", "", x)
        for x in (out / f"{file.stem}.errors.txt").read_text(encoding="utf-8", errors="replace").splitlines()
        if "Exception reported" in x
    )
    server = groups[file.stem][-1]
    if kind == "special":
        first, last = map(int, part.split("-"))
        for number in range(first, last + 1):
            groups.setdefault(f"special_{number}", [])
        if not server.startswith("server done"):
            rows.append((file.stem, [server], [], []))
        groups.pop(file.stem)
    for name, lines in groups.items():
        NAME = name.removeprefix("special_")
        faults, notes, facts = judge(lines)
        rows.append((name, faults, notes, facts))
    for text, count in errors.items():
        rows[-1][1].append(f"{count} times: {text}")
bad = sum(1 for row in rows if row[1])
table = [
    f"**Slender Fortress {'maps' if kind == 'maps' else 'special rounds'}, part {part}** (TF2 {version}): "
    f"{len(rows) - bad} of {len(rows)} without a fault",
    "",
    "| | Fault | Note | Played |",
    "|---|---|---|---|",
]
for name, faults, notes, facts in rows:
    table.append(f"| {name} | {'<br>'.join(faults)} | {'<br>'.join(notes)} | {', '.join(facts)} |".replace("\n", " "))
text = "\n".join(table) + "\n"
print(text)
(out / "summary.md").write_text(text, encoding="utf-8")
if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
        f.write(text)
sys.exit(1 if bad else 0)
