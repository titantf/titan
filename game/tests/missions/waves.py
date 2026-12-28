#!/usr/bin/env python3
"""Some waves of a mission, with few and with many defenders (titantf/titan#2084). mission-waves.sh runs it.

  waves.py jobs <plays> <defenders> <popfiles> <folder>      the jobs for run.py, on stdout
  waves.py report <plays> <defenders> <popfiles> <results>   the table, on stdout; exit 1 when a wave did not end

<plays> is map:mission:waves, such as mvm_skullcove:mvm_skullcove_int_ultimate:178,179, with a space between missions.
talk:<map> plays a Machine Attacks map with its talk file, once, to the end of its story (#715).

Every number of defenders plays the waves twice. "beaten": support robots die after 20 seconds, as when defenders
shoot them. "kept": nobody kills support robots, so what is left of the robot limit has to be enough for every group.
Only support robots that a later group waits for die there too: that group comes when defenders kill them. It waits until
they are dead (WaitForAllDead), or until all of them came (WaitForAllSpawned) and they do not fit on the map together.
"""
import glob
import json
import os
import re
import sys

KEPT = "Kept support"  # mission-waves.sp
# A text in quotes can go over several lines, such as the script of a RunScriptCode output.
TOKEN = re.compile(r'//[^\n]*|"[^"]*"|[{}]|[^\s{}"]+')


def tree(text):
    """The popfile as [key, value or list, where its block ends], in file order."""
    tokens = [m for m in TOKEN.finditer(text) if not m.group().startswith("//")]
    at = 0

    def block():
        nonlocal at
        out = []
        while at < len(tokens) and tokens[at].group() != "}":
            key = tokens[at].group().strip('"')
            at += 1
            if at < len(tokens) and tokens[at].group() == "{":
                at += 1
                inner = block()
                out.append((key, inner, tokens[at].start() if at < len(tokens) else len(text)))
            elif at < len(tokens):
                out.append((key, tokens[at].group().strip('"'), 0))
            at += 1
        return out

    return block()


def named(block, key):
    return [x for x in block if x[0].lower() == key.lower()]


def number(block, key):
    got = named(block, key)
    return int(got[0][1]) if got and str(got[0][1]).isdigit() else 0


def waves(text):
    schedule = next(x[1] for x in tree(text) if isinstance(x[1], list))
    return [[s[1] for s in named(w[1], "WaveSpawn")] for w in named(schedule, "Wave")]


def support(spawn):
    got = named(spawn, "Support")
    return bool(got) and got[0][1] != "0"


def awaited(spawn, wave):
    """Another group of the wave comes only when these robots are dead, or enough of them for the rest to come."""
    names = {x[1].lower() for x in named(spawn, "Name")}
    waits = ["WaitForAllDead"]
    if number(spawn, "TotalCount") > number(spawn, "MaxActive"):
        waits.append("WaitForAllSpawned")
    return any(x[1].lower() in names for s in wave if s is not spawn for key in waits for x in named(s, key))


def bots(block):
    for key, inner, end in block:
        if isinstance(inner, list):
            if key.lower() == "tfbot":
                yield end
            else:
                yield from bots(inner)


def kept(text):
    """The mission with every support robot called KEPT, unless another group waits until it is dead. Nothing else changes."""
    ends = [e for w in waves(text) for s in w if support(s) and not awaited(s, w) for e in bots(s)]
    for end in sorted(ends, reverse=True):
        text = f'{text[:end]}Name "{KEPT}"\n{text[end:]}'
    return text


def tank(spawn):
    """A tank is no robot, also when the mission has it in a Squad."""
    return any(named(x, "Tank") for x in [spawn, *(s[1] for s in named(spawn, "Squad"))])


def needed(wave):
    """Robots that a wave has to send before it can end."""
    return sum(number(s, "TotalCount") for s in wave if not support(s) and not tank(s))


def read(path):
    with open(path, encoding="utf-8", errors="surrogateescape", newline="") as f:
        return f.read()


def plays(listed):
    """map:mission:waves, with a space between two missions."""
    for x in listed.split():
        if x.startswith("talk:"):
            continue
        where, mission, numbers = x.split(":")
        yield where, mission, [int(n) for n in numbers.split(",")]


def stories(listed):
    return [x[5:] for x in listed.split() if x.startswith("talk:")]


def jobs(listed, defenders, pops, folder):
    out = [{"map": m, "mission": m, "talk": True, "wall": 60} for m in stories(listed)]
    for where, mission, numbers in plays(listed):
        pop, copy = os.path.abspath(f"{pops}/{mission}.pop"), os.path.abspath(f"{folder}/{mission}.kept.pop")
        with open(copy, "w", encoding="utf-8", errors="surrogateescape", newline="") as f:
            f.write(kept(read(pop)))
        out += [{"map": where, "mission": mission, "waves": numbers, "wall": 50, "defenders": int(n), "as": f"{mission}.{n}-{how}", "pop": copy if how == "kept" else pop}
                for how in ("kept", "beaten") for n in defenders.split(",")]
    print(json.dumps(sorted(out, key=lambda x: -len(x.get("waves", range(99))))))


def report(listed, defenders, pops, folder):
    last, why, told, bad = {}, {}, {}, 0
    for path in sorted(glob.glob(os.path.join(folder, "*.json"))):  # the second try comes after the first
        r = json.loads(read(path))
        if r.get("talk") is not None:
            told[r["map"]] = r
            continue
        why[r["as"]] = r["why"]
        for w in r["waves"]:
            if isinstance(w, dict):
                last[r["as"], w["wave"]] = dict(w, tries=r["attempt"])
    print("| Mission | Wave | Defenders | Support robots | Result | Robots sent | Robots needed | Limit | Most alive | Longest wait | Seconds |\n|---|---|---|---|---|---|---|---|---|---|---|")
    for _, mission, numbers in plays(listed):
        plan = waves(read(f"{pops}/{mission}.pop"))
        for wave in numbers:
            need = needed(plan[wave - 1])
            for n in defenders.split(","):
                for how in ("beaten", "kept"):
                    w = last.get((f"{mission}.{n}-{how}", wave), {"state": "not played"})
                    ok = w["state"] == "OK" and w.get("sent", 0) >= need
                    bad += not ok
                    print(f"| {mission} | {wave} | {n} | {how} | {w['state'] if ok else '**' + w['state'] + '**'}{' (second try)' if w.get('tries') == 2 else ''} | {w.get('sent', '-')} | {need} | "
                          f"{w.get('limit', '-')} | {w.get('peak', '-')} | {w.get('gap', '-')} | {w.get('seconds', '-')} |")
    print("\n" + "\n".join(f"- {k}: {v}" for k, v in why.items() if v))
    for m in stories(listed):
        r = told.get(m, {"status": "not played", "why": ""})
        bad += r["status"] != "PASS"
        print(f"- Story of {m}: {r['status']} {r['why']} {str(r.get('talk') or '').strip()}")
    print(f"\n{bad} waves or stories did not end or sent too few robots" if bad else "\nEvery wave sent all its robots and ended")
    sys.exit(bad > 0)


if __name__ == "__main__":
    {"jobs": jobs, "report": report}[sys.argv[1]](*sys.argv[2:])
