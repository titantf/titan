"""The recordings items_normal and items_mvm (titantf/titan#3639), called by demo-items.sh.

watch <log> <marks file> <server pid>             notes when each slot starts, until the last one is over
check <case> <log> <demo> <marks file> <trace>    the table, and every fault: it ends with 1 when there is one
"""
import json, os, re, statistics as st, struct, sys, time

ORDER = ["none", "titles", "trails", "pets", "glow", "all", "all", "glow", "pets", "trails", "titles", "none"]
SLOT = 30  # seconds
EARLY = 3  # seconds at the start of a slot that do not count: the change itself. measure.ps1 leaves them out as well
ENTITIES = {"none": 0, "titles": 24, "trails": 9, "pets": 12, "glow": 1, "all": 46}  # on one player
# Values sent to the clients for one player in a second, at least. The most: 120, 0, 200, 10. A letter whose colour stays
# the same is not sent, and neither is a pet whose owner stands still.
CHANGES = {"none": 0, "titles": 60, "trails": 0, "pets": 10, "glow": 8, "all": 78}
CASES = {"items_normal": (24, 24), "items_mvm": (10, 32)}  # bots with items, all players
SNAPSHOTS = 55  # a second in the demo, of 66
TEXT = b"DC slot "


def watch(log, out, pid):
    marks, rest, until = [], "", time.monotonic() + SLOT * len(ORDER) + 60
    with open(log, errors="replace") as lines:
        while time.monotonic() < until and os.path.isdir(f"/proc/{pid}"):
            rest += lines.read()
            *whole, rest = rest.split("\n")
            for line in whole:
                found = re.match(r"DC slot (\w+)", line)
                if found:
                    marks.append((found[1], time.monotonic()))
            json.dump(marks, open(out, "w"))
            if marks and marks[-1][0] == "end":
                return
            time.sleep(0.05)
    sys.exit(f"{len(marks)} slot lines, and no end")


def slots_in_demo(data):
    """The slot lines a player of the demo sees. A message starts at any bit, so the text is looked for at all eight."""
    hits = []
    for shift in range(8):
        moved = (int.from_bytes(TEXT, "little") << shift).to_bytes(len(TEXT) + 1, "little")
        known = moved[1:-1] if shift else moved[:-1]  # the bytes that have no bits of something else
        at = data.find(known)
        while at != -1:
            start = at - 1 if shift else at
            part = (int.from_bytes(data[start:start + 24], "little") >> shift).to_bytes(24, "little") if start >= 0 else b""
            text = re.match(rb"DC slot (\w+)[\x00\x01\n]", part)
            if text:
                hits.append((start, text[1].decode()))
            at = data.find(known, at + 1)
    names, last = [], None
    for at, name in sorted(hits):
        if not last or last[1] != name or at - last[0] > 10_000:  # one line can be in it twice: for SourceTV and for all
            names.append(name)
        last = (at, name)
    return names


def frame_times(trace, marks):
    """Mean time of a frame of the server in each slot, in ms."""
    parts, start, i = [[] for _ in marks], None, 0
    if marks and os.path.exists(trace):
        for line in open(trace, errors="replace"):
            found = re.search(r"\s(\d+\.\d+): frame_(in|out):", line)
            if not found:
                continue
            at = float(found[1])
            if found[2] == "in":
                start = at
            elif start is not None:
                while i + 1 < len(marks) and start >= marks[i + 1][1]:
                    i += 1
                if start >= marks[i][1] + EARLY:
                    parts[i].append((at - start) * 1000)
                start = None
    return [st.mean(part) if len(part) > 100 else None for part in parts]


def numbers(line):
    return {key: int(value) for key, value in re.findall(r"(\w+)=(\d+)", line)}


