"""Judges whether the bots run from the boss: slender-flee.py <log lines of slender-maps.sh flee>

slender-flee-test.sp plays the stretches, half of them with titan_slender_bots_flee off. Ends with 1 when the bots do not
walk away from the boss clearly more often with it on, or when the frames got clearly later."""
import collections
import os
import re
import sys

text = open(sys.argv[1], encoding="utf-8", errors="replace").read()
total = {0: collections.Counter(), 1: collections.Counter()}
for line in re.findall(r"flee: stretch \d+ setting (.*)", text):
    setting, _, rest = line.partition(" ")
    row = total[int(setting)]
    row["stretches"] += 1
    for key, value in re.findall(r"(samples|toward|away|still|speed|hits|frames|late|worst|chased) (-?[\d.]+)", rest):
        row[key] = max(row[key], float(value)) if key == "worst" else row[key] + float(value)


def share(setting, key, of="samples"):
    return 100 * total[setting][key] / max(total[setting][of], 1)


off, on = total[0], total[1]
rows = [
    ("stretches of 10 seconds", *(f"{x['stretches']}" for x in (off, on))),
    ("looks at a bot with the boss near and in sight", *(f"{x['samples']:.0f}" for x in (off, on))),
    ("walks to the boss", *(f"{share(x, 'toward'):.0f}%" for x in (0, 1))),
    ("walks away from it", *(f"{share(x, 'away'):.0f}%" for x in (0, 1))),
    ("stands still", *(f"{share(x, 'still'):.0f}%" for x in (0, 1))),
    ("speed away from it, units a second", *(f"{x['speed'] / max(x['samples'], 1):.0f}" for x in (off, on))),
    ("hits by the boss", *(f"{x['hits']:.0f}" for x in (off, on))),
    ("frames later than 22.5 ms", *(f"{share(x, 'late', 'frames'):.2f}%" for x in (0, 1))),
    ("longest frame", *(f"{x['worst']:.0f} ms" for x in (off, on))),
]
cost = re.findall(r"slender bots: ran .*", text)
checks = [
    ("all stretches played", off["stretches"] == on["stretches"] == 8),
    ("enough looks in both (100)", min(off["samples"], on["samples"]) >= 100),
    ("walks away at least 15 points more often", share(1, "away") >= share(0, "away") + 15),
    ("walks to the boss less often", share(1, "toward") < share(0, "toward")),
    ("late frames at most 1 point more", share(1, "late", "frames") <= share(0, "late", "frames") + 1),
    ("titan-autoplay says what it did", bool(cost)),
]
out = ["## Slender Fortress bots and the boss", "", "| | off | on |", "| --- | --- | --- |"]
out += [f"| {' | '.join(row)} |" for row in rows]
out += [""] + [f"`{line.strip()}`" for line in cost] + [""] + [f"- {'ok' if good else '**FAILED**'}: {what}" for what, good in checks]
print("\n".join(out))
if path := os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(path, "a", encoding="utf-8") as f:
        f.write("\n".join(out) + "\n")
sys.exit(not all(good for _, good in checks))
