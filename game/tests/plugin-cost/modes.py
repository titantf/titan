#!/usr/bin/env python3
"""The tables of modes-scenes of game/tests/plugin-cost.sh, after those of scenes.py: modes.py <dir>

modes.sh says what is measured, modes.sp writes the PCM lines that are read here.
"""
import collections
import glob
import json
import os
import re
import statistics as st
import sys

import cost

SWITCHES = ("none-to-none", "to-x1000", "to-ff2", "to-slender", "to-zombie", "to-none")
SCENES = ("none-before", "x1000", "ff2", "slender", "zombie", "none-after")
FREEZE = 50.0  # ms: from here a freeze at the change of the map counts
SENT = 1.0  # s: the change is asked for so long after a recording begins
KEPT = {"disabled/tf_econ_data.smx", "disabled/qswf.smx"}  # unload_gamemodes.cfg loads them on every map
TEST = {"plugin-cost.smx", "scenes.smx", "plugin-cost-modes.smx"}
# In plugins/, so always loaded, but for a mode that no map of this case has.
OTHER = {"titan-mvm.smx": "MvM", "titan-mvm-challenges.smx": "MvM", "titan-robotweapons.smx": "MvM", "titan-legends.smx": "MvM", "titan-dodgeball.smx": "Dodgeball",
    "titan-deathrun.smx": "Deathrun", "titan-ware.smx": "WarioWare", "titan-infection.smx": "Infection", "titan-tanks.smx": "Tanks"}


def load(files):
    """(session, log, profile) of each recording."""
    found = []
    for file in sorted(files):
        run = cost.profile(file)
        if run.get("span"):
            log = open(file[:-5] + ".log", errors="replace").read().replace("\r", "")
            found.append((os.path.basename(file)[:3], log, run))
    return found


def recordings(out, scene):
    if scene.startswith("none-"):
        return load(glob.glob(f"{out}/none/*-{scene[5:]}.prof"))
    return load(glob.glob(f"{out}/{scene}/*.prof"))


def header(*names):
    print("\n| " + " | ".join(names) + " |\n|" + " --- |" * len(names))


def switches(out):
    runs = {name: load(glob.glob(f"{out}/switch/s[0-9][0-9]-scenes-{name}.prof")) for name in SWITCHES}
    print("\n# The switches\n\nNobody is on the server after a change: players come back when their own game has loaded the map, some seconds after it is up here. "
        f"A freeze in the old map is one that they see. Counted from {FREEZE:.0f} ms, as the time from one frame to the next, which is 15 ms.")
    header("switch", "session", "new map up after, s", "freezes in the old map, ms", "freezes in the new map, ms (seconds after it is up)", "their sum, ms", "last one, s", "all plugins, ms")
    for name in SWITCHES:
        for session, log, run in runs[name]:
            up = re.search(r"^PCM up \S+ ([\d.]+)", log, re.M)
            still = [(where, float(ms), float(at)) for where, ms, at in re.findall(r"^PCM still (old|new) ([\d.]+) ([\d.]+)", log, re.M) if float(ms) >= FREEZE]
            new = [(ms, at) for where, ms, at in still if where == "new"]
            print(f"| {name} | {session} | {up[1] if up else 'never'} | {', '.join(f'{ms:.0f}' for where, ms, _ in still if where == 'old') or '-'} | {', '.join(f'{ms:.0f} ({at:.1f})' for ms, at in new) or '-'} "
                f"| {sum(ms for ms, _ in new):.0f} | {max((at for _, at in new), default=0):.1f} | {sum(p['self'] for p in run['plugins'].values()):.0f} |")

    print("\n## The longest calls of a switch\n\nThe longest own time of the function in any session, ms.")
    worst = collections.defaultdict(dict)
    for name in SWITCHES:
        for _, _, run in runs[name]:
            for key, function in run["functions"].items():
                if key[0] not in TEST:
                    worst[key][name] = max(worst[key].get(name, 0), function["worst"])
    header("plugin", "function", *SWITCHES)
    for key in sorted(worst, key=lambda key: -max(worst[key].values()))[:25]:
        print(f"| {key[0]} | {key[1]} | " + " | ".join(f"{worst[key][name]:.1f}" if name in worst[key] else "-" for name in SWITCHES) + " |")

    print("\n## Late calls\n\nCalls of 5 ms and more from 10 s after the new map is up: players may be back by then.")
    late = [(name, session, at - SENT - float(up[1]), plugin, function, own) for name in SWITCHES for session, log, run in runs[name]
        for up in [re.search(r"^PCM up \S+ ([\d.]+)", log, re.M)] if up for at, plugin, function, own, _ in run["slow"] if own >= 5 and at - SENT - float(up[1]) >= 10]
    if late:
        header("switch", "session", "s after the map is up", "plugin", "function", "ms")
        for name, session, at, plugin, function, own in sorted(late, key=lambda one: -one[5])[:20]:
            print(f"| {name} | {session} | {at:.1f} | {plugin} | {function} | {own:.1f} |")
    else:
        print("\nNone.")
    return runs


