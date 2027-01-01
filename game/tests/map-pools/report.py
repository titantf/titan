#!/usr/bin/env python3
"""The maps of a part and the table of map-pools.sh (titantf/titan#6320).

  report.py list <umc_mapcycle.txt> <part>/<parts> ["<group>, <group>" | "<map> <map>"]    map, title, groups
  report.py report <out dir> [<out dir>...]                                               the table in Markdown
"""
import collections
import os
import random
import re
import sys

NOT_HERE = re.compile(r"(?:Plugin|plugin) \"?(disabled/[\w./ -]+?)(?:\.smx)?\"? failed to load: (.*)")
LOST = re.compile(r"file does not exist|not found|unable to open|could not be found|no such file", re.I)
CONFIG = re.compile(r"\[Map Configs\] (.*)")
BLAME = re.compile(r"Blaming: ([\w./-]+)\.smx")
EXCEPTION = re.compile(r"Exception reported: (.*)")
SAY = re.compile(r"MPP SAY (\w+) state (\d+) waiting (\d) arena (\d) red (\d+)/(\d+) blue (\d+)/(\d+) none (\d+) edicts (\d+) fps (\d+) longest (\d+) ms still (\d+)")


def pools(path):
    """{map: (title, [groups])} of the groups that are not commented out."""
    maps, group, depth, spelled = {}, None, 0, {} # a file name on the server has the capitals of the list
    with open(path, encoding="utf-8") as cycle:
        for line in cycle:
            line = line.split("//")[0].strip()
            if entry := re.match(r'"([^"]+)"\s*(\{.*)?$', line):
                if depth == 1:
                    group = entry[1]
                elif depth == 2 and entry[2]:
                    title = re.search(r'"display"\s*"([^"]+)"', line)
                    name = spelled.setdefault(entry[1].lower(), entry[1])
                    maps.setdefault(name, (title[1] if title else entry[1], []))[1].append(group)
            depth += line.count("{") - line.count("}")
    return maps


def choose(path, part, only):
    maps = pools(path)
    groups = {group for _, names in maps.values() for group in names}
    wanted = {name.strip() for name in only.split(",")}
    if wanted <= groups:
        maps = {name: value for name, value in maps.items() if wanted & set(value[1])}
    elif only:
        if odd := [name for name in only.split() if not re.fullmatch(r"\w[\w.()-]*", name)]:
            sys.exit(f"not a map name: {' '.join(odd)}") # the name is a file name too, and one bad one costs all the logs
        spelled = {name.lower(): name for name in maps} # any capitals will do
        names = [spelled.get(name.lower(), name) for name in only.split()]
        maps = {name: maps.get(name, (name, ["not in the vote"])) for name in names}
    at, parts = map(int, part.split("/"))
    names = sorted(maps, key=str.lower)
    random.Random(6320).shuffle(names)
    names = names[at - 1::parts]
    if not names or at > parts:
        sys.exit("no maps")
    for name in names:
        print(name, maps[name][0], ", ".join(maps[name][1]), sep="\t")


def read(folder, name):
    try:
        with open(os.path.join(folder, name), encoding="utf-8", errors="replace") as file:
            return file.read()
    except FileNotFoundError:
        return ""


def verdict(tries):
    """The worst of what happened, in words, and whether it is a fault."""
    first, last = tries[0][2].split(), tries[-1][2].split()
    broke = [step for step in first if step.startswith(("crash", "hang"))]
    if broke:
        again = [step for step in last if step.startswith(("crash", "hang"))] if len(tries) > 1 else broke
        return f"{'always' if again else 'once'}: {broke[0]}" + (f", then {again[0]}" if again and again != broke else ""), True
    bad = [step for step in last if step.startswith("no")]
    return ", ".join(bad) or "ok", bool(bad)


