#!/usr/bin/env python3
"""The numbers of game/tests/plugin-cost.sh: measures a running server, and writes the report.

cost.py offset <library> <symbol>...           where the function is in the file, for a uprobe
cost.py measure <pid> <seconds> <json>         processor time of the server
cost.py finish <name> <dir>                    one json for a session, out of its trace, console and profile
cost.py report <dir> <case> <seconds> <source folder>...
cost.py rounds <dir> <seconds>                 the frames in which a round starts, before and after a change
"""
import collections
import glob
import json
import math
import os
import re
import statistics as st
import subprocess
import sys
import time

HZ = os.sysconf("SC_CLK_TCK")
BUDGET = 15.0  # ms: 66.67 frames a second
T95 = [0, 12.71, 4.30, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26]
KINDS = (  # what calls a function, by how the source hands it over
    ("timer", r"CreateTimer\s*\([^;]*?,\s*(\w+)"),
    ("timer", r"CreateDataTimer\s*\([^;]*?,\s*(\w+)"),
    ("next frame", r"RequestFrame\s*\(\s*(\w+)"),
    ("SDKHook", r"SDKHook(?:Ex)?\s*\([^;]*?SDKHook_\w+\s*,\s*(\w+)"),
    ("game event", r"HookEvent(?:Ex)?\s*\(\s*\"?\w+\"?\s*,\s*(\w+)"),
    ("command", r"Reg(?:Console|Admin|Server)Cmd\s*\(\s*\"[^\"]*\"\s*,\s*(\w+)"),
    ("command", r"AddCommandListener\s*\(\s*(\w+)"),
    ("database answer", r"(?:SQL_TQuery\s*\([^,;]*,|\.Query\s*\(|SQL_TConnect\s*\(|Database\.Connect\s*\(|\.Execute\s*\([^,;]*,)\s*(\w+)"),
    ("web answer", r"\.(?:Get|Post|Put|Patch|Delete)\s*\([^;]*?(\w+)\s*[,)]"),
    ("detour or virtual hook", r"(?:DHook\w+|\.HookEntity|\.HookGamerules|\.HookRaw|\.Enable|\.Disable)\s*\([^;]*?(\w+)\s*\)\s*;"),
    ("user message", r"HookUserMessage\s*\([^,;]*,\s*(\w+)"),
    ("cvar change", r"(?:AddChangeHook|HookConVarChange)\s*\([^;]*?(\w+)\s*\)"),
    ("sound hook", r"Add(?:Normal|Ambient)SoundHook\s*\(\s*(\w+)"),
    ("entity output", r"Hook(?:Single)?EntityOutput\s*\([^;]*?,\s*(\w+)\s*(?:,\s*\w+\s*)?\)"),
)


def offset(lib, names):
    symbols = {}
    for more in (["-D"], []):
        for line in subprocess.run(["nm", *more, lib], capture_output=True, text=True).stdout.splitlines():
            part = line.split()
            if len(part) == 3 and part[1] in "tTwW":
                symbols[part[2]] = int(part[0], 16)
    at = next((symbols[name] for name in names if name in symbols), None)
    if at is None:
        sys.exit(f"none of {names} in {lib}")
    for line in subprocess.run(["readelf", "-lW", lib], capture_output=True, text=True).stdout.splitlines():
        part = line.split()
        if part and part[0] == "LOAD":
            where, start, size = int(part[1], 16), int(part[2], 16), int(part[4], 16)
            if start <= at < start + size:
                print(hex(at - start + where))
                return
    sys.exit("no segment has it")


def look(pid):
    stat = open(f"/proc/{pid}/stat").read().rsplit(")", 1)[1].split()
    run, wait = open(f"/proc/{pid}/task/{pid}/schedstat").read().split()[:2]
    cpu = [int(n) for n in open("/proc/stat").readline().split()[1:9]]
    return {"at": time.monotonic(), "cpu": (int(stat[11]) + int(stat[12])) / HZ, "main": int(run) / 1e9, "wait": int(wait) / 1e9, "steal": cpu[7], "all": sum(cpu)}