def check(case, log, demo, marks_file, trace):
    carriers, players = CASES[case]
    faults = []
    text = open(log, errors="replace").read().replace("\r", "")
    lines = text.splitlines()
    said = re.findall(r"^DC slot (\w+)", text, re.M)
    if said != ORDER + ["end"]:
        faults.append(f"the server said these slots: {' '.join(said) or 'none'}")
    for name in sorted(set(re.findall(r"^DC missing (\S+)", text, re.M))):
        faults.append(f"the server has no model {name}")

    marks = json.load(open(marks_file)) if os.path.exists(marks_file) else []
    times = frame_times(trace, marks)
    print(f"## {case}: {carriers} bots with items, {players} players\n")
    print("| slot | entities | changes a second | server frame time (ms) |\n| --- | --- | --- | --- |")
    seen = [numbers(line) for line in lines if line.startswith("DC items")]
    for part, slot in enumerate(ORDER, 1):
        want = carriers * ENTITIES[slot]
        rows = [row for row in seen if row.get("part") == part and row["second"] > EARLY]
        # A bot that came back this second still gets its things.
        whole = [row for row in rows if row["settled"] == row["carriers"]]
        frame = times[part - 1] if part <= len(times) else None
        entities = st.median_low([row["entities"] for row in whole]) if whole else 0
        changes = st.mean(row["changes"] for row in rows) if rows else 0
        print(f"| {slot} | {entities} | {changes:.0f} | {'not measured' if frame is None else f'{frame:.2f}'} |")
        if len(whole) < SLOT / 2:
            faults.append(f"slot {part} ({slot}): only {len(whole)} seconds in which all bots had their items")
            continue
        wrong = [row for row in whole if row["entities"] != row["carriers"] * ENTITIES[slot]]
        if entities != want or wrong:
            faults.append(f"slot {part} ({slot}): mostly {entities} entities, {want} expected; wrong in {len(wrong)} of {len(whole)} seconds"
                + (f", such as {wrong[0]['entities']} on {wrong[0]['carriers']} bots" if wrong else ""))
        if changes < carriers * CHANGES[slot]:
            faults.append(f"slot {part} ({slot}): {changes:.0f} changes a second, at least {carriers * CHANGES[slot]} expected")
    if seen:
        print(f"\nEdicts used at most: {max(row['edicts'] for row in seen)} of 2048.")
        if seen[-1]["short"]:
            faults.append(f"{seen[-1]['short']} entities had no room")

    during = text.split("DC slot none", 1)[-1].split("DC slot end", 1)[0]
    states = [numbers(line) for line in during.splitlines() if line.startswith("DC state")]
    if not states or min(s["red"] + s["blu"] + s["other"] for s in states) != players or min(s["tv"] for s in states) != 1:
        faults.append(f"not {players} players and SourceTV all the time")
    if case == "items_mvm" and states and st.mean(s["wave"] for s in states) < 0.9:
        faults.append("the wave did not run all the time")

    data = open(demo, "rb").read() if os.path.exists(demo) else b""
    if data[:7] != b"HL2DEMO" or len(data) < 1072:
        faults.append("no demo")
    else:
        length, _, count = struct.unpack("<fii", data[1056:1068])
        rate = count / length if length > 0 else 0
        print(f"\nDemo: {len(data) / 1e6:.0f} MB, {length:.0f} seconds, {rate:.0f} snapshots a second. In the game: `playdemo {case}`.")
        if length < SLOT * len(ORDER):
            faults.append(f"the demo has {length:.0f} seconds, the slots take {SLOT * len(ORDER)}")
        if rate < SNAPSHOTS:
            faults.append(f"the demo has {rate:.0f} snapshots a second, at least {SNAPSHOTS} expected")
        shown = slots_in_demo(data)
        if shown != ORDER + ["end"]:
            faults.append(f"the demo shows these slot lines: {' '.join(shown) or 'none'}")
    print("\n" + ("\n".join(f"**FAULT:** {fault}\n" for fault in faults) or "Every check is good."))
    if faults:
        sys.exit(1)


if __name__ == "__main__":
    {"watch": watch, "check": check}[sys.argv[1]](*sys.argv[2:])