def report(folders):
    rows, plugins, lost, late = [], collections.defaultdict(set), collections.Counter(), []
    errors, played = collections.defaultdict(lambda: [0, set(), ""]), 0
    for folder in folders:
        titles = {line.split("\t")[0]: line.split("\t") for line in read(folder, "maps.tsv").splitlines()}
        tries = collections.OrderedDict()
        for line in read(folder, "results.tsv").splitlines():
            tries.setdefault(line.split("\t")[0], []).append(line.split("\t"))
        for name, runs in tries.items():
            title, groups = titles[name][1], titles[name][2]
            if runs[0][2] == "not-played":
                late.append(name)
                continue
            played += 1
            text = "\n".join(read(folder, f"{name}-{n}.log") for n in range(1, len(runs) + 1))
            for plugin, why in NOT_HERE.findall(text):
                if LOST.search(why):
                    lost[plugin] += 1
                else:
                    plugins[f"{plugin}: {why.strip()[:140]}"].add(name)
            blamed = BLAME.findall(text)
            for what, plugin in zip(EXCEPTION.findall(text), blamed):
                error = errors[plugin, re.sub(r"index -?\d{3,}", "index N", what)[:120]] # else a random number is a new error every time
                error[0] += 1
                error[1].add(name)
            says = {say[0]: say[1:] for say in SAY.findall(text)}
            play = says.get("play")
            what, bad = verdict(runs)
            if play:
                state, waiting, arena, red, reds, blue, blues, _, edicts, fps, longest, still = map(int, play)
                last = says.get("last", play)
                edicts, longest = max(edicts, int(last[8])), max(longest, int(last[10]))
                measure = f"{red}/{reds} and {blue}/{blues} | {edicts} | {fps} | {longest}"
                if edicts > 1900 or fps < 50 or longest > 1000:
                    bad = True
                if 4 * (red + blue) < reds + blues: # something kills them, over and over
                    what, bad = "few bots alive" if what == "ok" else f"{what}, few bots alive", True
            else:
                measure = "| | | "
            loaded = re.search(r"MPP MAP .* after ([\d.]+) s", text)
            load = float(loaded[1]) if loaded else 0
            if load > 25:
                bad = True
            config = [re.sub(r".*map-cfg/", "", line) for line in CONFIG.findall(text) if "Executing" in line]
            rows.append((not bad, groups, name, title, runs[0][1], what, load, measure, " ".join(dict.fromkeys(config)) or "none"))
    print(f"## Maps of the vote on a test server\n\n{played} maps played, {sum(not row[0] for row in rows)} to look at.\n")
    print("| Map | Groups | After | Result | Loads in s | Alive RED and BLU | Entities | Frames per s | Longest wait in ms | Config |\n|---|---|---|---|---|---|---|---|---|---|")
    for good, groups, name, title, before, what, load, measure, config in sorted(rows):
        if not good:
            print(f"| {name if name == title else f'{title} ({name})'} | {groups} | {before} | {what} | {load:.0f} | {measure} | {config} |")
    if plugins:
        print("\n### Plugins of a mode that did not start\n")
        for what, where in sorted(plugins.items(), key=lambda item: -len(item[1])):
            print(f"- {what} ({len(where)} maps, such as {', '.join(sorted(where)[:3])})")
    if errors:
        print("\n### Script errors\n\n| Plugin | Error | Times | Maps |\n|---|---|---|---|")
        for (plugin, what), (times, where, _) in sorted(errors.items(), key=lambda item: -len(item[1][1])):
            print(f"| {plugin} | {what.replace('|', '/')} | {times} | {len(where)}: {', '.join(sorted(where)[:4])} |")
    if lost:
        print("\n### Not on this server: only the live servers have them\n\n" + ", ".join(f"{name} ({count})" for name, count in sorted(lost.items())))
    if late:
        print(f"\n### No time left for {len(late)} maps\n\n{' '.join(late)}")
    print("\n<details><summary>All maps</summary>\n\n| Map | Groups | Result | Loads in s | Alive | Entities | Frames | Longest | Config |\n|---|---|---|---|---|---|---|---|---|")
    for _, groups, name, title, _, what, load, measure, config in sorted(rows, key=lambda row: (row[1], row[2])):
        print(f"| {name if name == title else f'{title} ({name})'} | {groups} | {what} | {load:.0f} | {measure} | {config} |")
    print("\n</details>")


if __name__ == "__main__":
    if sys.argv[1] == "list":
        choose(sys.argv[2], sys.argv[3], sys.argv[4] if len(sys.argv) > 4 else "")
    else:
        report(sys.argv[2:])
