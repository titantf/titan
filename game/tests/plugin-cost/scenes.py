#!/usr/bin/env python3
"""The report of the scenes of game/tests/plugin-cost.sh: scenes.py <dir> <case> <seconds> <source folder>...

Each scene has a folder with one json and one profile for each session, made by cost.py.
"""
import collections
import glob
import json
import os
import re
import statistics as st
import sys

import cost
import longframes


def console(files, pattern):
    found = []
    for file in files:
        found += re.findall(pattern, open(file, errors="replace").read().replace("\r", ""), re.M)
    return found


def scene(folder, sources):
    rows, runs = [], []
    for file in sorted(glob.glob(folder + "/*.json")):
        if file.endswith(".long.json"):
            continue
        rows.append({**json.load(open(file)), "name": os.path.basename(file)[:-5]})
        run = cost.profile(file[:-5] + ".prof")
        if run.get("span"):
            runs.append(run)
    if not rows:
        return
    print(f"\n## {os.path.basename(folder)}\n")
    head = ("frame", "p50", "p95", "p99", "worst", "over", "main", "players", "alive", "deaths", "on", "boss")
    names = ("mean ms", "median", "95%", "99%", "worst", "frames over 15 ms, %", "game thread, %", "fewest players", "alive", "deaths", "game on, %", "boss on the map, %")
    print("| session | " + " | ".join(names) + " |\n|" + " --- |" * (len(names) + 1))
    for row in rows:
        print(f"| {row['name']} | " + " | ".join(f"{row[key]:.{2 if i < 5 else 0 if i > 6 else 1}f}" if key in row else "-" for i, key in enumerate(head)) + " |")
    logs = glob.glob(folder + "/*.log")
    seen = console(logs, r"^PCS map: wave=(\d+) entities=(\d+) shots=(\d+) buildings=(\d+)")
    if seen:
        each = list(zip(*[map(int, one) for one in seen]))
        print("\nOn the map, mean and most: " + ", ".join(f"{what} {st.mean(n):.0f} and {max(n)}" for what, n in zip(("entities", "shots", "buildings"), each[1:])) + f". Waves: {sorted(set(each[0]))}.")
    for log in logs: # the tally of the purchases goes on from second to second
        for line in console([log], r"^PCS orders.*$")[-1:] + console([log], r"^PCS (?:slow order|adds).*$")[:12]:
            print(f"\n- {line[4:]}")
    for line in console(logs[:1], r"^PCS net: .*$"): # of one session: the others say the same
        print(f"\n- {line[9:][:200]}")
    for line in console(logs, r"(?:Freeze: |Start of ).*$")[:10]:
        print(f"\n- {line[:260]}")
    if not runs:
        return

    print("\n| plugin | ms a frame | total ms | worst frame | longest call | in |\n| --- | --- | --- | --- | --- | --- |")
    table = []
    for name in {name for run in runs for name in run["plugins"]}:
        each = [run["plugins"].get(name, {"self": 0, "worst_frame": 0}) for run in runs]
        worst, where = max((f["worst"], key[1]) for run in runs for key, f in run["functions"].items() if key[0] == name)
        table.append((st.mean(p["self"] / run["count"] for p, run in zip(each, runs)), st.mean(p["self"] for p in each), max(p["worst_frame"] for p in each), worst, where, name))
    for frame, total, busy, worst, where, name in sorted(table, reverse=True)[:14]:
        print(f"| {name} | {frame:.3f} | {total:.0f} | {busy:.1f} | {worst:.2f} | {where} |")
    print(f"| **all {len(table)}** | {sum(row[0] for row in table):.3f} | {sum(row[1] for row in table):.0f} | {max(run['frames'].get('100.0', 0) for run in runs):.1f} | | |")

    total = collections.defaultdict(list)
    for run in runs:
        for key, f in run["functions"].items():
            total[key].append({**f, "span": run["span"], "count": run["count"]})
    print("\n| plugin | function | called by | calls a second | mean, us | worst, ms | ms a frame |\n| --- | --- | --- | --- | --- | --- | --- |")
    for key in sorted(total, key=lambda key: -sum(f["self"] / f["count"] for f in total[key]))[:16]:
        some = total[key]
        print(f"| {key[0]} | {key[1]} | {sources.kind(*key)} | {sum(f['calls'] / f['span'] for f in some) / len(runs):.1f} | {1000 * sum(f['self'] for f in some) / max(1, sum(f['calls'] for f in some)):.1f} "
            f"| {max(f['worst'] for f in some):.2f} | {sum(f['self'] / f['count'] for f in some) / len(runs):.4f} |")

    slow = collections.defaultdict(list)
    for run in runs:
        for _, plugin, function, own, _ in run["slow"]:
            slow[plugin, function].append(own)
    print("\n| calls of 1 ms and more | function | called by | how many a session | mean, ms | worst, ms |\n| --- | --- | --- | --- | --- | --- |")
    for key in sorted(slow, key=lambda key: -max(slow[key]))[:16]:
        print(f"| {key[0]} | {key[1]} | {sources.kind(*key)} | {len(slow[key]) / len(runs):.1f} | {st.mean(slow[key]):.2f} | {max(slow[key]):.2f} |")
    print("\n<details><summary>The long frames</summary>")
    longframes.report(folder)
    print("\n</details>")


def main(out, case, window, folders):
    print(f"# Scenes of a server: {case}\n\nEach is measured for {window} s while every call into a plugin is timed, which itself takes some time. Every session is a new server that goes through all scenes.")
    sources = cost.Sources(folders)
    names = list(dict.fromkeys(open(f"{out}/scenes.txt").read().split()))
    for name in names:
        scene(f"{out}/{name}", sources)
    for file, title in (("crashes.txt", "Crashes"), ("trials.txt", "What titan-autoplay says of its trial"), ("skipped.txt", "Not on this server (setup.sh)"), ("errors.txt", "Script errors, all sessions")):
        if os.path.exists(f"{out}/{file}") and os.path.getsize(f"{out}/{file}"):
            print(f"\n<details><summary>{title}</summary>\n\n```\n{open(f'{out}/{file}', errors='replace').read()[:6000]}\n```\n</details>")
    print("\nLimits: only bots play, so the menus, HUD and profiles of players are missing, and of the network traffic all but the sounds, effects and texts, and the machine is a GitHub runner that shares its processor. Not here: Rafmod and the plugins that are only on the servers' own disks.")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:])
