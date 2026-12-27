#!/usr/bin/env python3
"""The old mission archive on the servers, next to the repo's missions (titantf/titan#805, #708).

The game reads tf/custom before tf/scripts, so an archive popfile hides the repo's file of the same name and
no fix in the repo ever reached a player. Those archive copies move to scripts/population.replaced, which the
game never reads. Missions only the archive has take the text fixes of game/custom/mvm/mission-fixes.txt,
and their model paths get forward slashes: a server that loaded a/b.mdl crashes on a robot that carries a\\b.mdl.
Item names the game does not know become the right ones with item-names.txt, which lies next to mission-fixes.txt (#2370).

Run by setup-mission-renames.sh as the tf2 user. Safe to run again: it then changes nothing.
  mission_archive.py <archive scripts/population> <mission-fixes.txt> <repo popfile folder>...
"""
import os
import re
import sys

NAME = r"A-Za-z0-9_.\\/\-"
MODEL = re.compile(rf"[{NAME}]*\\[{NAME}]*\.mdl(?![{NAME}])", re.IGNORECASE)

ITEM = re.compile(r'^(\s*"?item(?:name)?"?[ \t]+)(?:"([^"\r\n]*)"|([^\s"{}]+))', re.IGNORECASE)


def load_items(path):
    """wrong item name in lower case to the name the game has"""
    items = {}
    with open(path, encoding="utf-8") as f:
        for number, line in enumerate(f, 1):
            line = line.rstrip("\r\n")
            if not line.strip() or line.startswith("//"):
                continue
            row = line.split("\t")
            if len(row) != 2 or not all(row):
                raise ValueError(f"{path}:{number}: want <wrong name>, <right name> with one tab between")
            items[row[0].lower()] = row[1]
    return items


def load(path):
    """popfile name in lower case, or *, to its (pattern, new text or None, line or 0 for all) list"""
    fixes = {}
    with open(path, encoding="utf-8") as f:
        for number, line in enumerate(f, 1):
            line = line.rstrip("\r\n")
            if not line.strip() or line.startswith("//"):
                continue
            row = line.split("\t")
            if len(row) != 3 or not all(row):
                raise ValueError(f"{path}:{number}: want <popfile>, <old>, <new> with one tab between")
            old = r"[ \t]+".join(re.escape(word) for word in row[1].split(" "))
            pattern = re.compile(rf"(?<![{NAME}]){old}(?![{NAME}])", re.IGNORECASE)
            name, _, only = row[0].lower().partition(":")
            fixes.setdefault(name, []).append((pattern, None if row[2] == "-" else row[2], int(only or 0)))
    return fixes


def fix(text, fixes, items=None):
    """the popfile text with the fixes applied; comments stay as they are"""
    if not items or "customweapon" in text.lower():  # a mission may give its own weapon one of these names
        items = {}

    def right_name(match):
        name = items.get((match[2] if match[2] is not None else match[3]).lower())
        return f'{match[1]}"{name}"' if name else match[0]

    lines = text.split("\n")
    for i, line in enumerate(lines):
        code, slashes, comment = line.partition("//")
        code = ITEM.sub(right_name, code)
        for pattern, new, only in fixes:
            if only not in (0, i + 1) or not pattern.search(code):
                continue
            if new is None:
                code, slashes, comment = "", "//", " titan.tf: " + line.strip() + ("\r" if line.endswith("\r") else "")
                break
            code = pattern.sub(lambda _: new, code)
        code = MODEL.sub(lambda m: m[0].replace("\\", "/"), code)
        lines[i] = code + slashes + comment
    return "\n".join(lines)


def main(archive, table, *repo):
    shipped = {name.lower() for folder in repo for name in os.listdir(folder) if name.endswith(".pop")}
    fixes = load(table)
    items = load_items(os.path.join(os.path.dirname(table), "item-names.txt"))
    aside = archive.rstrip("/") + ".replaced"
    moved = changed = 0
    for name in sorted(os.listdir(archive)):
        path = os.path.join(archive, name)
        if not name.lower().endswith(".pop") or not os.path.isfile(path):
            continue
        if name.lower() in shipped:
            os.makedirs(aside, exist_ok=True)
            os.replace(path, os.path.join(aside, name))
            moved += 1
            continue
        todo = fixes.get("*", []) + fixes.get(name.lower()[:-4], [])
        with open(path, encoding="latin-1", newline="") as f:
            old = f.read()
        new = fix(old, todo, items)
        if new != old:
            with open(path + ".new", "w", encoding="latin-1", newline="") as f:
                f.write(new)
            os.replace(path + ".new", path)
            changed += 1
    if moved or changed:
        print(f"{moved} archive popfiles set aside for the repo's own, {changed} fixed")


if __name__ == "__main__":
    main(*sys.argv[1:])
