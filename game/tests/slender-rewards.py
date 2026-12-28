"""Judges what two rounds of Slender Fortress gave each player: slender-rewards.py <log lines of slender-maps.sh rewards>

Who does what is in slender-rewards-test.sp. Ends with 1 when somebody got too much or too little."""
import collections
import os
import re
import sys

lines = [x.strip().partition(": ")[2] for x in open(sys.argv[1], encoding="utf-8", errors="replace")]
got = {1: collections.Counter(), 2: collections.Counter()}
rounds, now = {}, 0
for line in lines:
    if m := re.fullmatch(r"round (\d) starts", line):
        now = int(m[1])
    elif m := re.fullmatch(r"round (\d) won by team (\d) after (\d+) seconds", line):
        rounds[int(m[1])] = int(m[2])
    elif re.fullmatch(r"round \d paid", line):
        now = 0
    elif now and (m := re.fullmatch(r"law (\S+) (\S+) (-?\d+)", line)):
        got[now][m[1], m[2]] += 1
    elif now and (m := re.fullmatch(r"paid (\S+) xp:(\S+) (\d+)", line)):
        got[now][m[1], m[2]] += 1

checks = []


def check(what, good):
    checks.append((what, bool(good)))


def who(number, key):
    return {name: count for (name, code), count in sorted(got[number].items()) if code == key}


def same(number, what, key, want):
    have = who(number, key)
    check(f"round {number}: {what}" + ("" if have == want else f" (wanted {want}, got {have})"), have == want)


pages = who(1, "sf_finditem")
check("round 1 is won by RED", rounds.get(1) == 2)
check("the late one waits", "late one: there 1, waits 1" in lines)
check(f"round 1: PersonA has the pages, PersonB one: {pages}", set(pages) == {"PersonA", "PersonB"} and pages["PersonB"] == 1 and pages["PersonA"] >= 5)
same(1, "who got out has the exit", "sf_escape", {"PersonA": 1, "PersonB": 1})
same(1, "who got out has the won round", "win_round", {"PersonA": 1, "PersonB": 1})
same(1, "who was in it played a round, also who was caught, not who waits", "play_round", {"PersonA": 1, "PersonB": 1, "PersonC": 1})
same(1, "who got out has the XP of a won round", "roundWon", {"PersonA": 1, "PersonB": 1})
same(1, "the others have the XP of a finished round", "roundComplete", {"PersonC": 1, "PersonD": 1})
everybody = {f"Person{x}": 1 for x in "ABCD"}
check("round 2 is won by the boss", rounds.get(2) == 3)
same(2, "the page counts", "sf_finditem", {"PersonA": 1})
same(2, "nobody has the exit", "sf_escape", {})
same(2, "nobody has the won round", "win_round", {})
same(2, "nobody has the XP of a won round", "roundWon", {})
same(2, "everybody played a round", "play_round", everybody)
same(2, "everybody has the XP of a finished round", "roundComplete", everybody)
bad = sum(not good for _, good in checks)
text = f"**What two rounds of Slender Fortress give**: {len(checks) - bad} of {len(checks)} good\n\n" + "".join(
    f"- {'ok' if good else '**WRONG**'}: {what}\n" for what, good in checks
)
print(text)
if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
        f.write(text)
sys.exit(1 if bad else 0)