def measure(pid, seconds, out):
    a = look(pid)
    while time.monotonic() < a["at"] + seconds:
        time.sleep(min(5, max(0.01, a["at"] + seconds - time.monotonic())))
        look(pid)
    b = look(pid)
    share = lambda key: 100 * (b[key] - a[key]) / (b["at"] - a["at"])
    json.dump({"cpu": share("cpu"), "main": share("main"), "wait": share("wait"), "steal": 100 * (b["steal"] - a["steal"]) / max(1, b["all"] - a["all"])}, open(out, "w"))


def frames(trace):
    """Time in each traced function between its in and its out."""
    open_at, took, starts, start = {}, collections.defaultdict(list), [], False
    for line in open(trace, errors="replace"):
        found = re.search(r"\s(\d+\.\d+): (\w+)_(in|out):", line)
        if not found:
            start = start or ": round: " in line  # CTFGameRules::RoundRespawn ran in this frame
            continue
        at, name = float(found[1]), found[2]
        if found[3] == "in":
            open_at[name] = at
        elif name in open_at:
            took[name].append((at - open_at.pop(name)) * 1000)
            if name == "frame" and start:
                starts.append(took[name][-1])
                start = False
    ms, result = sorted(took["frame"]), {}
    if len(ms) > 100:
        result = {"frame": st.mean(ms), "p50": ms[len(ms) // 2], "p95": ms[int(len(ms) * 0.95)], "p99": ms[int(len(ms) * 0.99)], "worst": ms[-1],
            "over": 100 * sum(x > BUDGET for x in ms) / len(ms)}
    result["syncs"], result["sync_ms"], result["sync_worst"] = len(took["sync"]), sum(took["sync"]), max(took["sync"], default=0)
    if starts:
        result["starts"] = starts
    return result


def finish(name, out):
    at = f"{out}/{name}"
    data = json.load(open(at + ".json"))
    if os.path.exists(at + ".trace"):
        data.update(frames(at + ".trace"))
        os.remove(at + ".trace")
    text = open(at + ".log", errors="replace").read().replace("\r", "")
    part = text.split("PC mark start", 1)[-1].split("PC mark end", 1)[0]
    seen = [dict((k, int(v)) for k, v in re.findall(r"(\w+)=(\d+)", line)) for line in part.splitlines() if line.startswith("PC state")]
    if seen:
        data["players"] = min(s["red"] + s["blu"] + s["other"] for s in seen)
        data["alive"] = st.mean(s["alive"] for s in seen)
        data["deaths"] = seen[-1].get("deaths", 0) - seen[0].get("deaths", 0)
        data["on"] = 100 * st.mean(s["on"] for s in seen)
        data["boss"] = 100 * st.mean(s["boss"] > 0 for s in seen)
    for key, some in (("warnings", part), ("warnings_all", text)):  # the game's own lines about slow map scripts
        found = [(what, float(ms)) for what, ms in re.findall(r'SCRIPT PERF WARNING --- "([^"\n]*)"[^\d\n]*([\d.]*\d)', some)]
        data[key], data[key + "_worst"] = len(found), max((ms for _, ms in found), default=0)
    json.dump(data, open(at + ".json", "w"), indent=1)


def profile(file):
    data = {"plugins": {}, "functions": {}, "slow": [], "frames": {}, "scripts": [], "noscripts": ""}
    for line in open(file, errors="replace"):
        part = line.rstrip("\n").split("\t")
        if part[0] == "span":
            data["span"], data["count"] = float(part[1]), max(1, int(part[2]))
        elif part[0] == "plugin":
            data["plugins"][part[1]] = dict(zip(("calls", "self", "worst_frame", "busy"), map(float, part[2:])))
        elif part[0] == "function":
            data["functions"][part[1], part[2]] = dict(zip(("calls", "self", "total", "worst", "worst_total"), map(float, part[3:])))
        elif part[0] == "slow":
            data["slow"].append((float(part[1]), part[2], part[3], float(part[4]), float(part[5])))
        elif part[0] == "script":
            data["scripts"].append((*part[1:6], *map(float, part[6:])))
        elif part[0] == "noscripts":
            data["noscripts"] = part[1]
        elif part[0] == "frames":
            data["frames"][part[1]] = float(part[2])
    return data


class Sources:
    """Which kind of call each function is: looked up in the plugin's own source, else in the shared includes."""

    def __init__(self, folders):
        self.found = collections.defaultdict(dict)  # function: {file: kind}
        for folder in folders:
            for file in glob.glob(folder + "/**/*.sp", recursive=True) + glob.glob(folder + "/**/*.inc", recursive=True):
                text = open(file, errors="replace").read()
                for kind, pattern in KINDS:
                    for name in re.findall(pattern, text):
                        self.found[name].setdefault(file, kind)

    def kind(self, plugin, function):
        stem = plugin.rsplit("/", 1)[-1].removesuffix(".smx")
        places = self.found.get(function, {})
        own = [kind for file, kind in places.items() if f"/{stem}/" in file or f"/{stem}." in file]
        shared = [kind for file, kind in places.items() if "/include/" in file]
        if function.startswith("On") and not own:
            return "forward"
        return (own or shared or ["?"])[0]


def spread(values, digits=3):
    return f"{st.mean(values):.{digits}f} ({min(values):.{digits}f} to {max(values):.{digits}f})"


def compare(rows, base, other):
    """Per row of the frame table: both means, and the difference inside each round with its 95% interval."""
    print(f"\n| frame time, ms | {base} | {other} | {other} minus {base} | 95% interval |\n| --- | --- | --- | --- | --- |")
    for key, what in (("frame", "mean"), ("p50", "median"), ("p95", "95th percentile"), ("p99", "99th percentile"), ("over", f"frames over {BUDGET:.0f} ms, %"), ("main", "game thread, % of a core")):
        both = [(a[key], b[key]) for a in rows for b in rows if a["mode"] == base and b["mode"] == other and a["round"] == b["round"] and key in a and key in b]
        if len(both) < 2:
            print(f"| {what} | not measured | | | |")
            continue
        diff = [b - a for a, b in both]
        half = T95[min(len(diff), len(T95)) - 1] * st.stdev(diff) / math.sqrt(len(diff))
        print(f"| {what} | {st.mean(a for a, _ in both):.2f} | {st.mean(b for _, b in both):.2f} | **{st.mean(diff):+.2f}** | {st.mean(diff) - half:+.2f} to {st.mean(diff) + half:+.2f} |")


def scripts(runs, rows, what):
    """The calls into the game's script VM of these sessions, by who made them and what they ran."""
    print(f"\n### Map script calls, {what}\n")
    for reason in {run["noscripts"] for run in runs if run["noscripts"]}:
        print(f"**Not recorded: {reason}.**\n")
    total = collections.defaultdict(lambda: [0, 0.0, 0.0, 0, 0.0, 0, 0.0, ""])
    for run in runs:
        for plugin, function, kind, key, sample, calls, ms, longest, slow, slow_ms, warned, compiled in run["scripts"]:
            one = total[plugin, function, kind, key]
            if longest >= one[2]:
                one[2], one[7] = longest, sample
            one[0], one[1], one[3], one[4], one[5], one[6] = one[0] + calls, one[1] + ms, one[3] + slow, one[4] + slow_ms, one[5] + warned, max(one[6], compiled)
    minutes = sum(run["span"] for run in runs) / 60
    lines = sum(row.get("warnings", 0) for row in rows)
    print(f"{sum(one[0] for one in total.values()):.0f} calls in {minutes:.1f} minutes, {sum(one[3] for one in total.values()):.0f} of them over 2 ms. The code alone, without compiling it, ran over 2 ms {sum(one[5] for one in total.values()):.0f} times; "
        f"the game wrote {lines} `SCRIPT PERF WARNING` lines in the same time (longest {max((row.get('warnings_worst', 0) for row in rows), default=0):.1f} ms). "
        "Calls that differ only in their numbers are one row, with the code of the longest one. A call that makes another one has its time too.\n")
    print("| plugin | its function | kind | first 120 characters of the code | over 2 ms | their total, ms | longest, ms | all calls | total, ms | longest compile, ms |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
    slow = sorted((key for key in total if total[key][3]), key=lambda key: -total[key][4])
    rest = sorted((key for key in total if not total[key][3]), key=lambda key: -total[key][1])
    for key in slow[:40] + rest[:10]:
        calls, ms, longest, over, over_ms, _, compiled, sample = total[key]
        who = "Attack on Teufort / map" if key[0] == "-" else key[0]
        code = sample.replace("`", "'").replace("|", "\\|")
        print(f"| {who} | {key[1]} | {key[2]} | `{code}` | {over:.0f} | {over_ms:.1f} | {longest:.2f} | {calls:.0f} | {ms:.1f} | {compiled:.2f} |")
    if len(slow) > 40:
        print(f"\n{len(slow) - 40} more rows over 2 ms are only in the .prof files.")


def report(out, case, window, folders):
    rows = []
    for name, mode, number in (line.split() for line in open(f"{out}/order.txt")):
        if os.path.exists(f"{out}/{name}.json"):
            rows.append({**json.load(open(f"{out}/{name}.json")), "name": name, "mode": mode, "round": number})
    timed = {mode: [row for row in rows if row["mode"] == mode and os.path.exists(f"{out}/{row['name']}.prof")] for mode in ("timed", "autoplay")}
    profiles = {mode: [run for run in (profile(f"{out}/{row['name']}.prof") for row in some) if run.get("span")] for mode, some in timed.items()}
    runs = profiles["timed"]
    sources = Sources(folders)
    print(f"## What our plugins cost a server: {case}\n")
    if case == "aot":
        print(f"{len(rows)} sessions, each a new server on cp_badlands with Attack on Teufort and the mission mvm_decoy: {window} s with our plugins, {window} s with them while every call is timed ({len(runs)}), "
            f"and the same while titan-autoplay plays the 10 bots on RED as it plays for AFK players ({len(profiles['autoplay'])}, at most 105 s). Without our plugins cp_badlands is no Mann vs. Machine map, so there is no such session.")
    else:
        print(f"{len(rows)} sessions of {window} s, each a new server: with our plugins, without them, and with them while every call is timed ({len(runs)}).")
        compare(rows, "without", "with")
        print("\nThe difference has everything our plugins cause: their own code, what they make the game do, and the extensions. Without them the game is another one too (no x1000, no Slender Fortress).")
    compare(rows, "with", "timed")
    print("\nThis table is what the timing itself costs.")
    if case == "aot":
        compare(rows, "timed", "autoplay")
    for mode, what in (("timed", "bots only"), ("autoplay", "the bots on RED played by titan-autoplay")):
        if profiles[mode]:
            scripts(profiles[mode], timed[mode], what)

    if runs:
        print("\n### Each plugin\n\nOwn time: without calls it makes into other plugins. Mean of the sessions, and the lowest and highest one. A server frame is 15 ms.\n")
        print("| plugin | ms a frame | calls a frame | worst frame, ms | worst call, ms | in |\n| --- | --- | --- | --- | --- | --- |")
        names = {name for run in runs for name in run["plugins"]}
        table = []
        for name in names:
            each = [run["plugins"].get(name, {"calls": 0, "self": 0, "worst_frame": 0}) for run in runs]
            worst, where = max((f["worst"], key[1]) for run in runs for key, f in run["functions"].items() if key[0] == name)
            table.append(([p["self"] / run["count"] for p, run in zip(each, runs)], st.mean(p["calls"] / run["count"] for p, run in zip(each, runs)), max(p["worst_frame"] for p in each), worst, where, name))
        table.sort(key=lambda row: -st.mean(row[0]))
        for cost, calls, frame, worst, where, name in table:
            print(f"| {name} | {spread(cost)} | {calls:.2f} | {frame:.2f} | {worst:.2f} | {where} |")
        print(f"| **all** | {spread([sum(p['self'] for p in run['plugins'].values()) / run['count'] for run in runs])} | | {max(run['frames'].get('100.0', 0) for run in runs):.2f} | | |")
        print("\nAll plugins in one frame: " + ", ".join(f"{key}% of the frames under {st.mean(run['frames'].get(key, 0) for run in runs):.2f} ms" for key in ("50.0", "95.0", "99.0", "99.9")) + ".")

        total = collections.defaultdict(list)
        for run in runs:
            for key, f in run["functions"].items():
                total[key].append({**f, "span": run["span"], "count": run["count"]})
        rank = sorted(total, key=lambda key: -sum(f["self"] / f["count"] for f in total[key]))
        print("\n### The functions that take most\n\n| plugin | function | called by | calls a second | mean, us | worst, ms | ms a frame |\n| --- | --- | --- | --- | --- | --- | --- |")
        for key in rank[:45]:
            some = total[key]
            print(f"| {key[0]} | {key[1]} | {sources.kind(*key)} | {sum(f['calls'] / f['span'] for f in some) / len(runs):.1f} | {1000 * sum(f['self'] for f in some) / max(1, sum(f['calls'] for f in some)):.1f} "
                f"| {max(f['worst'] for f in some):.2f} | {sum(f['self'] / f['count'] for f in some) / len(runs):.4f} |")
        slow = collections.defaultdict(list)
        for run in runs:
            for _, plugin, function, own, _ in run["slow"]:
                slow[plugin, function].append(own)
        minutes = sum(run["span"] for run in runs) / 60
        print("\n### Calls of 1 ms and more\n\n| plugin | function | called by | times a minute | mean, ms | worst, ms |\n| --- | --- | --- | --- | --- | --- |")
        for key in sorted(slow, key=lambda key: -max(slow[key]))[:35]:
            print(f"| {key[0]} | {key[1]} | {sources.kind(*key)} | {len(slow[key]) / minutes:.2f} | {st.mean(slow[key]):.2f} | {max(slow[key]):.2f} |")

    show = lambda row, key, digits=1: f"{row[key]:.{digits}f}" if key in row else "-"
    print("\n### Sessions\n\nWaits for the disk: a write of the game thread that waits until it is on the disk (fsync), so the whole game stands still.\n")
    head = ("session", "frame ms", "p99 ms", "worst ms", "game thread %", "whole server %", "fewest players", "alive", "deaths", "game on %", "boss on the map %", "waits for the disk", "their ms", "worst", "waited %", "stolen %", "slow script lines", "in the whole session", "worst")
    print("| " + " | ".join(head) + " |\n|" + " --- |" * len(head))
    for r in rows:
        print(f"| {r['name']} | " + " | ".join([show(r, "frame", 2), show(r, "p99", 2), show(r, "worst", 1), show(r, "main"), show(r, "cpu"), show(r, "players", 0), show(r, "alive"), show(r, "deaths", 0), show(r, "on", 0),
            show(r, "boss", 0), show(r, "syncs", 0), show(r, "sync_ms", 1), show(r, "sync_worst", 1), show(r, "wait"), show(r, "steal", 2),
            show(r, "warnings", 0), show(r, "warnings_all", 0), show(r, "warnings_all_worst", 1)]) + " |")
    for file, title in (("crashes.txt", "Crashes"), ("trials.txt", "What titan-autoplay says of its own time"), ("skipped.txt", "Not on this server (setup.sh)"), ("errors.txt", "Script errors, all sessions"), ("requests.txt", "Requests to the stand-in API")):
        if os.path.exists(f"{out}/{file}") and os.path.getsize(f"{out}/{file}"):
            print(f"\n<details><summary>{title}</summary>\n\n```\n{open(f'{out}/{file}', errors='replace').read()[:6000]}\n```\n</details>")
    model = next((line.split(":", 1)[1].strip() for line in open("/proc/cpuinfo") if line.startswith("model name")), "?")
    print(f"\nLimits: only bots play, and much of our code skips bots (menus, HUD, profiles, anti-cheat), so what a player costs is missing. The API is a stand-in on this machine: no content, no profiles. "
        f"The plugins that are only on the servers' own disks (closed or archived) are not here. Time in an extension outside a plugin's function shows only in the first table; the time of a native counts for the function that calls it. "
        f"The machine is a GitHub runner ({model}, {os.cpu_count()} threads) that shares its processor.")
    if len(runs) < 2:
        sys.exit(1)


def rounds(out, window):
    rows = []
    for name, mode, number in (line.split() for line in open(f"{out}/order.txt")):
        if os.path.exists(f"{out}/{name}.json"):
            rows.append({**json.load(open(f"{out}/{name}.json")), "name": name, "mode": mode, "round": number})
    rows = [row for row in rows if row.get("starts")]
    print(f"## The frame in which a Slender Fortress round starts, before and after a change\n\n{len(rows)} sessions of {window} s on one machine, each a new server. No call is timed and nothing is sampled. A server frame is 15 ms, the goal is under 30 ms (#2632).\n")
    if os.path.exists(f"{out}/change.txt"):
        print(f"```\n{open(f'{out}/change.txt').read().strip() or 'no change: both sides are the same code'}\n```\n")
    print("| side | round starts | median, ms | mean, ms | shortest, ms | worst, ms | 30 ms and more |\n| --- | --- | --- | --- | --- | --- | --- |")
    for side in ("before", "after"):
        some = [ms for row in rows if row["mode"] == side for ms in row["starts"]]
        if some:
            print(f"| {side} | {len(some)} | **{st.median(some):.1f}** | {st.mean(some):.1f} | {min(some):.1f} | **{max(some):.1f}** | {sum(ms >= 30 for ms in some)} |")
    both = [(a, b) for a in rows for b in rows if a["mode"] == "before" and b["mode"] == "after" and a["round"] == b["round"]]
    if len(both) > 1:
        print("\n| in each round of two sessions | after minus before, ms | 95% interval |\n| --- | --- | --- |")
        for what, of in (("median round start", lambda row: st.median(row["starts"])), ("worst round start", lambda row: max(row["starts"])), ("mean of all frames", lambda row: row.get("frame", 0))):
            diff = [of(b) - of(a) for a, b in both]
            half = T95[min(len(diff), len(T95)) - 1] * st.stdev(diff) / math.sqrt(len(diff))
            print(f"| {what} | **{st.mean(diff):+.2f}** | {st.mean(diff) - half:+.2f} to {st.mean(diff) + half:+.2f} |")
        print("\nAn interval with 0 in it shows no difference.")
    print("\n| session | each round start, ms | mean frame, ms | fewest players | stolen % |\n| --- | --- | --- | --- | --- |")
    for row in rows:
        print(f"| {row['name']} | {', '.join(f'{ms:.1f}' for ms in row['starts'])} | {row.get('frame', 0):.2f} | {row.get('players', 0)} | {row.get('steal', 0):.2f} |")
    for file in ("crashes.txt", "errors.txt"):
        if os.path.exists(f"{out}/{file}") and os.path.getsize(f"{out}/{file}"):
            print(f"\n<details><summary>{file}</summary>\n\n```\n{open(f'{out}/{file}', errors='replace').read()[:6000]}\n```\n</details>")
    model = next((line.split(":", 1)[1].strip() for line in open("/proc/cpuinfo") if line.startswith("model name")), "?")
    print(f"\nThe machine: {model}. Only bots play.")
    if not both:
        sys.exit("no round of two sessions has round starts on both sides")


if __name__ == "__main__":
    do, args = sys.argv[1], sys.argv[2:]
    if do == "offset":
        offset(args[0], args[1:])
    elif do == "measure":
        measure(int(args[0]), int(args[1]), args[2])
    elif do == "finish":
        finish(*args)
    elif do == "report":
        report(args[0], args[1], args[2], args[3:])
    elif do == "rounds":
        rounds(*args)