def leftovers(out, changes, scenes):
    """What a pack has loaded, and this switch did not load: it stayed from an earlier mode."""
    print("\n# What stays when a mode is off\n\n## Plugins")
    lists = {}
    for file in glob.glob(f"{out}/plugins/*.txt"):
        session, _, scene = os.path.basename(file)[:-4].split("-", 2)
        scene = scene if scene in SCENES else f"none-{scene}"
        lists[session, scene] = {line.rsplit(" ", 1)[0] for line in open(file, errors="replace").read().splitlines() if line.endswith(" 0")}
    header("in", "session", "plugins that run", "loaded by the switch", "stayed from an earlier mode (ms a frame)")
    for scene in SCENES[1:]:
        for session, log, _ in changes["to-" + scene.removesuffix("-after")]:
            if (session, scene) not in lists:
                continue
            loaded = set(re.findall(r"Loaded plugin (\S+) successfully", log))
            stayed = sorted(name for name in lists[session, scene] if name.startswith("disabled/") and name not in loaded | KEPT)
            run = next((run for other, _, run in scenes[scene] if other == session), {"plugins": {}, "count": 1})
            each = [f"{name[9:]} ({run['plugins'].get(os.path.basename(name), {'self': 0})['self'] / run['count']:.4f})" for name in stayed]
            print(f"| {scene} | {session} | {len(lists[session, scene])} | {', '.join(sorted(name[9:] for name in loaded)) or '-'} | {', '.join(each) or 'none'} |")
    for session in sorted({session for session, _ in lists}):
        if (session, "none-before") in lists and (session, "none-after") in lists:
            before, after = lists[session, "none-before"], lists[session, "none-after"]
            print(f"\n- {session}: after all modes there are {len(after - before)} plugins more than before ({', '.join(sorted(after - before)) or 'none'}) and {len(before - after)} fewer ({', '.join(sorted(before - after)) or 'none'}).")


def usual(out, scenes):
    each = collections.defaultdict(dict)  # plugin: {scene: ms a frame}
    functions = collections.defaultdict(dict)
    for scene in SCENES:
        some = [run for _, _, run in scenes[scene]]
        for name in {name for run in some for name in run["plugins"]}:
            each[name][scene] = st.mean(run["plugins"].get(name, {"self": 0})["self"] / run["count"] for run in some)
        if scene.startswith("none-"):
            for key in {key for run in some for key in run["functions"]}:
                functions[key][scene] = st.mean(run["functions"].get(key, {"self": 0})["self"] / run["count"] for run in some)
    row = lambda cells: " | ".join(f"{cells[scene]:.4f}" if scene in cells else "-" for scene in SCENES)

    print("\n## Plugins that are always loaded, for a mode that is off in all of these scenes\n\nms a frame, own time.")
    header("plugin", "its mode", *SCENES)
    for name in sorted(OTHER, key=lambda name: -max(each[name].values(), default=0)):
        print(f"| {name} | {OTHER[name]} | {row(each[name])} |")
    total = {scene: sum(each[name].get(scene, 0) for name in OTHER) for scene in SCENES if scenes[scene]}
    print(f"| **together** | | {row(total)} |")

    print("\n## All plugins\n\nms a frame, own time, from 0.003 ms in one of the scenes. An entity hook or a timer that stays shows as a plugin or a function that costs more after the modes than before them.")
    header("plugin", *SCENES)
    for name in sorted(each, key=lambda name: -max(each[name].values(), default=0)):
        if name not in TEST and max(each[name].values(), default=0) >= 0.003:
            print(f"| {name} | {row(each[name])} |")
    total = {scene: sum(cells.get(scene, 0) for cells in each.values()) for scene in SCENES if scenes[scene]}
    print(f"| **all** | {row(total)} |")
    files = {scene: glob.glob(f"{out}/none/*-{scene[5:]}.json") if scene.startswith("none-") else [file for file in glob.glob(f"{out}/{scene}/*.json") if not file.endswith(".long.json")] for scene in SCENES}
    frames = {scene: [data["frame"] for data in (json.load(open(file)) for file in files[scene]) if "frame" in data] for scene in SCENES}
    print(f"| **the whole frame of the server** | {row({scene: st.mean(ms) for scene, ms in frames.items() if ms})} |")

    print("\n## Functions that cost more after all modes than before them\n\nFrom 0.003 ms a frame more. The bots do not play the same minute twice, so a small difference is chance.")
    more = {key: cells.get("none-after", 0) - cells.get("none-before", 0) for key, cells in functions.items() if key[0] not in TEST}
    top = [key for key in sorted(more, key=lambda key: -more[key]) if more[key] >= 0.003][:15]
    if not scenes["none-before"] or not scenes["none-after"]:
        print("\nNot measured.")
    elif not top:
        print("\nNone.")
    else:
        header("plugin", "function", "before", "after")
        for key in top:
            print(f"| {key[0]} | {key[1]} | {functions[key].get('none-before', 0):.4f} | {functions[key].get('none-after', 0):.4f} |")


def main(out):
    scenes = {scene: recordings(out, scene) for scene in SCENES}
    leftovers(out, switches(out), scenes)
    usual(out, scenes)
    print("\nNot in these numbers: the plugins of the packs that are only on the servers' own disks, and what players cost who come back after a change (only bots play).")


if __name__ == "__main__":
    main(sys.argv[1])
